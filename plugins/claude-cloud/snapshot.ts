import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { lstat, mkdir, mkdtemp, open, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, parse, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { hasSecret, redact, skipReason } from "./privacy";
import type { ThreadContext as Source } from "./context";

export type Snapshot = {
  archive: Buffer;
  roots: {name: string; files: number}[];
  entries: string[];
  omitted: string[];
  attachments: number;
  history: string;
  messages: number;
};

const run = promisify(execFile);
const maxBundle = 100_000_000;
const maxUnpacked = 1024 ** 3;
const maxEntries = 150_000;
const sizeError = "Снимок превышает лимит Claude Cloud в 100 МБ после сжатия. Уменьшите число папок или размер файлов.";
const resourceError = "Слишком много данных для подготовки снимка. Локальный предел — 1 ГиБ и 150 000 файлов.";

// Унаследованные GIT_DIR, фильтры и хуки не должны изменять ни снимок, ни исходные репозитории.
async function git(cwd: string, args: string[], signal: AbortSignal, source = false) {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH || "/usr/bin:/bin",
    HOME: homedir(), LANG: "C", GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0",
    GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "file",
  };
  if (!source) Object.assign(env, { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" });
  try {
    const { stdout } = await run("git", [
      "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", ...args,
    ], { cwd, env, signal, encoding: "utf8", timeout: 120_000, maxBuffer: 32 * 1024 ** 2 });
    return stdout;
  } catch (error) {
    signal.throwIfAborted();
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new Error("Для подготовки снимка нужен Git 2.31 или новее.");
    throw new Error(`Не удалось выполнить Git (${args[0]}) в папке «${basename(cwd)}». Проверьте доступ и свободное место.`);
  }
}

async function* temporaryFolder() {
  const base = await mkdtemp(join(await realpath(tmpdir()), "bb-claude-"));
  try {
    const repo = join(base, "workspace");
    await mkdir(repo, { mode: 0o700 });
    yield {base,repo};
  } finally {
    await rm(base, { recursive: true, force: true, maxRetries: 2 });
  }
}

async function init(repo: string, signal: AbortSignal) {
  await git(repo, ["init", "-q", "-b", "main", "--template="], signal);
  await mkdir(join(repo, ".git/info"), { recursive: true });
  await writeFile(join(repo, ".git/info/attributes"), "* -filter -ident -text -working-tree-encoding\n");
}

async function exists(path: string) {
  try { return await lstat(path); }
  catch (error) {
    if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return null;
    throw error;
  }
}

async function inGit(root: string) {
  for (let dir = root; ; dir = dirname(dir)) {
    if (await exists(join(dir, ".git"))) return true;
    if (dir === dirname(dir)) return false;
  }
}

function uniqueName(original: string, used: Set<string>) {
  const clean = basename(original.replaceAll("\\", "/")).normalize("NFC")
    .replace(/[\x00-\x1f\x7f]/g, "_").replace(/^\.+$/, "") || "file";
  const { ext, name } = parse(clean);
  let result = clean;
  for (let n = 2; used.has(result.toLowerCase()); n++) result = name + "-" + n + ext;
  used.add(result.toLowerCase());
  return result;
}

function displayPath(path: string) {
  return path.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, c => JSON.stringify(c).slice(1, -1).replace(/[^ -~]/g, "?"));
}

export async function buildSnapshot(input: Source, signal: AbortSignal): Promise<Snapshot> {
  for await (const {base,repo} of temporaryFolder()) {
    await init(repo, signal);
    const result: Snapshot = {
      archive: Buffer.alloc(0), roots: [], entries: [], omitted: [],
      history: redact(input.history), messages: input.messages, attachments: 0,
    };
    const rootNames = new Set<string>();
    const visited = new Set<string>();
    const storage = input.storageRoot && input.roots.includes(input.storageRoot) ? await realpath(input.storageRoot) : null;
    let unpacked = 0;
    let scanned = 0;
    const omit = (path: string, why: string) => { result.omitted.push(displayPath(path) + "  ·  " + why); };
    async function save(path: string, data: Buffer, mode = 0o644) {
      signal.throwIfAborted();
      unpacked += data.length;
      if (unpacked > maxUnpacked) throw new Error(resourceError);
      const target = join(repo, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, data, { mode, flag: "wx" });
      result.entries.push(displayPath(path));
    }

    async function scan(root: string, prefix: string, isStorage: boolean) {
      if (visited.has(root)) return;
      visited.add(root);
      // Для обычных папок Git применяет .gitignore через пустой индекс временного репозитория.
      const tracked = await inGit(root);
      const list = await git(root, [
        ...tracked ? [] : ["--git-dir=" + join(repo, ".git"), "--work-tree=" + root],
        "ls-files", "-z", "--others", "--exclude-standard",
        ...tracked ? ["--cached", "--deduplicate"] : [], "--", ".",
      ], signal, true);
      const names = [...new Set(list.split("\0").filter(Boolean).map(p => p.replace(/\/$/, "")))];
      scanned += names.length;
      if (scanned > maxEntries) throw new Error(resourceError);
      const nested: [string, string][] = [];
      const large: string[] = [];
      async function copy(name: string, deferred = false) {
        signal.throwIfAborted();
        if (isAbsolute(name) || name.includes("\ufffd") || name.split("/").some(part => ["", ".", ".."].includes(part)))
          throw new Error("Git вернул недопустимый путь. Проверьте кодировку имён файлов.");
        if (isStorage && /^Attachments(?:\/|$)/i.test(name)) return;
        const path = prefix + "/" + name;
        const reason = skipReason(name);
        if (reason) return omit(path, reason);
        const src = join(root, name);
        const info = await exists(src);
        if (!info) return; // Удалённые на диске файлы индекса не восстанавливаем.
        if (info.isSymbolicLink() || (await realpath(src)) !== src) return omit(path, "ссылка");
        if (info.isDirectory()) {
          if (await exists(join(src, ".git"))) nested.push([src, path]);
          else omit(path, "нет локальной копии подмодуля");
          return;
        }
        if (!info.isFile()) return omit(path, "специальный файл");
        if (info.size > 256 * 1024 ** 2) throw new Error("Один файл больше 256 МиБ — " + displayPath(path));
        // Не загружаем в память сервера сразу несколько больших файлов.
        if (!deferred && info.size > 4 * 1024 ** 2) {
          large.push(name);
          return;
        }
        const file = await open(src, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
          const current = await file.stat();
          if (!current.isFile() || current.dev !== info.dev || current.ino !== info.ino || current.size !== info.size)
            throw new Error("Файлы изменились во время сборки. Подготовьте снимок ещё раз.");
          const data = await file.readFile({signal});
          if (hasSecret(data)) return omit(path, "возможный секрет");
          await save(path, data, info.mode & 0o111 ? 0o755 : 0o644);
        } finally { await file.close(); }
      }

      // Дождаться всех записей даже при ошибке, прежде чем удалять временную папку.
      for (let start = 0; start < names.length; start += 8) {
        const batch = await Promise.allSettled(names.slice(start, start + 8).map(name => copy(name)));
        for (const item of batch) if (item.status === "rejected") throw item.reason;
      }
      for (const name of large) await copy(name, true);
      for (const [subdir, path] of nested) await scan(subdir, path, false);
    }

    for (const raw of input.roots) {
      if (!isAbsolute(raw)) throw new Error("В bb указан относительный путь рабочей папки.");
      const root = await realpath(raw);
      if (visited.has(root)) continue;
      if (root === homedir() || root === parse(root).root || resolve(base).startsWith(root + sep)
        || root.split(sep).some(part => [".git", ".ssh", ".aws", ".gnupg"].includes(part)))
        throw new Error("Выберите рабочую папку проекта вместо системного или домашнего каталога.");
      const name = uniqueName(basename(root), rootNames);
      const before = result.entries.length;
      await scan(root, "repos/" + name, storage === root);
      result.roots.push({name, files: result.entries.length - before});
    }

    const used = new Set<string>();
    for (const { name, data } of input.attachments) {
      const file = uniqueName(name, used);
      const path = "session/files/" + file;
      const reason = skipReason(basename(name)) || skipReason(file);
      if (reason || hasSecret(data)) { omit(path, reason ?? "возможный секрет"); continue; }
      await save(path, data);
      result.attachments++;
    }
    await save("session/conversation.md", Buffer.from(result.history));
    result.entries.sort();
    result.omitted.sort();
    await git(repo, ["add", "-f", "-A", "--", "."], signal);
    await git(repo, ["-c", "user.name=Workspace", "-c", "user.email=snapshot@localhost",
      "commit", "-q", "-m", "Снимок рабочих файлов и переписки"], signal);
    const path = join(base, "snapshot.bundle");
    await git(repo, ["bundle", "create", path, "--all"], signal);
    if ((await stat(path)).size >= maxBundle) throw new Error(sizeError);
    result.archive = await readFile(path, { signal });
    return result;
  }
  throw new Error("Не удалось создать временную папку.");
}

// Передаём ровно те байты, которые были подготовлены для просмотра, даже если проект уже изменился.
export async function* snapshotFolder(archive: Buffer, signal: AbortSignal) {
  for await (const {base,repo} of temporaryFolder()) {
    await init(repo, signal);
    const path = join(base, "snapshot.bundle");
    await writeFile(path, archive, {mode: 0o600, signal});
    await git(repo, ["fetch", "-q", "--no-tags", path, "refs/heads/main"], signal);
    await git(repo, ["reset", "--hard", "-q", "FETCH_HEAD"], signal);
    yield repo;
  }
}
