import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fixture} from './tutor-fixture.mjs'
import {gradeFixture} from './grade-fixture.mjs'
import {supplyFixture} from './supply-fixture.mjs'
import {interpret} from '../study/guidance.mjs'
import {day,id,scoped} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'
import {rate} from '../advisor.mjs'
import {releaseControl} from '../study/rollout.mjs'

const math='L4M1',chinese='L4C1',english='L4E1'
const packet={prompt:'美术组有八盒彩纸，每盒五张，共有几张？',answer:'40',steps:['8','5','*'],hint:'先确定每一份对应的张数。',explanation:'把每盒的张数乘以盒数。'}
const mock=(item=packet)=>({usage:{prompt_tokens:222,completion_tokens:110},choices:[{finish_reason:'stop',message:{content:JSON.stringify(item)}}]})
async function home(t,{respond=async()=>mock(),disk=false,local=false,second=false}={}){
  const dir=mkdtempSync(join(tmpdir(),'dt-s14-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const gradeBank=join(dir,'bank.json')
  const data=gradeFixture(gradeBank)
  if(local)supplyFixture(gradeBank,data)
  const sent=[]
  const model={enabled:true,verifiedRates:true,spaces:new Set(),send:async body=>{sent.push(body);return respond(body)}}
  const f=await fixture(t,{study:{gradeBank,personalized:true,individual:true,model},grades:[4,4],enabled:false,second,disk})
  const {parent,kids:[a,b]}=f
  model.spaces.add(parent.space)
  const prep=(kid=a)=>parent.send('gradePrepare',{student:kid.actor})
  const preview=(kid=a,mode='mix')=>parent.send('gradePreview',{student:kid.actor,mode})
  const scope=async(kid=a,ids=[math],schedule='self',extra={})=>{
    const topics=[]
    for(const topic of ids){
      const {ticket}=await parent.send('gradeInspect',{student:kid.actor,topic})
      topics.push({id:topic,ticket,...extra})
    }
    await parent.send('gradeScope',{student:kid.actor,grade:4,schedule,weekday:5,version:(await preview(kid)).scopeVersion,topics,confirmed:true})
  }
  const budget=async(kid=a,extra={})=>{
    const p=await prep(kid)
    return parent.send('gradeBudget',{student:kid.actor,revision:p.auto.revision,version:p.version,
      enabled:true,dailyFen:1,cycleFen:2,confirmed:true,...extra})
  }
  const issue=async(kid=a,mode=math)=>{
    const p=await preview(kid,mode)
    assert.equal(p.reason,'ready')
    const key=await kid.send('gradePublish',{request:id(),confirmed:true,mode,version:p.version})
    return (await kid.state()).tasks.find(x=>x.paper?.id===key.id)
  }
  const act=(x,answer,kid=a)=>f.act(kid,x.id,'submit',answer)
  const missed=async(kid=a,mode=math)=>{
    const x=await issue(kid,mode)
    await act(x,mode===math?'99':'A',kid)
    await act(x,mode===math?'2':'B',kid)
    await f.app.settlePreparation()
    return x
  }
  const shortage=async()=>{
    await missed()
    await f.advance(day)
    return missed()
  }
  const ledger=()=>f.app.db.tx(q=>q.all('SELECT a.local_day,u.reserved,u.cost,s.state FROM study.auto_fills a JOIN usage u USING(space,student,request) JOIN study.grade_supplements s USING(space,student,request)'))
  return {f,parent,a,b,sent,model,scope,budget,preview,issue,act,missed,shortage,prep,ledger}
}

test('S14 描述分类只保留有限信号，未知表述不强推',()=>{
  for(const [v,signal] of [['我没读懂题意','condition'],['我忘了公式','rule'],['可能计算错了','steps'],['没有把握','unsure'],['我想好了','ready']])
    assert.equal(interpret(v),signal)
  for(const v of ['',' '.repeat(9),'x'.repeat(121),{},false])assert.throws(()=>interpret(v))
})
test('S14 三科三轮引导、断点恢复、并发、草稿隔离、跨家庭拒绝，错因改变次日教学',async t=>{
  const {f,parent,a,b,prep,act,scope,issue,sent}=await home(t,{disk:true,second:true})
  await scope(a,[math,chinese,english])
  await scope(b)
  const original=await f.ledger()
  assert.equal((await prep()).today.sections.length,3)
  assert.deepEqual(await f.ledger(),original)
  for(const [topic,input,signal] of [[math,'步骤卡住了','steps'],[chinese,'没读清条件','condition'],[english,'想不起语法','rule']]){
    const task=await issue(a,topic),req={task:task.id}
    assert.equal(task.questions[0].guideAvailable,true)
    await assert.rejects(a.send('gradeGuide',req))
    await act(task,topic===math?'9':'A')
    for(const actor of [b,f.other.kids[0],parent])await assert.rejects(actor.send('gradeGuide',req))
    let first=await a.send('gradeGuide',req)
    assert.equal(first.step,0)
    const start=await f.ledger()
    const body={...req,request:id(),version:first.version,reply:input+'保密内容'}
    const [x,y]=await Promise.all([a.send('gradeTurn',body),a.send('gradeTurn',body)])
    assert.deepEqual(x,y)
    assert.equal(x.step,1)
    await assert.rejects(a.send('gradeTurn',{...body,request:id()}))
    if(topic===math)await f.restart()
    const resumed=await a.send('gradeGuide',req)
    assert.deepEqual(resumed,x)
    const respond=(p,choice)=>a.send('gradeTurn',{...req,choice,request:id(),version:p.version})
    const middle=await respond(x,signal)
    const end=await respond(middle,'ready')
    assert.equal(end.step,3)
    assert.equal(end.version,null)
    assert.equal(end.log.length,4)
    assert.doesNotMatch(JSON.stringify(end),/保密内容|答案|explanation|模拟/)
    await assert.rejects(respond(end,'steps'))
    assert.deepEqual(await f.ledger(),start)
    assert.equal((await prep()).causes[0].signal,signal)
    assert.deepEqual((await prep(b)).causes,[])
    await act(task,topic===math?'2':'B')
    await assert.rejects(a.send('gradeGuide',req))
    const lesson=await prep()
    assert.equal(lesson.today.issued[0].status,'已订正')
    assert.ok(lesson.next.sections.some(x=>x.skill===lesson.causes[0].skill&&x.steps.includes(lesson.causes[0].strategy)))
    await f.advance(day)
  }
  assert.equal(sent.length,0)
  const raw=await f.app.db.tx(q=>q.all('SELECT * FROM study.guide_steps'))
  assert.equal(raw.length,9)
  assert.ok(!JSON.stringify(raw).includes('保密内容'))
})
test('S14 预测不派题，每日首次访问按预测调整，隔周停练，七天前不剧透',async t=>{
  const {a,scope,prep,f,shortage,act}=await home(t)
  await scope()
  await shortage()
  await scope(a,[math,chinese,english],'daily')
  const before=await f.ledger()
  const projected=await prep()
  assert.equal(projected.next.sections.length,1)
  assert.equal(projected.next.sections[0].level,'基础')
  assert.equal(projected.next.sections[0].skill,'算术4-1')
  assert.equal(projected.next.automatic,true)
  assert.deepEqual(await f.ledger(),before)
  await f.advance(day)
  const daily=await a.send('followDay')
  assert.equal(daily.focus.skill,projected.next.sections[0].skill)
  await act({id:daily.focus.id},'2')
  await scope(a,[math])
  assert.equal((await prep()).next.waiting,1)
  await f.advance(6*day)
  const v=await a.send('gradePrepare')
  assert.equal(v.today.sections.length,0)
  assert.equal(v.next.sections[0].verification,true)
  assert.doesNotMatch(JSON.stringify(v),/模拟|答案|budget|auto":|draft|prompt|hint/)
  await f.advance(day)
  const p=await a.send('gradePreview')
  const {id:paper}=await a.send('gradePublish',{confirmed:true,mode:'mix',version:p.version,request:id()})
  await act((await a.state()).tasks.find(x=>x.paper?.id===paper),'2')
  assert.deepEqual((await prep()).next.sections,[])
})

test('S14 自动补题默认关闭，学生不可授权，两个客户端同时打开只请求一次，家长审核前不发题',async t=>{
  const {f,a,b,parent,prep,scope,preview,budget,shortage,sent,ledger}=await home(t,{disk:true})
  await scope()
  await scope(b)
  assert.equal((await prep()).auto.enabled,false)
  await shortage()
  assert.equal(sent.length,0)
  for(const x of [{dailyFen:0},{dailyFen:-1},{dailyFen:.4},{dailyFen:3},{cycleFen:401},{cycleFen:'2'},{confirmed:false},{version:'old'}])await assert.rejects(budget(a,x))
  await assert.rejects(a.send('gradeBudget',{student:a.actor,confirmed:true,enabled:true}))
  await assert.rejects(a.send('gradePrepare',{student:b.actor}))
  const v=await budget()
  assert.equal(v.enabled,true)
  assert.equal((await prep(b)).auto.enabled,false)
  await assert.rejects(budget(a,{revision:null}))
  await f.restart()
  await prep()
  await preview()
  assert.equal(sent.length,0)
  const other=await a.login()
  await Promise.all([a.send('followDay'),other.send('followDay')])
  await f.app.settlePreparation()
  assert.equal(sent.length,1)
  const [entry]=await ledger()
  assert.equal(entry.state,'draft')
  assert.equal(entry.cost,222*rate.input+110*rate.output)
  assert.equal((await prep()).auto.used,entry.cost)
  assert.equal((await prep()).auto.status,'draft')
  assert.deepEqual(JSON.parse(sent[0].messages[1].content),{grade:4,subject:'数学',skill:'算术4-1',level:'基础'})
  const before=await preview()
  const base={student:a.actor,topic:math,version:before.scopeVersion}
  const {items}=await parent.send('gradeDrafts',base)
  assert.equal(items.length,1)
  assert.equal((await a.send('gradePreview')).topics[0].remaining,4)
  await parent.send('gradeReview',{...base,request:items[0].request,confirmed:true,decision:'approved'})
  assert.equal((await a.send('gradePreview')).topics[0].remaining,5)
  const secret=await f.app.db.tx(q=>scoped(q,{actor:a.actor,space:a.space,owner:false},()=>q.all('SELECT * FROM study.teacher_budget')))
  assert.deepEqual(secret,[])
  await a.send('followDay')
  await f.app.settlePreparation()
  assert.equal(sent.length,1)
})
test('S14 学生完成订正后自动备课，预算不因关闭重开而重置，次日和跨期上限独立',async t=>{
  const {f,a,scope,budget,shortage,ledger,sent,prep}=await home(t,{respond:async()=>mock({...packet,answer:'39'})})
  await scope()
  await budget(a,{cycleFen:1})
  await shortage()
  assert.equal(sent.length,1)
  const [one]=await ledger()
  assert.equal(one.state,'failed')
  assert.ok(one.cost>0)
  await budget(a,{enabled:false})
  await budget(a,{cycleFen:1})
  await a.send('followDay')
  await f.app.settlePreparation()
  assert.equal(sent.length,1)
  await f.advance(day)
  // Simulate prior, already reconciled spend just below the child's agreed ceiling.
  await f.app.db.tx(q=>q.run('UPDATE usage SET cost=99999,reserved=99999 WHERE student=$1',a.actor))
  await a.send('followDay')
  await f.app.settlePreparation()
  assert.equal(sent.length,1)
  assert.equal((await prep()).auto.used,99999)
  assert.equal((await prep()).auto.today,0)
  await budget(a,{cycleFen:2})
  await a.send('followDay')
  await f.app.settlePreparation()
  assert.equal(sent.length,2)
  assert.equal((await ledger()).length,2)
})
test('S14 支出在途撤回，保留费用，丢弃模型内容，停用不影响学生继续学习',async t=>{
  let finish,started
  const gate=new Promise(r=>started=r)
  const {a,parent,f,scope,budget,missed,sent,prep,ledger,preview}=await home(t,{respond:async()=>{started();return new Promise(r=>finish=r)}})
  await scope()
  await budget()
  await missed()
  await f.advance(day)
  const task=await a.send('gradePreview')
  assert.equal(task.reason,'ready')
  const {id:key}=await a.send('gradePublish',{version:task.version,mode:task.mode,request:id(),confirmed:true})
  const x=(await a.state()).tasks.find(t=>t.paper?.id===key)
  await f.act(a,x.id,'submit','5')
  await f.act(a,x.id,'submit','2')
  await Promise.race([gate,new Promise((_,reject)=>setTimeout(()=>reject(Error('not scheduled')),3000).unref())])
  try{
    assert.equal((await prep()).auto.pending,true)
    await budget(a,{enabled:false})
    assert.equal((await prep()).auto.enabled,false)
  }finally{finish(mock())}
  await f.app.settlePreparation()
  const [one]=await ledger()
  assert.ok(one.cost>0)
  assert.equal(one.state,'failed')
  assert.equal((await prep()).auto.pending,false)
  assert.deepEqual((await parent.send('gradeDrafts',{student:a.actor,topic:math,version:(await preview()).scopeVersion})).items,[])
  await f.advance(day)
  await a.send('followDay')
  await f.app.settlePreparation()
  assert.equal(sent.length,1)
})
test('S14 待核账、套餐总额与云端开关阻止继续扣费',async t=>{
  const {a,f,scope,shortage,budget,sent,prep,ledger}=await home(t,{respond:async()=>{throw Error('offline')}})
  await scope()
  await shortage()
  await budget()
  const {period}=await f.parent.state()
  await f.app.db.tx(q=>q.run("INSERT INTO usage(space,student,request,purpose,ordered,evidence,reserved,cost,created) VALUES($1,$2,$3,'chat',$4,$5,$6,$6,$7)",a.space,a.actor,id(),period.ordered,id(),rate.limit-1,f.now()))
  await a.send('followDay')
  await f.app.settlePreparation()
  assert.equal(sent.length,0)
  await f.app.db.tx(q=>q.run('UPDATE usage SET cost=100 WHERE student=$1',a.actor))
  await a.send('followDay')
  await f.app.settlePreparation()
  assert.equal(sent.length,1)
  assert.equal((await prep()).auto.pending,true)
  assert.equal((await ledger())[0].cost,null)
  await f.advance(day)
  await a.send('followDay')
  await f.app.settlePreparation()
  assert.equal(sent.length,1)
  await f.app.db.tx(async q=>{
    const who=id(),{revision}=await releaseControl(q,who,f.now(),{action:'status'})
    await releaseControl(q,who,f.now(),{action:'update',confirmed:true,revision,stage:'live',scope:'keep',cloud:false})
  })
  assert.equal((await prep()).auto.possible,false)
  await assert.rejects(budget())
  await budget(a,{enabled:false})
})
test('S14 不绕开免费变式、原始授权变更和待审状态',async t=>{
  const {a,scope,budget,shortage,prep,sent,f}=await home(t,{local:true})
  await scope()
  await budget()
  await shortage()
  assert.equal(sent.length,0)
  await scope(a,[math],'self',{supply:true})
  assert.equal((await prep()).auto.expired,true)
  await a.send('followDay')
  await f.app.settlePreparation()
  assert.equal(sent.length,0)
})
