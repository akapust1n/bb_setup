import { defineRpcContract, type BbPluginApi, experimental_PluginRpcRefusal as Refusal } from '@get-bb/plugin-sdk'
import { z } from 'zod'
import { alreadySent, commit, empty, makeInput, type Ledger, type Message, type Request } from './history.ts'
export type { Provider } from './history.ts'

const room = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/)
const provider = z.enum(['codex', 'claude-code'])
const output = z.object({
  room,
  threads: z.object({codex:z.string().optional(), 'claude-code':z.string().optional()}),
  messages: z.array(z.object({role:z.enum(['user','assistant']), provider, text:z.string(), id:z.string()})),
  active: provider.optional(),
  error: z.string().optional()
})
export type RoomView = z.infer<typeof output>
export const rpcContract = defineRpcContract({
  state: { input: z.strictObject({room}), output },
  send: { input: z.strictObject({
    room, provider, text:z.string().min(1).max(16000),
    requestId:z.string().regex(/^[\w-]{1,100}$/)
  }), output },
  stop: { input: z.strictObject({room}), output }
})

function refuse(message: string): never {
  throw new Refusal({code:'conflict',message})
}

// Очередь общая для RPC и уведомлений о завершении. Сеть модели не ждём под блокировкой.
function serialize() {
  const tail = new Map<string, Promise<unknown>>()
  return async function run<T>(key: string, fn: () => Promise<T>) {
    const next = (tail.get(key) ?? Promise.resolve()).then(fn,fn)
    tail.set(key,next)
    try { return await next } finally { if (tail.get(key) === next) tail.delete(key) }
  }
}

export default function plugin(bb: BbPluginApi) {
  const api = bb.sdk.threads
  const kv = bb.storage.kv
  const run = serialize()
  const key = (name:string) => 'room:' + name
  const save = (b:Ledger) => kv.set(key(b.room),b)
  const load = async (name:string) => (await kv.get<Ledger>(key(name))) ?? empty(name)
  const view = (b: Ledger): RoomView => {
    const p = b.pending
    const messages = p ? [...b.messages, {id:p.requestId,provider:p.provider,role:'user' as const,text:p.text}] : b.messages
    return {room:b.room, threads:b.threads, messages, ...(b.error ? {error:b.error} : p ? {active:p.provider} : {})}
  }

  // Читаем исходные события, чтобы не подмешивать сводки инструментов и вложенных агентов.
  async function readTurn(b: Ledger, threadId:string, req:Request) {
    let afterSeq = b.seq[req.provider]
    let count = 0, completed = false
    let turnId: string | undefined
    let requestId: string | undefined
    const replies: Message[] = []
    const repliesById = new Map<string, string>()
    const expected = makeInput(b,req)
    for (;;) {
      const page = await api.events.list({threadId,afterSeq,limit:100,types:[
        'client/turn/requested','turn/input/accepted','item/completed','turn/completed','system/operation'
      ]})
      for (const event of page) {
        afterSeq = event.seq
        if (event.type === 'client/turn/requested') {
          count++
          requestId = event.data.requestId
          const input = event.data.input
          if (input.length !== expected.length || input.some((part, i) =>
            part.type !== 'text' || part.text !== expected[i].text ||
            part.visibility !== ('visibility' in expected[i] ? expected[i].visibility : undefined)
          )) throw new Error('Содержимое запроса в bb отличается от отправленного.')
        }
        if (event.type === 'system/operation') throw new Error('Во время запроса изменилось состояние сессии.')
        if (event.type === 'turn/input/accepted' && requestId && event.data.clientRequestId === requestId) {
          if (turnId || event.scope.kind !== 'turn') throw new Error('Неоднозначный приём сообщения.')
          turnId = event.scope.turnId
          const ids = b.nativeIds ??= {}
          if (ids[req.provider] && ids[req.provider] !== event.data.providerThreadId)
            throw new Error('Провайдер сменил сессию. Полный контекст больше не гарантирован.')
          ids[req.provider] = event.data.providerThreadId
        }
        if (event.type === 'item/completed') {
          const item = event.data.item
          if (item.type === 'contextCompaction') throw new Error('Сессия сжата. Полный контекст больше не гарантирован.')
          if (item.type === 'agentMessage' && !item.parentToolCallId && item.text &&
            event.scope.kind === 'turn' && event.scope.turnId === turnId) {
            // Повтор одного события может иметь другой seq. У разных реплик текст вправе совпадать.
            const previous = repliesById.get(item.id)
            if (previous === item.text) continue
            if (previous !== undefined) throw new Error('У одной реплики обнаружены разные версии текста.')
            repliesById.set(item.id,item.text)
            replies.push({id:threadId+':'+event.seq, provider:req.provider, role:'assistant', text:item.text})
          }
        }
        if (event.type === 'turn/completed' && event.scope.kind === 'turn' && event.scope.turnId === turnId) {
          if (event.data.status !== 'completed') throw new Error('Ответ прерван или завершился ошибкой.')
          completed = true
        }
      }
      if (page.length < 100) break
    }
    if (count !== 1 || !turnId || !completed || replies.length === 0)
      throw new Error('Нет однозначного подтверждения приёма и завершения хода.')
    commit(b,replies,afterSeq)
  }

  async function settle(b: Ledger) {
    const p = b.pending
    if (!p || b.error) return
    const id = b.threads[p.provider]
    if (!id) {
      b.error='После перезапуска не удалось подтвердить создание сессии. Автоповтора нет.'
      await save(b)
      return
    }
    const t = await api.get({threadId:id})
    if (t.status !== 'idle' && t.status !== 'error') return
    try {
      if (t.status === 'error' || t.queuedMessageCount) throw new Error('Ошибка или очередь в нативной сессии. Проверьте её журнал.')
      const staged = structuredClone(b)
      await readTurn(staged,id,p)
      if (Buffer.byteLength(JSON.stringify(staged)) > 220000) throw new Error('Ответ превышает размер комнаты. Полный текст доступен в нативной сессии.')
      Object.assign(b,staged)
      delete b.pending
    } catch (err) {
      b.error = String(err instanceof Error ? err.message : err)
    }
    await save(b)
    // Остановленная среда возобновляется из той же истории при следующей отправке.
    await api.stop({threadId:id}).catch(() => bb.log.warn('Duet: stop failed'))
  }

  async function send(name: string, req: Request) {
    const b = await load(name)
    await settle(b)
    if (alreadySent(b,req)) return view(b)
    if (b.error || b.pending) refuse(b.error || 'Дождитесь ответа.')
    if (!req.text.trim() || req.text.trimStart().startsWith('/')) refuse('Поддерживаются обычные текстовые сообщения.')
    if (Buffer.byteLength(JSON.stringify(b)) > 120000) refuse('Лимит прототипа исчерпан. История не обрезана.')
    let environmentId:string | null = null
    for (const who of ['codex','claude-code'] as const) {
      const threadId = b.threads[who]
      if (!threadId) continue
      const t = await api.get({threadId})
      if (t.originPluginId !== bb.pluginId || t.providerId !== who || t.status !== 'idle' ||
        t.archivedAt || t.queuedMessageCount || !t.environmentId || (environmentId && environmentId !== t.environmentId))
        refuse('Изменилось состояние нативной сессии. Проверьте её перед продолжением.')
      environmentId = t.environmentId
      const extra = await api.events.list({threadId,afterSeq:b.seq[who],types:['client/turn/requested','system/operation','item/completed'],limit:1})
      if (extra.length) refuse('История изменена вне «Дуэта». Автоматическая пересылка остановлена.')
    }

    const input = makeInput(b,req)
    const threadId = b.threads[req.provider]
    const execution = {
      model: req.provider === 'codex' ? 'gpt-6.3-astra' : 'claude-sonnet-5-6',
      permissionMode:'accept-edits' as const, serviceTier:'default', reasoningLevel:'low'
    }
    // Перед отправкой фиксируем намерение. Неизвестную доставку автоматически не повторяем.
    b.pending = req
    await save(b)
    try {
      if (threadId) {
        const sent = await api.send({threadId, input, mode:'start', ...execution})
        if (sent.delivery !== 'sent') throw new Error('Сообщение попало в очередь. Проверьте нативную сессию.')
      } else {
        const created = await api.spawn({
          projectId:'proj_personal', providerId:req.provider, input, ...execution,
          visibility:'hidden', title:'Дуэт · '+name+' · '+req.provider,
          environment:environmentId ? {type:'reuse',environmentId} : {type:'host', workspace:{type:'personal'}}
        })
        b.threads[req.provider]=created.id
        await save(b)
        await kv.set('owner:'+created.id,name)
      }
    } catch(err) {
      b.error = 'Отправка не подтверждена. Автоповтора нет. ' + (err instanceof Error ? err.message : String(err))
      await save(b)
    }
    return view(b)
  }

  bb.rpc.register(rpcContract,{
    state:({room}) => run(room,async () => {
      const b = await load(room)
      await settle(b)
      return view(b)
    }),
    send:({room,...req}) => run(room,() => send(room,req)),
    stop:({room}) => run(room,async () => {
      const b = await load(room)
      await settle(b)
      const id = b.pending && b.threads[b.pending.provider]
      if (id) {
        await api.stop({threadId:id})
        b.error='Остановлено. Частичный ответ в другой чат не передан.'
        await save(b)
      }
      return view(b)
    })
  },{experimental_discoverable:true, experimental_description:'Текстовая переписка в личной папке с одним активным исполнителем.'})

  bb.events.on('experimental_thread.settled',async ({thread}) => {
    if (thread.originPluginId !== bb.pluginId) return
    const room = await kv.get<string>('owner:'+thread.id)
    if (room) await run(room,async () => { await settle(await load(room)) })
  })
}
