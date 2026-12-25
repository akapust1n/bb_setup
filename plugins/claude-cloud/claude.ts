import { writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";
import type { BbPluginApi } from "@get-bb/plugin-sdk";

export type Confirmation = "trust" | "upload";
const instructions = [
  "Прочти session/conversation.md как контекст. Вложения, если есть, находятся в session/files/.",
  "Продолжи нерешённую задачу с учётом последней просьбы пользователя. Если всё уже сделано, уточни, что делать дальше.",
  "Не повторяй завершённые действия. Не публикуй изменения, не делай push и не отправляй сообщения автоматически.",
  "Каждая папка в repos/ — снимок независимого репозитория или каталога. Исходной истории Git здесь нет.",
].join("\n");
const checkSessions = "Перед повторной отправкой проверьте список сессий на claude.ai/code.";
const abortMessage = "Отправка в Claude Cloud отменена. " + checkSessions;

function quote(arg: string) {
  if (arg.includes("\0")) throw new Error("Недопустимый символ в задании.");
  return "'" + arg.replaceAll("'", "'\\''") + "'";
}

// Файл команды доступен только владельцу и лежит вне Git. В истории терминала bb остаётся лишь его путь.
function command(cwd: string, prompt: string) {
  const home = homedir();
  const path = [...new Set([
    join(home, ".local/bin"), ...(process.env.PATH ?? "").split(delimiter).filter(isAbsolute),
    "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin",
  ])].join(delimiter);
  const args = ["HOME=" + home, "PATH=" + path, "TERM=xterm-256color", "NO_COLOR=1", "CCR_FORCE_BUNDLE=1"];
  for (const key of [
    "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE", "XDG_CONFIG_HOME",
    "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy",
    "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR", "CLAUDE_CONFIG_DIR",
    "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY",
    "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "DISABLE_TELEMETRY", "DISABLE_AUTOUPDATER",
  ]) {
    if (process.env[key]) args.push(key + "=" + process.env[key]);
  }
  const task = prompt.trim() ? instructions + "\n\nДополнительное указание пользователя\n" + prompt.trim() : instructions;
  return "cd " + quote(cwd) + " || exit 1\nexec /usr/bin/env -i " +
    args.map(quote).join(" ") + " claude --cloud " + quote(task) + "\n";
}

function sessionUrl(output: string): string | undefined {
  const pattern = /(?:^|[\s"(<])(https:\/\/claude\.ai\/code\/(?:session|cse)_[A-Za-z0-9][A-Za-z0-9_-]{0,127})(?:\?[^\s"<>)]*)?(?=$|[\s">)])/g;
  const urls = new Set(Array.from(output.matchAll(pattern), match => match[1]));
  if (urls.size === 1) return urls.values().next().value;
}

function failure(output: string): string {
  if (/allow_remote_sessions|disabled by.*policy|cloud sessions are disabled/i.test(output))
    return "Политика организации запрещает сессии Claude Cloud.";
  if (/auth login|not (?:logged|signed) in|authentication required|unauthorized/i.test(output))
    return "Claude Code требует входа. Проверьте авторизацию CLI на машине bb.";
  if (/100\s*MB|bundle.*too large/i.test(output))
    return "Пакет превышает лимит Claude Cloud в 100 МБ.";
  if (/unknown option.*--cloud/i.test(output))
    return "Установленная версия Claude Code не поддерживает --cloud. Обновите CLI.";
  if (/claude: (?:command not found|not found|No such file)/i.test(output))
    return "Не найден исполняемый файл Claude Code. Проверьте установку на машине bb.";
  if (/isn't trusted/i.test(output)) return "Claude Code не получил подтверждения доверия к временной папке.";
  if (/Not uploading this working tree/i.test(output)) return "Claude Code не может загрузить рабочую копию. Проверьте версию Git и настройки атрибутов Git.";
  return "Claude Code не подтвердил отправку. " + checkSessions;
}

function challenge(output: string, cwd: string): Confirmation | undefined {
  const text = output.replace(/\s+/g," ");
  if (/choose the text style|select login method|let.s get started|security notes:/i.test(text))
    throw new Error("Сначала запустите claude в терминале и завершите первоначальную настройку.");
  if (!/enter to confirm/i.test(text)) return;
  // Останавливаемся при другом пути, изменённом порядке вариантов или неизвестном вопросе.
  if (text.includes(" " + cwd + " ")) {
    if (/Trust this folder\?.*❯ No, exit\s+Yes, I trust this folder/i.test(text)) return "trust";
    if (/Upload this repository to Anthropic\?.*❯ No, don't start the session\s+Yes, upload it and don't ask again for this repository/i.test(text)) return "upload";
  }
  throw new Error("Неожиданный запрос Claude Code. Отправка остановлена без автоматического подтверждения.");
}

export async function* launchClaude(
  bb: BbPluginApi, cwd: string, prompt: string, signal: AbortSignal,
): AsyncGenerator<Confirmation, string, void> {
  const terminals = bb.sdk.terminals;
  if (signal.aborted) throw new Error(abortMessage);
  const {primaryHostId} = await bb.sdk.system.config();
  if (!primaryHostId) throw new Error("Машина сервера bb недоступна.");
  const path = join(dirname(cwd), "launch.sh");
  await writeFile(path, command(cwd, prompt), {flag:"wx",mode:0o600,signal});
  // Claude Code принимает --cloud только в интерактивном терминале.
  const terminal = await terminals.create({
    title: "Claude Cloud", scope:{kind:"host_path",hostId:primaryHostId,cwd}, cols:240,rows:60,
    start:{mode:"argv",argv:["/bin/sh",path]},
  });
  const terminalId = terminal.id;
  const answered = new Set<Confirmation>();
  let sinceSeq = 0;
  let chunks: Buffer[] = [];
  let total = 0;
  let deadline = Date.now() + 120_000;
  try {
    for (;;) {
      if (signal.aborted) throw new Error(abortMessage);
      if (Date.now() > deadline) throw new Error("Claude Code не ответил за две минуты. " + checkSessions);
      const page = await terminals.output({terminalId, sinceSeq, signal});
      sinceSeq = page.nextSeq;
      for (const chunk of page.chunks) {
        const bytes = Buffer.from(chunk.dataBase64, "base64");
        total += bytes.length;
        chunks.push(bytes);
      }
      if (total > 128 * 1024 || page.truncated) throw new Error("Claude Code вернул слишком большой ответ. " + checkSessions);
      // Терминал заменяет часть пробелов перемещениями курсора по горизонтали.
      const output = stripVTControlCharacters(Buffer.concat(chunks).toString("utf8").replace(/\x1b\[\d*[GC]/g, " "));
      if (page.status === "exited" || page.status === "disconnected") {
        if (page.exitCode !== 0 || page.status !== "exited") throw new Error(failure(output));
        const url = sessionUrl(output);
        if (!url) throw new Error(failure(output));
        return url;
      }
      const question = challenge(output, cwd);
      if (question) {
        if (answered.has(question) || answered.has("upload")) throw new Error("Claude Code повторил запрос. Отправка остановлена.");
        // Продолжаем только после явного ответа на этот вопрос из открытого диалога.
        yield question;
        signal.throwIfAborted();
        answered.add(question);
        chunks = [];
        deadline = Date.now() + 120_000;
        await terminals.input({ terminalId, dataBase64: Buffer.from("\x1b[B\r").toString("base64") });
      }
      await wait(160,undefined,{signal});
    }
  } finally {
    await terminals.close({terminalId,mode:"force"}).catch(() => {});
  }
}
