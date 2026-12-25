import { strict as assert } from "node:assert";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildSnapshot, snapshotFolder } from "./snapshot";
import { hasSecret, redact, skipReason } from "./privacy";

async function withSnapshot<T>(archive: Buffer, signal: AbortSignal, send: (cwd: string) => Promise<T>) {
  for await (const cwd of snapshotFolder(archive,signal)) return await send(cwd);
  throw new Error("Нет временной папки");
}

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", ["-c","core.hooksPath=/dev/null","-c","user.name=Test",
    "-c","user.email=test@localhost", ...args], {cwd, encoding:"utf8",
    env: {PATH: process.env.PATH, GIT_CONFIG_GLOBAL:"/dev/null", GIT_CONFIG_NOSYSTEM:"1"}});
}
const sample = {
  history:"## Пользователь\n\nОбнови два проекта", messages:1, attachments:[], storageRoot:null,
};
const signal = new AbortController().signal;

test("Снимок объединяет вложенные репозитории, внешние папки, историю и вложения без доступа к VPN", async t => {
  const temp = await mkdtemp(join(tmpdir(),"bb-test-"));
  t.after(() => rm(temp, {recursive:true,force:true}));
  const root = join(temp, "code");
  const docs = join(temp, "team", "code");
  const storage = join(temp, "storage");
  await mkdir(join(storage, "Attachments"), {recursive:true});
  await mkdir(docs,{recursive:true});
  await mkdir(root);
  await writeFile(join(storage,"Attachments","partial"), "x");
  await writeFile(join(storage,"notes.md"),"notes");
  git(root,"init","-q");
  git(root,"remote","add","origin","ssh://internal.invalid:7999/private.git");
  await writeFile(join(root,"main.ts"), "old");
  await writeFile(join(root,".env"), "do not share");
  await writeFile(join(root,"deleted"),"x");
  git(root,"add",".");
  git(root,"commit","-qm","Исходный коммит");
  await rm(join(root,"deleted"));
  await writeFile(join(root,"main.ts"),"staged");
  git(root,"add","main.ts");
  await writeFile(join(root,"main.ts"),"unsaved");
  await writeFile(join(root,".gitignore"),"ignore.log\n");
  await writeFile(join(root,"ignore.log"),"x");
  await writeFile(join(root,"new file.txt"),"new");
  await writeFile(join(root,".gitattributes"),"*.txt text eol=lf\n");
  await writeFile(join(root,"crlf.txt"),"new\r\n");
  await symlink(join(root,".env"), join(root,"link"));
  const sub = join(root,"sub");
  git(root,"init","-q",sub);
  await writeFile(join(sub,"nested"),"ok");
  await writeFile(join(docs,"guide.md"),"data");
  await writeFile(join(docs,".gitignore"),"local/\n");
  await mkdir(join(docs,"local"));
  await writeFile(join(docs,"local","omit"),"data");
  const status = git(root,"status","--porcelain");
  const secret = "glpat-" + "x".repeat(22);
  await writeFile(join(docs,"private.txt"),secret);
  const snap = await buildSnapshot({...sample, roots:[root,docs,storage],storageRoot:storage,
    history:sample.history + " " + secret, attachments:[
      {name:"../foo.txt",data:Buffer.from("attachment")},
      {name:"foo.txt",data:Buffer.from("second")},
      {name:"test.key",data:Buffer.from("sensitive")},
    ]}, signal);
  assert.equal(git(root,"status","--porcelain"), status);
  assert.equal(snap.history.includes(secret),false);
  assert.equal(snap.attachments,2);
  assert.deepEqual(snap.roots.map(r=>r.name),["code","code-2","storage"]);
  assert.equal(snap.omitted.length,4);
  assert(snap.entries.includes("repos/code/sub/nested"));
  assert(snap.entries.includes("repos/storage/notes.md"));
  assert(snap.entries.includes("repos/code-2/guide.md"));
  assert(snap.entries.includes("repos/code/new file.txt"));
  assert(!snap.entries.some(path => /deleted|ignore.log|local\/omit|partial|\.env|\.key|private.txt|\/link$/.test(path)));
  await writeFile(join(root,"main.ts"),"changed after preview");
  let temporary = "";
  await withSnapshot(snap.archive, signal, async cwd => {
    temporary = cwd;
    assert.equal(git(cwd,"remote"),"");
    assert.equal(git(cwd,"rev-list","--all","--count").trim(),"1");
    assert.equal(git(cwd,"status","--porcelain"),"");
    assert.deepEqual(git(cwd,"ls-files","-z").split("\0").filter(Boolean).sort(),snap.entries);
    assert.equal(await readFile(join(cwd,"repos/code/main.ts"),"utf8"),"unsaved");
    assert.equal(await readFile(join(cwd,"repos/code/crlf.txt"),"utf8"),"new\r\n");
    assert.equal(await readFile(join(cwd,"session/conversation.md"),"utf8"),snap.history);
    assert.equal(await readFile(join(cwd,"session/files/foo-2.txt"),"utf8"),"second");
  });
  await assert.rejects(access(temporary));
});

test("Прерывание загрузки удаляет распакованную копию",async () => {
  const snap = await buildSnapshot({...sample, roots:[],storageRoot:"/несуществующий-каталог"},signal);
  let temporary = "";
  await assert.rejects(withSnapshot(snap.archive,signal,async cwd => {
    temporary = cwd;
    throw new Error("Отмена");
  }),/Отмена/);
  await assert.rejects(access(temporary));
});

test("Секреты в сообщениях и типичные файлы с ключами отсеиваются", () => {
  for(const path of [".env.local","a/.env","a/id_rsa","test.pem","team.ovpn","sub/.aws/config",".npmrc","secrets.json"]) {
    assert(skipReason(path),path);
  }
  assert.equal(skipReason(".env.example"),undefined);
  const token = "ghp_" + "a".repeat(28);
  assert.equal(redact("часть " + token + " строки"),"часть [скрыто] строки");
  const sampleValue = "example" + "123";
  assert(!redact("https://user:" + sampleValue + "@git.invalid/test").includes(sampleValue));
  assert(!redact("password = " + sampleValue).includes(sampleValue));
  assert(!redact("API_TOKEN=" + "x".repeat(24)).includes("xxxxxxxx"));
});

test("Имена классов и ссылки на поля с токенами в коде не исключают исходники", () => {
  for (const path of ["Token.cs", "auth.ts", "credentials.go", "tokens.py"]) {
    assert.equal(skipReason(path), undefined);
  }
  assert(!hasSecret(Buffer.from("const token = randomUUID(); const body = { token: preview.token };")));
  assert(hasSecret(Buffer.from('const token = "' + "z".repeat(30) + '";')));
});
