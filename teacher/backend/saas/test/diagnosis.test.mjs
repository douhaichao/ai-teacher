import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fixture} from './tutor-fixture.mjs'
import {gradeFixture} from './grade-fixture.mjs'
import {id,day} from '../db.mjs'
import {validateGradeBank} from '../study/grade-bank.mjs'
import {releaseControl} from '../study/rollout.mjs'

function bankFor(t){
  const folder=mkdtempSync(join(tmpdir(),'checks-'))
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  const path=join(folder,'data.json'),data=gradeFixture(path)
  const leaf=data.topics.find(t=>t.id==='L4M2')
  leaf.checks.cues=leaf.items.map((_,index)=>({index,value:'9',signal:'steps',tip:'请核对第二步。'}))
  const write=()=>writeFileSync(path,JSON.stringify(data))
  write()
  return {path,data,write,leaf}
}
async function desk(t,{second=false}={}){
  const bank=bankFor(t)
  const f=await fixture(t,{study:{personalized:true,individual:true,gradeBank:bank.path},grades:[4,4],enabled:false,second,disk:true})
  const {parent,kids:[a,b]}=f
  const view=(kid=a,mode='mix')=>parent.send('gradePreview',{student:kid.actor,mode})
  async function allow(kid=a,keys=['L4M2','L4M1'],checks=true,schedule='self'){
    const student=kid.actor,topics=[]
    for(const id of keys){
      const {ticket}=await parent.send('gradeInspect',{student,topic:id})
      topics.push({id,ticket,checks,chapter:{kind:'manual',edition:'体验',term:'下册',unit:id}})
    }
    await parent.send('gradeScope',{student,topics,schedule,weekday:4,grade:4,confirmed:true,version:(await view(kid)).scopeVersion})
  }
  async function issue(kid=a,mode='L4M2'){
    const v=await view(kid,mode)
    const paper=await parent.send('gradePublish',{student:kid.actor,mode,request:id(),version:v.version,confirmed:true})
    return (await kid.state()).tasks.find(t=>t.paper?.id===paper.id)
  }
  async function wrong(kid=a,mode='L4M2',answer='9'){
    const task=await issue(kid,mode)
    await f.act(kid,task.id,'submit',answer)
    return {task:task.id,topic:mode}
  }
  async function answer(kid,x,choice,signal='unsure',request=id()){
    const {phase,version}=await kid.send('gradeCheck',x)
    return kid.send('gradeRespond',{...x,choice,signal,request,phase,version})
  }
  return {bank,f,parent,a,b,view,allow,issue,wrong,answer}
}
test('S11 无环依赖、跨科与高年级边、错误提示、重复题和 S10 兼容',t=>{
  const {data}=bankFor(t)
  const source=validateGradeBank(data)
  for(const fn of [
    t=>t.checks.parents=['L4M2'],t=>t.checks.parents=['L4E1'],t=>t.checks.parents=['L5M1'],
    t=>t.checks.parents=['L4M9'],t=>t.checks.parents=['L4M1'],
    t=>t.checks.probe.options=['A','a','B'],t=>t.checks.probe.prompt=t.items[1].prompt,
    t=>t.checks.cues=[{index:1,signal:'rule',value:'2',tip:'不应匹配正确值'}]
  ]){
    const copy=structuredClone(data)
    fn(copy.topics.find(x=>x.id==='L4M1'))
    assert.throws(()=>validateGradeBank(copy))
  }
  for(const t of data.topics)delete t.checks
  const legacy=validateGradeBank(data)
  assert.notEqual(source.version,legacy.version)
  assert.equal(source.topics.get('L4M2').revision,legacy.topics.get('L4M2').revision)
})
test('S11 授权审看、真实错题与跨户隔离，短检查不泄题，不给分，不写掌握证据',async t=>{
  const {f,parent,a,b,view,allow,wrong,answer}=await desk(t,{second:true})
  await allow(a,['L4M2'],false)
  const x=await wrong()
  await assert.rejects(a.send('gradeCheck',x))
  await assert.rejects(parent.send('gradeScope',{student:a.actor,topics:[{id:x.topic,checks:true}],schedule:'self',
    weekday:4,grade:4,confirmed:true,version:(await view()).scopeVersion}))
  await allow()
  await allow(b)
  await assert.rejects(b.send('gradeCheck',x))
  await assert.rejects(f.other.kids[0].send('gradeCheck',x))
  await assert.rejects(parent.send('gradeCheck',{...x,student:a.actor}))
  await assert.rejects(a.send('gradeCheck',{...x,student:b.actor}))
  await assert.rejects(a.send('gradeCheck',{...x,task:id()}))
  const before=await f.ledger(),p=await a.send('gradeCheck',x)
  assert.deepEqual(Object.keys(p.question).sort(),['options','prompt'])
  assert.equal(p.phase,'probe')
  const request=id(),packet={...x,version:p.version,request,phase:'probe',choice:0,signal:'condition'}
  for(const change of [{phase:'repair'},{choice:5},{signal:'free'},{version:'fake'},{correct:true}])
    await assert.rejects(a.send('gradeRespond',{...packet,...change}))
  const twice=await Promise.all([a.send('gradeRespond',packet),a.send('gradeRespond',packet)])
  assert.deepEqual(twice[0],twice[1])
  await assert.rejects(a.send('gradeRespond',{...packet,choice:1}))
  assert.equal(twice[0].phase,'repair')
  await f.restart()
  const finished=await answer(a,x,0)
  assert.equal(finished.question,null)
  assert.deepEqual(finished.feedback.map(r=>r.correct),[false,true])
  assert.deepEqual(before,await f.ledger())
  assert.equal((await view()).topics.find(t=>t.id===x.topic).count,0)
  assert.equal((await view(b)).topics.find(t=>t.id===x.topic).diagnosis.report,undefined)
})
test('S11 同龄孩子同一首错，检查结果分流，跨章节不混题，补完基础回归原点，七日独立验证后停练',async t=>{
  const {f,a,b,view,allow,wrong,issue,answer}=await desk(t)
  for(const kid of [a,b]){
    await allow(kid)
    const x=await wrong(kid)
    const topic=(await view(kid)).topics.find(t=>t.id===x.topic)
    assert.equal(topic.diagnosis.clue,'请核对第二步。')
    assert.equal(topic.diagnosis.report,null)
    await answer(kid,x,kid===a?0:1,kid===a?'rule':'condition')
    await answer(kid,x,kid===a?2:0)
    await f.act(kid,x.task,'submit','2')
  }
  await f.advance(day)
  const v=await view(a,'weak'),other=await view(b,'weak')
  const leaf=v.topics.find(t=>t.id==='L4M2')
  assert.equal(leaf.diagnosis.via,'算术4-1')
  assert.equal(v.selected[0].id,'L4M1')
  assert.equal(v.selected[0].level,'基础')
  const math=(await f.report(a)).follow.profile.subjects.find(x=>x.name==='数学')
  assert.match(math.checks[0].report,/概念与规则/)
  assert.equal(math.checks[0].skill,'算术4-2')
  assert.equal((await view(a,'mix')).selected.length,1)
  assert.equal((await view(a,leaf.unitKey)).selected[0].id,'L4M2')
  assert.equal(other.selected[0].id,'L4M2')
  assert.equal(other.selected[0].level,'应用')
  assert.equal(other.topics.find(t=>t.id==='L4M2').adaptive.method,'condition')
  await f.act(a,(await issue(a,'weak')).id,'submit','2')
  await f.advance(day)
  const v2=await view(a,'weak')
  assert.equal(v2.selected[0].id,'L4M2')
  assert.equal(v2.selected[0].level,'基础')
  const retry=await issue(a,'weak')
  await f.act(a,retry.id,'submit','2')
  assert.equal((await view()).topics.find(t=>t.id==='L4M2').diagnosis.task,undefined)
  await f.advance(7*day)
  await f.act(a,(await issue()).id,'submit','2')
  assert.equal((await view()).topics.find(t=>t.id==='L4M2').count,2)
  assert.equal((await view(a,'L4M2')).selected.length,0)
})
test('S11 订正、提示、复核和停发下的保护，旧题目和旧版本不再受理',async t=>{
  const {f,bank,a,b,allow,wrong,issue,answer,view}=await desk(t)
  await allow()
  await allow(b)
  const v=await issue(b)
  await b.send('stepHint',{id:v.id,index:0,repeat:false,previous:null})
  await f.act(b,v.id,'submit','9')
  await assert.rejects(b.send('gradeCheck',{task:v.id,topic:'L4M2'}))
  const x=await wrong(a,'L4M2','7')
  assert.equal((await view()).topics.find(r=>r.id===x.topic).diagnosis.clue,undefined)
  await answer(a,x,0,'steps')
  await f.act(a,x.task,'appeal')
  await assert.rejects(a.send('gradeCheck',x))
  await f.act(a,x.task,'decide','correct')
  assert.ok(!(await view()).topics.find(r=>r.id===x.topic).diagnosis.task)
  await f.advance(day)
  const y=await wrong(a,'L4M1')
  const p=await a.send('gradeCheck',y)
  await allow(a,['L4M2'])
  await assert.rejects(a.send('gradeRespond',{...y,phase:p.phase,choice:1,version:p.version,request:id(),signal:'unsure'}))
  await allow()
  bank.data.topics.find(r=>r.id===y.topic).checks.focus='换版'
  bank.write()
  await assert.rejects(a.send('gradeCheck',y))
  await allow()
  await f.app.db.tx(async q=>{
    const actor=id(),{revision}=await releaseControl(q,actor,f.now(),{action:'status'})
    await releaseControl(q,actor,f.now(),{action:'update',confirmed:true,revision,stage:'off',scope:'keep',cloud:false})
  })
  await assert.rejects(a.send('gradeCheck',y))
})
test('S11 未授权的前置点不派发，每日模式保留原知识点且不重复给同一短题',async t=>{
  const {a,allow,wrong,answer,f,view}=await desk(t)
  await allow(a,['L4M2'],true,'daily')
  const x=await wrong()
  await answer(a,x,0)
  await answer(a,x,1)
  await f.act(a,x.task,'submit','2')
  await f.advance(day)
  assert.equal((await view(a,'weak')).selected[0].id,'L4M2')
  const r=await a.send('followDay')
  assert.equal(r.issuedNow,true)
  const task=await f.task(a,r.focus.id)
  assert.equal(task.questions[0].checkTopic,'L4M2')
  await f.act(a,task.id,'submit','7')
  const old=await a.send('gradeCheck',{topic:'L4M2',task:task.id})
  assert.ok(!old.question&&!old.feedback.length)
  assert.equal((await f.ledger()).tasks,2)
})
