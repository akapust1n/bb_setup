import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  experimental_Icon as Icon, experimental_useSidebarThreads as useThreads,
  experimental_useProviders as useProviders, Markdown, useBbContext, useBbNavigate, useSdk, type BbNavigate,
  type PluginSidebarThread as Chat,
} from "@get-bb/plugin-sdk/app";
import {
  buildAnswers, QuestionInbox, requestKey, submitAnswers, watchQuestions,
  type Answer, type Question, type Request,
} from "./question-model";
import { revealQuestion } from "./reveal-question";
import "./questions.css";

const inbox = new QuestionInbox();
const date = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function useQuestions() {
  return useSyncExternalStore(inbox.subscribe, inbox.threads);
}

export function showQuestionInChat(threadId: string, navigate: BbNavigate, split = false) {
  const { active, items } = inbox.read();
  const request = active?.threadId === threadId ? active : items.find(r => r.threadId === threadId);
  if (request) inbox.later(request, "chat");
  navigate.toThread(threadId, { split });
}

function useQuestionTarget(target: Request | null) {
  const { threadId } = useBbContext();
  const reached = useRef<Request | null>(null);
  useEffect(() => {
    if (!target) return;
    if (threadId !== target.threadId) {
      if (reached.current === target) inbox.leaveChat();
      return;
    }
    reached.current = target;
    const position = inbox.read().items
      .filter(r => r.threadId === threadId && r.kind === target.kind)
      .findIndex(r => r.interactionId === target.interactionId);
    return revealQuestion(target, position);
  }, [target, threadId]);
}

export function openQuestion(threadId: string) {
  const request = inbox.read().items.find(r => r.threadId === threadId);
  if (request) {
    inbox.open(request);
    // Фокус переводим только при открытии окна вручную, не при поступлении вопроса.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".pc-question-popup")?.focus());
  }
}

function Field({ question, answer, index, change }: {
  question: Question;
  answer: Answer;
  index?: number;
  change: (answer: Answer) => void;
}) {
  const { prompt, multiSelect, allowFreeText, options = [], required } = question;
  const { selected, freeText } = answer;

  function choose(value: string) {
    if (!multiSelect) return change({ ...answer, selected: selected.includes(value) ? [] : [value] });
    change({
      ...answer,
      selected: selected.includes(value) ? selected.filter(s => s !== value) : [...selected, value],
    });
  }

  return (
    <div className="pq-field" role="group" aria-label={prompt}>
      {(index || multiSelect || !required) && (
        <div className="pq-hint">
          {[index && ("Вопрос " + index), multiSelect && "Можно выбрать несколько",
            !required && "Необязательно"].filter(Boolean).join(" · ")}
        </div>
      )}
      <Markdown className="pq-prompt" content={prompt} />
      {options.map(option => {
        const checked = selected.includes(option.value);
        return (
          <button type="button" className="pq-option" key={option.value}
            aria-pressed={checked} onClick={() => choose(option.value)}>
            <span className="pq-mark" data-multiple={multiSelect || undefined} aria-hidden>
              {checked && <Icon name="Check" />}
            </span>
            <span>
              {option.label}
              {option.description && <span className="pq-detail">{option.description}</span>}
              {checked && option.preview && <code className="pq-preview">{option.preview}</code>}
            </span>
          </button>
        );
      })}
      {allowFreeText && !multiSelect && selected.length > 0 && freeText ? (
        <button type="button" className="pq-restore" onClick={() => change({ selected: [], freeText })}>
          Вернуться к своему ответу
        </button>
      ) : allowFreeText && (
        <textarea
          value={freeText ?? ""}
          rows={options.length && !freeText ? 1 : 3}
          placeholder={options.length ? "Свой вариант…" : "Введите ответ…"}
          aria-label={options.length ? "Свой вариант" : "Ответ"}
          maxLength={4096}
          onChange={event => change({
            selected: multiSelect ? selected : [],
            freeText: event.currentTarget.value,
          })}
        />
      )}
    </div>
  );
}

type ChatProps = { chat: Chat; project: string; provider: string };

function Reply({ request, chat, project, provider, refresh }: ChatProps & {
  request: Request;
  refresh: () => void;
}) {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const [draft, setDraft] = useState(() => new Map<string, Answer>());
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(false);
  const { active, items } = inbox.read();
  // У отложенного вопроса остаётся только состояние формы до ответа или завершения запроса.
  if (request !== active) return null;
  const answers = buildAnswers(request.questions, draft);
  const position = items.indexOf(request);
  const close = () => inbox.later(request);

  async function send() {
    if (sending || !answers) return;
    setSending(true);
    setError(false);
    try {
      await submitAnswers(sdk.threads.interactions, request, answers);
      inbox.answered(request);
    } catch {
      setError(true);
      setSending(false);
    } finally {
      // Вопрос мог уже получить ответ в другом окне.
      refresh();
    }
  }

  function step(direction: number) {
    inbox.open(items[(position + direction + items.length) % items.length]);
  }

  return (
    <form
      className="pc-question-popup" role="dialog" aria-label={"Вопрос из чата «" + chat.displayTitle + "»"}
      aria-modal="false" tabIndex={-1}
      onSubmit={event => { event.preventDefault(); void send(); }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        event.stopPropagation();
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        } else if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
          event.preventDefault();
          void send();
        }
      }}
    >
      <header>
        <div className="pq-top">
          <span className="pq-status"><Icon name="CircleQuestion" aria-hidden /> Ждёт ответа</span>
          {items.length > 1 && (
            <div className="pq-nav">
              <button type="button" aria-label="Предыдущий запрос" onClick={() => step(-1)}>
                <Icon name="ChevronLeft" aria-hidden />
              </button>
              {position + 1} из {items.length}
              <button type="button" aria-label="Следующий запрос" onClick={() => step(1)}>
                <Icon name="ChevronRight" aria-hidden />
              </button>
            </div>
          )}
          <button type="button" className="pq-close" aria-label="Закрыть и ответить позже"
            title="Ответить позже" onClick={close}>
            <Icon name="X" aria-hidden />
          </button>
        </div>
        <div className="pq-info">
          <span title={project}>{project}</span>
          <span>{provider}</span>
          <time dateTime={new Date(request.createdAt).toISOString()}>{date.format(request.createdAt)}</time>
        </div>
        <a className="pq-chat" title={"Открыть чат «" + chat.displayTitle + "»"} href={chat.href}
          onClick={event => {
            if (event.shiftKey || event.altKey) return;
            event.preventDefault();
            showQuestionInChat(chat.id, navigate, event.metaKey || event.ctrlKey);
          }}>
          <span>{chat.displayTitle}</span><Icon name="ArrowUpRight" aria-hidden />
        </a>
      </header>
      <div className="pq-body">
        <fieldset disabled={sending}>
          {request.questions.map((question, i) => (
            <Field key={question.id} question={question}
              index={request.questions.length > 1 ? i + 1 : undefined}
              answer={draft.get(question.id) ?? { selected: [] }}
              change={answer => {
                setDraft(prev => new Map(prev).set(question.id, answer));
                setError(false);
              }}
            />
          ))}
        </fieldset>
      </div>
      {error && <div role="alert">Не удалось отправить ответ. Проверьте связь и повторите попытку.</div>}
      <footer>
        <button type="button" onClick={close}>Позже</button>
        <button type="submit" disabled={!answers || sending} aria-keyshortcuts="Control+Enter Meta+Enter">
          {sending ? "Отправка…" : "Ответить"} <Icon name="ArrowUp" aria-hidden />
        </button>
      </footer>
    </form>
  );
}

function PendingChat(props: ChatProps & { items: Request[] }) {
  const sdk = useSdk();
  const id = props.chat.id;
  const watcher = useRef<ReturnType<typeof watchQuestions> | null>(null);
  useEffect(() => {
    const subscription = watchQuestions(sdk, id, inbox);
    watcher.current = subscription;
    return () => subscription.dispose();
  }, [sdk, id]);

  return props.items.map(request => (
    <Reply key={requestKey(request)} {...props} request={request}
      refresh={() => void watcher.current?.refresh()} />
  ));
}

export function QuestionOverlay() {
  const { threads, projects } = useThreads();
  const { providers } = useProviders();
  const { items, active, inChat } = useSyncExternalStore(inbox.subscribe, inbox.read);
  useQuestionTarget(inChat);
  const pending = threads.filter(t => t.hasPendingInteraction && !t.isHidden && !t.isArchived);
  const current = pending.find(t => t.id === active?.threadId);

  return (
    <>
      <span role="status" className="pq-announce">
        {current && "Ждёт ответа чат «" + current.displayTitle + "»"}
      </span>
      {pending.map(chat => {
        const project = projects.find(p => p.id === chat.projectId);
        return (
          <PendingChat key={chat.id} chat={chat}
            project={project?.isPersonal ? "Личные чаты" : project?.name ?? chat.projectId}
            provider={providers.find(p => p.id === chat.providerId)?.displayName ?? chat.providerId}
            items={items.filter(r => r.threadId === chat.id)}
          />
        );
      })}
    </>
  );
}
