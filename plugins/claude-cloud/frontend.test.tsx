import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test, type TestContext } from "node:test";
import { JSDOM } from "jsdom";
import type { RenderSlotOptions } from "@get-bb/plugin-sdk/testing/app";
import { rpcContract } from "./server";

const { window } = new JSDOM("<body></body>", { url: "https://bb.test/", pretendToBeVisual: true });
for (const key of [
  "window", "document", "Element", "HTMLElement", "HTMLInputElement", "Node", "NodeFilter",
  "CustomEvent", "Event", "EventTarget", "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame",
] as const) {
  Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
}
after(() => window.close());

// Radix определяет наличие DOM при загрузке.
const { act, fireEvent, render, waitFor } = await import("@testing-library/react");
const { loadPluginApp, mountPluginContentScripts, renderSlot } = await import("@get-bb/plugin-sdk/testing/app");
const { experimental_makeActionContext } = await import("@get-bb/plugin-sdk/testing");
const preview = {
  token: randomUUID(), roots: [{ name: "game-server", files: 3 }], files: 5,
  bytes: 10000, messages: 5, attachments: 1, excluded: 1, previousUrl: null,
  expiresAt: Date.now() + 900_000,
};
const url = "https://claude.ai/code/session_abc123";

async function mount(t: TestContext, rpc: RenderSlotOptions["rpc"]) {
  const app = await loadPluginApp(() => import("./app"));
  const slot = renderSlot(app.appOverlays[0], {}, { rpc, experimental_rpcContract: rpcContract });
  t.after(() => slot.lifecycle.unmount());
  const button = app.threadActions[0];
  assert.equal(button.placement, "header");
  const open = async (id: string) => {
    const action = button.item({
      ...experimental_makeActionContext(), data: undefined,
      thread: {
        id, projectId: "proj", isHidden: false, isUnread: false, status: "idle", environment: null,
        parentNotifications: "auto", parentThreadId: null, archivedAt: null, pinnedAt: null, sectionId: null,
      },
    });
    assert.equal(action?.label, "Claude Cloud");
    assert.equal(action.icon, button.icon);
    assert.equal(action.detail, "Отправить тред и файлы в Claude Cloud");
    await act(async () => action!.run({ requestRename() {} }));
  };
  await open("thr_1");
  return { slot, open };
}

test("стиль уменьшает только кнопку Claude Cloud в шапке и снимается при выгрузке", async (t) => {
  const app = await loadPluginApp(() => import("./app"));
  const registration = app.icons.find(({ name }) => name === app.threadActions[0].icon);
  assert.ok(registration);
  const Upload = registration.component;
  const scripts = await mountPluginContentScripts(app, { pluginId: "claude-cloud" });
  const view = render(
    <>
      <span data-thread-header-responsive-action="">
        <button><span data-icon-root=""><Upload /></span>Claude Cloud</button>
        <button>Git</button>
      </span>
      <button role="menuitem"><Upload />Claude Cloud</button>
    </>,
  );
  t.after(() => view.unmount());
  const header = view.getByRole("button", { name: "Claude Cloud" });
  assert.equal(getComputedStyle(header).width, "28px");
  assert.equal(getComputedStyle(header).fontSize, "0px");
  assert.equal(getComputedStyle(header.querySelector("svg")!).width, "16px");
  assert.notEqual(getComputedStyle(view.getByRole("menuitem")).fontSize, "0px");
  assert.notEqual(getComputedStyle(view.getByRole("button", { name: "Git" })).fontSize, "0px");
  await scripts.lifecycle.dispose();
  assert.notEqual(getComputedStyle(header).width, "28px");
});

test("просмотр и пагинация ничего не отправляют, подтверждение отправляет один раз", async (t) => {
  const { slot } = await mount(t, {
    prepare: () => preview,
    inspect: (input) => (input as { offset: number }).offset === 0
      ? { text: "first", next: 17 } : { text: "second", next: null },
    send: () => ({ url }),
  });
  await slot.findByText("game-server");
  fireEvent.change(slot.getByRole("textbox"), { target: { value: "Запусти тесты" } });
  fireEvent.click(slot.getByText("Переписка"));
  await slot.findByText("first");
  fireEvent.click(slot.getByText("Вперёд"));
  await slot.findByText("second");
  fireEvent.click(slot.getByText("К отправке"));
  assert.deepEqual(slot.inspection.rpcCalls.map((call) => call.method), ["prepare", "inspect", "inspect"]);
  const submit = slot.getByText("Отправить в Claude Cloud");
  fireEvent.click(submit);
  fireEvent.click(submit);
  assert.equal((await slot.findByText("Открыть в Claude")).getAttribute("href"), url);
  assert.deepEqual(slot.inspection.rpcCalls.slice(3), [
    { method: "send", input: { token: preview.token, prompt: "Запусти тесты" } },
  ]);
});

test("отмена освобождает снимок, даже если он подготовился после закрытия", async (t) => {
  let resolve!: (value: typeof preview) => void;
  const { slot } = await mount(t, {
    prepare: () => new Promise((done) => { resolve = done; }),
    discard: () => ({ ok: true }),
  });
  fireEvent.click(slot.getByText("Отмена"));
  resolve(preview);
  await waitFor(() => assert.deepEqual(slot.inspection.rpcCalls, [
    { method: "prepare", input: { threadId: "thr_1" } },
    { method: "discard", input: { token: preview.token } },
  ]));
});

test("после ошибки доступна предыдущая сессия, повторная подготовка требует подтверждения", async (t) => {
  let attempts = 0;
  const { slot } = await mount(t, {
    prepare: () => {
      if (!attempts++) throw new Error("Слишком большой снимок");
      return preview;
    },
    previous: () => ({ url }),
    discard: () => ({ ok: true }),
  });
  assert.equal((await slot.findByRole("alert")).textContent, "Слишком большой снимок");
  assert.equal((await slot.findByText("Открыть предыдущую сессию")).getAttribute("href"), url);
  fireEvent.click(slot.getByText("Подготовить заново"));
  await slot.findByText("game-server");
  fireEvent.click(slot.getByText("Отмена"));
  assert.deepEqual(slot.inspection.rpcCalls.map((call) => call.method), ["prepare", "previous", "prepare", "discard"]);
});

test("при смене треда предыдущий снимок удаляется, его задание не переносится", async (t) => {
  const nextToken = randomUUID();
  const { slot, open } = await mount(t, {
    prepare: (input) => (input as { threadId: string }).threadId === "thr_1"
      ? preview : { ...preview, token: nextToken },
    discard: () => ({ ok: true }),
    send: () => { throw new Error("Ошибка при запуске Claude"); },
  });
  fireEvent.change(slot.getByRole("textbox"), { target: { value: "Только первая задача" } });
  await open("thr_2");
  assert.equal((slot.getByRole("textbox") as HTMLTextAreaElement).value, "");
  fireEvent.click(slot.getByText("Отправить в Claude Cloud"));
  assert.equal((await slot.findByRole("alert")).textContent, "Ошибка при запуске Claude");
  assert.equal(slot.queryByText("Отправить в Claude Cloud"), null);
  assert.deepEqual(slot.inspection.rpcCalls.slice(1), [
    { method: "discard", input: { token: preview.token } },
    { method: "prepare", input: { threadId: "thr_2" } },
    { method: "send", input: { token: nextToken, prompt: "" } },
    { method: "discard", input: { token: nextToken } },
  ]);
});

const folder = "/tmp/bb-claude-test/workspace";
const trust = { confirm: "trust", folder };
const upload = { confirm: "upload", folder };

test("доверие папке и загрузка в Anthropic требуют двух отдельных согласий", async (t) => {
  const { slot } = await mount(t, {
    prepare: () => preview,
    send: () => trust,
    confirm: (input) => (input as { confirm: string }).confirm === "trust" ? upload : { url },
  });
  fireEvent.click(slot.getByText("Отправить в Claude Cloud"));
  await slot.findByText("Yes, I trust this folder");
  slot.getByText(folder);
  slot.getByText(/без дополнительных вопросов/);
  assert.equal(slot.inspection.rpcCalls.length, 2);
  const agree = slot.getByText("Доверять папке");
  fireEvent.click(agree);
  fireEvent.click(agree);
  await slot.findByText("Yes, upload it and don't ask again for this repository");
  slot.getByText(folder);
  slot.getByText(/запомнит согласие/);
  assert.deepEqual(slot.inspection.rpcCalls.slice(2), [
    { method: "confirm", input: { token: preview.token, confirm: "trust" } },
  ]);
  fireEvent.click(slot.getByText("Загрузить и запомнить выбор"));
  assert.equal((await slot.findByText("Открыть в Claude")).getAttribute("href"), url);
  assert.deepEqual(slot.inspection.rpcCalls.slice(3), [
    { method: "confirm", input: { token: preview.token, confirm: "upload" } },
  ]);
});

for (const response of [trust, upload]) {
  test(`отмена запроса ${response.confirm} прерывает ожидание и не даёт согласия`, async (t) => {
    const { slot } = await mount(t, {
      prepare: () => preview, send: () => response, discard: () => ({ ok: true }),
    });
    fireEvent.click(slot.getByText("Отправить в Claude Cloud"));
    await slot.findByText(folder);
    if (response === trust) fireEvent.click(slot.getByText("Отмена"));
    else fireEvent.keyDown(document, { key: "Escape" });
    assert.equal(slot.queryByRole("dialog"), null);
    assert.deepEqual(slot.inspection.rpcCalls.slice(2), [
      { method: "discard", input: { token: preview.token } },
    ]);
  });
}

test("через три минуты запрос прерывается без подтверждения", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { slot } = await mount(t, {
    prepare: () => preview, send: () => upload, discard: () => ({ ok: true }),
  });
  await act(async () => { fireEvent.click(slot.getByText("Отправить в Claude Cloud")); });
  act(() => t.mock.timers.tick(179_999));
  slot.getByText("Загрузить и запомнить выбор");
  act(() => t.mock.timers.tick(1));
  assert.match(slot.getByRole("alert").textContent!, /Запрос отменён/);
  fireEvent.click(slot.getByText("Закрыть"));
  assert.deepEqual(slot.inspection.rpcCalls.slice(2), [
    { method: "discard", input: { token: preview.token } },
  ]);
});
