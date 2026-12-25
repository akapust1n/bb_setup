import { randomUUID } from "node:crypto";
import { defineRpcContract, experimental_PluginRpcRefusal as Refusal, type BbPluginApi,
  type ExperimentalPluginRpcHandlerContext as Caller } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { readContext } from "./context";
import { launchClaude, type Confirmation } from "./claude";
import { buildSnapshot, snapshotFolder, type Snapshot } from "./snapshot";
import { redact } from "./privacy";

const token = z.string().uuid();
const thread = z.object({ threadId: z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/) }).strict();
const cloudUrl = z.string().regex(/^https:\/\/claude\.ai\/code\/(?:session|cse)_[a-zA-Z0-9_-]+$/);
const preview = z.object({
  token, expiresAt: z.number(), previousUrl: cloudUrl.nullable(),
  roots: z.array(z.object({ name: z.string(), files: z.number() })),
  files: z.number(), bytes: z.number(), messages: z.number(), attachments: z.number(), excluded: z.number(),
});
export type Preview = z.infer<typeof preview>;
const consent = z.enum(["trust","upload"]);
const step = z.union([z.object({url:cloudUrl}), z.object({confirm:consent,folder:z.string()})]);
export const rpcContract = defineRpcContract({
  prepare: { input: thread, output: preview },
  previous: { input: thread, output: z.object({ url: cloudUrl.nullable() }) },
  inspect: {
    input: z.object({ token, kind: z.enum(["files", "excluded", "history"]), offset: z.number().int().nonnegative() }).strict(),
    output: z.object({ text: z.string(), next: z.number().nullable() }),
  },
  discard: { input: z.object({ token }).strict(), output: z.object({ ok: z.boolean() }) },
  send: {
    input: z.object({ token, prompt: z.string().trim().max(4000) }).strict(),
    output: step,
  },
  confirm: {
    input: z.object({token, confirm:consent}).strict(),
    output: step,
  },
});

const ttl = 15 * 60_000;
type Prepared = {
  owner: string;
  threadId: string;
  expiresAt: number;
  timer: NodeJS.Timeout;
  snapshot: Snapshot;
};

function client(ctx: Caller) {
  if (ctx.experimental_caller.kind !== "client")
    throw new Refusal({ code: "forbidden", message: "Откройте Claude Cloud из треда bb." });
  return ctx.experimental_user.id;
}

function refusal(error: unknown) {
  if (error instanceof Refusal) return error;
  const cause = error as NodeJS.ErrnoException;
  return new Refusal({ code: "invalid", message: cause?.path
    ? "Не удалось прочитать или записать файлы снимка. Проверьте доступ к папкам и свободное место."
    : cause?.message || "Не удалось подготовить сессию Claude Cloud." });
}

async function* transfer(bb: BbPluginApi, archive: Buffer, prompt: string, signal: AbortSignal) {
  for await (const folder of snapshotFolder(archive, signal)) {
    const cli = launchClaude(bb,folder,prompt,signal);
    try {
      for (;;) {
        const next = await cli.next();
        if (next.done) return next.value;
        yield {confirm:next.value,folder};
      }
    } finally { await cli.return(""); }
  }
  throw new Error("Не удалось подготовить временную папку.");
}

type Transfer = {
  owner: string;
  threadId: string;
  controller: AbortController;
  cli: ReturnType<typeof transfer>;
  waiting?: Confirmation;
  timer?: NodeJS.Timeout;
};

export default function plugin(bb: BbPluginApi) {
  const snapshots = new Map<string, Prepared>();
  const sending = new Map<string, Transfer>();
  let preparing = 0;
  const key = (user: string, threadId: string) => `last:${user}:${threadId}`;
  async function previous(user: string, threadId: string) {
    const value = await bb.storage.kv.get<string>(key(user, threadId));
    return cloudUrl.safeParse(value).data ?? null;
  }
  function remove(id: string) {
    clearTimeout(snapshots.get(id)?.timer);
    snapshots.delete(id);
  }
  function lookup(id: string, ctx: Caller) {
    const item = snapshots.get(id);
    if (!item || item.owner !== client(ctx) || item.expiresAt <= Date.now()) {
      throw new Refusal({ code: "not_found", message: "Снимок уже использован или устарел. Подготовьте новый." });
    }
    return item;
  }
  async function cancel(token: string, task: Transfer) {
    clearTimeout(task.timer);
    task.controller.abort();
    sending.delete(token);
    await task.cli.return("");
  }

  async function advance(token: string, task: Transfer, ctx: Caller) {
    clearTimeout(task.timer);
    task.waiting = undefined;
    const onDisconnect = () => task.controller.abort();
    ctx.experimental_signal.addEventListener("abort", onDisconnect, {once:true});
    try {
      ctx.experimental_signal.throwIfAborted();
      const result = await task.cli.next();
      if (result.done) {
        sending.delete(token);
        const url = result.value;
        await bb.storage.kv.set(key(task.owner,task.threadId),url).catch(() => {
          bb.log.warn("Could not save Claude Cloud link");
        });
        return {url};
      }
      task.controller.signal.throwIfAborted();
      task.waiting = result.value.confirm;
      task.timer = setTimeout(() => {
        void cancel(token,task).catch(() => bb.log.warn("Could not clean up Claude Cloud session"));
      }, 180_000);
      task.timer.unref();
      return result.value;
    } catch (error) {
      await cancel(token,task);
      throw refusal(error);
    } finally {
      ctx.experimental_signal.removeEventListener("abort", onDisconnect);
    }
  }

  bb.onDispose(async () => {
    for (const id of snapshots.keys()) remove(id);
    await Promise.allSettled([...sending].map(([id, task]) => cancel(id,task)));
  });
  bb.rpc.register(rpcContract, {
    async previous({threadId}, ctx) { return { url: await previous(client(ctx), threadId) }; },
    async prepare({ threadId }, ctx) {
      const owner = client(ctx);
      if (preparing + snapshots.size + sending.size >= 4) {
        throw new Refusal({code: "conflict", message: "Уже открыто несколько снимков. Закройте один из них и повторите попытку."});
      }
      preparing++;
      try {
        const input = await readContext(bb, threadId, ctx.experimental_signal);
        const snapshot = await buildSnapshot(input, ctx.experimental_signal);
        const previousUrl = await previous(owner, threadId);
        ctx.experimental_signal.throwIfAborted();
        const token = randomUUID();
        const expiresAt = Date.now() + ttl;
        const timer = setTimeout(() => remove(token), ttl);
        timer.unref();
        snapshots.set(token, {owner, threadId, snapshot, timer, expiresAt});
        return {
          token, expiresAt, previousUrl, roots: snapshot.roots,
          files: snapshot.entries.length, bytes: snapshot.archive.length, messages: snapshot.messages,
          attachments: snapshot.attachments, excluded: snapshot.omitted.length,
        };
      } catch (error) { throw refusal(error); }
      finally { preparing--; }
    },
    inspect({ token, kind, offset }, ctx) {
      const { snapshot } = lookup(token, ctx);
      const data = kind === "files" ? snapshot.entries : kind === "excluded" ? snapshot.omitted : snapshot.history;
      let end = offset + (typeof data === "string" ? 16000 : 150);
      if (typeof data === "string" && /[\uD800-\uDBFF]/.test(data.charAt(end - 1))) end++;
      const page = data.slice(offset, end);
      return {text: typeof page === "string" ? page : page.join("\n"), next: end < data.length ? end : null};
    },
    async discard({token}, ctx) {
      const owner = client(ctx);
      if (snapshots.get(token)?.owner === owner) remove(token);
      const task = sending.get(token);
      if (task?.owner === owner) await cancel(token,task);
      return {ok:true};
    },
    async send({token,prompt}, ctx) {
      const {owner,threadId,snapshot} = lookup(token,ctx);
      remove(token);
      if ([...sending.values()].some(t => t.threadId === threadId))
        throw new Refusal({code:"conflict", message:"Этот тред уже отправляется."});
      if (redact(prompt) !== prompt)
        throw new Refusal({code:"invalid", message:"В задании найден возможный секрет. Удалите его перед отправкой."});
      const controller = new AbortController();
      const task = {owner,threadId,controller,cli:transfer(bb,snapshot.archive,prompt,controller.signal)};
      sending.set(token,task);
      return advance(token,task,ctx);
    },
    async confirm({token,confirm},ctx) {
      const task = sending.get(token);
      if (!task || task.owner !== client(ctx) || task.waiting !== confirm)
        throw new Refusal({code:"conflict",message:"Запрос подтверждения устарел или уже обработан."});
      return advance(token,task,ctx);
    },
  });
}
