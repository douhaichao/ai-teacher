import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fixture} from './tutor-fixture.mjs'
import {gradeFixture} from './grade-fixture.mjs'
import {day,id} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'
import {releaseControl} from '../study/rollout.mjs'
import {validateGradeBank} from '../study/grade-bank.mjs'
import {setupStudy} from '../study/index.mjs'
async function lab(t,opts={}){
  const folder=mkdtempSync(join(tmpdir(),'grade-'))
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  const path=join(folder,'bank.json'),data=gradeFixture(path)
  const f=await fixture(t,{enabled:false,study:{personalized:true,individual:true,gradeBank:path},...opts})
  return Object.assign(f,{path,data})
}
const preview=(f,k,mode='mix')=>f.parent.send('gradePreview',{student:k.actor,mode})
const inspect=(f,k,topic)=>f.parent.send('gradeInspect',{student:k.actor,topic})
async function allow(f,k,keys,schedule='manual',weekday=6){
  const v=await preview(f,k),topics=[]
  for(const key of keys)topics.push({id:key,ticket:(await inspect(f,k,key)).ticket})
  return f.parent.send('gradeScope',{student:k.actor,grade:k.grade,confirmed:true,version:v.scopeVersion,topics,schedule,weekday})
}
const packet=v=>({student:v.student,mode:v.mode,request:id(),version:v.version,confirmed:true})
const publish=async(f,k,mode)=>f.parent.send('gradePublish',packet(await preview(f,k,mode)))
const correct=(f,k,x)=>f.act(k,x.id,'submit',x.subject==='数学'?'2':'B')
const folder=async(k,paper)=>(await k.state()).tasks.filter(x=>x.paper?.id===paper)
const weekday=f=>(localDay(f.now())+4)%7

test('S9 年级三科目录校验，题型、重复模板和公网配置保护',t=>{
  const path=mkdtempSync(join(tmpdir(),'bank-'))
  t.after(()=>rmSync(path,{recursive:true,force:true}))
  const bank=gradeFixture(join(path,'questions.json'))
  assert.equal(validateGradeBank(bank).topics.size,81)
  for(const mutate of [
    t=>t.items[1].prompt=t.items[0].prompt,
    t=>t.items[2].answer='invalid',
    t=>t.items.pop(),
    t=>t.id='L0M1'
  ]){
    const b=structuredClone(bank)
    mutate(b.topics[0])
    assert.throws(()=>validateGradeBank(b))
  }
  assert.equal(setupStudy({gradeBank:'file',individual:true,personalized:true},null,null,true).gradeBank,null)
})
test('S9 家长逐点授权，学生不可越权预览或代发，跨户隔离及范围和题库撤换',async t=>{
  const f=await lab(t,{second:true}),[a,b]=f.kids
  assert.equal((await a.state()).gradePractice,true)
  assert.equal((await a.send('gradePreview')).topics.length,0)
  assert.equal((await preview(f,a)).topics.length,9)
  await assert.rejects(inspect(f,b,'L4C1'))
  await assert.rejects(a.send('gradeInspect',{topic:'L4M1'}))
  await assert.rejects(a.send('gradePreview',{student:b.actor}))
  await assert.rejects(preview(f.other,a))
  const v=await preview(f,a)
  await assert.rejects(f.parent.send('gradeScope',{student:a.actor,confirmed:true,version:v.scopeVersion,grade:4,
    topics:[{id:'L4M1',ticket:'x'}],schedule:'daily',weekday:6}),{status:409})
  await allow(f,a,['L4M1'])
  const first=await a.send('gradePreview')
  assert.equal(first.topics.length,1)
  assert.doesNotMatch(JSON.stringify(first),/answer|explanation|prompt|ticket|模拟/)
  await assert.rejects(a.send('gradePublish',packet(first)),{status:403})
  await assert.rejects(preview(f,a,'L4C1'))
  const req=packet(await preview(f,a))
  await allow(f,a,[])
  await assert.rejects(f.parent.send('gradePublish',req),{status:409})
  await allow(f,a,['L4M1'],'self')
  const grant=packet(await a.send('gradePreview'))
  f.data.topics.find(t=>t.id==='L4M1').hint='新版本需要单独核对和确认。'
  writeFileSync(f.path,JSON.stringify(f.data))
  await assert.rejects(a.send('gradePublish',grant),{status:409})
  assert.equal((await a.send('gradePreview')).topics.length,0)
  assert.equal((await f.ledger()).tasks,0)
})
test('S9 三科一卷、并发幂等和整卷发豆，跨七天独立验证、停练和重启',async t=>{
  const f=await lab(t,{disk:true}),[a,b]=f.kids
  await allow(f,a,['L4M1','L4C1','L4E1'],'self')
  const x=await a.send('gradePreview')
  assert.equal(x.selected.length,3)
  const req=packet(x),copy=await a.login()
  const [u,v]=await Promise.all([a.send('gradePublish',req),copy.send('gradePublish',req)])
  assert.equal(u.id,v.id)
  const tasks=await folder(a,u.id)
  assert.equal(tasks.length,3)
  assert.ok(tasks.every(x=>!x.questions[0].answer&&!x.questions[0].explanation))
  for(const [i,x] of tasks.entries()){
    await correct(f,a,x)
    assert.equal((await f.ledger()).balance,i===2?20:0)
  }
  assert.equal((await b.state()).tasks.length,0)
  await f.advance(7*day-1000)
  assert.equal((await a.send('gradePreview')).reason,'none')
  assert.ok((await a.send('gradePreview')).topics.every(t=>t.count===1))
  await f.advance(1000)
  const ready=await a.send('gradePreview')
  assert.equal(ready.selected.filter(x=>x.verification).length,3)
  const next=await publish(f,a)
  for(const item of await folder(a,next.id)){
    assert.ok(!tasks.some(x=>x.questions[0].prompt===item.questions[0].prompt))
    await correct(f,a,item)
  }
  assert.equal((await f.report(a)).follow.changes.mastered,3)
  assert.equal((await f.ledger()).balance,40)
  await f.restart()
  await f.advance(day)
  const result=await a.send('gradePreview')
  assert.equal(result.reason,'none')
  assert.ok(result.topics.every(t=>t.count===2&&t.blocked))
  assert.ok((await a.send('followProfile')).subjects.every(s=>s.mastered===1))
})
test('S9 错题订正与提示不算掌握，同年级同名孩子针对性不同，错题优先，时间和奖励分开',async t=>{
  const f=await lab(t,{grades:[4,4]}),[a,b]=f.kids
  for(const k of f.kids){
    await allow(f,k,['L4M1','L4E1','L4C1'],'daily')
    const [x]=await folder(k,(await publish(f,k,k===a?'L4M1':'L4E1')).id)
    if(k===a)await f.act(k,x.id,'submit','4')
    else assert.equal((await k.send('stepHint',{id:x.id,index:0,repeat:false,previous:null})).text,'先判断题意，再独立作答。')
    await correct(f,k,x)
  }
  await f.advance(day)
  for(const k of [a,b]){
    const expected=k===a?'数学':'英语'
    const v=await preview(f,k,'weak')
    assert.equal(v.selected[0].subject,expected)
    assert.equal(v.selected[0].verification,false)
    const [today,again]=await Promise.all([k.send('followDay'),k.send('followDay')])
    assert.equal(today.focus.id,again.focus.id)
    assert.equal(today.focus.subject,expected)
    const task=await f.task(k,today.focus.id)
    await correct(f,k,task)
    assert.equal((await f.report(k)).follow.changes.mastered,0)
    assert.equal((await preview(f,k)).topics.find(t=>t.subject===expected&&t.allowed).count,1)
  }
  assert.equal((await f.ledger()).balance,80)
})
test('S9 周计划按北京时间领取，影子和停发无新增，切年级不继承旧授权',async t=>{
  const f=await lab(t),[a]=f.kids
  const set=stage=>f.app.db.tx(async q=>{
    const actor=id(),{revision}=await releaseControl(q,actor,f.now(),{action:'status'})
    return releaseControl(q,actor,f.now(),{action:'update',confirmed:true,revision,stage,scope:'keep',cloud:false})
  })
  await allow(f,a,['L4M1','L4E1','L4C1'],'weekly',(weekday(f)+1)%7)
  await a.send('followDay')
  assert.equal((await f.ledger()).tasks,0)
  await f.advance(day)
  await set('shadow')
  await a.send('followDay')
  await assert.rejects(publish(f,a))
  assert.equal((await f.ledger()).tasks,0)
  await set('coach');await set('live')
  await a.send('followDay')
  assert.equal((await f.ledger()).tasks,3)
  await set('off')
  for(const x of (await a.state()).tasks)await correct(f,a,x)
  assert.equal((await f.ledger()).balance,20)
  await a.send('setGrade',{previous:4,grade:7})
  assert.equal((await a.send('gradePreview')).topics.length,0)
  await f.advance(1000)
  await a.send('setGrade',{previous:7,grade:4})
  assert.equal((await a.send('gradePreview')).topics.length,0)
})

test('S9 订正不会误列待补题，复核改判不能充当独立验证，已用情境耗尽后不再派发',async t=>{
  const f=await lab(t),[a]=f.kids
  await allow(f,a,['L4M1'])
  const seen=new Set()
  for(let i=0;i<6;i++){
    const [x]=await folder(a,(await publish(f,a)).id)
    assert.ok(!seen.has(x.questions[0].prompt))
    seen.add(x.questions[0].prompt)
    await f.act(a,x.id,'submit','9')
    if(i===0){
      await f.act(a,x.id,'appeal')
      await f.act(a,x.id,'decide','correct')
    }else await correct(f,a,x)
    const report=await f.report(a)
    assert.equal(report.plan.schedule.length,0)
    assert.equal(report.follow.changes.mastered,0)
    assert.equal(report.follow.profile.subjects.find(s=>s.name==='数学').completed,1)
    await f.advance(day)
    assert.equal((await a.send('gradePreview')).topics[0].count,0)
  }
  const empty=await preview(f,a,'weak')
  assert.equal(empty.reason,'none')
  assert.equal(empty.topics.find(v=>v.allowed).remaining,0)
  await assert.rejects(publish(f,a))
  assert.equal((await f.ledger()).tasks,6)
})

test('S9 首次成功后再次做错或求助须重建证据，选练与随堂卷共享当日名额',async t=>{
  const f=await lab(t),[a,b]=f.kids
  for(const k of [a,b]){
    await allow(f,k,['L'+k.grade+'E1'],'self')
    await correct(f,k,(await folder(k,(await publish(f,k)).id))[0])
  }
  await f.advance(7*day)
  for(const k of [a,b]){
    const v=await preview(f,k)
    assert.equal(v.selected[0].verification,true)
    const [x]=await folder(k,(await publish(f,k)).id)
    if(k===a)await f.act(k,x.id,'submit','D')
    else await k.send('stepHint',{id:x.id,index:0,previous:null,repeat:false})
    await correct(f,k,x)
    assert.equal((await f.report(k)).follow.changes.mastered,0)
    assert.equal((await f.parent.send('paperPreview',{student:k.actor})).reason,'issued')
  }
  await f.advance(day)
  for(const k of [a,b]){
    const row=(await k.send('gradePreview')).topics[0]
    assert.equal(row.count,0)
    assert.equal(row.priority,1)
    await correct(f,k,(await folder(k,(await publish(f,k,'weak')).id))[0])
  }
  await f.advance(7*day)
  for(const k of [a,b]){
    await correct(f,k,(await folder(k,(await publish(f,k)).id))[0])
    assert.equal((await f.report(k)).follow.changes.mastered,1)
  }
})
