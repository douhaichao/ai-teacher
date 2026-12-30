import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './tutor-fixture.mjs'
import {day,id} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'
import {windows} from '../study/observation.mjs'
import {newReviews} from '../../../bos/metrics/report.mjs'
import {followRows} from '../../../frontend/web/follow.mjs'

test('M5 运营费用和原题结果保护重叠群体的补集',()=>{
  const people=Array.from({length:6},(_,i)=>i)
  const service=[...people.map(student=>({at:2,kind:'local',student})),
    ...people.slice(1).map(student=>({at:3,kind:'model',student,cost:800}))]
  const rows=service.map(x=>({student:x.student,grade:4,scope:'family',subject:'数学',
    questions:[{fresh:[{due:2,source:1,first:true,state:x.kind==='local'?'pass':'fail'}]}]}))
  const w={from:0,to:10},f={grade:null,scope:'all',subject:''}
  assert.equal(newReviews([],service,w,f,false).service,null)
  assert.equal(newReviews(rows,[],w,f,false).status,'protected')
  assert.equal(newReviews([],service.slice(0,6),w,f,false).service.local,6)
})
test('M5 两户三孩自愿观察，跨过七天与十四天，撤回、换年级、未填和零分开',async t=>{
  const f=await fixture(t,{enabled:false,second:true,study:{personalized:true,individual:true}})
  const [a,b]=f.kids,student=a.actor
  const view=async(k=a)=>(await f.report(k)).follow.brief.observation
  const start={student,enabled:true,version:(await view()).version,goal:16,confirmed:true}
  const send=(body,who=f.parent)=>who.send('followObservation',body)
  await assert.rejects(send(start,a))
  await assert.rejects(send(start,f.other.parent))
  await assert.rejects(send({...start,goal:0}))
  await assert.rejects(send({...start,confirmed:false}))
  await send(start)
  await send({...start,enabled:false,version:(await view()).version})
  await assert.rejects(send(start),{status:409})
  start.version=(await view()).version
  await send(start)
  await assert.rejects(send(start),{status:409})
  assert.equal((await view(b)).active,false)
  const log=async minutes=>f.parent.send('followMinutes',{student,date:localDay(f.now()),minutes})
  await log(90)
  assert.deepEqual((await view()).phases,[null,null])
  await f.advance(day)
  await log(0)
  const first=(await view()).phases[0]
  assert.equal(first.minutes,0)
  assert.equal(first.days,1)
  assert.equal(first.activeMs,null)
  assert.equal(first.budget.cost,null)
  await f.parent.send('followMinutes',{student,minutes:0,version:(await view()).version,date:localDay(f.now()),method:false})
  await f.advance(day*7)
  assert.equal((await view()).decision.status,'observing')
  assert.deepEqual((await view()).phases[0].method,{yes:0,days:1})
  assert.equal((await view()).phases[1].minutes,null)
  await log(7)
  await f.advance(day*14)
  assert.equal((await view()).decision.status,'extend')
  assert.equal((await view()).phases[1].minutes,7)
  assert.equal((await view()).decision.expand,false)
  const filtered=await f.parent.send('report',{student,days:7,subject:'数学'})
  assert.equal(filtered.follow.brief.observation,undefined)
  const stop={...start,enabled:false,version:(await view()).version}
  await a.send('setGrade',{grade:7,previous:4})
  await a.send('setGrade',{grade:4,previous:7})
  assert.equal((await view()).changed,true)
  assert.equal((await view()).phases,undefined)
  await assert.rejects(send(stop))
  await send({...stop,version:(await view()).version})
  assert.equal((await view()).active,false)
  assert.equal((await f.ledger()).charges,0)
})
test('M5 个人全科原账核对，不合并预占和实收，不把无账单写成免费',async t=>{
  const f=await fixture(t,{enabled:false,study:{personalized:true,individual:true}})
  const [a,b]=f.kids,student=a.actor
  const read=async()=>(await f.report(a)).follow
  const version=(await read()).brief.observation.version
  await f.parent.send('followObservation',{student,enabled:true,version,goal:10,confirmed:true})
  await f.advance(day)
  const ordered=(await f.parent.state()).orders[0].id
  await f.app.db.tx(async q=>{
    for(const [s,cost,purpose] of [[student,1234,'chat'],[student,null,'coaching'],[b.actor,1800,'grading']]){
      const request=id()
      await q.run('INSERT INTO usage(space,student,request,purpose,ordered,evidence,reserved,cost,created) VALUES ($1,$2,$3,$4,$5,$6,2000,$7,$8)',a.space,s,request,purpose+'/test',ordered,id(),cost,f.now())
      if(cost===null)await q.run("INSERT INTO study.model_calls VALUES($1,$2,$3,$4,'demo','timeout',$5)",a.space,s,request,localDay(f.now()),f.now())
    }
  })
  const report=await read()
  const budget=report.brief.observation.phases[0].budget
  assert.equal(budget.calls,2)
  assert.equal(budget.cost,null)
  assert.equal(budget.settled,1234)
  assert.equal(budget.pending,2000)
  assert.equal(budget.timeout,1)
  assert.equal(budget.fallback,1)
  assert.equal(budget.waiting,1)
  assert.equal(report.service.calls,1)
  assert.match(JSON.stringify(followRows(report)),/0\.0001234/)
})
test('M5 同技能迁移和到期独立核验分开计算，缺少样本不推断，异常优先复查或回退',()=>{
  const first=Date.parse('2026-01-02T00:00:00+08:00'),at=n=>first+n*day
  const events=[0,1,2,7,8,9].flatMap(d=>['transferPass','pass'].map(state=>({at:at(d),topic:'L4M1',subject:'数学',state})))
  events.push({at:at(11),topic:'L4M2',state:'transferMiss'},{at:at(12),topic:'L4M1',state:'missing'})
  const base={started:first-1,now:at(21),live:true,events,works:[{submitted:at(8),reviewed:at(9)}],original:[{due:at(7),state:'fail'}],
    minutes:[0,1,2,7,8,9].map(local_day=>({local_day:localDay(at(local_day)),state:{minutes:local_day<7?10:4,method:true}})),
    costs:[],activity:[0,7].map(n=>({kind:'time',at:at(n),until:at(n)+60000}))}
  const result=windows(base)
  assert.equal(result.pairs.length,1)
  assert.equal(result.phases[1].graded.transfer,4)
  assert.equal(result.pairs[0].after.transfer,3)
  assert.equal(result.phases[1].graded.missing,1)
  assert.equal(result.phases[1].original.fail,1)
  assert.equal(result.phases[1].reviewed,1)
  assert.equal(result.decision.status,'continue')
  assert.equal(result.decision.expand,false)
  assert.equal(windows({...base,live:false}).decision.status,'local')
  assert.equal(windows({...base,costs:[{at:first,cost:10,reserved:1}]}).decision.status,'rollback')
  assert.equal(windows({...base,now:at(20)}).decision.status,'observing')
  assert.equal(windows({...base,events:[]}).decision.status,'extend')
  events.at(-4).state='transferMiss'
  assert.equal(windows(base).decision.status,'review')
})
