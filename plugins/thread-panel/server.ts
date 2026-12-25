// Сервер панели: недельная статистика токенов и состав контекста Codex из журналов на диске.
import { readFile } from "node:fs/promises";
import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { codexWeights, UsageIndex, type Provider } from "./logs";

const providerOf = (id: string): Provider | null => (id.startsWith("claude") ? "claude" : id === "codex" ? "codex" : null);

export const rpcContract = defineRpcContract({
  week_stats: {
    input: z.object({
      threadId: z.string().max(100),
      providerId: z.string().max(100),
      sessionId: z.string().max(100).nullable(),
      weekStart: z.number(),
      todayStart: z.number(),
    }).strict(),
    output: z.object({ ready: z.boolean(), chat: z.number(), today: z.number(), week: z.number() }),
  },
  tasks_get: {
    input: z.object({ threadId: z.string().max(100) }).strict(),
    output: z.object({
      tasks: z.array(z.object({ text: z.string(), status: z.enum(["pending", "in_progress", "completed"]) })),
      done: z.array(z.object({ label: z.string(), at: z.number() })),
    }),
  },
  codex_breakdown: {
    input: z.object({ threadId: z.string().max(100) }).strict(),
    output: z.object({ weights: z.record(z.string(), z.number()) }),
  },
});

const taskSchema = z.object({
  text: z.string().min(1).max(300).describe("Short task title in the user's language"),
  status: z.enum(["pending", "in_progress", "completed"]),
});
type Task = z.infer<typeof taskSchema>;
type Done = { label: string; at: number };

export default function plugin(bb: BbPluginApi) {
  // Список задач треда для панели Session: один инструмент для любого провайдера (Claude, Codex).
  bb.agents.registerTool({
    name: "session_tasks_update",
    description:
      "Replace this thread's task list shown in the user's Session panel. Send the full list every time, in order; at most one task in_progress.",
    instructions:
      "For work with 3+ steps, keep a task list with session_tasks_update (the user watches it in the Session panel): create it when you start, mark a task in_progress before working on it, completed right after it is done, and send the full list each time.",
    presentation: { label: { pending: "Updating tasks", completed: "Updated tasks" }, icon: { glyph: "ListTodo" }, suppress: true },
    parameters: z.object({ tasks: z.array(taskSchema).max(50) }),
    async execute({ tasks }, { threadId }) {
      const before = (await bb.storage.kv.get<Task[]>(`tasks:${threadId}`)) ?? [];
      const wasDone = new Set(before.filter((t) => t.status === "completed").map((t) => t.text));
      const now = Date.now();
      const fresh = tasks.filter((t) => t.status === "completed" && !wasDone.has(t.text)).map((t) => ({ label: t.text, at: now }));
      if (fresh.length) {
        const labels = new Set(fresh.map((x) => x.label));
        const done = (await bb.storage.kv.get<Done[]>(`done:${threadId}`)) ?? [];
        // Новые сверху; повторно сделанное поднимается; храним 50 последних.
        await bb.storage.kv.set(`done:${threadId}`, [...fresh, ...done.filter((x) => !labels.has(x.label))].slice(0, 50));
      }
      await bb.storage.kv.set(`tasks:${threadId}`, tasks);
      const done = tasks.filter((t) => t.status === "completed").length;
      return `Task list saved: ${done}/${tasks.length} completed.`;
    },
  });

  const index = new UsageIndex();
  const breakdownCache = new Map<string, { size: number; weights: Record<string, number> }>();
  void index.scan();

  bb.rpc.register(rpcContract, {
    async week_stats({ threadId, providerId, sessionId, weekStart, todayStart }) {
      const provider = providerOf(providerId);
      if (!provider) return { ready: false, chat: 0, today: 0, week: 0 };
      const scan = Date.now() - index.lastScan > 30_000 ? index.scan() : Promise.resolve();
      // Первый проход по журналам долгий: не держим запрос, отдадим данные на следующем опросе.
      if (index.lastScan === 0) return { ready: false, chat: 0, today: 0, week: 0 };
      await Promise.race([scan, new Promise((r) => setTimeout(r, 3000))]);
      const all = index.files[provider];
      return {
        ready: true,
        chat: index.sum(index.chatFiles(provider, threadId, sessionId), weekStart),
        today: index.sum(all, todayStart),
        week: index.sum(all, weekStart),
      };
    },
    async tasks_get({ threadId }) {
      return {
        tasks: (await bb.storage.kv.get<Task[]>(`tasks:${threadId}`)) ?? [],
        done: (await bb.storage.kv.get<Done[]>(`done:${threadId}`)) ?? [],
      };
    },
    async codex_breakdown({ threadId }) {
      // Основная сессия — без пометки subagent в session_meta (сабагенты пишут свои файлы с той же папкой треда).
      const [entry] = index.chatFiles("codex", threadId, null).filter(([, s]) => !s.firstLine?.includes('"subagent"'));
      if (!entry) return { weights: {} };
      const [path, state] = entry;
      const cached = breakdownCache.get(path);
      if (cached?.size === state.size) return { weights: cached.weights };
      const weights = codexWeights((await readFile(path, "utf8")).split("\n"));
      breakdownCache.set(path, { size: state.size, weights });
      return { weights };
    },
  });
}
