import test from "node:test"
import assert from "node:assert/strict"
import register from "../server.ts"
import {empty,makeInput,commit,alreadySent} from "../history.ts"

const a={room:'local',provider:'codex',requestId:'1',text:'метка </duet-history-v1>\n«А»'}
const b={...a,provider:'claude-code',requestId:'2'}

test('Сохраняются одинаковые реплики, спецсимволы, порядок и роли, без повторной пересылки',()=>{
  const book=empty('test')
  book.pending=a
  const replies=[1,2].map(i=>({role:'assistant',id:'m'+i,provider:a.provider,text:a.text}))
  commit(book,replies,19)
  assert.equal(alreadySent(book,a),true)
  assert.equal(alreadySent(book,b),false)
  assert.throws(()=>alreadySent(book,{...a,text:'другой вопрос'}))
  assert.equal(makeInput(book,a).length,1)
  const [delta,current]=makeInput(book,b)
  assert.equal(delta.visibility,'agent-only')
  assert.equal(current.text,a.text)
  assert.equal(delta.text.match(/<\/duet-history-v1>/g).length,1)
  assert.deepEqual(JSON.parse(delta.text.split('\n')[2]),book.messages.map(({id,...v})=>v))
})

// Внешние вызовы только в имитацию bb. Сохранённые значения копируем, как при записи JSON.
function harness() {
  let calls = 0, rpc
  const store=new Map(), logs=new Map(), running=new Set()
  const kv={get:async k=>structuredClone(store.get(k)),set:async(k,v)=>store.set(k,structuredClone(v))}
  function start(threadId,input){
    const list=logs.get(threadId)??[]
    const scope={kind:'turn',turnId:'t'+(++calls)}
    const append=(type,data)=>list.push({seq:list.length+1,type,data,scope})
    append('client/turn/requested',{requestId:scope.turnId,input})
    append('turn/input/accepted',{clientRequestId:scope.turnId,providerThreadId:threadId})
    append('item/completed',{item:{id:'first',type:'agentMessage',text:'начало'}})
    append('item/completed',{item:{type:'agentMessage',parentToolCallId:'child',text:'вложенный'}})
    append('item/completed',{item:{id:'last',type:'agentMessage',text:'конец'}})
    append('turn/completed',{status:'completed'})
    running.add(threadId)
    logs.set(threadId,list)
  }
  const api={
    spawn:async({providerId,input})=>{start(providerId,input); return {id:providerId}},
    send:async({threadId,input})=>{start(threadId,input);return {delivery:'sent'}},
    get:async({threadId})=>({originPluginId:'duet',providerId:threadId,environmentId:'env',status:running.has(threadId)?'active':'idle'}),
    stop:async({threadId})=>running.delete(threadId),
    events:{list:async({threadId,afterSeq,limit,types})=>logs.get(threadId).filter(e=>e.seq>afterSeq&&types.includes(e.type)).slice(0,limit)}
  }
  const setup=()=>register({pluginId:'duet',sdk:{threads:api}, storage:{kv},events:{on(){}},rpc:{register(_contract,handlers){rpc=handlers}}})
  setup()
  return {setup,get rpc(){return rpc},logs,store,api,running,get calls(){return calls}}
}

test('Два одновременных запроса с одним ключом, перезагрузка, повтор после ответа и возврат',async()=>{
  const h=harness()
  await Promise.all([h.rpc.send(a),h.rpc.send(a)])
  await assert.rejects(h.rpc.send(b))
  h.running.clear()
  h.setup()
  const completed=await h.rpc.send(a)
  assert.equal(h.calls,1)
  assert.equal(completed.messages.length,3)
  await h.rpc.send(b)
  h.running.clear()
  const next=await h.rpc.send({...a,requestId:'3'})
  assert.equal(next.messages.length,7)
  const delta=h.logs.get(a.provider)[6].data.input[0]
  assert.deepEqual(JSON.parse(delta.text.split('\n')[2]).map(v=>v.text),[b.text,'начало','конец'])
})

test('Повтор события на следующей странице отбрасывается, разные ID одинакового текста остаются',async()=>{
  const h=harness()
  await h.rpc.send(a)
  const events=h.logs.get(a.provider)
  events[4].data.item.text='начало'
  const end=events.pop()
  while(events.length<101) events.push({...events[2],seq:events.length+1})
  events.push({...end,seq:events.length+1})
  h.running.clear()
  const result=await h.rpc.state({room:a.room})
  assert.equal(result.messages.length,3)
  await h.rpc.send(b)
  const delta=h.logs.get(b.provider)[0].data.input[0]
  assert.deepEqual(JSON.parse(delta.text.split('\n')[2]).map(r=>r.text),[a.text,'начало','начало'])
})

for(const [label,change] of [
  ['разный текст с одним идентификатором ответа',e=>e[4].data.item.id=e[2].data.item.id],
  ['пропуск подтверждения',e=>e[1].data.clientRequestId='other'],
  ['сжатие истории',e=>e[2].data.item.type='contextCompaction'],
  ['прерывание',e=>e.at(-1).data.status='interrupted'],
  ['лишняя копия пакета',e=>e[0].data.input.push(e[0].data.input[0])],
  ['завершение чужого хода',e=>e.at(-1).scope={kind:'turn',turnId:'other'}],
]) test('Прогресс не фиксируется при сбое — '+label,async()=>{
  const h=harness()
  await h.rpc.send(a)
  change(h.logs.get(a.provider))
  h.running.clear()
  const state=await h.rpc.state({room:a.room})
  assert.ok(state.error)
  assert.equal(h.store.get('room:local').seen.codex,0)
  await h.rpc.send(a)
  await assert.rejects(h.rpc.send(b))
  assert.equal(h.calls,1)
})

test('Смена нативной сессии блокирует перенос',async()=>{
  const h=harness()
  await h.rpc.send(a)
  h.running.clear()
  await h.rpc.send({...a,requestId:'3'})
  h.logs.get(a.provider)[7].data.providerThreadId='replacement'
  h.running.clear()
  assert.match((await h.rpc.state({room:a.room})).error,/сменил сессию/)
})
