import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { readContext } from "./context";

function fixture(t: TestContext, rows: object[] = []) {
  const messages = rows.map((row, i) => ({
    id: `row-${i}`, messageSeq: i + 1, threadId: "t", initiator: "user", mentions: [],
    turnRequest: { status: "accepted" }, role: "user", text: "Вопрос", ...row,
  }));
  const host = createFakePluginHost({
    pluginId: "claude-cloud",
    sdk: {
      system: { config: () => ({ primaryHostId: "mac" }) },
      threads: {
        get: () => ({ id: "t", projectId: "p", environmentId: null, workEnvironmentIds: [] }),
        conversationOutline: () => ({ items: messages.map(({ id, messageSeq }) => ({ id, messageSeq })) }),
        message: ({ seq, after = 0 }) => ({
          message: messages[seq - 1], after: messages.slice(seq, seq + after),
        }),
      },
      projects: {
        attachments: { read: async ({ path }) => ({ bytes: Buffer.from(path) }) },
      },
    },
  });
  t.after(() => host.harness.lifecycle.dispose());
  return { ...host, sdk: host.harness.inspection.sdk };
}

test("рабочие копии заменяют папки проекта, сохраняются общие папки, другие окружения и файлы треда", async (t) => {
  const { bb, sdk } = fixture(t);
  const storageRootPath = await mkdtemp(join(tmpdir(), "cloud-thread-"));
  t.after(() => rm(storageRootPath, { recursive: true, force: true }));
  await mkdir(join(storageRootPath, "Attachments"));
  sdk.stub("threads.get", () => ({ id: "t", projectId: "p", environmentId: "main", workEnvironmentIds: ["personal"] }));
  sdk.stub("threads.storageLocation", () => ({ hostId: "mac", storageRootPath }));
  sdk.stub("environments.get", ({ environmentId }: { environmentId: string }) => ({
    hostId: "mac", projectId: environmentId, status: "ready", path: join(tmpdir(), environmentId),
    additionalPaths: environmentId === "main" ? [{ path: join(tmpdir(), "worktree"), replaces: join(tmpdir(), "shared") }] : [],
  }));
  sdk.stub("projects.get", ({ projectId }: { projectId: string }) => ({
    kind: projectId === "personal" ? "personal" : "standard",
    sources: [{ hostId: "other", id: "other" }, { hostId: "mac", id: "src" }],
  }));
  sdk.stub("projects.sources.experimental_folders.list", () => [
    { id: "one", path: join(tmpdir(), "shared") }, { id: "two", path: join(tmpdir(), "docs") },
  ]);
  const expected = ["main", "worktree", "docs", "personal"].map(name => join(tmpdir(), name));
  assert.deepEqual((await readContext(bb, "t")).roots, expected);
  assert.deepEqual(sdk.callsTo("projects.sources.experimental_folders.list"), [[{ projectId: "main", sourceId: "src", signal: undefined }]]);
  await writeFile(join(storageRootPath, "note.md"), "текст");
  const result = await readContext(bb, "t");
  assert.deepEqual(result.roots, [...expected, storageRootPath]);
  assert.equal(result.storageRoot, storageRootPath);
  const link = join(storageRootPath, "alias");
  await symlink(storageRootPath, link, "dir");
  sdk.stub("threads.storageLocation", () => ({ hostId: "mac", storageRootPath: link }));
  await assert.rejects(readContext(bb, "t"), /обычной папкой/);
});

test("удалённое окружение не подменяется таким же путём на сервере", async (t) => {
  const { bb, sdk } = fixture(t);
  sdk.stub("threads.get", () => ({ id: "t", projectId: "p", environmentId: null, workEnvironmentIds: ["remote"] }));
  sdk.stub("environments.get", () => ({ hostId: "other", path: tmpdir(), status: "ready" }));
  await assert.rejects(readContext(bb, "t"), /сервер bb/);
  assert.equal(sdk.callsTo("threads.conversationOutline").length, 0);
});

test("отменённая подготовка не читает тред", async (t) => {
  const { bb, sdk } = fixture(t);
  await assert.rejects(readContext(bb, "t", AbortSignal.abort()), { name: "AbortError" });
  assert.equal(sdk.calls.length, 0);
});

test("все страницы диалога без служебных сообщений и дублей загруженных вложений", async (t) => {
  const attachments = {
    localFiles: 1, localFilePaths: ["file1"], localFileDetails: [{ name: "note.md", path: "file1" }],
    localImages: 1, localImagePaths: ["image/pic.jpg"], webImages: 0,
  };
  const { bb, sdk } = fixture(t, [
    { attachments }, { initiator: "system", text: "система" }, { initiator: "agent", text: "другой агент" },
    { turnRequest: { status: "rejected" }, text: "отклонено" },
    ...Array.from({ length: 42 }, (_, i) => ({ role: "assistant", text: `Ответ ${i}` })),
    { attachments, text: "Вопрос 2" },
  ]);
  const result = await readContext(bb, "t");
  assert.equal(result.messages, 44);
  assert.equal(sdk.callsTo("threads.message").length, 3);
  assert.doesNotMatch(result.history, /система|другой агент|отклонено/);
  assert.match(result.history, /Вопрос[\s\S]*Ответ 0[\s\S]*Ответ 41[\s\S]*Вопрос 2/);
  assert.deepEqual(result.attachments, [
    { name: "note.md", data: Buffer.from("file1") }, { name: "pic.jpg", data: Buffer.from("image/pic.jpg") },
  ]);
});

test("опасные пути и утраченные вложения не превращаются в неполный снимок", async (t) => {
  const mention = (path: string) => ({ mentions: [{ resource: { kind: "attachment", path, label: "doc" } }] });
  const unsafe = fixture(t, [mention("../test")]);
  await assert.rejects(readContext(unsafe.bb, "t"), /недоступно/);
  assert.equal(unsafe.sdk.callsTo("projects.attachments.read").length, 0);
  const missing = fixture(t, [mention("deleted")]);
  missing.sdk.stub("projects.attachments.read", async () => { throw new Error("not found"); });
  await assert.rejects(readContext(missing.bb, "t"), /Не удалось прочитать вложение/);
});
