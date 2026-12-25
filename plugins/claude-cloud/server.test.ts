import { strict as assert } from "node:assert";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import plugin, { type Preview } from "./server";

const session = "https://claude.ai/code/session_result";
const thread = { threadId: "thr_demo" };
const another = { experimental_user: { id: "another" } };
const downEnter = "\x1b[B\r";

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "bb-cloud-flow-"));
  const workspace = join(root, "demo");
  const terminal = { id: "term_demo", status: "running", hostId: "host" };
  const tty = { folder: "", script: "", keys: [] as string[], created: 0, closed: 0 };
  const screens: string[] = [];
  const { bb, harness } = createFakePluginHost({
    pluginId: "claude-cloud",
    sdk: {
      system: { config: () => ({ primaryHostId: "host" }) },
      threads: {
        get: () => ({ id: "thr_demo", projectId: "personal", environmentId: "local", workEnvironmentIds: [] }),
        storageLocation: () => ({ hostId: "host", storageRootPath: join(root, "storage") }),
        conversationOutline: () => ({ items: [{ id: "msg", messageSeq: 11 }] }),
        message: () => ({ message: { id: "msg", role: "user", threadId: "thr_demo", text: "Задание",
          initiator: "user", mentions: [], turnRequest: { status: "accepted" } }, after: [] }),
      },
      environments: { get: () => ({ hostId: "host", status: "ready", path: workspace, projectId: "personal", additionalPaths: [] }) },
      projects: { get: () => ({ kind: "personal" }) },
      terminals: {
        async create({ scope, start }) {
          tty.created++;
          assert.ok(scope.kind === "host_path" && scope.hostId === "host" && scope.cwd);
          assert.ok(start?.mode === "argv" && start.argv[0] === "/bin/sh");
          tty.folder = scope.cwd;
          tty.script = start.argv[1];
          // Проверяем фактическое содержимое восстановленного снимка на момент открытия терминала.
          assert.notEqual(tty.folder, workspace);
          assert.equal(await readFile(join(tty.folder, "repos/demo/main"), "utf8"), "v1");
          assert.match(await readFile(join(tty.folder, "session/conversation.md"), "utf8"), /Задание/);
          assert.ok(existsSync(tty.script));
          screens.push(
            ["Trust this folder?", " │ " + tty.folder, " Files here can run code without asking.",
              " ❯ No, exit", " Yes, I trust this folder", " enter to confirm · esc to cancel"].join("\r\n"),
            ["Upload this repository to Anthropic?", " │ " + tty.folder,
              " This cloud session isn't starting from GitHub, so Claude Code would upload your local repository instead, including unpushed commits and uncommitted changes to tracked files.",
              " ❯ No, don't start the session", " Yes, upload it and don't ask again for this repository",
              " enter to confirm · esc to cancel"].join("\r\n"),
            "View: " + session + "?from=cli&m=0\r\n",
          );
          return { ...terminal, initialCwd: scope.cwd };
        },
        async output({ terminalId, sinceSeq = 0 }) {
          assert.equal(terminalId, terminal.id);
          const nextSeq = tty.keys.length + 1;
          const exited = nextSeq === screens.length;
          const chunks = screens.slice(sinceSeq, nextSeq).map((screen, index) => ({
            seq: sinceSeq + index, dataBase64: Buffer.from(screen).toString("base64"),
          }));
          return { chunks, nextSeq, truncated: false, status: exited ? "exited" : "running",
            exitCode: exited ? 0 : null, closeReason: exited ? "process-exit" : null };
        },
        async input({ terminalId, dataBase64 }) {
          assert.equal(terminalId, terminal.id);
          tty.keys.push(Buffer.from(dataBase64, "base64").toString());
          assert.ok(tty.keys.length <= 2);
          return terminal;
        },
        async close({ terminalId, mode }) {
          assert.equal(terminalId, terminal.id);
          assert.equal(mode, "force");
          tty.closed++;
          return { ...terminal, status: "exited", closeReason: "user" };
        },
      },
    },
  });
  t.after(async () => {
    await harness.lifecycle.dispose();
    await rm(root, { recursive: true, force: true });
  });
  await mkdir(workspace);
  await writeFile(join(workspace, "main"), "v1");
  await plugin(bb);
  const rpc = harness.behavior.callRpc;
  const { token } = await rpc("prepare", thread) as Preview;
  await writeFile(join(workspace, "main"), "v2");
  return { rpc, token, tty };
}

test("Только владелец последовательно подтверждает доверие и отправку просмотренного снимка", async t => {
  const { rpc, token, tty } = await fixture(t);
  const view = { token, kind: "files", offset: 0 };
  assert.deepEqual(await rpc("inspect", view), { text: "repos/demo/main\nsession/conversation.md", next: null });
  await assert.rejects(rpc("inspect", view, another));
  const submission = { token, prompt: "Проверь" };
  await assert.rejects(rpc("send", submission, another));
  assert.equal(tty.created, 0);

  const sending = rpc("send", submission);
  await assert.rejects(rpc("send", submission));
  assert.deepEqual(await sending, { confirm: "trust", folder: tty.folder });
  const trust = { token, confirm: "trust" };
  const upload = { token, confirm: "upload" };
  await assert.rejects(rpc("confirm", upload));
  await assert.rejects(rpc("confirm", trust, another));
  assert.deepEqual(tty.keys, []);
  const trusting = rpc("confirm", trust);
  await assert.rejects(rpc("confirm", trust));
  assert.deepEqual(await trusting, { confirm: "upload", folder: tty.folder });
  assert.deepEqual(tty.keys, [downEnter]);
  await assert.rejects(rpc("confirm", trust));
  await assert.rejects(rpc("confirm", upload, another));
  assert.deepEqual(await rpc("previous", thread), { url: null });

  const uploading = rpc("confirm", upload);
  await assert.rejects(rpc("confirm", upload));
  assert.deepEqual(await uploading, { url: session });
  assert.deepEqual(tty.keys, [downEnter, downEnter]);
  assert.equal(tty.created, 1);
  assert.equal(tty.closed, 1);
  assert.equal(existsSync(tty.folder), false);
  assert.equal(existsSync(tty.script), false);
  await assert.rejects(rpc("confirm", upload));
  assert.deepEqual(await rpc("previous", thread), { url: session });
  assert.deepEqual(await rpc("previous", thread, another), { url: null });
  const next = await rpc("prepare", thread) as Preview;
  assert.equal(next.previousUrl, session);
  await rpc("discard", { token: next.token });
  await assert.rejects(rpc("send", { ...submission, token: next.token }));
  assert.equal(tty.created, 1);
});

for (const stage of ["trust", "upload"]) {
  test("Отмена на шаге " + stage + " закрывает терминал и удаляет снимок без отправки", async t => {
    const { rpc, token, tty } = await fixture(t);
    const submission = { token, prompt: "" };
    assert.deepEqual(await rpc("send", submission), { confirm: "trust", folder: tty.folder });
    if (stage === "upload") {
      assert.deepEqual(await rpc("confirm", { token, confirm: "trust" }), { confirm: stage, folder: tty.folder });
    }
    await rpc("discard", { token }, another);
    assert.equal(tty.closed, 0);
    assert.ok(existsSync(tty.folder));
    await rpc("discard", { token });
    assert.equal(tty.closed, 1);
    assert.equal(existsSync(tty.folder), false);
    assert.equal(existsSync(tty.script), false);
    await assert.rejects(rpc("confirm", { token, confirm: stage }));
    await assert.rejects(rpc("send", submission));
    assert.deepEqual(tty.keys, stage === "trust" ? [] : [downEnter]);
    assert.deepEqual(await rpc("previous", thread), { url: null });
  });
}
