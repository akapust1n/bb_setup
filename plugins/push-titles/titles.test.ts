import assert from "node:assert/strict";
import test from "node:test";
import { decorate } from "./titles.ts";

const names = new Map([["p1", "demo-project"]]);

test("значок и проект встают перед названием чата", () => {
  const title = (kind: string, projectId: string) =>
    decorate({ title: "Чат", data: { kind, projectId } }, names).title;
  assert.equal(title("pending-interaction", "p1"), "❓ demo-project · Чат");
  assert.equal(title("thread-error", "p1"), "❌ demo-project · Чат");
  assert.equal(title("turn-finished", "proj_personal"), "✅ Чат");
});

test("тихие пуши и неизвестные виды не меняются", () => {
  const silent = { _contentAvailable: true, data: { kind: "turn-finished" } };
  const custom = { title: "Деплой", data: { kind: "custom", projectId: "p1" } };
  assert.equal(decorate(silent, names), silent);
  assert.equal(decorate(custom, names), custom);
});
