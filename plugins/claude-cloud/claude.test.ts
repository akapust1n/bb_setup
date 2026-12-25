import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { launchClaude } from "./claude";

const url = "https://claude.ai/code/session_test123";
const downEnter = "\x1b[B\r";
const trust = (cwd: string) => [
  "\x1b[1mTrust this folder?\x1b[0m", " │ " + cwd,
  " Files here can run code without asking.", " ❯ No, exit",
  " Yes, I trust this folder", " enter to confirm · esc to cancel",
].join("\r\n");
const upload = (cwd: string) => [
  "Upload this repository to Anthropic?", " │ " + cwd,
  " This cloud session isn't starting from GitHub, so Claude Code would upload your local repository instead, including unpushed commits and uncommitted changes to tracked files.",
  " ❯ No, don't start the session", " Yes, upload it and don't ask again for this repository",
  " enter to confirm · esc to cancel",
].join("\r\n");

type Screen = string | ((cwd: string) => string);

// Экраны меняются только после нажатия клавиш. Последний экран завершает процесс.
// Скрипт запуска читаем как обычный файл, не исполняя ни оболочку, ни Claude Code.
function fixture(t: TestContext, screens: Screen[], exitCode = 0) {
  const base = mkdtempSync(join(tmpdir(), "bb-cloud-cli-"));
  const cwd = join(base, "workspace");
  mkdirSync(cwd);
  const terminal = { id: "term_test", hostId: "primary", status: "running", initialCwd: cwd };
  const calls = { script: "", path: "", permissions: 0, created: 0, closed: 0, keys: [] as string[] };
  const chunks: { dataBase64: string; seq: number }[] = [];
  let current = -1;
  function advance() {
    const frame = screens[++current];
    assert.notEqual(frame, undefined);
    const text = "\x1b[2J" + (typeof frame === "string" ? frame : frame(cwd)) + "\r\n";
    for (const part of [text.slice(0, 14), text.slice(14)]) {
      chunks.push({ dataBase64: Buffer.from(part).toString("base64"), seq: chunks.length });
    }
  }

  const { bb, harness } = createFakePluginHost({
    pluginId: "claude-cloud",
    sdk: {
      system: { config: () => ({ primaryHostId: "primary" }) },
      terminals: {
        async create({ scope, start }) {
          calls.created++;
          assert.deepEqual(scope, { kind: "host_path", hostId: "primary", cwd });
          assert.ok(start?.mode === "argv");
          assert.equal(start.argv.length, 2);
          assert.equal(start.argv[0], "/bin/sh");
          calls.path = start.argv[1];
          calls.script = readFileSync(calls.path, "utf8");
          calls.permissions = statSync(calls.path).mode & 0o077;
          advance();
          return terminal;
        },
        async output({ terminalId, sinceSeq = 0 }) {
          assert.equal(terminalId, terminal.id);
          const exited = current === screens.length - 1;
          return {
            chunks: chunks.slice(sinceSeq), nextSeq: chunks.length, truncated: false,
            status: exited ? "exited" : "running", exitCode: exited ? exitCode : null,
            closeReason: exited ? "process-exit" : null,
          };
        },
        async input({ terminalId, dataBase64 }) {
          assert.equal(terminalId, terminal.id);
          calls.keys.push(Buffer.from(dataBase64, "base64").toString());
          advance();
          return terminal;
        },
        async close({ terminalId }) {
          assert.equal(terminalId, terminal.id);
          calls.closed++;
          return { ...terminal, status: "exited", closeReason: "user" };
        },
      },
    },
  });
  t.after(async () => {
    await harness.lifecycle.dispose();
    rmSync(base, { recursive: true, force: true });
  });
  return { calls, base, run: (prompt = "", signal = t.signal) => launchClaude(bb, cwd, prompt, signal) };
}

test("Для каждого экрана CLI требуется отдельное подтверждение", { timeout: 6000 }, async t => {
  const { calls, run } = fixture(t, [trust, upload, "View: \x1b[32m" + url + "?from=cli&m=0\x1b[0m"]);
  const session = run();
  assert.deepEqual(await session.next(), { done: false, value: "trust" });
  assert.deepEqual(calls.keys, []);
  assert.deepEqual(await session.next(), { done: false, value: "upload" });
  assert.deepEqual(calls.keys, [downEnter]);
  assert.deepEqual(await session.next(), { done: true, value: url });
  assert.deepEqual(calls.keys, [downEnter, downEnter]);
  assert.equal(calls.created, 1);
  assert.equal(calls.closed, 1);
});

test("Скрипт лежит за пределами снимка и изолирует окружение и текст задания", async t => {
  const { calls, base, run } = fixture(t, ["View: " + url]);
  const prompt = "Прочти 'пример' $(echo unsafe) \"текст\"\nВторая строка";
  assert.deepEqual(await run(prompt).next(), { done: true, value: url });
  assert.equal(dirname(calls.path), base);
  assert.equal(calls.permissions, 0);
  for (const part of ["env -i ", "CCR_FORCE_BUNDLE=1", "claude --cloud ", "session/conversation.md", "session/files/", "repos/"])
    assert.ok(calls.script.includes(part), "Не найдено " + part);
  assert.ok(!/BB_THREAD_TOKEN|GIT_INDEX_FILE|CLAUDE_CODE_OAUTH_TOKEN|ANTHROPIC_API_KEY/.test(calls.script));
  // Проверяем экранирование одинарной кавычки без передачи команды оболочке.
  assert.ok(calls.script.replaceAll("'\\''", "'").replaceAll("'\"'\"'", "'").includes(prompt));
  assert.ok(!calls.script.includes(prompt));
  assert.deepEqual(calls.keys, []);
});

test("Запрос загрузки может быть первым, поддерживается ссылка cse", async t => {
  const link = "https://claude.ai/code/cse_01Abc123";
  const { calls, run } = fixture(t, [upload, "View: " + link]);
  const session = run();
  assert.equal((await session.next()).value, "upload");
  assert.deepEqual(calls.keys, []);
  assert.deepEqual(await session.next(), { done: true, value: link });
  assert.deepEqual(calls.keys, [downEnter]);
});

test("Чужая папка и неизвестное подтверждение не получают ввод", { timeout: 6000 }, async t => {
  for (const screen of [trust("/tmp/different"), upload("/tmp/different"),
    (cwd: string) => trust(cwd + "-other"), "Continue?\r\n ❯ No\r\n Yes\r\n enter to confirm"]) {
    const { calls, run } = fixture(t, [screen, "View: " + url]);
    await assert.rejects(run().next());
    assert.deepEqual(calls.keys, []);
    assert.equal(calls.closed, 1);
  }
});

test("Повторный запрос на загрузку останавливает отправку без второго ввода", async t => {
  const { calls, run } = fixture(t, [upload, upload, "View: " + url]);
  const session = run();
  assert.equal((await session.next()).value, "upload");
  await assert.rejects(session.next());
  assert.deepEqual(calls.keys, [downEnter]);
  assert.equal(calls.closed, 1);
});

test("После отмены при ожидании разрешения на загрузку терминал закрывается", async t => {
  const { calls, run } = fixture(t, [trust, upload, "View: " + url]);
  const session = run();
  await session.next();
  assert.equal((await session.next()).value, "upload");
  await session.return("");
  assert.equal(calls.closed, 1);
  assert.deepEqual(calls.keys, [downEnter]);
  const aborted = AbortSignal.abort();
  await assert.rejects(run("", aborted).next());
  assert.equal(calls.created, 1);
});

test("Отбрасываются посторонние адреса, посторонние пути и неоднозначный результат", async t => {
  for (const output of [
    "http://claude.ai/code/session_test", "https://claude.ai.example/code/session_test",
    "https://example.org/?next=" + url, "https://claude.ai/code/session_",
    url + "/other", url + "%2Fother", url + "@example.org", url + "\n" + url + "2", "ok",
  ]) {
    const { run } = fixture(t, [output]);
    await assert.rejects(run().next());
  }
});

test("Ошибка CLI важнее найденной ссылки и не раскрывает аргументы или вывод", async t => {
  const { run, calls } = fixture(t, ["Not logged in: SECRET " + url], 1);
  await assert.rejects(run("PRIVATE").next(), (error: Error) => {
    assert.match(error.message, /входа/);
    assert.doesNotMatch(String(error.stack), /SECRET|PRIVATE|session_/);
    return true;
  });
  assert.equal(calls.closed, 1);
});

test("Слишком большой вывод прерывает отправку даже при наличии ссылки", async t => {
  const { run, calls } = fixture(t, ["a".repeat(140000) + "\r\nView: " + url]);
  await assert.rejects(run().next(), /слишком большой/);
  assert.equal(calls.closed, 1);
});

test("Просроченное ожидание следующего экрана не даёт согласия на загрузку", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { run, calls } = fixture(t, [trust, cwd => {
    t.mock.timers.tick(120_001);
    return upload(cwd);
  }, "View: " + url]);
  const session = run();
  assert.equal((await session.next()).value, "trust");
  await assert.rejects(session.next(), /две минуты/);
  assert.deepEqual(calls.keys, [downEnter]);
  assert.equal(calls.closed, 1);
});
