import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  definePluginApp,
  experimental_Icon as Icon,
  experimental_ThreadActionsMenu as ThreadMenu,
  experimental_ThreadActionsContextMenu as ContextMenu,
  experimental_ThreadStatusGlyph as StatusGlyph,
  experimental_resolveThreadStatus as resolveStatus,
  experimental_useSidebarThreads as useThreads,
  experimental_useSidebarThreadSplit as useSplit,
  useBbNavigate,
  useComposers,
  useSidebarThreadDraft,
  useSidebarThreadRowStatuses,
  useSidebarThreadShortcut,
  ThreadTitle,
  type PluginSidebarThread as Chat,
  type PluginSidebarThreadRowStatus,
  type PluginThreadListProps as ListProps,
} from "@get-bb/plugin-sdk/app";
import { activity, timeAgo, buildList, PROJECT_COUNT, RECENT_COUNT, type Folder } from "./model";
import { Navigation } from "./Navigation";
import { QuestionOverlay, openQuestion, showQuestionInChat, useQuestions } from "./Questions";
import "./sidebar.css";

const STORAGE_KEY = "project-chats:expanded:v1";
const PAGE_SIZE = 50;

function readLayout() {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    if (Array.isArray(saved) && saved.every((id) => typeof id === "string"))
      return new Set<string>(saved);
  } catch {
    // Панель работает и без доступа к локальному хранилищу.
  }
  return new Set<string>();
}

function useLayout() {
  const [keys, setKeys] = useState(readLayout);
  function toggle(key: string) {
    const next = new Set(keys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setKeys(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
    } catch {
      // Если запись недоступна, сохраняем выбор до закрытия окна.
    }
  }
  return { keys, toggle };
}

function Chevron() {
  return <Icon name="ChevronRight" aria-hidden className="pc-chevron" />;
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function useClock() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    function refresh() {
      if (!document.hidden) setNow(Date.now());
    }
    const timer = window.setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return now;
}

function ActivityIcon({
  status,
  archived,
}: {
  status: ReturnType<typeof resolveStatus>;
  archived?: boolean;
}) {
  // Запрос подтверждения и сбой важнее обычной индикации работы.
  if (!archived && status.indicator === "runtime") {
    return <span className="pc-running" role="img" aria-label={status.label ?? "Working"} />;
  }
  return (
    <StatusGlyph
      indicator={status.indicator}
      rowStatus={status.rowStatus}
      size="compact"
      archived={archived}
    />
  );
}

type RowProps = {
  chat: Chat;
  question: boolean;
  running: boolean;
  rowStatus: PluginSidebarThreadRowStatus | null;
  now: number;
  folder?: Folder;
  nested: boolean;
  selected: boolean;
  shortcutTarget: boolean;
  onSelect: () => void;
  onPreview: () => void;
};

function ChatRow({
  chat,
  question,
  running,
  rowStatus,
  now,
  folder,
  nested,
  selected,
  shortcutTarget,
  onSelect,
  onPreview,
}: RowProps) {
  const navigate = useBbNavigate();
  const { splitProps } = useSplit(chat.id);
  const { hasUnsubmittedDraft } = useSidebarThreadDraft(chat.id);
  const shortcut = useSidebarThreadShortcut(chat.id);
  const status = resolveStatus({ thread: chat, hiddenThreads: [], hasUnsubmittedDraft, rowStatus });
  const timestamp = activity(chat);
  const when = running ? "Active now" : `Last active ${dateFormat.format(timestamp)}`;
  const label = [chat.displayTitle, folder?.name, question ? "Ждёт ответа" : status.label, when]
    .filter(Boolean).join(" · ");
  return (
    <ContextMenu thread={chat}>
      <div
        className="pc-chat"
        data-question={question || undefined}
        data-selected={selected || undefined}
        data-color={folder?.color}
        data-unread={chat.isUnread || undefined}
      >
        {question && (
          <button type="button" className="pc-preview" aria-haspopup="dialog"
            title="Открыть окно вопроса" aria-label={`Открыть окно вопроса из чата «${chat.displayTitle}»`}
            onClick={onPreview}>
            <Icon name="CircleQuestion" aria-hidden className="pc-question-icon" />
          </button>
        )}
        <a
          {...splitProps}
          href={chat.href}
          className="pc-link"
          title={label}
          aria-label={label}
          aria-current={selected ? "page" : undefined}
          data-sidebar-thread-id={chat.id}
          data-sidebar-thread-shortcut-target={shortcutTarget ? "" : undefined}
          aria-keyshortcuts={shortcutTarget ? shortcut?.ariaKeyshortcuts : undefined}
          onClick={(event) => {
            if (event.defaultPrevented || event.shiftKey || event.altKey) return;
            event.preventDefault();
            navigate.toThread(chat.id, { split: event.metaKey || event.ctrlKey });
            onSelect();
          }}
        >
          {!question && <ActivityIcon status={status} archived={chat.isArchived} />}
          <span className="pc-title">
            <ThreadTitle threadId={chat.id} />
            {question && !nested && folder && <span className="pc-question-project">{folder.label}</span>}
          </span>
          {shortcut && shortcutTarget ? (
            <kbd>{shortcut.label}</kbd>
          ) : !question && (
            <>
              {!nested && folder && (
                <span className="pc-project-tag" title={folder.name}>
                  {folder.short}
                </span>
              )}
              <time
                className="pc-age"
                data-running={running || undefined}
                dateTime={running ? undefined : new Date(timestamp).toISOString()}
                title={when}
              >
                {running ? "now" : timeAgo(timestamp, now)}
              </time>
            </>
          )}
        </a>
        {question && (
          <button
            type="button"
            className="pc-reply"
            aria-label={`Ответить в чате «${chat.displayTitle}»`}
            title="Перейти к вопросу в чате"
            onClick={() => {
              showQuestionInChat(chat.id, navigate);
              onSelect();
            }}
          >
            Ответить
          </button>
        )}
        <ThreadMenu
          thread={chat}
          side="right"
          align="start"
          trigger={(props) => (
            <button
              {...props}
              className={`pc-actions ${props.className ?? ""}`}
              aria-label={`Actions for ${chat.displayTitle}`}
              title="Chat actions"
            >
              <Icon name="MoreHorizontal" aria-hidden />
            </button>
          )}
        />
      </div>
    </ContextMenu>
  );
}

function Heading({
  label,
  open,
  toggle,
  action,
  actionLabel,
}: {
  label: string;
  open: boolean;
  toggle: () => void;
  action?: () => void;
  actionLabel?: string;
}) {
  return (
    <div className="pc-heading">
      <button type="button" aria-expanded={open} onClick={toggle}>
        {label}
        <Chevron />
      </button>
      {action && (
        <button type="button" className="pc-more" onClick={action}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}

function Project({
  folder,
  open,
  selected,
  onToggle,
  onNavigate,
  scrollElement,
  renderChat,
}: {
  folder: Folder;
  open: boolean;
  selected: boolean;
  onToggle: () => void;
  onNavigate: () => void;
  scrollElement: HTMLElement;
  renderChat: (chat: Chat) => React.ReactNode;
}) {
  const navigate = useBbNavigate();
  const [count, setCount] = useState(PROJECT_COUNT);
  const ref = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(open);
  const { chats } = folder;
  const canExpand = chats.length > count;
  const hidden = open ? chats.slice(count) : chats;
  const status = resolveStatus({
    thread: null,
    hiddenThreads: hidden,
    hasUnsubmittedDraft: false,
    rowStatus: null,
  });

  useLayoutEffect(() => {
    // При раскрытии нижней папки оставляем на экране и заголовок, и первые чаты.
    if (open && !wasOpen.current && ref.current) {
      const panel = scrollElement.getBoundingClientRect();
      const rect = ref.current.getBoundingClientRect();
      if (rect.bottom > panel.bottom) {
        scrollElement.scrollTop += Math.max(
          0,
          Math.min(rect.bottom - panel.bottom + 8, rect.top - panel.top),
        );
      }
    }
    wasOpen.current = open;
  }, [open, scrollElement]);

  return (
    <div className="pc-project" data-color={folder.color} ref={ref}>
      <div className="pc-project-line" data-selected={selected || undefined}>
        <button
          type="button"
          className="pc-folder"
          title={folder.name}
          aria-expanded={open}
          onClick={() => {
            setCount(PROJECT_COUNT);
            onToggle();
          }}
        >
          <Chevron />
          <Icon
            name={folder.isPersonal ? "User" : open ? "FolderOpen" : "Folder"}
            fallback="Folder"
            className="pc-folder-icon"
            aria-hidden
          />
          <span className="pc-title">{folder.label}</span>
          <ActivityIcon status={status} />
        </button>
        <button
          type="button"
          className="pc-plus"
          title={`New thread in ${folder.name}`}
          aria-label={`New thread in ${folder.label}`}
          onClick={(event) => {
            navigate.toCompose({
              projectId: folder.id,
              focusPrompt: true,
              split: event.metaKey || event.ctrlKey,
            });
            onNavigate();
          }}
        >
          <Icon name="Plus" aria-hidden />
        </button>
      </div>
      {open && (
        <div className="pc-children">
          {!chats.length && <p className="pc-empty">No chats yet</p>}
          {chats.slice(0, count).map(renderChat)}
          {chats.length > PROJECT_COUNT && (
            <button
              className="pc-expand"
              type="button"
              onClick={() => setCount(canExpand ? count + PAGE_SIZE : PROJECT_COUNT)}
            >
              {canExpand
                ? chats.length <= count + PAGE_SIZE
                  ? `View all ${chats.length}`
                  : "Show more"
                : "Show less"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Archive({ renderChat }: { renderChat: (chat: Chat) => React.ReactNode }) {
  const { threads, experimental_archived: page } = useThreads({ experimental_lifecycles: ["archived"] });
  const rows = threads.filter((t) => t.isArchived && !t.isHidden);
  return (
    <div className="pc-archive">
      {rows.map(renderChat)}
      {!rows.length && (
        <p className="pc-empty">
          {page?.status === "ready"
            ? "No archived chats"
            : page?.status === "error"
              ? "Unable to load archive"
              : "Loading…"}
        </p>
      )}
      {page?.hasNextPage && (
        <button
          type="button"
          className="pc-expand"
          disabled={page.isFetchingNextPage}
          onClick={() => void page.fetchNextPage()}
        >
          {page.isFetchNextPageError ? "Retry" : "Show more"}
        </button>
      )}
    </div>
  );
}

const Sidebar = memo(function Sidebar({
  activeThreadId,
  activeProjectId,
  isCompactViewport,
  onNavigate,
  experimental_scrollElement,
}: ListProps) {
  const { projects, threads, status } = useThreads();
  const rowStatuses = useSidebarThreadRowStatuses();
  const questionIds = useQuestions();
  const { folders, chats, waiting, byId, pinned, runningIds } = useMemo(
    () => buildList(projects, threads, rowStatuses, questionIds),
    [projects, threads, rowStatuses, questionIds],
  );
  const { keys, toggle } = useLayout();
  const now = useClock();
  const [limit, setLimit] = useState(RECENT_COUNT);
  const [archive, setArchive] = useState(false);
  const [source, setSource] = useState<{ id: string; area: string }>();
  const showProjects = !keys.has("hide-projects");
  const showRecent = !keys.has("hide-recent");
  const showPinned = !keys.has("hide-pinned");
  const expanded = limit > RECENT_COUNT;
  const hasMore = chats.length > limit;
  const showArchiveButton = expanded || !hasMore || archive;
  const recent = showRecent ? chats.slice(0, limit) : [];
  const pinnedRows = showPinned ? pinned : [];
  const pinnedIds = new Set(pinnedRows.map((c) => c.id));
  const recentIds = new Set(recent.map((c) => c.id));

  function showMoreRecent() {
    if (!showRecent) toggle("hide-recent");
    setLimit((current) => current + RECENT_COUNT);
  }

  function resetRecent() {
    setLimit(RECENT_COUNT);
    setArchive(false);
  }

  function row(area: "waiting" | "recent" | "project" | "pinned" | "archive") {
    return (chat: Chat) => {
      const folder = byId.get(chat.projectId);
      // Назначаем клавишу только первому вхождению чата.
      const question = area !== "archive" && questionIds.has(chat.id);
      const primary = question ? "waiting"
        : pinnedIds.has(chat.id) ? "pinned"
        : recentIds.has(chat.id) ? "recent"
        : area;
      const fromProject =
        source?.id === chat.id && source.area === "project" && showProjects && keys.has(chat.projectId);
      const fromPinned = source?.id === chat.id && source.area === "pinned" && pinnedIds.has(chat.id);
      const selected = activeThreadId === chat.id &&
        area === (fromProject ? "project" : fromPinned ? "pinned" : primary);
      return (
        <ChatRow
          key={chat.id}
          chat={chat}
          question={question}
          running={runningIds.has(chat.id)}
          rowStatus={rowStatuses.get(chat.id) ?? null}
          now={now}
          folder={folder}
          nested={area === "project"}
          selected={selected}
          shortcutTarget={primary === area}
          onPreview={() => {
            openQuestion(chat.id);
            if (isCompactViewport) onNavigate();
          }}
          onSelect={() => {
            setSource({ id: chat.id, area });
            onNavigate();
          }}
        />
      );
    };
  }

  if (!folders.length && !chats.length && !waiting.length && status !== "ready")
    return <p className="pc-empty">{status === "loading" ? "Loading…" : "Could not load chats"}</p>;
  return (
    <div className="pc-list" data-compact={isCompactViewport || undefined}>
      {!!waiting.length && (
        <section aria-label="Ждут ответа">
          <h3 className="pc-heading pc-waiting">Ждут ответа <span>{waiting.length}</span></h3>
          {waiting.map(row("waiting"))}
        </section>
      )}
      {!!pinned.length && (
        <section>
          <Heading label="Pinned" open={showPinned} toggle={() => toggle("hide-pinned")} />
          {pinnedRows.map(row("pinned"))}
        </section>
      )}
      <section>
        <Heading
          label="Recent chats"
          open={showRecent}
          toggle={() => {
            resetRecent();
            toggle("hide-recent");
          }}
          actionLabel={expanded ? "Show less" : "Show more"}
          action={expanded ? resetRecent : hasMore ? showMoreRecent : undefined}
        />
        {showRecent && (
          <>
            {!chats.length && <p className="pc-empty">No recent chats</p>}
            {recent.map(row("recent"))}
            {expanded && hasMore && (
              <button type="button" className="pc-expand" onClick={showMoreRecent}>
                Show more
              </button>
            )}
            {showArchiveButton && (
              <button
                className="pc-expand"
                type="button"
                aria-expanded={archive}
                onClick={() => setArchive(!archive)}
              >
                <Chevron />
                Archived chats
              </button>
            )}
            {archive && <Archive renderChat={row("archive")} />}
          </>
        )}
      </section>
      <section>
        <Heading label="Projects" open={showProjects} toggle={() => toggle("hide-projects")} />
        {showProjects &&
          folders.map((folder) => (
            <Project
              key={folder.id}
              folder={folder}
              open={keys.has(folder.id)}
              selected={!activeThreadId && activeProjectId === folder.id}
              onToggle={() => toggle(folder.id)}
              onNavigate={onNavigate}
              scrollElement={experimental_scrollElement}
              renderChat={row("project")}
            />
          ))}
      </section>
    </div>
  );
});

function ThreadList(props: ListProps) {
  // Экран нового чата остаётся на общем маршруте при смене проекта.
  const project = useComposers().find((c) => c.scope.kind === "new-thread")?.scope.projectId;
  return <Sidebar {...props} activeProjectId={project ?? props.activeProjectId} />;
}

export default definePluginApp((app) => {
  app.slots.experimental_appOverlay({ id: "questions", component: QuestionOverlay });
  app.slots.experimental_sidebarNavigation({
    id: "navigation",
    title: "Compact navigation",
    placement: "list",
    component: Navigation,
  });
  app.slots.experimental_threadList({
    id: "chats",
    title: "Recent chats & projects",
    component: ThreadList,
  });
});
