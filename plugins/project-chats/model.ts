import {
  experimental_resolveThreadStatus as resolveStatus,
  type PluginSidebarProject,
  type PluginSidebarThread,
  type PluginSidebarThreadRowStatus,
} from "@get-bb/plugin-sdk/app";

export const RECENT_COUNT = 7;
export const PROJECT_COUNT = 3;

// Названия проектов берём из текущего BB. Личная папка всегда последняя.
const colors = ["blue", "green", "orange", "violet", "cyan", "rose"];

function describe(project: PluginSidebarProject) {
  const label = project.isPersonal ? "Personal" : project.name;
  const order = Number(project.isPersonal);
  const index = Array.from(label).reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  const color = project.isPersonal ? "indigo" : colors[index % colors.length];
  return { ...project, label, short: label, color, order, chats: [] as PluginSidebarThread[] };
}

export type Folder = ReturnType<typeof describe>;

// updatedAt меняется даже при чтении. Начало работы и ответ обновляют ленту,
// а простой переход между диалогами оставляет строки на месте.
export function activity(chat: PluginSidebarThread) {
  return Math.max(chat.createdAt, chat.latestAttentionAt, chat.experimental_statusChangedAt || 0);
}

export function timeAgo(timestamp: number, now: number): string {
  const minutes = Math.floor((now - timestamp) / 60000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  if (days < 30) return `${Math.floor(days / 7)}w`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  return `${Math.floor(days / 365)}y`;
}

export function buildList(
  projects: readonly PluginSidebarProject[],
  threads: readonly PluginSidebarThread[],
  rowStatuses: ReadonlyMap<string, PluginSidebarThreadRowStatus> = new Map(),
  questionIds: ReadonlySet<string> = new Set(),
) {
  const folders = projects
    .map(describe)
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const chats = threads.filter((chat) => !chat.isHidden && !chat.isArchived);
  // Определяем now до отбора семи строк. Черновик влияет только на значок.
  const runningIds = new Set<string>();
  for (const thread of chats) {
    if (thread.hasPendingInteraction || questionIds.has(thread.id)) continue;
    const { isWorking } = resolveStatus({
      thread,
      hiddenThreads: [],
      hasUnsubmittedDraft: false,
      rowStatus: rowStatuses.get(thread.id) ?? null,
    });
    if (isWorking) runningIds.add(thread.id);
  }
  chats.sort(
    (a, b) =>
      Number(runningIds.has(b.id)) - Number(runningIds.has(a.id)) ||
      activity(b) - activity(a) ||
      b.createdAt - a.createdAt ||
      a.id.localeCompare(b.id),
  );
  for (const chat of chats) byId.get(chat.projectId)?.chats.push(chat);
  const pinned = chats
    .filter((t) => t.isPinned)
    .sort((a, b) => {
      if (a.pinSortKey && b.pinSortKey)
        return a.pinSortKey < b.pinSortKey ? -1 : a.pinSortKey > b.pinSortKey ? 1 : 0;
      return Number(!!b.pinSortKey) - Number(!!a.pinSortKey) || (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0);
    });
  // Вопросы показываем до ограничения ленты, сохраняя места в папках и закреплениях.
  const waiting = questionIds.size ? chats.filter((chat) => questionIds.has(chat.id)) : [];
  const recent = waiting.length ? chats.filter((chat) => !questionIds.has(chat.id)) : chats;
  return { folders, byId, chats: recent, waiting, pinned, runningIds };
}
