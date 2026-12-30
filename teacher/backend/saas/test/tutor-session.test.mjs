import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,example} from './tutor-fixture.mjs'
import {cardFor} from '../tutor/cards.mjs'
import {id} from '../db.mjs'
async function ready(f,k){
  const task=await f.assign(k)
  await f.parent.send('tutorSettings',{student:k.actor,revision:null,mode:'preview',grade:k.grade,minutes:15,confirmed:true})
  return task
}
function hint(k,key,step='ask',extra={}){
  return k.send('tutorCard',{id:key,index:0,repeat:false,previous:null,step,...extra})
}
test('V08 两类追问只用独立示例，不复用当前题或备用答案',()=>{
  for(const key of ['F10','F11']){
    const {input,expected}=example(key)
    const rule=answer=>({kind:'number',unit:'',places:null,answer})
    const card=cardFor(input.grade,{rule:rule(key==='F10'?'30.7':'6'),alt:{rule:rule('12')}})
    assert.equal(card.action,expected.action)
    assert.doesNotMatch(JSON.stringify(card),/30\.7|倒数|12|−6/)
    assert.equal(card.right,key==='F10'?'0.7':'4')
  }
})
test('V08 V09 两台设备先提示后提交标为辅助，追问不计作答。七天复测单独标记',async t=>{
  const f=await fixture(t)
  const {kids:[a,b]}=f,other=await a.login()
  const task=await ready(f,a),before=await f.ledger()
  await assert.rejects(hint(b,task),{status:404})
  await assert.rejects(hint(a,task,'ask',{repeat:true}),{status:404})
  await assert.rejects(hint(a,task,'reply',{choice:'0.7'}),{status:409})
  const question=await hint(a,task)
  assert.equal(question.stage,'ask')
  assert.deepEqual(await hint(other,task),question)
  assert.deepEqual((await other.state()).tutorTools,[{id:task,index:0,repeat:false,after:false,started:true}])
  const example=await hint(a,task,'unsure')
  assert.equal(example.type,'grid')
  assert.doesNotMatch(JSON.stringify(example),/0\.6|备用|答案|tutorHints/)
  assert.deepEqual(await f.ledger(),before)
  await f.act(other,task,'submit','1')
  const first=await f.task(a,task)
  assert.equal(first.progress[0].assisted,true)
  assert.ok(first.progress[0].due)
  assert.equal(first.progress.tutorHints,undefined)
  await f.advance(f.day*7)
  const [ask]=await Promise.all([hint(other,task,'ask',{repeat:true}),a.send('submit',{id:task,index:0,request:id(),repeat:true,answer:'0.6'})])
  assert.equal(ask.stage,'ask')
  const again=await f.task(a,task)
  assert.equal(again.progress[0].lastReview.assisted,true)
  assert.equal(again.progress[0].verified,false)
  assert.equal(again.progress[0].due,f.now()+7*f.day)
  await f.advance(7*f.day)
  await f.act(a,task,'submit','0.6',true)
  const verified=await f.task(a,task)
  assert.equal(verified.progress[0].verified,true)
  assert.equal((await f.ledger()).balance,20)
})
test('V08 V09 先交再问不改变原独立性，学生暂停后跨设备保留合法任务',async t=>{
  const f=await fixture(t)
  const {kids:[,b]}=f,other=await b.login()
  const task=await ready(f,b)
  const results=await Promise.allSettled([b.send('submit',{id:task,index:0,request:id(),answer:'6'}),hint(other,task)])
  assert.equal(results[0].status,'fulfilled')
  assert.equal(results[1].reason.status,409)
  const prev=(await f.task(b,task)).progress[0]
  const before=await f.ledger()
  const question=await hint(other,task,'ask',{previous:prev.event})
  assert.ok(question.prompt.includes('−4'))
  assert.equal((await hint(b,task,'reply',{previous:prev.event,choice:'4'})).stage,'return')
  assert.deepEqual((await f.task(b,task)).progress[0],prev)
  assert.equal(prev.assisted,false)
  const {version}=await b.send('tutorToday')
  await b.send('tutorSkip',{version})
  assert.equal((await other.send('tutorToday')).reason,'skipped')
  await assert.rejects(hint(other,task,'ask',{previous:prev.event}),{status:404})
  assert.deepEqual(await f.ledger(),before)
})
test('V09 V16 两次独立失败停止，一次重发不累加。停用后提示标志保留',async t=>{
  const f=await fixture(t,{disk:true})
  const {kids:[a]}=f
  const task=await ready(f,a)
  const packet={request:id(),id:task,index:0,answer:'9'}
  await a.send('submit',packet);await a.send('submit',packet)
  assert.equal((await a.send('tutorToday')).reason,'correct')
  await f.act(a,task,'submit','9')
  const other=await a.login()
  assert.equal((await other.send('tutorToday')).reason,'stopped')
  assert.deepEqual((await other.state()).tutorTools,[])
  await f.advance(f.day)
  const prev=(await f.task(a,task)).progress[0]
  assert.equal((await hint(other,task,'example',{previous:prev.event})).type,'grid')
  await f.restart(false)
  await f.act(a,task,'submit','1')
  assert.equal((await f.task(a,task)).progress[0].assisted,true)
  assert.equal((await f.ledger()).balance,20)
})
