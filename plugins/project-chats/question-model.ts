import type { PluginBrowserBbSdk } from "@get-bb/plugin-sdk/app";
import * as z from "zod/mini";

type Interactions = PluginBrowserBbSdk["threads"]["interactions"];
type Interaction = Awaited<ReturnType<Interactions["get"]>>;
type Native = Extract<Interaction["payload"], { kind: "user_question" }>;
export type Question = Omit<Native["questions"][number], "options"> & {
  options?: { label: string; value: string; description?: string; preview?: string }[];
};
export type Answer = { selected: string[]; freeText?: string };
export type Request = {
  threadId: string;
  interactionId: string;
  createdAt: number;
  kind: "user_question" | "ask-user-question/ask-user-question" | "provider-codex/async-question";
  questions: Question[];
};

const text = z.string().check(z.minLength(1));
const askUser = z.object({
  questions: z.array(z.object({
    id: text, prompt: text, shortLabel: z.optional(text),
    allowFreeText: z.boolean(), multiSelect: z.boolean(),
    options: z.array(z.object({
      value: text, label: text, description: z.optional(text), preview: z.optional(text),
    })),
  })).check(z.minLength(1)),
});
const asyncCodex = z.object({
  questions: z.array(z.object({
    title: text, options: z.nullish(z.array(text)),
  })).check(z.minLength(1)),
});

// Разрешения и произвольные формы других плагинов обрабатывает только сам bb.
export function readRequest(interaction: Interaction): Request | null {
  const { payload, origin, id, threadId, createdAt, status } = interaction;
  if (status !== "pending") return null;
  const target = { threadId, interactionId: id, createdAt };
  if (payload.kind === "user_question" && payload.questions.length)
    return { ...target, kind: "user_question", questions: payload.questions };
  if (payload.kind !== "plugin" || origin?.kind !== "plugin") return null;

  if (origin.pluginId === "ask-user-question" && origin.rendererId === "ask-user-question") {
    const data = askUser.safeParse(payload.data);
    if (!data.success) return null;
    const questions = data.data.questions.map(q => ({ ...q, required: true }));
    return { ...target, kind: "ask-user-question/ask-user-question", questions };
  }
  if (origin.pluginId === "provider-codex" && origin.rendererId === "async-question") {
    const data = asyncCodex.safeParse(payload.data);
    if (!data.success) return null;
    // Асинхронный вопрос Codex передаёт только подписи. Нумерация обоих полей начинается с 1.
    const questions = data.data.questions.map((q, i) => ({
      id: "question-" + (i + 1), prompt: q.title,
      required: true, allowFreeText: true, multiSelect: false,
      options: (q.options ?? []).map((label, j) => ({ label, value: "option-" + (j + 1) })),
    }));
    return { ...target, kind: "provider-codex/async-question", questions };
  }
  return null;
}

export function buildAnswers(questions: Question[], draft: Map<string, Answer>) {
  const entries: [string, Answer][] = [];
  for (const q of questions) {
    const answer = draft.get(q.id);
    const selected = answer?.selected ?? [];
    // Выбор готового варианта не стирает черновик, но в ответ он не попадает.
    const freeText = q.allowFreeText && (q.multiSelect || !selected.length) ? answer?.freeText?.trim() : "";
    if (!selected.length && !freeText) {
      if (q.required) return null;
      continue;
    }
    entries.push([q.id, freeText ? { selected, freeText } : { selected }]);
  }
  return Object.fromEntries(entries);
}

export function submitAnswers(api: Interactions, request: Request, answers: Record<string, Answer>) {
  const { threadId, interactionId } = request;
  return request.kind === "user_question"
    ? api.resolve({ threadId, interactionId, resolution: { kind: "user_answer", answers } })
    : api.respond({ threadId, interactionId, value: { answers } });
}

const STORAGE = "project-chats:later:v1";
export const requestKey = (r: Request) => JSON.stringify([r.threadId, r.interactionId]);

function loadDismissed() {
  try {
    const keys: unknown = JSON.parse(localStorage.getItem(STORAGE) ?? "[]");
    if (Array.isArray(keys) && keys.every(k => typeof k === "string"))
      return new Set<string>(keys);
  } catch {
    // При запрете хранилища отложенные вопросы запоминаются до перезагрузки.
  }
  return new Set<string>();
}

// На окно bb приходится одна очередь. Панель чатов может сворачиваться и размонтироваться.
export class QuestionInbox {
  private dismissed = loadDismissed();
  private listeners = new Set<() => void>();
  private snapshot = {
    items: [] as Request[], active: undefined as Request | undefined, ids: new Set<string>(),
    inChat: null as Request | null,
  };

  read = () => this.snapshot;
  threads = () => this.snapshot.ids as ReadonlySet<string>;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(
    items: Request[],
    focus: Request | null | undefined = this.snapshot.active,
    inChat = this.snapshot.inChat,
  ) {
    const targetKey = inChat && requestKey(inChat);
    if (targetKey && !items.some(r => requestKey(r) === targetKey)) inChat = null;
    const active = inChat ? undefined : (focus && items.find(r => requestKey(r) === requestKey(focus))) ??
      items.find(r => !this.dismissed.has(requestKey(r)));
    this.snapshot = { items, active, inChat, ids: new Set(items.map(r => r.threadId)) };
    this.listeners.forEach(notify => notify());
  }

  replace(threadId: string, items: Request[]) {
    const rest = this.snapshot.items.filter(r => r.threadId !== threadId);
    const next = rest.concat(items).sort((a, b) =>
      a.createdAt - b.createdAt || a.interactionId.localeCompare(b.interactionId));
    // Пока пользователь отвечает в чате, старые окна не должны заслонять форму.
    // Новые запросы по-прежнему показываем сразу.
    if (this.snapshot.inChat) {
      const known = new Set(this.snapshot.items.map(requestKey));
      const fresh = items.find(r => !known.has(requestKey(r)) && !this.dismissed.has(requestKey(r)));
      if (fresh) return this.publish(next, fresh, null);
    }
    this.publish(next);
  }

  open(request: Request) {
    this.publish(this.snapshot.items, request, null);
  }

  leaveChat() {
    this.publish(this.snapshot.items, null, null);
  }

  answered(request: Request) {
    this.publish(this.snapshot.items.filter(r => requestKey(r) !== requestKey(request)));
  }

  later(request: Request, destination: "sidebar" | "chat" = "sidebar") {
    this.dismissed.add(requestKey(request));
    this.dismissed = new Set([...this.dismissed].slice(-200));
    try {
      // Сохраняем только идентификаторы. Тексты вопросов и ответов остаются в памяти.
      localStorage.setItem(STORAGE, JSON.stringify([...this.dismissed]));
    } catch {
      // В этом окне отметка всё равно действует.
    }
    this.publish(this.snapshot.items, null, destination === "chat" ? { ...request } : null);
  }
}

// Подписка нужна и при неизменном hasPendingInteraction, например для второго вопроса в том же чате.
export function watchQuestions(sdk: PluginBrowserBbSdk, threadId: string, inbox: QuestionInbox) {
  let current: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let delay = 2000;
  let disposed = false;

  async function refresh() {
    if (disposed) return;
    current?.abort();
    clearTimeout(timer);
    current = new AbortController();
    const { signal } = current;
    try {
      const rows = await sdk.threads.interactions.list({ threadId, signal });
      if (signal.aborted) return;
      const items = rows.filter(r => r.threadId === threadId).map(readRequest).filter(r => r !== null);
      inbox.replace(threadId, items);
      delay = 2000;
    } catch {
      if (signal.aborted) return;
      // Пока нет связи, сохраняем уже полученные вопросы и черновики.
      timer = setTimeout(refresh, delay);
      delay = Math.min(30000, delay * 2);
    }
  }

  const changed = sdk.subscribe({
    event: "thread:changed", threadId,
    callback: e => { if (e.changes.includes("interactions-changed")) void refresh(); },
  });
  const connected = sdk.subscribe({
    event: "realtime:connection",
    callback: e => { if (e.state === "connected") void refresh(); },
  });
  void refresh();

  return {
    refresh,
    dispose() {
      disposed = true;
      current?.abort();
      clearTimeout(timer);
      changed();
      connected();
      inbox.replace(threadId, []);
    },
  };
}
