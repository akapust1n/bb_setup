import { useEffect, useRef, useState } from "react";
import {
  definePluginApp, experimental_Icon as Icon, experimental_ProviderIcon as ProviderIcon,
  experimental_useProviders as useProviders, Markdown, useBbNavigate, useRpc,
} from "@get-bb/plugin-sdk/app";
import type { Provider, RoomView, rpcContract } from "./server";

const providers = ["codex", "claude-code"] as const;
const names = { codex: "Codex", "claude-code": "Claude" };
const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

function Chat({ room }: { room: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const roster = useProviders();
  const mark = (id: Provider) => <ProviderIcon providerKind="agent"
    provider={roster.providers.find(p => p.id === id) ?? { id }} className="size-4" />;
  const [view, setView] = useState<RoomView>();
  const [choice, choose] = useState<Provider>();
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<"send" | "stop">();
  const [readError, setReadError] = useState("");
  const [writeError, setWriteError] = useState("");
  const retry = useRef<{ requestId: string; text: string; provider: Provider } | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const editor = useRef<HTMLTextAreaElement>(null);
  const last = view?.messages.at(-1);
  const selected = view?.active ?? choice ?? last?.provider ?? "codex";

  useEffect(() => {
    if (pending) return;
    let cancelled = false;
    let timer: number;
    async function read() {
      let delay = 3000;
      try {
        const fresh = await rpc.call("state", { room });
        if (cancelled) return;
        setView(fresh);
        setReadError("");
        delay = fresh.active ? 1000 : 12000;
      } catch (cause) {
        if (!cancelled) setReadError(errorMessage(cause));
      }
      if (!cancelled) timer = window.setTimeout(read, delay);
    }
    void read();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [rpc, room, pending]);

  useEffect(() => {
    const viewport = scroll.current;
    if (!viewport || !content.current) return;
    // Markdown и шрифты могут изменить высоту уже после первого отображения.
    const resize = new ResizeObserver(() => {
      if (follow.current) viewport.scrollTop = viewport.scrollHeight;
    });
    resize.observe(content.current);
    resize.observe(viewport);
    return () => resize.disconnect();
  }, []);

  async function act(action: "send" | "stop") {
    if (pending || !view) return;
    if (action === "send" && (view.active || view.error || !draft.trim() || readError)) return;
    setPending(action);
    setWriteError("");
    try {
      if (action === "stop") {
        setView(await rpc.call("stop", { room }));
      } else {
        // При обрыве связи повтор той же отправки сохраняет исходный идентификатор.
        if (retry.current?.text !== draft || retry.current.provider !== selected) {
          retry.current = { requestId: crypto.randomUUID(), text: draft, provider: selected };
        }
        const next = await rpc.call("send", { room, ...retry.current });
        setView(next);
        if (!next.error) {
          retry.current = null;
          setDraft("");
          follow.current = true;
        }
      }
    } catch (cause) {
      setWriteError(errorMessage(cause));
    } finally {
      setPending(undefined);
      editor.current?.focus();
    }
  }

  const error = writeError || readError || view?.error;
  return (
    <section className="mx-auto flex h-full min-h-0 w-full min-w-0 max-w-3xl flex-col text-foreground">
      <div ref={scroll} role="log" aria-label="Переписка" className="min-h-0 flex-1 overflow-y-auto px-4 py-5"
        onScroll={({ currentTarget: el }) => { follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 70; }}>
        {!view?.messages.length && (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <Icon name="MessagesSquare" className="mb-1 size-7 text-muted-foreground" />
            <h2 className="text-lg font-medium">{view ? "Codex и Claude в одном чате" : "Загрузка переписки…"}</h2>
            {view && <p className="max-w-sm text-sm text-muted-foreground">При смене модели ей передаётся текст пропущенных сообщений. Вложения пока недоступны.</p>}
          </div>
        )}
        <div ref={content} className="pb-2">
        {view?.messages.map(message => (
          <article key={message.id} className="mb-6 break-words last:mb-0">
            {message.role === "user" ? (
              <div className="ml-auto w-fit max-w-[92%] rounded-2xl bg-muted px-4 py-3">
                <h3 className="mb-1 text-xs font-medium text-muted-foreground">Вы</h3>
                <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{message.text}</p>
              </div>
            ) : (
              <>
                <h3 className="mb-1 flex items-center gap-1.5 text-sm font-semibold">{mark(message.provider)}{names[message.provider]}</h3>
                <Markdown content={message.text} className="[&_p]:whitespace-pre-wrap" />
              </>
            )}
          </article>
        ))}
        </div>
      </div>
      <div className="shrink-0 px-4 pb-4">
        {error && <p role="alert" className="mb-2 max-h-28 overflow-auto break-words text-sm text-destructive">{error}</p>}
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <button type="button" disabled={!!pending || !!view?.active}
            className="flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1.5 font-medium text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50"
            onClick={() => navigate.toPluginPanel("chat", { subPath: crypto.randomUUID() })}>
            <Icon name="SquarePen" className="size-3.5" /> Новый чат
          </button>
          <span role="status" className="mr-auto">
            {pending === "stop" ? "Остановка…" : pending === "send" ? "Отправка…" : view?.active ? `${names[view.active]} отвечает…` : ""}
          </span>
          {providers.map(provider => {
            const id = view?.threads[provider];
            return id && <button key={provider} type="button" className="flex cursor-pointer items-center gap-1 rounded py-1 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Открыть сессию ${names[provider]} в bb`} onClick={() => navigate.toThread(id, { split: true })}>
              {names[provider]} <Icon name="ArrowUpRight" className="size-3.5" />
            </button>;
          })}
        </div>
        <form className="rounded-2xl border border-border bg-card p-3 shadow-sm focus-within:border-ring"
          onSubmit={event => { event.preventDefault(); void act("send"); }}>
          <textarea ref={editor} rows={2} aria-label="Сообщение" placeholder={view?.error ? "Для продолжения откройте новый чат" : "Сообщение…"} value={draft}
            className="max-h-48 min-h-14 w-full resize-y bg-transparent px-1 text-[15px] leading-relaxed outline-none"
            readOnly={pending === "send" || !!view?.error} onChange={event => setDraft(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (!event.repeat) void act("send");
              }
            }} />
          <div className="mt-2 flex items-center justify-between gap-2">
            <div role="group" aria-label="Модель" className="flex rounded-xl bg-muted p-1">
              {providers.map(provider => (
                <button key={provider} type="button" disabled={!!pending || !!view?.active || !!view?.error} aria-pressed={selected === provider}
                  onClick={() => choose(provider)}
                  className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm">
                  {mark(provider)}{names[provider]}
                </button>
              ))}
            </div>
            {view?.active ? (
              <button type="button" className="cursor-pointer rounded-xl bg-foreground px-3 py-2 text-sm text-background focus-visible:ring-2 focus-visible:ring-ring" disabled={!!pending}
                onClick={() => void act("stop")}>Стоп</button>
            ) : (
              <button type="submit" aria-label={`Отправить в ${names[selected]}`} title="Отправить (Enter)"
                className="cursor-pointer rounded-xl bg-foreground p-2 text-background focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-40"
                disabled={!view || !!view.error || !draft.trim() || !!pending || !!readError}>
                <Icon name="ArrowUp" className="size-5" />
              </button>
            )}
          </div>
        </form>
      </div>
    </section>
  );
}

export default definePluginApp(app => {
  app.slots.navPanel({
    id: "chat", title: "Дуэт", icon: "MessagesSquare", path: "chat",
    component: ({ subPath }) => <Chat key={subPath} room={subPath || "main"} />,
  });
});
