import { lstat, readdir } from "node:fs/promises";
import { basename, isAbsolute, resolve, win32 } from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";

type Sdk = BbPluginApi["sdk"];
type Message = Awaited<ReturnType<Sdk["threads"]["message"]>>["message"];
type Thread = Awaited<ReturnType<Sdk["threads"]["get"]>>;

export interface ThreadContext {
  roots: string[];
  storageRoot: string | null;
  history: string;
  messages: number;
  attachments: { name: string; data: Buffer }[];
}

function localPath(path: string): string {
  if (!isAbsolute(path)) throw new Error("bb вернул относительный путь к папке.");
  return resolve(path);
}

async function readRoots(sdk: Sdk, thread: Thread, signal?: AbortSignal) {
  const { primaryHostId } = await sdk.system.config();
  const ids = new Set([thread.environmentId, ...thread.workEnvironmentIds]);
  const roots = new Set<string>();
  for (const environmentId of ids) {
    if (!environmentId) continue;
    const env = await sdk.environments.get({ environmentId, signal });
    if (!primaryHostId || env.hostId !== primaryHostId) {
      throw new Error("Папки треда должны находиться на машине, где запущен сервер bb.");
    }
    if (env.status !== "ready" || !env.path) {
      throw new Error(`Окружение ${environmentId} ещё не готово или недоступно.`);
    }
    roots.add(localPath(env.path));
    for (const extra of env.additionalPaths) roots.add(localPath(extra.path));

    const project = await sdk.projects.get({ projectId: env.projectId, signal });
    if (project.kind === "personal") continue;
    const source = project.sources.find((item) => item.hostId === env.hostId);
    if (!source) throw new Error(`Нет локальной копии проекта «${project.name}».`);
    const folders = await sdk.projects.sources.experimental_folders.list({
      projectId: env.projectId, sourceId: source.id, signal,
    });
    // Если bb создал отдельную рабочую копию, исходную папку в снимок не добавляем.
    for (const folder of folders) {
      const replaced = env.additionalPaths.some(({ replaces }) =>
        replaces && (replaces === folder.id || (isAbsolute(replaces) && resolve(replaces) === localPath(folder.path)))
      );
      if (!replaced) roots.add(localPath(folder.path));
    }
  }

  let storageRoot: string | null = null;
  if (thread.environmentId) {
    const location = await sdk.threads.storageLocation({ threadId: thread.id, signal });
    if (location.hostId !== primaryHostId) throw new Error("Хранилище треда находится на другой машине.");
    const path = localPath(location.storageRootPath);
    const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    if (info && !info.isDirectory()) throw new Error("Хранилище треда должно быть обычной папкой.");
    // Здесь bb временно распаковывает вложения. Получаем оригиналы через API проекта.
    if (info && (await readdir(path)).some((name) => name !== "Attachments" && name !== ".DS_Store")) {
      storageRoot = path;
      roots.add(path);
    }
  }
  return { roots: Array.from(roots), storageRoot };
}

function userFiles(row: Extract<Message, { role: "user" }>) {
  const result = new Map<string, string>();
  const files = row.attachments;
  if (files) {
    if (files.localFiles > Math.max(files.localFilePaths.length, files.localFileDetails.length)
      || files.localImages > files.localImagePaths.length) {
      throw new Error("В истории bb не хватает данных о вложениях. Обновите тред и повторите попытку.");
    }
    for (const path of [...files.localFilePaths, ...files.localImagePaths]) result.set(path, path);
    for (const file of files.localFileDetails) result.set(file.path, file.name);
  }
  for (const { resource } of row.mentions) {
    if (resource.kind === "attachment" && !result.has(resource.path)) result.set(resource.path, resource.label);
  }
  return result;
}

async function readConversation(sdk: Sdk, threadId: string, projectId: string, signal?: AbortSignal) {
  // Оглавление и страницы диалога не содержат результатов инструментов и скрытых рассуждений.
  const { items } = await sdk.threads.conversationOutline({ threadId, signal });
  const files = new Map<string, string>();
  const blocks: string[] = [];
  let historyBytes = 0;
  let index = 0;
  while (index < items.length) {
    const page = await sdk.threads.message({
      threadId, seq: items[index].messageSeq, after: Math.min(20, items.length - index - 1), signal,
    });
    for (const row of [page.message, ...page.after]) {
      if (row.threadId !== threadId || row.id !== items[index]?.id) {
        throw new Error("Переписка изменилась. Обновите снимок треда.");
      }
      index++;
      if (row.role === "user" && (row.initiator !== "user" || row.turnRequest.status !== "accepted")) continue;
      const parts = [row.role === "user" ? "## Пользователь" : "## Ассистент", row.text];
      if (row.role === "user") {
        for (const [path, originalName] of userFiles(row)) {
          const name = basename(win32.basename(originalName || path));
          if (!name || isAbsolute(path) || win32.isAbsolute(path) || /(^|[\\/])\.\.([\\/]|$)|^\w+:/u.test(path)) {
            throw new Error(`Вложение «${name}» недоступно через хранилище bb.`);
          }
          files.set(path, name);
          parts.push(`Вложен файл «${name}».`);
        }
        if (row.attachments?.webImages) parts.push("Внешние изображения по ссылкам не загружались.");
      }
      const block = parts.join("\n\n");
      historyBytes += Buffer.byteLength(block) + 2;
      if (historyBytes > 32 * 1024 ** 2) throw new Error("Переписка превышает лимит в 32 МиБ.");
      blocks.push(block);
    }
  }
  const attachments: ThreadContext["attachments"] = [];
  let totalBytes = 0;
  for (const [path, name] of files) {
    const { bytes } = await sdk.projects.attachments.read({ projectId, path, signal }).catch(() => {
      signal?.throwIfAborted();
      throw new Error(`Не удалось прочитать вложение «${name}» из хранилища bb.`);
    });
    totalBytes += bytes.length;
    if (totalBytes > 180 * 1024 ** 2) throw new Error("Вложения треда превышают лимит в 180 МиБ.");
    attachments.push({ name, data: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) });
  }
  return { history: blocks.join("\n\n"), messages: blocks.length, attachments };
}

export async function readContext(bb: BbPluginApi, threadId: string, signal?: AbortSignal): Promise<ThreadContext> {
  signal?.throwIfAborted();
  const thread = await bb.sdk.threads.get({ threadId, signal });
  const folders = await readRoots(bb.sdk, thread, signal);
  return { ...folders, ...await readConversation(bb.sdk, thread.id, thread.projectId, signal) };
}
