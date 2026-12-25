// Разбор журналов сессий Claude Code (~/.claude/projects) и Codex (~/.codex/sessions):
// токены по часам для недельной статистики и оценка состава контекста Codex.
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export type Provider = "claude" | "codex";
const HOUR = 3_600_000;

export interface FileState {
  size: number;
  offset: number;
  partial: string;
  firstLine: string | null;
  /** Начало часа (мс) → токены за этот час. */
  buckets: Map<number, number>;
  seen: Set<string>;
  lastTotal: number | null;
}

const newState = (): FileState => ({
  size: 0, offset: 0, partial: "", firstLine: null, buckets: new Map(), seen: new Set(), lastTotal: null,
});

function add(state: FileState, timestamp: unknown, tokens: number) {
  const ms = typeof timestamp === "string" ? Date.parse(timestamp) : NaN;
  if (!Number.isFinite(ms) || !(tokens > 0)) return;
  const hour = ms - (ms % HOUR);
  state.buckets.set(hour, (state.buckets.get(hour) ?? 0) + tokens);
}

/** Строка журнала Claude Code: usage ответа модели, один раз на запрос. */
export function parseClaudeLine(line: string, state: FileState) {
  if (!line.includes('"usage"') || !line.includes('"assistant"')) return;
  const d = JSON.parse(line);
  const u = d?.message?.usage;
  if (d?.type !== "assistant" || !u) return;
  const key = `${d.message.id}:${d.requestId}`;
  if (state.seen.has(key)) return;
  state.seen.add(key);
  add(state, d.timestamp, (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.output_tokens ?? 0));
}

/** Строка журнала Codex: token_count повторяется, считаем только смену накопленного итога. */
export function parseCodexLine(line: string, state: FileState) {
  if (!line.includes('"token_count"')) return;
  const d = JSON.parse(line);
  const info = d?.payload?.type === "token_count" ? d.payload.info : null;
  const total = info?.total_token_usage?.total_tokens;
  if (typeof total !== "number" || total === state.lastTotal) return;
  state.lastTotal = total;
  add(state, d.timestamp, info.last_token_usage?.total_tokens ?? 0);
}

async function readNew(path: string, size: number, state: FileState, parse: (l: string, s: FileState) => void) {
  if (size < state.offset) Object.assign(state, newState()); // файл перезаписан — читаем заново
  if (size === state.offset) return;
  const stream = createReadStream(path, { start: state.offset, end: size - 1, encoding: "utf8" });
  for await (const chunk of stream) {
    const lines = (state.partial + chunk).split("\n");
    state.partial = lines.pop() ?? "";
    for (const line of lines) {
      if (state.firstLine === null) state.firstLine = line.slice(0, 200_000);
      try {
        parse(line, state);
      } catch {
        // битая строка журнала не должна ронять подсчёт
      }
    }
  }
  state.offset = size;
  state.size = size;
}

async function walk(dir: string, since: number, out: { path: string; size: number }[]) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const path = join(dir, e.name);
    if (e.isDirectory()) await walk(path, since, out);
    else if (e.name.endsWith(".jsonl")) {
      const s = await stat(path).catch(() => null);
      if (s && s.mtimeMs >= since) out.push({ path, size: s.size });
    }
  }
}

export const ROOTS: Record<Provider, string> = {
  claude: join(homedir(), ".claude", "projects"),
  codex: join(homedir(), ".codex", "sessions"),
};

/** Кеш состояний файлов по провайдерам; scan дочитывает только новые байты. */
export class UsageIndex {
  files: Record<Provider, Map<string, FileState>> = { claude: new Map(), codex: new Map() };
  private running: Promise<void> | null = null;
  lastScan = 0;

  scan(): Promise<void> {
    this.running ??= this.doScan().finally(() => {
      this.running = null;
      this.lastScan = Date.now();
    });
    return this.running;
  }

  private async doScan() {
    const since = Date.now() - 8 * 24 * HOUR;
    for (const provider of ["claude", "codex"] as const) {
      const list: { path: string; size: number }[] = [];
      await walk(ROOTS[provider], since, list);
      const map = this.files[provider];
      for (const { path, size } of list) {
        let state = map.get(path);
        if (!state) map.set(path, (state = newState()));
        await readNew(path, size, state, provider === "claude" ? parseClaudeLine : parseCodexLine);
      }
    }
  }

  /** Файлы чата: у Claude — по id сессии (с сабагентами), у Codex — по папке треда bb. */
  chatFiles(provider: Provider, threadId: string, sessionId: string | null): [string, FileState][] {
    return [...this.files[provider]].filter(([path, state]) =>
      provider === "claude"
        ? !!sessionId && (path.endsWith(`/${sessionId}.jsonl`) || path.includes(`/${sessionId}/`))
        : !!state.firstLine?.includes(`thread-storage/${threadId}`),
    );
  }

  sum(entries: Iterable<[string, FileState]>, from: number): number {
    let total = 0;
    for (const [, s] of entries) for (const [hour, t] of s.buckets) if (hour + HOUR > from) total += t;
    return total;
  }
}

/** Оценка состава контекста Codex в символах по журналу после последнего сжатия. */
export function codexWeights(lines: string[]): Record<string, number> {
  const w: Record<string, number> = {};
  const put = (k: string, n: number) => (w[k] = (w[k] ?? 0) + n);
  const item = (p: Record<string, unknown>) => {
    const len = JSON.stringify(p).length;
    switch (p.type) {
      case "message": {
        const text = JSON.stringify(p.content ?? "");
        const instructions = p.role === "developer" || /^\[\{"type":"input_text","text":"\s*</.test(text);
        put(instructions ? "Instructions" : "Messages", len);
        break;
      }
      case "additional_tools":
        put("Tools", len);
        break;
      case "reasoning":
        put("Reasoning", len);
        break;
      case "function_call_output":
      case "custom_tool_call_output":
        // shortcut: Codex обрезает длинный вывод инструментов, режем на 40K символов; уточнить, если оценка расходится
        put("Tool results", Math.min(len, 40_000));
        break;
      case "function_call":
      case "custom_tool_call":
        put("Tool calls", len);
        break;
    }
  };
  for (const line of lines) {
    let d;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    const p = d?.payload ?? {};
    if (d.type === "session_meta") {
      const base = p.base_instructions;
      put("System prompt", String(typeof base === "object" && base ? base.text ?? "" : base ?? "").length);
      put("Tools", JSON.stringify(p.dynamic_tools ?? []).length);
    } else if (d.type === "compacted") {
      for (const k of Object.keys(w)) if (k !== "System prompt" && k !== "Tools") delete w[k];
      if (Array.isArray(p.replacement_history)) p.replacement_history.forEach(item);
      else put("Messages", String(p.message ?? "").length);
    } else if (d.type === "response_item") item(p);
  }
  return w;
}
