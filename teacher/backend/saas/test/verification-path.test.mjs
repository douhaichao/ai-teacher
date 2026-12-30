import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {day,id} from '../db.mjs'
import {fixture} from './tutor-fixture.mjs'
import {sampleTopic,signSample} from './verification-fixture.mjs'
import {validateGradeBank} from '../study/grade-bank.mjs'
import {classroom} from '../classroom/store.mjs'
import {content} from '../learning.mjs'
import {mathGroup} from '../authoring/math.mjs'
import {shapeOf} from '../study/support.mjs'

async function lab(t,grades=[4,7],mutate=()=>{},extras=[],second=false){
  const folder=mkdtempSync(join(tmpdir(),'m2-'))
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  const gradeBank=join(folder,'bank.json')
  const data={version:1,topics:[4,7].map(sampleTopic)}
  const save=()=>writeFileSync(gradeBank,JSON.stringify(data))
  mutate(data);save()
  const f=await fixture(t,{enabled:false,grades,extras,second,study:{individual:true,personalized:true,gradeBank}})
  const forKid=k=>{
    const s={student:k.actor},topic=data.topics.find(x=>x.id[1]===String(k.grade))
    const preview=()=>k.send('gradePreview')
    const row=async()=>(await preview()).topics[0]
    const allow=async(schedule='manual',on=true)=>{
      const version=(await f.parent.send('gradePreview',s)).scopeVersion
      const {ticket}=await f.parent.send('gradeInspect',{...s,topic:topic.id})
      await f.parent.send('gradeScope',{...s,grade:k.grade,version,confirmed:true,schedule,weekday:6,
        topics:on?[{id:topic.id,ticket}]:[]})
    }
    const issue=async(v)=>{
      v=v??await preview()
      assert.equal(v.reason,'ready',JSON.stringify(v.topics.map(x=>[x.status,x.verification])))
      const packet={...s,mode:'mix',version:v.version,request:id(),confirmed:true}
      const [p,copy]=await Promise.all([f.parent.send('gradePublish',packet),f.parent.send('gradePublish',packet)])
      assert.equal(copy.id,p.id)
      const task=(await k.state()).tasks.find(x=>x.paper?.id===p.id)
      assert.ok(task)
      const i=topic.items.findIndex(x=>x.prompt===task.questions[0].prompt)
      assert.ok(i>=0)
      const right=()=>f.act(k,task.id,'submit',topic.items[i].answer)
      const wrong=()=>f.act(k,task.id,'submit','99999')
      const hint=()=>k.send('stepHint',{id:task.id,index:0,repeat:false,previous:null})
      return {task,i,role:topic.verification.slots[i].purpose,right,wrong,hint}
    }
    const gaps=()=>f.app.db.tx(q=>q.all('SELECT status,reason,stage,opened,updated FROM study.verification_gaps WHERE space=$1 AND student=$2',k.space,k.actor))
    return {topic,k,allow,preview,row,issue,gaps}
  }
  return {f,save,data,people:f.kids.map(forKid)}
}
import {install,materialize} from '../../../bos/server/store.mjs'
import {trialTotals} from '../study/trial.mjs'
import {followRows} from '../../../frontend/web/follow.mjs'
test('M3 两户三孩、三份周报与运营复算，七日到期、只读查看、两端共用一份验证与陪同隔离',async t=>{
  const {people:[a,b],f}=await lab(t,[4,7],()=>{},[],true)
  const other=f.other.kids[0]
  await install(f.app.db,{},f.now())
  const snap=async()=>(await materialize(f.app.db,{},null,null,f.now(),null)).trials
  const read=async k=>(await f.report(k)).follow.brief
  const date=(await read(a.k)).day
  const log=(kid,minutes,d=date,who=f.parent)=>who.send('followMinutes',{student:kid.actor,date:d,minutes})
  assert.equal((await read(a.k)).minutes,null)
  await assert.rejects(log(other,1))
  await assert.rejects(log(a.k,1,date,a.k))
  for(const x of [-1,1.3,1441,'8'])await assert.rejects(log(a.k,x))
  await log(a.k,12);await log(a.k,0)
  assert.equal((await read(a.k)).minutes,0)
  assert.equal((await read(b.k)).minutes,null)
  assert.equal((await f.other.report(other)).follow.brief.minutes,null)
  await log(a.k,null)
  assert.equal((await read(a.k)).days,0)
  for(const p of [a,b]){
    await p.allow('self')
    await (await p.issue()).right()
  }
  await f.advance(7*day-1)
  assert.equal((await read(a.k)).graded.due,0)
  await f.advance(1)
  await assert.rejects(log(a.k,12))
  const pre=await f.ledger()
  const views=await Promise.all([a.k.send('followDay'),a.k.send('followDay')])
  assert.ok(views.every(x=>x.day?.reason==='graded'&&!x.issuedNow),JSON.stringify(views.map(x=>x.day)))
  const v=await read(a.k)
  assert.equal(v.graded.due,1)
  assert.equal(v.graded.absent,1)
  assert.equal(v.actions,0)
  assert.deepEqual(await read(a.k),v)
  assert.deepEqual(await f.ledger(),pre)
  const work=await a.issue()
  assert.equal((await read(a.k)).graded.absent,1)
  await work.right()
  const answered=await read(a.k)
  assert.equal(answered.graded.pass,1)
  assert.match(answered.independent,/独立复测通过/)
  assert.equal((await read(b.k)).graded.pass,0)
  assert.equal((await f.other.report(other)).follow.brief.graded.due,0)
  const rows=await snap()
  assert.equal(rows.length,2)
  for(const k of [a.k,b.k])assert.deepEqual(trialTotals(rows.filter(x=>x.student===k.actor)),(await read(k)).graded)
  assert.ok(rows.every(v=>!('topic' in v)&&!('prompt' in v)&&!('minutes' in v)))
  assert.match(JSON.stringify(followRows((await f.report(a.k)).follow)),/到期复测 V2/)
  await log(a.k,9,answered.day)
  await f.advance(day)
  await log(a.k,6,answered.day+1)
  const saved=await read(a.k)
  assert.deepEqual([saved.minutes,saved.days,saved.today],[15,2,6])
})

test('M3 兄弟同一考点，独立通过与提示后订正分开显示，提示不算掌握',async t=>{
  const {people:[a,b],f}=await lab(t,[4,4])
  for(const p of [a,b]){
    await p.allow('self')
    await (await p.issue()).right()
  }
  await f.advance(7*day)
  await (await a.issue()).right()
  const assisted=await b.issue()
  await assisted.hint();await assisted.right()
  const left=(await f.report(a.k)).follow.brief,right=(await f.report(b.k)).follow.brief
  assert.equal(left.graded.pass,1)
  assert.equal(right.graded.pass,0)
  assert.equal(right.graded.assisted,1)
  assert.match(right.challenge,/提示后做对/)
  assert.match(left.independent,/独立复测通过/)
  assert.notEqual(left.next,right.next)
})

test('M3 30 分钟预算，分级与随堂两端同时确认只领一卷，已领作业可以从今日卡继续',async t=>{
  const {people:[a],f}=await lab(t,[4],undefined,[legacy(4).pack])
  const student=a.k.actor
  await a.allow('self')
  const {version,options}=await f.parent.send('lessonOverview',{student})
  const o=options.find(x=>x.pack==='g4-math-4')
  await f.parent.send('lessonConfirm',{student,version,key:o.key,subject:'数学',confirmed:true})
  await f.parent.send('paperSettings',{student,mode:'confirm',grade:4,revision:null,confirmed:true,subjects:['数学'],minutes:30})
  const {lessons,version:v}=await a.k.send('lessonOverview')
  await a.k.send('lessonChoose',{version:v,selected:lessons.map(x=>x.id)})
  const paper=await f.parent.send('paperPreview',{student}),grade=await a.preview()
  assert.deepEqual(paper.minuteOptions,[10,15,30])
  assert.deepEqual([paper.reason,grade.reason],['ready','ready'])
  const responses=await Promise.allSettled([
    a.k.send('gradePublish',{mode:'mix',version:grade.version,confirmed:true,request:id()}),
    f.parent.send('paperConfirm',{student,version:paper.version,confirmed:true,request:id()})
  ])
  assert.equal(responses.filter(x=>x.status==='fulfilled').length,1)
  const tasks=(await a.k.state()).tasks
  assert.equal(tasks.length,1)
  const current=await a.k.send('followDay')
  assert.equal(current.focus.id,tasks[0].id)
  assert.equal(current.day.minutes,30)
  assert.equal((await f.ledger()).balance,0)
  const answer=a.topic.items.find(x=>x.prompt===tasks[0].questions[0].prompt)?.answer??legacy(4).base
  const req={id:tasks[0].id,index:0,answer,request:id(),previous:null,repeat:false}
  await Promise.all([a.k.send('submit',req),a.k.send('submit',req)])
  const {balance,rewards}=await f.ledger()
  assert.deepEqual([balance,rewards],[20,1])
})

test('M3 旧作业占用当天名额时，分级验证顺延到次日且保留原到期日',async t=>{
  const {people:[a],f}=await lab(t,[4])
  await a.allow('daily')
  await (await a.issue()).right()
  await f.advance(7*day)
  const key=await f.assign(a.k)
  const v=await a.k.send('followDay')
  assert.equal(v.focus.id,key)
  assert.match(v.day.deferred,/复测已保留/)
  const brief=async()=>(await f.report(a.k)).follow.brief
  assert.equal((await brief()).graded.deferred,1)
  await f.advance(day)
  assert.equal((await brief()).graded.deferred,1)
  assert.equal((await brief()).graded.due,1)
})

test('M3 未审核的验证题跨周缺题，不报错、不催家长，复算分母不变',async t=>{
  const {people:[a],f}=await lab(t,[4],d=>{
    for(const slot of d.topics[0].verification.slots.slice(4))slot.state='pending'
  })
  await a.allow('daily')
  await (await a.issue()).right()
  await f.advance(7*day)
  const dayView=await a.k.send('followDay')
  assert.equal(dayView.day?.reason,'missing')
  const {follow}=await f.report(a.k)
  assert.match(follow.brief.challenge,/缺少新题/)
  assert.equal(follow.brief.graded.missing,1)
  assert.equal(follow.brief.graded.fail,0)
  assert.equal(follow.brief.actions,0)
  assert.equal((await f.report(a.k)).follow.brief.graded.due,1)
})

test('M2 两个目标按题核对用途与验算，错配、相同模板、题面或审核依据变动均拒绝',()=>{
  for(const grade of [4,7]){
    const inspect=x=>validateGradeBank({version:1,topics:[x]}).topics.get(x.id)
    const a=sampleTopic(grade)
    assert.deepEqual(inspect(a).verification.slots.map(s=>s.purpose),['diagnose','diagnose','transfer','transfer','verify','verify'])
    for(const change of [
      v=>v.items[0].answer='999',
      v=>v.verification.slots[4].purpose='diagnose',
      v=>v.verification.slots[5].reviewer='changed',
      v=>v.verification.slots[5].state='unexpected',
      v=>v.items[4].explanation='changed',
      v=>v.verification.example=v.items[3],
      v=>v.verification.goal='G1-M1'
    ]){
      const b=structuredClone(a);change(b);assert.throws(()=>inspect(b))
    }
    const b=sampleTopic(grade)
    delete b.verification
    assert.equal(inspect(b).verification.unconfirmed,true)
  }
})

test('M2 四年级、初一从订正到两次独立作答，整整七天、同日防重、掌握停练',async t=>{
  const {people,f}=await lab(t)
  for(const a of people){
    await a.allow('daily')
    const initial=await a.issue()
    assert.equal(initial.role,'diagnose')
    await initial.wrong();await initial.right()
    assert.equal((await a.row()).count,0)
    assert.equal((await a.row()).blocked,true)
  }
  await f.advance(day)
  for(const a of people){
    const transfer=await a.issue()
    assert.equal(transfer.role,'transfer')
    await transfer.right()
    assert.equal((await a.row()).count,1)
    assert.equal((await a.row()).next,f.now()+7*day)
  }
  await f.advance(7*day-1000)
  for(const a of people)assert.equal((await a.preview()).reason,'none')
  await f.advance(1000)
  for(const a of people){
    const v=await a.preview()
    assert.equal(v.selected[0].verification,true)
    const verify=await a.issue(v)
    assert.equal(verify.role,'verify')
    await verify.right()
    assert.equal((await a.row()).count,2)
  }
  await f.advance(8*day)
  const old=await f.ledger()
  for(const a of people){
    assert.equal((await a.preview()).reason,'none')
    await a.k.send('followDay')
    assert.equal((await a.row()).count,2)
  }
  assert.deepEqual(await f.ledger(),old)
})

test('M2 未审核及撤回留一条缺口，补齐后重验范围、时间和名额，旧预览失效',async t=>{
  const {people:[a],save,f}=await lab(t,[4],d=>{
    for(const slot of d.topics[0].verification.slots.slice(4))slot.state='pending'
  })
  await a.allow('daily')
  await (await a.issue()).right()
  assert.equal((await a.row()).count,1)
  await f.advance(7*day-1000)
  await a.k.send('followDay')
  assert.equal((await a.gaps()).length,0)
  await f.advance(1000)
  const old=await a.preview()
  assert.equal(old.topics[0].verification.reason,'pending')
  assert.equal((await a.gaps()).length,0)
  await a.k.send('followDay')
  const gaps=await a.gaps()
  assert.deepEqual(gaps.map(g=>g.status),['open'])
  await f.advance(1000)
  await a.k.send('followDay')
  assert.deepEqual(await a.gaps(),gaps)
  await a.allow('manual',false)
  assert.equal((await a.gaps())[0].status,'blocked')
  a.topic.verification.slots[4].state='active';save()
  assert.equal((await a.preview()).reason,'unconfirmed')
  await a.k.send('followDay')
  assert.equal((await f.ledger()).tasks,1)
  await a.allow('daily')
  assert.equal((await a.row()).count,1)
  await assert.rejects(f.parent.send('gradePublish',{student:a.k.actor,mode:'mix',version:old.version,request:id(),confirmed:true}),{status:409})
  await Promise.all([a.k.send('followDay'),a.k.send('followDay')])
  assert.equal((await f.ledger()).tasks,2)
  assert.deepEqual((await a.gaps()).map(g=>g.status),['resolved'])
  assert.equal((await a.preview()).reason,'issued')
})

test('M2 同名学生的曝光互不影响，答疑中仅换数字的题不能作复测，删除会话也不复用',async t=>{
  const {people:[a,b],f}=await lab(t,[4,4])
  const desk=await classroom(f.app,{clock:f.now})
  t.after(()=>desk.close())
  for(const x of [a,b]){
    await x.allow()
    await (await x.issue()).right()
  }
  const prompt=a.topic.items[4].prompt.replace('4','3')
  assert.equal(shapeOf(prompt),shapeOf(a.topic.items[4].prompt))
  const turn=await desk.call('talkSend',{question:'能讲讲这道题吗？'+prompt,subject:'math',cloud:false,request:id()},a.k)
  await desk.call('talkDelete',(await desk.call('talkHistory',turn,a.k)).thread,a.k)
  await f.advance(7*day)
  assert.equal((await a.row()).remaining,1)
  assert.equal((await b.row()).remaining,2)
  assert.equal((await a.issue()).i,5)
  assert.equal((await b.row()).count,1)
  assert.equal((await f.ledger()).charges,0)
})

test('M2 验证答错、受助或复核通过都不能继承旧证据，必须再独立完成两次',async t=>{
  const {people,f}=await lab(t,[4,7])
  for(const a of people){await a.allow();await (await a.issue()).right()}
  await f.advance(7*day)
  for(const [i,a] of people.entries()){
    const v=await a.issue()
    if(i===0){await v.hint();await v.right()}
    else{
      await v.wrong()
      await f.act(a.k,v.task.id,'appeal')
      await f.act(a.k,v.task.id,'decide','correct')
    }
    assert.equal((await a.row()).count,0)
    assert.equal((await a.row()).blocked,true)
  }
  await f.advance(day)
  for(const a of people){
    const r=await a.issue()
    assert.equal(r.role,'transfer')
    await r.right()
    assert.equal((await a.row()).next,f.now()+7*day)
  }
  await f.advance(7*day)
  for(const a of people){
    const r=await a.issue()
    assert.equal(r.role,'verify')
    await r.right()
    assert.equal((await a.row()).count,2)
  }
})

test('M2 确认后撤回禁止发题，学习中换版不继承证据，待审和未声明用途均停发',async t=>{
  const {people:[a],save,f}=await lab(t,[7])
  await a.allow()
  const v=await a.preview()
  a.topic.verification.slots.slice(0,2).forEach(s=>s.state='withdrawn')
  save()
  await assert.rejects(f.parent.send('gradePublish',{student:a.k.actor,mode:'mix',version:v.version,request:id(),confirmed:true}),{status:409})
  assert.equal((await a.row()).verification.reason,'withdrawn')
  await a.k.send('followDay')
  assert.deepEqual((await a.gaps()).map(g=>g.status),['blocked'])
  a.topic.verification.slots[0].state='active'
  save()
  await (await a.issue()).right()
  assert.equal((await a.row()).count,1)
  a.topic.verification.revision='synthetic-v2'
  signSample(a.topic);save()
  assert.equal((await a.preview()).topics.length,0)
  await a.allow()
  assert.equal((await a.row()).count,0)
  delete a.topic.verification
  save()
  await a.allow()
  await f.advance(day)
  assert.equal((await a.row()).verification.reason,'unconfirmed')
  assert.equal((await a.preview()).reason,'none')
})

const legacy=grade=>{
  const items=mathGroup('G'+grade+'-M1',94).items
  const asPart=x=>({prompt:x.prompt,answer:x.answer,explanation:x.reason})
  const pack={grade,...content({id:'g'+grade+'-math-4',title:'模拟原题',subject:'数学',questions:[
    {...asPart(items[0]),kind:'number',skill:grade===4?'小数位值':'绝对值',repeat:asPart(items[4])}
  ]},true)}
  return {pack,base:items[0].answer,repeat:items[4].answer}
}
test('M2 原路径从订正起算，两库并存时不重复安排也不借用另一路的证据',async t=>{
  const {people,f}=await lab(t,[4,7],undefined,[4,7].map(g=>legacy(g).pack))
  for(const a of people){
    await a.allow('daily')
    a.task=await f.assign(a.k,4)
    await f.act(a.k,a.task,'submit','999')
  }
  await f.advance(day)
  for(const a of people){
    await f.act(a.k,a.task,'submit',legacy(a.k.grade).base)
    assert.equal((await a.row()).status,'先按原任务进度跟进')
  }
  await f.advance(7*day-1000)
  for(const a of people){
    assert.equal((await a.preview()).reason,'none')
    assert.equal((await f.task(a.k,a.task)).questions[0].repeat,undefined)
  }
  await f.advance(1000)
  for(const a of people){
    assert.ok((await f.task(a.k,a.task)).questions[0].repeat)
    await f.act(a.k,a.task,'submit',legacy(a.k.grade).repeat,true)
    assert.equal((await a.row()).count,0)
    assert.equal((await a.row()).blocked,true)
  }
  await f.advance(8*day)
  for(const a of people)await a.k.send('followDay')
  assert.equal((await f.ledger()).tasks,2)
})

test('M2 分级处于等待、到期和已掌握时，原入口不得再自动派同一目标',async t=>{
  const {people:[a],f}=await lab(t,[4],undefined,[legacy(4).pack])
  const student=a.k.actor
  await a.allow()
  const {version,options}=await f.parent.send('lessonOverview',{student})
  const o=options.find(x=>x.pack==='g4-math-4')
  await f.parent.send('lessonConfirm',{student,version,key:o.key,subject:'数学',confirmed:true})
  await f.parent.send('paperSettings',{student,mode:'confirm',grade:4,revision:null,confirmed:true,subjects:['数学'],minutes:15})
  const {lessons,version:v}=await a.k.send('lessonOverview')
  await a.k.send('lessonChoose',{version:v,selected:lessons.map(x=>x.id)})
  const legacyPreview=()=>f.parent.send('paperPreview',{student})
  assert.equal((await legacyPreview()).reason,'ready')
  await (await a.issue()).right()
  await f.advance(day)
  assert.notEqual((await legacyPreview()).reason,'ready')
  await f.advance(6*day)
  assert.notEqual((await legacyPreview()).reason,'ready')
  await (await a.issue()).right()
  await f.advance(day)
  assert.notEqual((await legacyPreview()).reason,'ready')
  assert.equal((await a.row()).count,2)
})

test('M2 随题讲解只用独立例题，验证时答错订正后必须重建起点',async t=>{
  const {people:[a],f}=await lab(t,[4])
  const desk=await classroom(f.app,{clock:f.now})
  t.after(()=>desk.close())
  await a.allow()
  const first=await a.issue()
  const {hintId}=await desk.call('talkStep',{id:first.task.id,index:0,repeat:false,previous:null,request:id()},a.k)
  const turn=await desk.call('talkSend',{hintId,question:'换个例子',cloud:false,subject:'math',request:id()},a.k)
  const {text}=await desk.call('talkRead',turn,a.k)
  assert.ok(text.includes(a.topic.verification.example.prompt))
  assert.ok(a.topic.items.every(x=>!text.includes(x.prompt)))
  await first.right()
  assert.equal((await a.row()).count,0)
  await f.advance(day)
  await (await a.issue()).right()
  await f.advance(7*day)
  const fail=await a.issue()
  await fail.wrong();await fail.right()
  assert.equal((await a.row()).count,0)
  await f.advance(day)
  const again=await a.issue()
  assert.equal(again.role,'transfer')
  await again.right()
  assert.equal((await a.row()).next,f.now()+7*day)
  await f.advance(7*day)
  const last=await a.issue()
  assert.notEqual(last.i,fail.i)
  await last.right()
  assert.equal((await a.row()).count,2)
})

test('M2 复测材料撤回后不再访问，换版后相同模板不因新授权变为未见',async t=>{
  const {people:[a],f,save}=await lab(t,[7])
  await a.allow()
  const first=await a.issue()
  await first.right()
  await f.advance(7*day)
  const test=await a.issue()
  a.topic.verification.slots[test.i].state='withdrawn';save()
  assert.equal(await f.task(a.k,test.task.id),undefined)
  await assert.rejects(a.k.send('submit',{id:test.task.id,index:0,previous:null,repeat:false,answer:'1',request:id()}))
  assert.equal((await a.row()).count,1)
  assert.equal((await a.row()).remaining,1)
  a.topic.verification.revision='new-verified-only'
  signSample(a.topic);save()
  await a.allow()
  assert.equal((await a.row()).count,0)
  assert.equal((await a.row()).remaining,1)
  await f.advance(day)
  assert.notEqual((await a.issue()).i,first.i)
})
