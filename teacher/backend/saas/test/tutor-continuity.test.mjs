import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture} from './tutor-fixture.mjs'
import {gradeFixture} from './grade-fixture.mjs'
import {gradeReader} from '../study/grade-bank.mjs'
import {classroom} from '../classroom/store.mjs'
import {teach} from '../classroom/teaching.mjs'
import {nativeStream} from '../native-stream.mjs'
import {localDay} from '../tutor/policy.mjs'
import {id} from '../db.mjs'

const packet=key=>({id:key,index:0,request:id(),repeat:false,previous:null})
const ask=(question,fields={})=>({question,subject:'math',request:id(),cloud:false,...fields})
async function start(t,options={}){
  const f=await fixture(t,{second:true,enabled:false,study:{individual:true,personalized:true,...options.study}})
  const desk=await classroom(f.app,{clock:f.now,provider:options.provider,voice:options.voice})
  t.after(()=>desk.close())
  const [a,b]=f.kids
  const call=(key,body={},kid=a)=>desk.call('talk'+key,body,kid)
  return {...f,call,a,b}
}
test('M0 分级库关闭、缺失、异常、热恢复与只读摘要',t=>{
  const d=mkdtempSync(join(tmpdir(),'ft-local-'))
  t.after(()=>rmSync(d,{recursive:true,force:true}))
  const path=join(d,'bank.json'),r=gradeReader(path)
  assert.equal(gradeReader().status().reason,'disabled')
  assert.equal(r.status().reason,'missing')
  writeFileSync(path,'{')
  assert.equal(r.status().reason,'invalid-content')
  gradeFixture(path)
  const {revision,...counts}=r.status()
  assert.deepEqual(counts,{reason:'loaded',items:486,topics:81})
  assert.match(revision,/^[a-f0-9]{64}$/)
  writeFileSync(path,'{}')
  assert.equal(r(),null)
  assert.deepEqual(r.status(),{reason:'invalid-content'})
})
test('M1 两个样例各自澄清两种可能误解，连续换讲法，停止与换题',()=>{
  const run=(question,prior)=>teach({question,subject:'math',prior})
  for(const [intro,a,b,one,two] of [
    ['0.006 里有几个千分之一？','总量','末位',/珠子/,/纸带/],
    ['什么是绝对值？','负号','相反数',/回家/,/车站/]
  ]){
    const base=run(intro)
    assert.ok(base.lesson)
    const explain=run('我还是不懂',base.lesson),different=run('请换个例子',explain.lesson)
    assert.match(explain.reply,one)
    assert.match(different.reply,two)
    assert.match(run('我还是不懂',different.lesson).reply,/休息/)
    assert.notEqual(run('为什么不能写'+a+'？',base.lesson).reply,run('为什么不能看'+b+'？',base.lesson).reply)
    assert.equal(run('换个问题，三角形是什么？',base.lesson),null)
    assert.equal(run('8+1',base.lesson),null)
    assert.match(run('继续讲妹妹的那道题',base.lesson).reply,/自己的练习/)
  }
  assert.match(run('还是不懂').reply,/不确定/)
})
test('M1 仅同一会话接续，算术、另一话题与新会话不借用旧上下文',async t=>{
  const {call,ledger}=await start(t)
  const q=await call('Send',ask('0.006里面有几个千分之一？我写0.006为什么不对'))
  assert.match((await call('Read',q)).text,/总量/)
  const continuation=async thread=>(await call('Read',await call('Send',ask('我还是不懂，换个例子',{thread})))).text
  assert.match(await continuation(q.thread),/珠子/)
  assert.match(await continuation(q.thread),/纸带/)
  assert.match(await continuation(),/不确定/)
  await call('Send',ask('8+1',{thread:q.thread}))
  assert.match(await continuation(q.thread),/不确定/)
  assert.equal((await ledger()).charges,0)
})
test('M1 随题关联、并发重试、历史、草稿及跨户跨端越权',async t=>{
  const {call,a,b,other,parent,assign,act,task,ledger}=await start(t)
  const key=await assign(a),p=packet(key)
  const [link,duplicate]=await Promise.all([call('Step',p),call('Step',p)])
  assert.equal(link.hintId,duplicate.hintId)
  await assert.rejects(call('Step',{...p,index:1}),{status:409})
  assert.equal((await call('Step',{...p,request:id()})).hintId,link.hintId)
  const ref={hintId:link.hintId}
  const req=ask('请换个例子',ref)
  const [turn,copy]=await Promise.all([call('Send',req),call('Send',req)])
  assert.deepEqual(copy,turn)
  assert.equal((await call('Home',{...ref,resume:true})).resume,turn.thread)
  assert.match((await call('Read',turn)).text,/积木/)
  assert.equal((await call('History',turn)).turns.length,1)
  for(const kid of [b,parent,other.kids[0],await a.login()]){
    await assert.rejects(call('Send',req,kid))
    await assert.rejects(call('Home',ref,kid))
  }
  await assert.rejects(call('Send',{...req,request:id(),subject:'english'}),{status:409})
  await assert.rejects(call('Send',{...req,request:id(),cloud:true}),{status:403})
  await assert.rejects(call('Send',ask('继续',{thread:turn.thread})),{status:409})
  const normal=await call('Send',ask('8+1'))
  await assert.rejects(call('Send',ask('继续',{...ref,thread:normal.thread})),{status:409})
  const again=await call('Send',ask('换个例子',{...ref,thread:turn.thread}))
  assert.match((await call('Read',again)).text,/用钱/)
  await act(a,key,'submit','1')
  assert.equal((await task(a,key)).progress[0].assisted,true)
  await assert.rejects(call('Home',ref),{status:409})
  await assert.rejects(call('Read',again),{status:409})
  await assert.rejects(call('Send',ask('继续',ref)),{status:409})
  assert.equal((await ledger()).charges,0)
})
test('M1 先提交后求助不能追记辅助，先求助后提交不能变为独立',async t=>{
  const {a,b,assign,call,task}=await start(t)
  for(const kid of [a,b]){
    const p=packet(await assign(kid))
    const submit=()=>kid.send('submit',{...p,request:id(),answer:kid.grade===4?'1':'6'})
    const hint=()=>call('Step',p,kid)
    // Queue the first transaction before the second. app.call has asynchronous
    // identity preparation, so JS invocation order alone is not commit order.
    const first=kid===a?submit():hint()
    await new Promise(resolve=>setImmediate(resolve))
    const [one,two]=await Promise.allSettled([first,kid===a?hint():submit()])
    assert.equal(one.status,'fulfilled')
    assert.equal(two.status,kid===a?'rejected':'fulfilled')
    const state=(await task(kid,p.id)).progress[0]
    assert.equal(state.result,'correct')
    assert.equal(state.assisted,kid===b)
  }
})
test('M1 删除关联、到期、材料撤销后均不能重用短引用',async t=>{
  const {call,a,assign,advance,update}=await start(t)
  const p=packet(await assign(a)),first=await call('Step',p)
  const turn=await call('Send',ask('试试',{hintId:first.hintId}))
  await call('Delete',(await call('History',turn)).thread)
  await assert.rejects(call('Home',{hintId:first.hintId}),{status:404})
  const next=await call('Step',p)
  assert.notEqual(first.hintId,next.hintId)
  await advance(16*60000)
  await assert.rejects(call('Home',{hintId:next.hintId}),{status:404})
  const last=await call('Step',p)
  update(g=>g,false)
  await assert.rejects(call('Send',ask('继续',{hintId:last.hintId})))
})
test('M1 云答疑授权中途撤销，终止剩余输出，不把原题带入云端',async t=>{
  const calls=[]
  let finish
  const gate=new Promise(resolve=>{finish=resolve})
  const {call,a,parent,assign}=await start(t,{provider:async function*(messages){
    calls.push(messages)
    yield {text:'开头'}
    await gate
    yield {text:'不应出现'}
  }})
  t.after(()=>finish())
  await call('Consent',{student:a.actor,enabled:true},parent)
  const {hintId}=await call('Step',packet(await assign(a)))
  await assert.rejects(call('Send',ask('换个例子',{hintId,cloud:true})),{status:403})
  const turn=await call('Send',ask('另外问一个问题',{cloud:true}))
  try{
    for(let i=0;i<50&&!(await call('Read',turn)).text;i++)await delay(20)
    assert.equal(calls.length,1)
    assert.equal(calls[0].length,2)
    await call('Consent',{student:a.actor,enabled:false},parent)
  }finally{finish()}
  for(let i=0;i<50&&(await call('Read',turn)).status==='streaming';i++)await delay(20)
  const result=await call('Read',turn)
  assert.equal(result.text,'开头')
  assert.equal(result.status,'stopped')
})
test('M1 独立测评锁同步到提示、原会话和正在生成的音频',async t=>{
  let finish,started
  const gate=new Promise(r=>{finish=r}),ready=new Promise(r=>{started=r})
  const {call,a,parent,assign,now}=await start(t,{study:{personalized:false,individual:false},
    voice:{enabled:true,close(){},async speak(){started();await gate;return 'not-playable'}}})
  const student=a.actor
  const {version,options}=await parent.send('lessonOverview',{student})
  const row=options.find(x=>x.pack==='g4-math-2')
  const lesson=await parent.send('lessonConfirm',{student,version,subject:row.subject,key:row.key,confirmed:true,term:'下册',unit:'第一单元',edition:'测试版'})
  const body={kind:'week',student,term:'下册',lessons:[lesson.id],start:localDay(now()),spacing:1,minutes:30}
  const v=await parent.send('periodicBlueprint',body)
  const r=await parent.send('periodicPublish',{...body,confirmed:true,request:id(),version:v.version,acceptGaps:true,dates:v.segments.map(x=>x.day)})
  const p=packet(await assign(a)),link=await call('Step',p)
  const turn=await call('Send',ask('换个例子',{hintId:link.hintId}))
  const audio=call('Audio',{hintId:link.hintId,index:0,subject:'math',sid:3,speed:1})
  await Promise.race([ready,audio])
  try{
    const peer=await a.login()
    assert.equal((await peer.send('periodicOpen',r)).blocked,'conflict')
    await peer.send('submit',{...p,request:id(),answer:'1'})
    const exam=await peer.send('periodicOpen',r)
    assert.ok(exam.questions?.length)
  }finally{finish()}
  await assert.rejects(audio,{status:423})
  await assert.rejects(call('Step',p),{status:423})
  await assert.rejects(call('History',turn),{status:423})
  await assert.rejects(a.send('stepHint',p),{status:423})
})
test('M1 模型超时不重发，待核预留达到预算后仍可用本地追问',async t=>{
  let requests=0
  const {a,call,parent,ledger,app}=await start(t,{provider:async function*(){
    requests++
    throw new DOMException('timeout','TimeoutError')
  }})
  await call('Consent',{student:a.actor,enabled:true},parent)
  const cmd=ask('解释绝对值',{cloud:true}),turn=await call('Send',cmd)
  let r
  for(let i=0;i<60;i++){
    r=await call('Read',turn)
    if(r.status!=='streaming')break
    await delay(20)
  }
  assert.equal(r.status,'interrupted')
  assert.deepEqual(await call('Send',cmd),turn)
  assert.equal((await parent.state()).budget.pending,1)
  const limit=(await parent.state()).budget.limit
  await app.db.tx(q=>q.run('UPDATE usage SET reserved=$1 WHERE request=$2',limit,cmd.request))
  await assert.rejects(call('Send',ask('继续',{cloud:true})),{status:429})
  const next=await call('Send',ask('解释绝对值',{thread:turn.thread}))
  assert.match((await call('Read',next)).text,/数轴/)
  assert.equal(requests,1)
  assert.equal((await ledger()).charges,1)
})
test('M1 原生长连接逐块校验，锁定或授权服务异常即断开',async()=>{
  for(const onError of [false,true]){
    let checks=0,text=''
    const guard=nativeStream(async()=>{
      if(++checks===1)return true
      if(onError)throw Error('offline')
      return false
    })
    await assert.rejects(pipeline(Readable.from(['一','二','三']),guard,async function(stream){
      for await(const chunk of stream)text+=chunk.toString()
    }))
    assert.doesNotMatch(text,/二|三/)
    assert.equal(checks,2)
  }
})
