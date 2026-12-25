import { useCallback, useEffect, useRef, useState } from "react";
import { definePluginApp, experimental_useThread, UrlLink, useRpc, type PluginRpcResult } from "@get-bb/plugin-sdk/app";
import type { Preview, rpcContract } from "./server";
import { Button } from "./components/ui/button";
import { Icon } from "./components/ui/icon";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "./components/ui/dialog";

const uploadIcon = "claude-cloud/upload";

function CloudUpload({ className }: { className?: string }) {
  return (
    <svg data-bb-claude-cloud-upload="" aria-hidden="true" className={className}
      viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round">
      <path d="M6.5 18H6a4.75 4.75 0 0 1-.5-9.47 6.5 6.5 0 0 1 13 0A4.75 4.75 0 0 1 18 18h-.5" />
      <path d="M12 21.5V10m-4 4 4-4 4 4" />
    </svg>
  );
}

type Section = "files" | "excluded" | "history";
const headings = { files: "Файлы", excluded: "Исключено из снимка", history: "Переписка" };

function message(cause: unknown) {
  return cause instanceof Error ? cause.message : String(cause);
}

function Inspection({ token, kind, back }: { token: string; kind: Section; back: () => void }) {
  const rpc = useRpc<typeof rpcContract>();
  const [offsets, setOffsets] = useState([0]);
  const [page, setPage] = useState<{ text: string; next: number | null }>();
  const [error, setError] = useState("");
  const offset = offsets[offsets.length - 1];

  useEffect(() => {
    let current = true;
    setPage(undefined);
    setError("");
    rpc.call("inspect", { token, kind, offset }).then(
      (part) => { if (current) setPage(part); },
      (cause) => { if (current) setError(message(cause)); },
    );
    return () => { current = false; };
  }, [rpc, token, kind, offset]);

  return (
    <>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">{headings[kind]}</h3>
        <span className="text-xs text-muted-foreground">Страница {offsets.length}</span>
      </div>
      {kind === "excluded" && (
        <p className="text-xs text-muted-foreground">Файлы, которые игнорирует Git, в этом списке не отображаются.</p>
      )}
      {error ? <p role="alert" className="break-words text-sm text-destructive">{error}</p> : (
        <pre key={offset} tabIndex={0}
          className="h-[42dvh] select-text overflow-auto whitespace-pre-wrap break-all rounded-md border bg-muted/40 p-3 text-xs leading-relaxed">
          {page ? page.text || "Список пуст" : "Загружаю…"}
        </pre>
      )}
      <DialogFooter className="flex-row items-center justify-end">
        <Button className="mr-auto" variant="outline" size="sm" onClick={back}>К отправке</Button>
        <Button variant="ghost" size="sm" disabled={offsets.length === 1}
          onClick={() => setOffsets(offsets.slice(0, -1))}>Назад</Button>
        <Button variant="ghost" size="sm" disabled={page?.next == null}
          onClick={() => { if (page?.next != null) setOffsets([...offsets, page.next]); }}>Вперёд</Button>
      </DialogFooter>
    </>
  );
}

function Summary({ preview, inspect }: { preview: Preview; inspect: (kind: Section) => void }) {
  const size = (preview.bytes / 1_000_000).toLocaleString("ru-RU", { maximumFractionDigits: 2 });
  return (
    <section className="grid min-w-0 gap-2.5">
      <div className="flex justify-between gap-2 text-sm font-medium">
        <span>Состав снимка</span>
        <span className="text-xs tabular-nums text-muted-foreground">
          {preview.bytes < 10_000 ? "< 0,01" : size} из 100 МБ
        </span>
      </div>
      <ul className="max-h-36 overflow-y-auto rounded-md border py-1 text-sm">
        {preview.roots.map(({ name, files }) => (
          <li key={name} className="flex items-center gap-2 px-3 py-1">
            <Icon name="Folder" className="size-4 shrink-0 text-muted-foreground" />
            <bdi className="min-w-0 flex-1 break-all" title={name}>{name}</bdi>
            <span className="text-xs tabular-nums text-muted-foreground">{files}</span>
          </li>
        ))}
        <li className="flex items-center gap-2 px-3 py-1">
          <Icon name="MessageSquare" className="size-4 shrink-0 text-muted-foreground" />
          <span>Сообщения</span>
          <span className="ml-auto text-xs tabular-nums text-muted-foreground">
            {preview.messages}
          </span>
        </li>
        {preview.attachments > 0 && (
          <li className="flex items-center gap-2 px-3 py-1">
            <Icon name="Paperclip" fallback="FileText" className="size-4 shrink-0 text-muted-foreground" />
            Вложения
            <span className="ml-auto text-xs tabular-nums text-muted-foreground">{preview.attachments}</span>
          </li>
        )}
      </ul>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="outline" onClick={() => inspect("files")}>Файлы · {preview.files}</Button>
        <Button size="sm" variant="outline" onClick={() => inspect("history")}>Переписка</Button>
        <Button size="sm" variant="outline" onClick={() => inspect("excluded")}>Исключено · {preview.excluded}</Button>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Снимок включает локальные правки и новые файлы, кроме игнорируемых Git,
        служебных папок и симлинков. Проверьте файлы и переписку — фильтр может пропустить секреты.
      </p>
    </section>
  );
}

type Confirmation = Extract<PluginRpcResult<typeof rpcContract.send>, { confirm: string }>;

function Consent({ request, cancel, accept }: {
  request: Confirmation;
  cancel: () => void;
  accept: () => void;
}) {
  const trust = request.confirm === "trust";
  return (
    <>
      <section className="grid gap-2 text-sm" aria-live="polite">
        <h3 className="font-medium">
          {trust ? "Доверять временной папке?" : "Загрузить снимок в Claude Cloud?"}
        </h3>
        <code className="select-text break-all rounded-md border bg-muted/40 p-2 text-xs" dir="ltr">
          {request.folder}
        </code>
        <p>
          {trust
            ? "Claude Code сможет выполнять код из этой папки на вашем компьютере без дополнительных вопросов. Доверяйте папке, только если уверены в её содержимом."
            : "Claude Code отправит снимок в Anthropic и запомнит согласие на загрузку для этого временного репозитория. При повторной загрузке из него вопроса не будет."}
        </p>
        <p lang="en" className="text-xs text-muted-foreground">
          {trust ? "Yes, I trust this folder" : "Yes, upload it and don't ask again for this repository"}
        </p>
        <p className="text-xs text-muted-foreground">
          После запуска bb удалит временную папку. Через 3 минуты без ответа запрос отменится.
        </p>
      </section>
      <DialogFooter>
        <Button variant="outline" onClick={cancel}>Отмена</Button>
        <Button onClick={accept}>{trust ? "Доверять папке" : "Загрузить и запомнить выбор"}</Button>
      </DialogFooter>
    </>
  );
}

function Transfer({ threadId, close }: { threadId: string; close: () => void }) {
  const rpc = useRpc<typeof rpcContract>();
  const { thread } = experimental_useThread(threadId);
  const [attempt, setAttempt] = useState(0);
  const [preview, setPreview] = useState<Preview>();
  const [section, inspect] = useState<Section>();
  const [prompt, setPrompt] = useState("");
  const [previous, setPrevious] = useState<string | null>(null);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [request, setRequest] = useState<Confirmation>();
  const active = useRef<{ token: string; step: "ready" | "pending" | Confirmation["confirm"] } | null>(null);

  const discard = useCallback((token: string) => {
    // При разрыве соединения сервер удалит временную копию по таймеру.
    void rpc.call("discard", { token }).catch(() => {});
  }, [rpc]);

  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    async function prepare() {
      if (!current) return;
      try {
        const data = await rpc.call("prepare", { threadId });
        if (!current) return discard(data.token);
        active.current = { token: data.token, step: "ready" };
        setPreview(data);
        setPrevious(data.previousUrl);
        timer = setTimeout(() => {
          if (active.current?.step === "ready" && active.current.token === data.token) {
            active.current = null;
            setError("Срок действия снимка истёк. Подготовьте новый перед отправкой.");
          }
        }, Math.max(0, data.expiresAt - Date.now()));
      } catch (cause) {
        if (!current) return;
        setError(message(cause));
        void rpc.call("previous", { threadId }).then(({ url }) => {
          if (current) setPrevious(url);
        }).catch(() => {});
      }
    }
    // React в строгом режиме может сразу перемонтировать диалог.
    queueMicrotask(prepare);
    return () => {
      current = false;
      clearTimeout(timer);
      if (active.current) discard(active.current.token);
      active.current = null;
    };
  }, [rpc, threadId, attempt, discard]);

  useEffect(() => {
    if (!request) return;
    const timer = setTimeout(() => {
      if (active.current?.step !== request.confirm) return;
      discard(active.current.token);
      active.current = null;
      setRequest(undefined);
      setError("Время ожидания ответа истекло. Запрос отменён.");
    }, 180_000);
    return () => clearTimeout(timer);
  }, [request, discard]);

  async function send(step: "ready" | Confirmation["confirm"]) {
    const session = active.current;
    // Один щелчок разрешает только тот шаг, вопрос о котором сейчас открыт.
    if (!session || session.step !== step) return;
    session.step = "pending";
    const { token } = session;
    setRequest(undefined);
    setSending(true);
    try {
      const reply = step === "ready"
        ? await rpc.call("send", { token, prompt: prompt.trim() })
        : await rpc.call("confirm", { token, confirm: step });
      if (active.current !== session) return;
      if ("url" in reply) {
        active.current = null;
        setResult(reply.url);
      } else {
        session.step = reply.confirm;
        setRequest(reply);
      }
    } catch (cause) {
      if (active.current !== session) return;
      active.current = null;
      discard(token);
      setError(message(cause));
    } finally {
      setSending(false);
    }
  }

  function refresh() {
    setError("");
    setPreview(undefined);
    inspect(undefined);
    setAttempt(attempt + 1);
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !sending) close(); }}>
      <DialogContent hideCloseButton={sending} className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-5">
            <CloudUpload className="size-5 shrink-0" />
            <span className="shrink-0">Claude Cloud</span>
            {thread?.title && <span className="min-w-0 truncate text-sm font-normal text-muted-foreground" title={thread.title}>· {thread.title}</span>}
          </DialogTitle>
          <DialogDescription className="break-words">
            {result ? "Сессия создана на серверах Anthropic. Продолжите работу в Claude."
              : "Снимок папок и переписка уйдут на серверы Anthropic за пределы VPN. В новую сессию не передаются история Git и доступ к VPN и GitLab. Правки останутся в облаке."}
          </DialogDescription>
        </DialogHeader>
        {previous && !result && !sending && !section && !request && (
          <UrlLink href={previous} className="w-fit text-xs underline underline-offset-4">
            Открыть предыдущую сессию
          </UrlLink>
        )}
        {result ? (
          <DialogFooter>
            <Button variant="outline" onClick={close}>Закрыть</Button>
            <Button asChild><UrlLink href={result}>Открыть в Claude</UrlLink></Button>
          </DialogFooter>
        ) : error ? (
          <>
            <p role="alert" className="whitespace-pre-wrap break-words text-sm text-destructive">{error}</p>
            <DialogFooter>
              <Button variant="outline" onClick={close}>Закрыть</Button>
              <Button onClick={refresh}>Подготовить заново</Button>
            </DialogFooter>
          </>
        ) : request ? (
          <Consent key={request.confirm} request={request} cancel={close} accept={() => send(request.confirm)} />
        ) : !preview || sending ? (
          <>
            <p role="status" className="flex items-center gap-2 text-sm">
              <span className="size-4 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin" />
              {sending ? "Отправляю снимок в Claude Cloud…" : "Собираю снимок локально…"}
            </p>
            {!sending && <DialogFooter><Button variant="outline" onClick={close}>Отмена</Button></DialogFooter>}
          </>
        ) : section ? (
          <Inspection token={preview.token} kind={section} back={() => inspect(undefined)} />
        ) : (
          <>
            <Summary preview={preview} inspect={inspect} />
            <label className="grid gap-1.5 text-sm font-medium">
              Задание для Claude
              <textarea className="min-h-16 resize-y rounded-md border border-input bg-transparent px-3 py-2 text-sm font-normal placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                rows={2} maxLength={4000} value={prompt} onChange={(event) => setPrompt(event.target.value)}
                placeholder="Необязательно. По умолчанию Claude продолжит задачу из переписки." />
            </label>
            <DialogFooter>
              <Button variant="outline" onClick={close}>Отмена</Button>
              <Button onClick={() => send("ready")}>Отправить в Claude Cloud</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default definePluginApp((app) => {
  app.experimental_icons.register({ name: uploadIcon, component: CloudUpload });
  app.contentScripts.register({
    id: "compact-cloud-button",
    mount() {
      // В bb 0.52 у кнопки и пункта меню общая подпись. Визуально скрываем её
      // только в шапке, сохраняя текст для экранных дикторов и компактного меню.
      const style = document.createElement("style");
      style.textContent = `
        [data-thread-header-responsive-action] button:has(svg[data-bb-claude-cloud-upload]) {
          width: 28px;
          padding-inline: 0;
          gap: 0;
          font-size: 0;
        }
        [data-thread-header-responsive-action] button svg[data-bb-claude-cloud-upload] {
          width: 16px;
          height: 16px;
        }
      `;
      document.head.append(style);
      return () => style.remove();
    },
  });
  let open: ((threadId: string) => void) | undefined;
  app.slots.experimental_appOverlay({
    id: "transfer",
    component: function CloudOverlay() {
      const [threadId, setThreadId] = useState<string | null>(null);
      useEffect(() => {
        open = setThreadId;
        return () => { open = undefined; };
      }, []);
      return threadId ? (
        <Transfer key={threadId} threadId={threadId} close={() => setThreadId(null)} />
      ) : null;
    },
  });
  app.slots.experimental_threadAction({
    id: "send-to-cloud",
    title: "Claude Cloud",
    placement: "header",
    group: "cloud",
    icon: uploadIcon,
    item: ({ thread }) => ({
      label: "Claude Cloud",
      detail: "Отправить тред и файлы в Claude Cloud",
      icon: uploadIcon,
      run: () => open?.(thread.id),
    }),
  });
});
