import test from "node:test";
import assert from "node:assert/strict";
import { activity, timeAgo, buildList, RECENT_COUNT, PROJECT_COUNT } from "./model.ts";

const projects = ["personal", "new-repo", "demo-web", "demo-api"].map((name, i) => ({
  id: String(i),
  name,
  isPersonal: i === 0,
}));
function chat(id, projectId = "3", extra = {}) {
  return {
    id: String(id),
    projectId,
    createdAt: id,
    latestAttentionAt: id,
    updatedAt: id,
    runtimeStatus: "idle",
    status: "idle",
    activity: {},
    ...extra,
  };
}
const ids = (chats) => chats.map((c) => c.id);

test("Пустые проекты видны, личные чаты идут последними", () => {
  const { folders, byId } = buildList(projects, []);
  assert.deepEqual(
    folders.map((f) => f.label),
    ["demo-api", "demo-web", "new-repo", "Personal"],
  );
  assert.equal(byId.get("2").id, "2");
  assert.equal(byId.get("2").chats.length, 0);
});
test("Обе модели и все проекты попадают в общую ленту, приватные и архивные чаты исключены", () => {
  const threads = Array.from({ length: 10 }, (_, i) =>
    chat(i, String(i % 2 ? 3 : 0), { providerId: i % 2 ? "codex" : "claude-code" }),
  );
  threads.push(chat(11, "2", { isHidden: true }), chat(12, "3", { isArchived: true }));
  const { chats, byId } = buildList(projects, threads);
  assert.deepEqual(ids(chats.slice(0, RECENT_COUNT)), ["9", "8", "7", "6", "5", "4", "3"]);
  assert.deepEqual(ids(byId.get("3").chats.slice(0, PROJECT_COUNT)), ["9", "7", "5"]);
  assert.equal(byId.get("3").chats[0], chats[0]);
  assert.equal(chats.length, 10);
  assert.equal(threads[0].id, "0");
});
test("Чтение и переименование сохраняют порядок, ответ поднимает чат", () => {
  const threads = [
    chat(1, "3", { updatedAt: 100, lastReadAt: 100 }),
    chat(2, "0", { latestAttentionAt: 9 }),
    chat(3, "2", { experimental_statusChangedAt: 11 }),
  ];
  assert.deepEqual(ids(buildList(projects, threads).chats), ["3", "2", "1"]);
});
test("Закреплённые сохраняют ручной порядок, исходная лента остаётся общей", () => {
  const { pinned, chats } = buildList(projects, [
    chat(1, "3", { isPinned: true, pinSortKey: "a" }),
    chat(2, "2", { isPinned: true }),
    chat(3, "3", { isPinned: true, pinSortKey: "c" }),
    chat(4),
  ]);
  assert.deepEqual(ids(pinned), ["1", "3", "2"]);
  assert.deepEqual(ids(chats), ["4", "3", "2", "1"]);
});

test("Время активности берётся из работы чата, отметка о чтении его не меняет", () => {
  assert.equal(activity(chat(5, "2", { updatedAt: 100, lastReadAt: 100, latestAttentionAt: 8 })), 8);
  assert.equal(activity(chat(5, "2", { latestAttentionAt: 8, experimental_statusChangedAt: 9 })), 9);
});
test("Относительное время корректно на границах интервалов и при расхождении часов", () => {
  const stamp = Date.UTC(2026, 11, 25);
  for (const [mins, expected] of [
    [-1, "<1m"],
    [0, "<1m"],
    [0.99, "<1m"],
    [1, "1m"],
    [59, "59m"],
    [60, "1h"],
    [1439, "23h"],
    [1440, "1d"],
    [10080, "1w"],
    [43200, "1mo"],
    [525600, "1y"],
  ]) {
    assert.equal(timeAgo(stamp, stamp + mins * 60000), expected);
  }
});

test("Долгая работа остаётся выше завершённых чатов до ограничения в семь строк", () => {
  const threads = Array.from({ length: 10 }, (_, i) => chat(i + 1));
  const active = { status: "active", runtimeStatus: "active" };
  Object.assign(threads[0], active);
  Object.assign(threads[4], active);
  Object.assign(threads[3], active, { latestAttentionAt: 8 });
  const { chats, byId } = buildList(projects, threads);
  assert.deepEqual(ids(chats.slice(0, RECENT_COUNT)), ["4", "5", "1", "10", "9", "8", "7"]);
  assert.deepEqual(ids(byId.get("3").chats.slice(0, PROJECT_COUNT)), ["4", "5", "1"]);
});

test("Фоновые задачи и статусы плагинов видны вверху, ожидание ответа и архив не получают now", () => {
  const threads = [
    chat(1, "3", { activity: { backgroundCommands: 1 } }),
    chat(2, "3", { runtimeStatus: "active", hasPendingInteraction: true }),
    chat(3),
    chat(4),
    chat(5, "3", { isArchived: true, runtimeStatus: "active" }),
  ];
  const { chats, runningIds } = buildList(
    projects,
    threads,
    new Map([["3", { tone: "running", label: "Working", icon: "Zap" }]]),
  );
  assert.deepEqual(ids(chats), ["3", "1", "4", "2"]);
  assert.deepEqual([...runningIds].sort(), ["1", "3"]);
});

test("После завершения задача уходит под работающие с обновлённым временем", () => {
  const busy = { runtimeStatus: "active", status: "active" };
  const threads = [chat(1, "0", busy), chat(2, "0", busy), chat(3, "0")];
  assert.deepEqual(ids(buildList(projects, threads).chats), ["2", "1", "3"]);
  threads[1] = chat(2, "0", { experimental_statusChangedAt: 5 });
  const { chats, runningIds } = buildList(projects, threads);
  assert.deepEqual(ids(chats), ["1", "2", "3"]);
  assert.deepEqual([...runningIds], ["1"]);
});

test("Вопросы видны вне лимита ленты и остаются в папках и закреплениях, подтверждения идут как обычно", () => {
  const threads = Array.from({ length: 9 }, (_, i) => chat(i));
  threads.push(
    chat(9, "2", { isPinned: true, hasPendingInteraction: true }),
    chat(10, "2", { hasPendingInteraction: true }),
    chat(11, "2", { isArchived: true }),
    chat(12, "3", { isHidden: true }),
  );
  const { chats, waiting, pinned, byId } = buildList(
    projects, threads, new Map(), new Set(["0", "9", "11", "12"]),
  );
  assert.deepEqual(ids(waiting), ["9", "0"]);
  assert.deepEqual(ids(chats.slice(0, RECENT_COUNT)), ["10", "8", "7", "6", "5", "4", "3"]);
  assert.ok(chats.every((c) => !waiting.includes(c)));
  assert.deepEqual(ids(pinned), ["9"]);
  assert.deepEqual(ids(byId.get("2").chats), ["10", "9"]);
  const answered = buildList(projects, threads);
  assert.deepEqual(answered.waiting, []);
  assert.deepEqual(ids(answered.chats.slice(0, 3)), ["10", "9", "8"]);
});
