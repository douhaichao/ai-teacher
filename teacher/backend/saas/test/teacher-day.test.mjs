import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './tutor-fixture.mjs'
import {day,id} from '../db.mjs'
import {content} from '../learning.mjs'
import {mathGroup} from '../authoring/math.mjs'
import {budgetFor,portion} from '../study/time.mjs'
import {chooseMethod,methodStats} from '../study/method.mjs'

const packet=(grade,n)=>mathGroup('G'+grade+'-M1',90+n).items
const extra=(grade,n=4)=>{
  const q=x=>({prompt:x.prompt,answer:x.answer,explanation:x.reason}),list=packet(grade,n)
  return {grade,...content({id:'g'+grade+'-math-'+n,title:'小练习 '+n,subject:'数学',questions:[
    {...q(list[n===4?0:2]),kind:'number',skill:grade===4?'小数位值':'绝对值',repeat:q(list[n===4?4:5])}
  ]},true)}
}
const lab=(t,opts={})=>fixture(t,{enabled:false,second:true,study:{personalized:true,individual:true},
  extras:[4,7].flatMap(g=>[extra(g),extra(g,5)]),...opts})
const preview=(f,k)=>f.parent.send('paperPreview',{student:k.actor})
async function confirm(f,k,n=4){
  const student=k.actor
  const {version,options}=await f.parent.send('lessonOverview',{student})
  const o=options.find(o=>o.pack==='g'+k.grade+'-math-'+n)
  return f.parent.send('lessonConfirm',{student,version,subject:'数学',key:o.key,confirmed:true})
}
async function setup(f,k,settings={}){
  const p=await preview(f,k)
  return f.parent.send('paperSettings',{student:k.actor,grade:k.grade,revision:p.policy.revision,confirmed:true,
    mode:'auto',daily:true,scopeVersion:p.scopeVersion,subjects:['数学'],minutes:10,...settings})
}
const load=k=>k.send('followDay')
const step=async(f,k,key)=>({id:key,index:0,repeat:false,previous:(await f.task(k,key)).progress[0]?.event??null})
const counts=f=>f.app.db.tx(q=>q.one(`SELECT (SELECT count(*)::int FROM study.stock) stock,(SELECT count(*)::int FROM study.papers) papers,
  (SELECT count(*)::int FROM study.coaching WHERE kind='agenda') goals`))

test('M3 已布置未动笔的作业优先于复测，不增加当天任务或奖励',async t=>{
  const f=await lab(t),[k]=f.kids
  await confirm(f,k)
  await setup(f,k,{minutes:15})
  const task=await f.assign(k,4)
  await f.act(k,task,'submit','999')
  await f.act(k,task,'submit',packet(k.grade,4)[0].answer)
  await f.advance(7*day)
  const original=await f.assign(k,5)
  const before=await f.ledger()
  const views=await Promise.all([load(k),load(k)])
  for(const v of views){
    assert.equal(v.focus.id,original)
    assert.equal(v.day.reason,'resume')
    assert.match(v.day.deferred,/复测已保留/)
  }
  assert.equal((await counts(f)).papers,0)
  assert.deepEqual(await f.ledger(),before)
  await k.send('followSkip')
  assert.equal((await load(k)).resting,true)
  assert.ok(await f.task(k,task))
})

test('S8.3 计划只由本人打开触发，双端与成人竞争同一名额，重启续学、一次发豆、离线不补发',async t=>{
  const f=await lab(t,{disk:true}),[a,b]=f.kids
  for(const k of [a,b])await confirm(f,k)
  await setup(f,b,{daily:false})
  assert.equal((await load(b)).focus,null)
  await setup(f,a)
  const before=await f.ledger(),p=await preview(f,a)
  assert.equal(p.reason,'ready')
  assert.deepEqual(await counts(f),{stock:0,papers:0,goals:0})
  await assert.rejects(f.parent.send('followDay'))
  await assert.rejects(b.send('followDay',{student:a.actor}))
  await assert.rejects(f.other.parent.send('paperPreview',{student:a.actor}))
  await f.advance(9*day)
  const copy=await a.login(),next=await preview(f,a)
  const [x,y,head]=await Promise.all([load(a),load(copy),f.parent.send('paperConfirm',{student:a.actor,request:id(),confirmed:true,version:next.version})])
  assert.equal(x.focus.id,y.focus.id)
  assert.equal(x.day.count,1)
  assert.equal(y.day.minutes,10)
  assert.ok(!/prompt|answer|questionId|marks|passage|explanation/.test(JSON.stringify(x)))
  assert.equal(head.id,(await f.task(a,x.focus.id)).paper.id)
  assert.equal((await f.ledger()).tasks,before.tasks+1)
  const saved=await counts(f)
  assert.equal(saved.papers,1);assert.equal(saved.goals,1)
  await f.restart()
  assert.equal((await load(a)).focus.id,x.focus.id)
  assert.deepEqual(await counts(f),saved)
  const request={...await step(f,a,x.focus.id),request:id(),answer:packet(4,4)[0].answer}
  await a.send('submit',request)
  await a.send('submit',request)
  assert.equal((await load(a)).day.count,0)
  assert.equal((await f.ledger()).balance,before.balance+20)
  await f.advance(day)
  assert.equal((await load(a)).day.count,0)
  assert.equal((await b.state()).tasks.length,0)
  assert.deepEqual(await counts(f),saved)
})
test('S8.3 撤权、过期课时、暂停、跳过、新增课时不继承旧授权',async t=>{
  const f=await lab(t),[a,b]=f.kids,student=a.actor
  await assert.rejects(setup(f,a),{status:422})
  const old=await preview(f,a)
  await confirm(f,a)
  await assert.rejects(setup(f,a,{scopeVersion:old.scopeVersion}),{status:409})
  await setup(f,a)
  const offer=await preview(f,a)
  await setup(f,a,{mode:'confirm',daily:false})
  await assert.rejects(a.send('paperConfirm',{request:id(),version:offer.version}))
  await load(a)
  await setup(f,a)
  await f.parent.send('studyPreference',{student,paused:true})
  assert.equal((await load(a)).resting,true)
  await f.parent.send('studyPreference',{student,paused:false})
  await a.send('followSkip')
  assert.equal((await load(a)).resting,true)
  await f.advance(day)
  await confirm(f,a,5)
  const {lessons,version}=await a.send('lessonOverview')
  const later=(await f.parent.send('lessonOverview',{student})).lessons.find(l=>l.detail.pack==='g4-math-5')
  assert.equal(lessons.length,2)
  await a.send('lessonChoose',{version,selected:[later.id]})
  assert.equal((await load(a)).day.reason,'unconfirmed')
  assert.equal((await counts(f)).stock,0)
  await confirm(f,b)
  await setup(f,b,{minutes:15})
  const plan=await load(b)
  assert.equal(plan.focus.subject,'数学')
  assert.equal(plan.day.minutes,15)
  assert.equal(plan.focus.skill,'绝对值')
  const task=await f.task(b,plan.focus.id)
  await b.send('paperPause',{id:task.paper.id})
  assert.equal((await load(b)).day.count,0)
  await b.send('paperResume',{id:task.paper.id})
  assert.equal((await load(b)).focus.id,task.id)
})
test('S8.3 每个孩子的讲法跟着追问走，删除、撤回与旧端回放不恢复偏好',async t=>{
  const f=await lab(t,{grades:[4,4]}),[a,b]=f.kids
  for(const k of [a,b]){
    await confirm(f,k)
    await setup(f,k,{remember:true})
  }
  const action=async k=>(await k.send('paperPreview')).method
  const style={method:'columns',subject:'数学',version:(await action(a)).version}
  await a.send('paperMethod',style)
  await assert.rejects(b.send('paperMethod',style),{status:409})
  for(const k of [a,b]){
    const {focus}=await load(k)
    await f.act(k,focus.id,'submit','999')
    const data=await step(f,k,focus.id)
    const h=await k.send('stepHint',data)
    assert.equal(h.card.code,'G4-M1')
    const r=await k.send('coachReply',{...data,choice:k===a?-1:0})
    if(k===b){assert.equal(r.action,'check-unit-count');continue}
    assert.equal(r.action,'place-table')
    assert.equal((await k.send('coachChange',data)).action,'place-grid')
    await k.send('paperMethod',{method:'forget',version:(await action(k)).version})
    await assert.rejects(k.send('paperMethod',style),{status:409})
    assert.ok((await k.send('stepHint',data)).card)
    assert.equal((await k.send('coachReply',{...data,choice:-1})).action,'place-grid')
    await k.send('paperMethod',{...style,version:(await action(k)).version})
    await setup(f,k,{remember:false})
    assert.equal(await action(k),null)
    await setup(f,k,{remember:true})
    assert.equal((await action(k)).method,undefined)
    assert.ok((await k.send('stepHint',data)).card)
  }
})
test('S8.3 预算按秒扣除，阅读去重、测评占位、已安排不重复扣、任一档位留两分钟',()=>{
  for(const minutes of [10,15,30]){
    const work=[{seconds:120,material:'a',readSeconds:60},{seconds:120,material:'a',readSeconds:60},{seconds:60}]
    const time=budgetFor(minutes,(minutes*60-600)*1000,work)
    assert.equal(time.reserved,360)
    assert.equal(portion(time,120,true).optional,1)
    assert.equal(portion({...time,left:239},120,true).optional,0)
    assert.equal(portion({...time,usedMs:(minutes*60-240)*1000+1},120).count,0)
    assert.equal(portion({...time,left:0},120).count,1)
  }
})
test('S8.3 同能力讲法只比较后续独立表现，每种至少三次，混用及同题订正不能计入',()=>{
  const events=[]
  for(let i=0;i<6;i++)events.push({at:i*2,teaching:i%2?'b':'a',mark:'x',assisted:true},
    {at:i*2+1,first:true,mark:String(i),correct:i%2===1})
  assert.equal(chooseMethod({events:events.slice(2)},'a','b'),undefined)
  assert.equal(chooseMethod({events},'a','b','steps').columns,true)
  assert.equal(chooseMethod({events,switchFrom:'b'},'a','b').columns,false)
  assert.equal(methodStats(events.map(e=>({...e,mixed:true}))).size,0)
  assert.equal(methodStats(events.map(e=>({...e,mark:'x'}))).size,0)
})

test('S8.3 先核验再辅导，不够时间不塞新课，七天前一秒不会提前出题',async t=>{
  const f=await lab(t),[a,b]=f.kids
  for(const k of [a,b]){
    await confirm(f,k,5)
    await setup(f,k)
    const task=await f.assign(k,4)
    await f.act(k,task,'submit','999')
    await f.act(k,task,'submit',packet(k.grade,4)[0].answer)
  }
  await f.advance(7*day-1)
  for(const k of [a,b]){
    const {focus}=await load(k)
    assert.equal(focus.mode,'wait')
    assert.equal((await k.state()).tasks[0].questions[0].repeat,undefined)
  }
  await f.advance(1)
  const other=await f.assign(a,5)
  await f.act(a,other,'submit','999')
  const plan=await load(a)
  assert.equal(plan.focus.mode,'due')
  assert.notEqual(plan.focus.id,other)
  assert.equal(plan.day.optional,0)
  assert.equal((await counts(f)).papers,0)
  const k=b,task=(await k.state()).tasks[0]
  await f.act(k,task.id,'submit','999',true)
  await f.advance(day)
  const next=await load(k)
  assert.equal(next.focus.mode,'back')
  assert.ok(next.focus.drill)
  assert.equal(next.day.count,1)
  const v=await k.send('followPractice',{version:next.focus.drill})
  assert.ok(v.ask&&!v.answer)
  await k.send('followPractice',{version:v.version,answer:'0'})
  assert.equal((await load(k)).day.count,0)
  assert.equal((await counts(f)).papers,0)
})
test('S8.3 四个阅读能力限原作业，能追问换法、保留人工复核，隔周不自动追考',async t=>{
  const extras=[4,7].flatMap(g=>['语文','英语'].map((subject,i)=>({grade:g,...content({
    id:'g'+g+(i?'-en-':'-cn-')+'9',subject,title:'合成阅读',
    passage:i?g===7?'I usually walk. This week I cycle.':'A red ball is near the school gate.':'小明把纸压住，以免纸被吹走。',
    questions:[{kind:'choice',prompt:i?'Where is the ball?':'他为什么压住纸？',options:['甲','乙','丙','丁'],answer:'A',skill:'原文依据',explanation:'核对原文。'}]
  },true)})))
  const f=await lab(t,{extras})
  for(const k of f.kids){
    const student=k.actor
    for(const subject of ['语文','英语']){
      const {version,options}=await f.parent.send('lessonOverview',{student})
      const {pack,key}=options.find(o=>o.subject===subject)
      await f.parent.send('lessonConfirm',{student,subject,version,key,confirmed:true})
      await setup(f,k,{subjects:['语文','英语']})
      assert.equal((await preview(f,k)).items.length,0)
      assert.equal((await load(k)).day.count,0)
      const {revision}=f.grants.find(p=>p.pack===pack)
      const {results}=await f.parent.send('practiceAssign',{pack,revision,confirmed:true,request:id(),students:[student]})
      const {focus}=await load(k)
      assert.equal(focus.id,results[0].id)
      const b=await step(f,k,focus.id)
      assert.equal((await k.send('stepHint',b)).card.code,'G'+k.grade+'-'+(subject==='英语'?'E1':'C1'))
      const first=await k.send('coachReply',{...b,choice:-1})
      assert.ok(first.canChange)
      assert.ok((await k.send('coachChange',b)).columns)
      await f.act(k,focus.id,'submit','B')
      await f.act(k,focus.id,'appeal')
      assert.equal((await f.task(k,focus.id)).progress[0].result,'needs_review')
      await f.act(k,focus.id,'decide','correct')
      await f.advance(day)
    }
  }
  await f.advance(7*day)
  for(const k of f.kids){
    const {tasks}=await k.state()
    assert.equal(tasks.length,2)
    assert.ok(tasks.every(t=>!t.questions[0].repeat&&!t.progress[0].due))
    assert.equal((await load(k)).day.count,0)
  }
  assert.equal((await counts(f)).papers,0)
})
test('S8.3 仅授权当前年级，跨年级不复用，偏好过期不重放，旧候选撤权后无库存变动',async t=>{
  const f=await lab(t),[a,b]=f.kids
  await confirm(f,a);await setup(f,a)
  const old=await preview(f,a)
  await a.send('setGrade',{grade:7,previous:4})
  await f.advance(1)
  await a.send('setGrade',{grade:4,previous:7})
  assert.equal((await preview(f,a)).policy.daily,false)
  await assert.rejects(a.send('paperConfirm',{version:old.version,request:id()}),{status:409})
  await load(a)
  await confirm(f,b);await setup(f,b,{remember:true})
  const initial=(await b.send('paperPreview')).method
  await b.send('paperMethod',{version:initial.version,subject:'数学',method:'columns'})
  const fresh=await preview(f,b)
  f.update(g=>({...g,state:'withdrawn'}))
  await assert.rejects(b.send('paperConfirm',{version:fresh.version,request:id()}))
  await load(b)
  assert.equal((await counts(f)).stock,0)
  await f.advance(30*day)
  await f.app.db.tx(q=>q.run("UPDATE periods SET ends=ends+86400000"))
  assert.equal((await b.send('paperPreview')).method.method,undefined)
})

test('S8.3 同样首错，连续受挫后改用数位表；时间不足保留原题，不分配额外诊断',async t=>{
  const f=await lab(t,{grades:[4,4]}),[a,b]=f.kids
  for(const k of [a,b]){
    await confirm(f,k);await setup(f,k)
    const plan=await load(k),task=plan.focus.id
    await f.act(k,task,'submit','999')
    if(k===a){
      const arg=await step(f,k,task)
      await k.send('stepHint',arg)
      assert.equal((await k.send('coachReply',{...arg,choice:-1})).visual,'grid')
      await f.act(k,task,'submit','999')
      const end=await load(k)
      assert.equal(end.day.count,0)
      assert.equal(end.focus.mode,'stop')
    }
  }
  await f.advance(3*day)
  const x=await load(a),y=await load(b)
  assert.equal(x.focus.skill,y.focus.skill)
  const args=await step(f,a,x.focus.id)
  await a.send('stepHint',args)
  const retry=await a.send('coachReply',{...args,choice:-1})
  assert.equal(retry.action,'place-table')
  assert.match(retry.why,/上次/)
  assert.equal(y.day.optional,1)
  await f.app.db.tx(async q=>{
    for(let i=0;i<13;i++){
      const until=f.now()-i*30000
      await q.run('INSERT INTO tutor.intervals VALUES($1,$2,$3,$4,$5,$6,$7)',b.space,b.actor,id(),y.focus.id,'temporary',until-30000,until)
    }
  })
  const low=await load(b)
  assert.equal(low.day.reason,'time')
  assert.equal(low.day.count,0)
  await assert.rejects(b.send('followPractice',{version:y.focus.drill}),{status:409})
  assert.equal((await counts(f)).papers,2)
  assert.equal((await f.ledger()).charges,0)
})
test('S8.3 阶段测评留位，今日卡不派卷、不泄露题干，次日再按允许范围计算',async t=>{
  const f=await lab(t),[k]=f.kids,student=k.actor
  const lesson=await confirm(f,k)
  await setup(f,k)
  const start=Math.floor((f.now()+28800000)/day)
  const body={student,kind:'week',term:'专项',lessons:[lesson.id],start,minutes:15,spacing:1}
  const plan=await f.parent.send('periodicBlueprint',body)
  assert.equal(plan.segments[0].day,start)
  await f.parent.send('periodicPublish',{...body,version:plan.version,dates:[start],confirmed:true,acceptGaps:true,request:id()})
  const old=await counts(f),today=await load(k)
  assert.equal(today.resting,true)
  assert.equal(today.focus,null)
  assert.equal(JSON.stringify(today).includes(packet(4,4)[0].prompt),false)
  const p=await preview(f,k)
  assert.equal(p.reason,'periodic')
  assert.ok(p.time.reserved>=120)
  assert.deepEqual(await counts(f),old)
  await f.advance(day)
  assert.equal((await load(k)).day.count,0)
})

import {releaseControl,checkDispatch,SafetyStop} from '../study/rollout.mjs'
import {materialize,install} from '../../../bos/server/store.mjs'
import {supervision} from '../../../bos/metrics/report.mjs'

function controller(f){
  const actor=id(),run=b=>f.app.db.tx(q=>releaseControl(q,actor,f.now(),b))
  const read=()=>run({action:'status'})
  const set=async(stage,patch={})=>run({action:'update',revision:(await read()).revision,confirmed:true,scope:'keep',cloud:false,stage,...patch})
  return {read,set}
}
test('S8.4 两户三孩，回放无副作用，名单及逐级恢复，版本冲突、关闭后仍可交原任务',async t=>{
  const f=await lab(t,{disk:true}),[a,b]=f.kids,[other]=f.other.kids
  for(const [family,k] of [[f,a],[f,b],[f.other,other]]){
    await confirm(family,k)
    await setup(family,k)
  }
  const {read,set}=controller(f)
  const before=await f.ledger()
  const previous=await preview(f,a)
  await set('off')
  await assert.rejects(set('live'),{status:409})
  await assert.rejects(set('shadow',{confirmed:false}),{status:403})
  await assert.rejects(set('shadow',{scope:'list',spaces:[]}),{status:422})
  const shadow=await set('shadow',{scope:'list',spaces:[a.space]})
  const replay=k=>f.parent.send('followReplay',{student:k.actor})
  await assert.rejects(a.send('followReplay',{student:a.actor}),{status:403})
  await assert.rejects(replay(other))
  for(const k of [a,b]){
    const v=await replay(k)
    assert.deepEqual(v,await replay(k))
    assert.equal(v.stage,'shadow')
    assert.equal(v.reason,'ready')
    assert.equal(v.items.length,1)
    assert.ok(!/answer|passage|prompt|explanation/.test(JSON.stringify(v)))
    assert.equal((await load(k)).focus,null)
  }
  await assert.rejects(f.parent.send('paperConfirm',{student:a.actor,request:id(),confirmed:true,version:(await replay(a)).version}))
  assert.deepEqual(await f.ledger(),before)
  await set('coach')
  await assert.rejects(set('live',{revision:shadow.revision}),{status:409})
  assert.ok(!(await load(a)).issuedNow)
  assert.deepEqual(await counts(f),{stock:0,papers:0,goals:0})
  const live=await set('live')
  assert.equal(live.limited,true)
  assert.ok(!JSON.stringify(live).includes(a.space))
  await assert.rejects(set('live',{scope:'all'}),{status:409})
  await assert.rejects(f.parent.send('paperConfirm',{student:a.actor,request:id(),confirmed:true,version:previous.version}),{status:409})
  assert.equal((await load(other)).focus,null)
  const x=await load(a)
  assert.equal(x.issuedNow,true)
  await install(f.app.db,{},f.now())
  const data=await materialize(f.app.db,{},null,null,f.now(),null)
  assert.equal(data.monitor.length,1)
  assert.equal(data.monitor[0].entry,'daily')
  assert.equal(data.monitor[0].seconds,120)
  assert.equal(data.monitor[0].protocol,'daily-2')
  assert.equal((await f.report(a)).follow.changes.rows[0].result,'还没作答')
  const off=await set('off')
  await f.restart()
  assert.equal((await read()).revision,off.revision)
  assert.equal((await load(a)).focus,null)
  await f.act(a,x.focus.id,'submit',packet(4,4)[0].answer)
  assert.equal((await f.report(a)).follow.changes.rows[0].result,'独立首答正确')
  assert.equal((await f.ledger()).balance,before.balance+20)
  assert.equal((await counts(f)).papers,1)
})
test('S8.4 失效水位或阅读违规自动停发、告警留痕、旧版本降级和恢复，账务不变',async t=>{
  const f=await lab(t),[a,b]=f.kids
  const {read,set}=controller(f)
  for(const k of [a,b]){await confirm(f,k);await setup(f,k)}
  const x=await load(a)
  assert.ok(x.issuedNow)
  const before=await f.ledger()
  for(const [reason,patch] of [['stale',{watermark:'lost'}],['reading',{entry:'review',subject:'英语'}]]){
    await f.app.db.tx(q=>q.run("UPDATE study.coaching SET state=state||$1::jsonb WHERE kind='agenda'",JSON.stringify(patch)))
    assert.equal((await load(a)).focus,null)
    const status=await read()
    assert.equal(status.stage,'off')
    assert.equal(status.issue,reason)
    assert.equal(status.history[0].reason,reason)
    assert.equal(status.history[0].protocol,'daily-2')
    assert.equal((await load(b)).focus,null)
    assert.deepEqual(await f.ledger(),before)
    for(const state of ['shadow','coach','live'])await set(state)
  }
  await f.app.db.tx(q=>q.run("UPDATE study.tutor_policy SET config=config||$1::jsonb",JSON.stringify({protocol:'old'})))
  assert.equal((await read()).issue,'version')
  assert.equal((await load(b)).focus,null)
  await f.act(a,x.focus.id,'submit',packet(4,4)[0].answer)
  assert.equal((await f.ledger()).balance,before.balance+20)
})
test('S8.4 线上前置拦截的原因互斥，按日期、年级、入口、时长交叉保护补集',()=>{
  const valid={issued:true,authorized:true,subject:'数学',current:true,mastered:false,entry:'daily'}
  for(const [reason,p] of [['repeat',{mastered:true}],['reading',{subject:'语文'}],['rights',{authorized:false}],['stale',{current:false}]]){
    assert.throws(()=>checkDispatch({...valid,...p}),x=>x instanceof SafetyStop&&x.reason===reason&&x.entry==='daily')
  }
  const w={from:0,to:2*day},f={scope:'all',grade:4,subject:'数学'}
  const rows=Array.from({length:5},(_,i)=>({student:'test-'+i,scope:'family',grade:4,subject:'数学',at:1,entry:'daily',optional:false,seconds:120,protocol:'daily-2'}))
  assert.deepEqual(supervision(rows,w,f,false),{status:'ready',days:5,students:5,daily:5,resume:0,review:0,seconds:600,optional:0})
  for(const patch of [{entry:'resume'},{seconds:121},{at:day+1},{grade:7},{optional:true},{subject:'语文'}])
    assert.deepEqual(supervision([...rows,{...rows[0],student:'extra',...patch}],w,f,false),{status:'protected'})
  assert.deepEqual(supervision(rows,w,f,true),{status:'protected'})
})
