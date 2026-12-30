import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './tutor-fixture.mjs'
import {newReviews} from '../../../bos/metrics/report.mjs'
import {csv} from '../../../bos/server/csv.mjs'
import {install,materialize} from '../../../bos/server/store.mjs'
import {taskBuffer,unpack} from '../../../bos/metrics/blocks.mjs'
import {resources,periods} from '../study/outcomes.mjs'
import {followRows} from '../../../frontend/web/follow.mjs'
import {id} from '../db.mjs'

test('E3 一天一个目标，免打扰、跳过、双端、暂停、例外按人去重并随裁决更新',async t=>{
  const f=await fixture(t,{study:{},second:true})
  const [a,b]=f.kids,student=a.actor,other=await a.login()
  const task=await f.assign(a)
  await f.act(a,task,'submit','9')
  assert.equal((await a.send('followToday')).remind,false)
  await f.parent.send('followSettings',{student,enabled:true})
  await assert.rejects(b.send('followSettings',{student,enabled:true}))
  await assert.rejects(f.other.parent.send('followSettings',{student,enabled:true}))
  const r=await Promise.all([a.send('followToday'),other.send('followToday')])
  assert.equal(r.filter(x=>x.remind).length,1)
  assert.equal(r[0].focus.strengthen,false)
  await a.send('followSkip')
  assert.equal((await other.send('followToday')).focus,null)
  await f.advance(5*3600000)
  assert.equal((await a.send('followToday')).remind,false)
  await f.advance(8*3600000)
  await f.parent.send('studyPreference',{student,paused:true})
  assert.equal((await a.send('followToday')).focus,null)
  await f.parent.send('studyPreference',{student,paused:false})
  await f.act(a,task,'submit','8')
  const v=(await f.report(a)).follow
  assert.equal(v.exceptions.length,1)
  assert.equal(v.focus.mode,'change')
  assert.equal(v.focus.strengthen,false)
  assert.equal((await f.report(b)).follow.exceptions.length,0)
  await f.parent.send('followHandled',{student,version:v.exceptions[0].version})
  assert.equal((await f.report(a)).follow.exceptions.length,0)
  await f.act(a,task,'appeal')
  assert.equal((await f.report(a)).follow.exceptions[0].review,true)
  await assert.rejects(f.parent.send('followHandled',{student,version:v.exceptions[0].version}))
  await f.act(a,task,'decide','correct')
  assert.equal((await f.report(a)).follow.exceptions.length,0)
})
test('E4 第七天缺席，首次失败，申诉与改判、快照和兼容停用恢复',async t=>{
  const study={},f=await fixture(t,{study,disk:true}),a=f.kids[0],task=await f.assign(a)
  await f.act(a,task,'submit','9')
  await f.act(a,task,'submit','1')
  await f.advance(7*f.day)
  const before=(await f.report(a)).follow
  assert.equal(before.first.absent,1)
  assert.equal(before.service.ms,null)
  assert.equal(before.service.cost,null)
  await f.act(a,task,'submit','9',true)
  assert.equal((await f.report(a)).follow.first.fail,1)
  await a.send('appeal',{id:task,index:0,repeat:true,request:id(),feedback:'请核对复测',previous:(await f.task(a,task)).progress[0].lastReview.event})
  assert.equal((await f.report(a)).follow.first.pending,1)
  await f.act(a,task,'decide','correct',true)
  const after=(await f.report(a)).follow
  assert.equal(after.first.pass,1)
  assert.equal(after.focus,null)
  await install(f.app.db,{},f.now())
  const data=await materialize(f.app.db,{},null,null,f.now(),null)
  assert.equal(data.tasks[0].questions[0].fresh[0].state,'pass')
  assert.equal(after.service.adult,1)
  assert.ok(followRows(after).some(r=>r.includes('1 / 1')))
  const l=await f.ledger()
  study.newRounds=false
  await f.restart(false)
  assert.equal((await f.report(a)).follow.first.pass,1)
  study.newRounds=true
  await f.restart()
  assert.deepEqual(await f.ledger(),l)
  assert.equal((await f.report(a)).follow.first.pass,1)
})
test('E4 P27 分母、首次与全部日期、小组互补保护、数值块和导出',()=>{
  const w={from:0,to:100},f={grade:null,subject:'',scope:'all'}
  const samples=['pass','pass','pass','fail','assisted','assisted','absent','absent','absent','missing']
  const facts=samples.map(state=>({source:8,due:12,first:true,state}))
  const {first:r}=periods(facts,()=>true)
  assert.deepEqual([r.pass,r.started,r.due,r.independent],[3,6,10,4])
  const row=i=>({student:i,grade:4,scope:'family',subject:'数学',created:1,submits:[],questions:[{fresh:[facts[i%10]],rounds:[]}]})
  const tasks=Array.from({length:50},(_,i)=>row(i))
  const v=newReviews(tasks,[],w,f,false)
  assert.equal(v.first.pass,15)
  assert.equal(newReviews(tasks.slice(0,-1),[],w,f,false).status,'protected')
  assert.equal(newReviews([...tasks,{...row(52),grade:7}],[],w,{...f,grade:4},false).status,'protected')
  const b=taskBuffer()
  for(let i=0;i<4200;i++)b.add(row(i))
  assert.equal(newReviews(unpack(b.finish().packed),[],w,f,false).first.pass,1260)
  const out=csv({fresh:v,filters:f,asOf:99,section:'reviews',snapshotId:id()})
  assert.ok(out.toString().includes('50.0%'))
  assert.equal(periods(facts,t=>t===12).first.due,0)
  assert.equal(periods(facts,t=>t===12).all.due,10)
  const s=resources([{kind:'time',at:1,until:15},{kind:'time',at:5,until:18},{kind:'model',at:6,cost:40},{kind:'fallback',at:7,cost:null}],0,20)
  assert.deepEqual([s.ms,s.cost,s.waiting,s.model,s.fallback],[17,null,1,1,1])
})

test('E3/E4 主动跳过不再提醒，先看复测提示即进入辅助组，重开不会恢复独立状态',async t=>{
  const f=await fixture(t,{study:{}})
  const [a]=f.kids,student=a.actor,task=await f.assign(a)
  await f.parent.send('followSettings',{student,enabled:true})
  const {version}=await a.send('lessonOverview')
  await a.send('lessonChoose',{selected:[],version})
  await f.act(a,task,'submit','8')
  assert.equal((await a.send('followToday')).remind,false)
  await f.act(a,task,'submit','1')
  await f.advance(7*f.day)
  const {round}= (await f.task(a,task)).questions[0]
  await a.send('stepHint',{id:task,index:0,repeat:true,previous:null,round})
  const active=(await f.report(a)).follow.first
  assert.deepEqual([active.started,active.assisted,active.absent],[1,1,0])
  await f.act(a,task,'submit','0.6',true)
  const after=(await f.report(a)).follow.first
  assert.deepEqual([after.pass,after.assisted,after.independent],[0,1,0])
})

test('S8.4 家庭与运营导出分开首轮、后续、合并和覆盖，隐藏可反推的补集',()=>{
  const w={from:0,to:100},f={grade:null,subject:'',scope:'all'}
  const samples=['fail','covered','combined','missing','assisted','pending']
  const tasks=Array.from({length:30},(_,i)=>{
    const state=samples[i%6]
    const fresh=[{source:8,due:12,first:true,state}]
    if(state==='fail')fresh.push({source:8,due:20,first:false,state:'pass'})
    return {student:'private-'+i,grade:4,scope:'family',subject:'数学',created:1,submits:[],questions:[{fresh,rounds:[]}]}
  })
  const v=newReviews(tasks,[],w,f,false)
  assert.deepEqual([v.first.pass,v.first.fail,v.first.covered,v.first.combined,v.first.due,v.first.pending],[0,5,5,5,25,5])
  assert.equal(v.later.pass,5)
  assert.equal(v.all.pass,5)
  const rows=followRows({...v,exceptions:[]})
  assert.deepEqual(rows.find(x=>x[0]==='首次 · 订正日').slice(8,10),[5,5])
  assert.ok(rows.some(x=>x[0]==='后续 · 到期日'))
  const build=fresh=>csv({fresh,filters:f,asOf:99,section:'reviews',snapshotId:id()}).toString()
  assert.match(build(v),/同类已覆盖/)
  assert.match(build(v),/后续 · 到期日/)
  const suppressed=build(newReviews(tasks.slice(1),[],w,f,false))
  assert.doesNotMatch(suppressed,/private-|同类已覆盖|后续 · 到期日/)
  assert.match(suppressed,/样本不足/)
})
