import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildAnswers, QuestionInbox, readRequest, submitAnswers, watchQuestions,
} from "./question-model.ts";

const question = {
  id: "q0", prompt: "Что проверить?", shortLabel: "Проверки", required: true,
  multiSelect: true, allowFreeText: true,
  options: [{ value: "a", label: "Тесты" }, { value: "b", label: "Сборку" }],
};
const row = {
  id: "form", threadId: "one", status: "pending", createdAt: 1,
  payload: { kind: "user_question", questions: [question] },
};
const codex = {
  ...row, threadId: "two", createdAt: 2,
  origin: { kind: "plugin", pluginId: "provider-codex", rendererId: "async-question" },
  payload: { kind: "plugin", data: { questions: [
    { title: "Куда записать?", options: ["В файл", "В чат"] },
    { title: "Как назвать?", options: null },
  ] } },
};

test("Разрешения, другие формы, ответы из истории и повреждённые запросы пропускаются", () => {
  for (const item of [
    { ...row, status: "resolved" }, { ...row, status: "resolving" },
    { ...row, status: "interrupted" }, { ...row, payload: { kind: "approval" } },
    { ...codex, payload: { kind: "plugin", data: { questions: [] } } },
    { ...codex, payload: { kind: "plugin", data: { questions: [question] } } },
    { ...codex, origin: { ...codex.origin, pluginId: "another" } },
    { ...codex, origin: { ...codex.origin, rendererId: "mcp-elicitation" } },
  ]) assert.equal(readRequest(item), null);
});

test("Нативный ответ содержит значения вариантов, текст и адрес исходного вопроса", async () => {
  const request = readRequest(row);
  const questions = [...request.questions, { ...question, id: "q1", required: false }];
  const draft = new Map([["q0", { selected: [], freeText: " " }]]);
  assert.equal(buildAnswers(questions, draft), null);
  draft.set("q0", { selected: ["a", "b"], freeText: " Ещё линтер " });
  const answers = buildAnswers(questions, draft);
  const sent = await submitAnswers({ resolve: x => x }, request, answers);
  assert.deepEqual(sent, {
    threadId: "one", interactionId: "form",
    resolution: { kind: "user_answer", answers: { q0: { selected: ["a", "b"], freeText: "Ещё линтер" } } },
  });
});

test("Асинхронный Codex получает нумерацию с единицы и весь набор ответов одним вызовом", async () => {
  const request = readRequest(codex);
  const draft = new Map([["question-1", { selected: [request.questions[0].options[1].value], freeText: "Черновик" }]]);
  assert.equal(buildAnswers(request.questions, draft), null);
  draft.set("question-2", { selected: [], freeText: "Отчёт" });
  const sent = await submitAnswers({ respond: x => x }, request, buildAnswers(request.questions, draft));
  assert.deepEqual(sent, {
    threadId: "two", interactionId: "form", value: { answers: {
      "question-1": { selected: ["option-2"] },
      "question-2": { selected: [], freeText: "Отчёт" },
    } },
  });
});

test("В AskUserQuestion поля обязательны, исходные коды и описания сохранены", () => {
  const { required, ...ask } = question;
  const request = readRequest({
    ...row, origin: { kind: "plugin", pluginId: "ask-user-question", rendererId: "ask-user-question" },
    payload: { kind: "plugin", data: { questions: [ask] } },
  });
  assert.equal(request.kind, "ask-user-question/ask-user-question");
  assert.deepEqual(request.questions, [question]);
});

test("Отложенное окно не всплывает повторно, первый новый запрос не прерывает текущий", () => {
  const inbox = new QuestionInbox();
  const a = readRequest(row), b = readRequest(codex);
  const c = { ...a, interactionId: "followup", createdAt: 3 };
  inbox.replace("one", [a]);
  inbox.replace("two", [b]);
  assert.equal(inbox.read().active, a);
  inbox.later(a);
  assert.equal(inbox.read().active, b);
  assert.deepEqual([...inbox.threads()], ["one", "two"]);
  inbox.later(b);
  inbox.replace("one", [{ ...a }]);
  assert.equal(inbox.read().active, undefined);
  inbox.replace("one", [c, a]);
  assert.equal(inbox.read().active, c);
  inbox.open(a);
  assert.equal(inbox.read().active, a);
  inbox.answered(a);
  assert.equal(inbox.read().active, c);
  inbox.replace("one", []);
  assert.equal(inbox.read().active, undefined);
  assert.deepEqual([...inbox.threads()], ["two"]);
});

test("Поздний ответ списка не возвращает уже закрытый в другом окне вопрос", async () => {
  const inbox = new QuestionInbox();
  const pending = [], listeners = new Map();
  const sdk = {
    threads: { interactions: { list: ({ signal }) =>
      new Promise(resolve => pending.push({ signal, resolve })) } },
    subscribe: ({ event, callback }) => {
      listeners.set(event, callback);
      return () => listeners.delete(event);
    },
  };
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const watch = watchQuestions(sdk, "one", inbox);
  listeners.get("thread:changed")({ changes: ["title-changed"] });
  assert.equal(pending.length, 1);
  listeners.get("thread:changed")({ changes: ["interactions-changed"] });
  assert.ok(pending[0].signal.aborted);
  pending[1].resolve([row, codex]);
  await tick();
  assert.deepEqual([...inbox.threads()], ["one"]);
  listeners.get("realtime:connection")({ state: "connected" });
  pending[2].resolve([]);
  await tick();
  pending[0].resolve([row]);
  await tick();
  assert.equal(inbox.threads().size, 0);
  void watch.refresh();
  watch.dispose();
  assert.equal(listeners.size, 0);
  assert.ok(pending[3].signal.aborted);
  pending[3].resolve([row]);
  await tick();
  assert.equal(inbox.threads().size, 0);
});

test("При переходе к форме чат остаётся в списке, другие окна не заслоняют его", () => {
  const inbox = new QuestionInbox();
  const a = readRequest(row), b = readRequest(codex);
  inbox.replace("one", [a]);
  inbox.replace("two", [b]);
  inbox.later(b, "chat");
  assert.equal(inbox.read().active, undefined);
  assert.equal(inbox.read().inChat.threadId, b.threadId);
  assert.deepEqual([...inbox.threads()], ["one", "two"]);
  inbox.replace("two", [{...b}]);
  assert.equal(inbox.read().active, undefined);
  inbox.leaveChat();
  assert.equal(inbox.read().active, a);
  inbox.later(b, "chat");
  inbox.replace("two", []);
  assert.equal(inbox.read().active, a);
  assert.equal(inbox.read().inChat, null);
});

test("Новый запрос поверх чата виден, даже когда предыдущий открыт в переписке", () => {
  const inbox = new QuestionInbox();
  const a = readRequest(row), b = readRequest(codex);
  inbox.replace("one", [a]);
  inbox.later(a, "chat");
  inbox.replace("two", [b]);
  assert.equal(inbox.read().active, b);
  assert.equal(inbox.read().inChat, null);
  inbox.later(b);
  assert.equal(inbox.read().active, undefined);
});
