import {test} from 'node:test'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {inspectGroup} from '../study/release.mjs'
import assert from 'node:assert/strict'
import {fixture} from './tutor-fixture.mjs'
import {content} from '../learning.mjs'
import {mathGroup} from '../authoring/math.mjs'
import {id,day} from '../db.mjs'
import {project,direction,exclusion,capability,groupKey} from '../study/individual.mjs'
import {replay} from '../study/personalized.mjs'
import {shapeOf} from '../study/support.mjs'
import {localDay} from '../tutor/policy.mjs'
import {setupStudy} from '../study/index.mjs'

const packet=(g,n)=>mathGroup('G'+g+'-M1',90+n).items
const part=v=>({prompt:v.prompt,answer:v.answer,explanation:v.reason})
const positions=[[0,4],[2,5],[1,3],[0,4]]
const extra=(grade,n)=>{
  const list=packet(grade,n),[i,j]=positions[n-4]
  return {grade,...content({id:'g'+grade+'-math-'+n,title:'专项 '+n,subject:'数学',questions:[
    {...part(list[i]),kind:'number',skill:grade===4?'小数位值':'绝对值',repeat:part(list[j])}
  ]},true)}
}
const answer=(g,n,repeat=false)=>packet(g,n)[positions[n-4][+repeat]].answer
const lab=(t,o={})=>fixture(t,{enabled:false,second:true,grades:[4,4],study:{personalized:true,individual:true},
  extras:[4,7].flatMap(g=>positions.map((_,i)=>extra(g,i+4))),...o})
const profile=async k=>(await k.send('followProfile')).subjects.find(s=>s.name==='数学')
const point=async k=>(await profile(k)).points[0]
async function miss(f,k,n){
  const task=await f.assign(k,n)
  await f.act(k,task,'submit','999')
  return task
}
async function fix(f,k,task,n){await f.act(k,task,'submit',answer(k.grade,n))}
async function lessons(f,k,ns){
  const student=k.actor
  await f.parent.send('paperSettings',{student,mode:'confirm',grade:k.grade,revision:null,confirmed:true,subjects:['数学'],minutes:15})
  for(const n of ns){
    const {version,options}=await f.parent.send('lessonOverview',{student})
    const o=options.find(x=>x.pack==='g'+k.grade+'-math-'+n)
    await f.parent.send('lessonConfirm',{subject:'数学',key:o.key,student,version,confirmed:true})
  }
  return async()=>{
    const {version,lessons}=await k.send('lessonOverview')
    await k.send('lessonChoose',{version,selected:lessons.map(x=>x.id)})
    return lessons.map(l=>l.id)
  }
}
test('S8 两户同名三孩，进度只读，换人、改判、隔离和跨日动态跟进',async t=>{
  const f=await lab(t),[a,b]=f.kids,c=f.other.kids[0]
  const select=await lessons(f,a,[4,5])
  await select()
  const before=await f.ledger()
  assert.equal((await profile(a)).course.length,2)
  assert.equal((await profile(b)).course.length,0)
  assert.deepEqual(await profile(a),await profile(a))
  assert.deepEqual(await f.ledger(),before)
  await assert.rejects(a.send('followProfile',{student:b.actor}),{status:404})
  await assert.rejects(f.parent.send('followProfile',{student:c.actor}),{status:404})
  const task=await miss(f,a,4)
  await miss(f,b,4)
  await f.advance(1000)
  await miss(f,b,5)
  assert.equal((await point(a)).stage,'first')
  assert.equal((await point(b)).stage,'stopped')
  assert.equal((await point(b)).errors,2)
  assert.deepEqual((await profile(c)).points,[])
  assert.equal((await b.send('followToday')).focus.actionable,false)
  await f.advance(day)
  assert.equal((await a.send('followToday')).focus.mode,'later')
  const change=(await b.send('followToday')).focus
  assert.equal(change.mode,'change')
  const version=change.drill
  assert.ok(version)
  await assert.rejects(a.send('followPractice',{version}),{status:409})
  const step=await b.send('followPractice',{version})
  assert.ok(step.choices&&!('answer' in step)&&!('correct' in step))
  const [one,two]=await Promise.all(['0','1'].map(answer=>b.send('followPractice',{version,answer})))
  assert.deepEqual(one,two)
  assert.equal((await b.send('followToday')).focus.drill,undefined)
  assert.equal((await point(b)).errors,2)
  await b.send('followSkip')
  await assert.rejects(b.send('followPractice',{version}),{status:409})
  assert.equal((await b.send('followToday')).focus,null)
  await f.advance(2*day)
  assert.equal((await a.send('followToday')).focus.actionable,true)
  const token=(await a.send('followProfile')).version
  await f.act(a,task,'appeal')
  assert.equal((await point(a)).stage,'pending')
  await f.act(a,task,'decide','correct')
  assert.equal((await point(a)).errors,0)
  assert.equal((await profile(a)).completed,1)
  assert.notEqual((await a.send('followProfile')).version,token)
  assert.equal((await point(b)).errors,2)
})
import {install,materialize} from '../../../bos/server/store.mjs'
test('S8 两条待验只开放一次，覆盖不算通过，七天后停练且不能借旧预览再派',async t=>{
  const f=await lab(t),[a,b]=f.kids,student=a.actor
  const select=await lessons(f,a,[6])
  const ids=await select()
  const paper=()=>f.parent.send('paperPreview',{student})
  const periodic=()=>({student,lessons:ids,kind:'week',term:'专项',minutes:15,spacing:1,start:localDay(f.now())})
  const old=await paper()
  assert.equal(old.reason,'ready')
  const x=await miss(f,a,4)
  await fix(f,a,x,4)
  await f.advance(1000)
  const y=await miss(f,a,5)
  await fix(f,a,y,5)
  await f.advance(7*day-2000)
  assert.equal((await f.task(a,x)).questions[0].repeat,undefined)
  await f.advance(1000)
  assert.equal((await a.send('followToday')).focus.id,x)
  await f.advance(1000)
  const next=await f.task(a,y)
  assert.equal(next.questions[0].reviewGate,'combined')
  await install(f.app.db,{},f.now())
  const gates=async()=> (await materialize(f.app.db,{},null,null,f.now(),null)).tasks.flatMap(t=>
    t.questions.flatMap(q=>q.fresh?.map(x=>x.state)??[])).sort()
  assert.deepEqual(await gates(),['absent','combined'])
  assert.equal(next.questions[0].repeat,undefined)
  await assert.rejects(f.act(a,y,'submit',answer(4,5,true),true),{status:409})
  await f.act(a,x,'submit',answer(4,4,true),true)
  assert.equal((await profile(a)).mastered,1)
  assert.equal((await f.task(a,y)).questions[0].reviewGate,'covered')
  assert.equal((await a.send('followToday')).focus,null)
  const r=await f.report(a)
  assert.equal(r.follow.first.pass,1)
  assert.equal(r.follow.first.covered,1)
  assert.deepEqual(await gates(),['covered','pass'])
  assert.equal(r.follow.changes.mastered,1)
  assert.ok(r.follow.changes.rows[0].elapsed>=7*day)
  assert.equal(r.follow.changes.rows[0].next,'已停止同类自动练习')
  assert.deepEqual((await f.report(b)).follow.changes.rows,[])
  assert.equal(r.follow.first.due,2)
  assert.equal(r.plan.schedule.length,0)
  assert.equal((await profile(b)).mastered,0)
  await f.advance(day)
  await select()
  assert.equal((await paper()).items.length,0)
  assert.match((await paper()).skipped[0].reason,/掌握/)
  await assert.rejects(f.parent.send('paperConfirm',{student,version:old.version,request:id(),confirmed:true}),{status:409})
  const preview=await f.parent.send('periodicBlueprint',periodic())
  assert.equal(preview.items.length,0)
  assert.match(preview.gaps[0].reason,/掌握/)
  assert.equal((await f.ledger()).balance,40)
})

test('S8 第 40 天重启、跨年级和再次指定。只有新独立首错重启该学生本轮',async t=>{
  const f=await lab(t,{disk:true,enabled:true}),[a,b]=f.kids
  const renewal=await f.parent.send('order',{request:id(),quantity:2})
  await f.parent.send('simulate',{order:renewal.id})
  const x=await miss(f,a,4)
  await fix(f,a,x,4)
  await f.advance(7*day)
  await f.act(a,x,'submit',answer(4,4,true),true)
  assert.equal((await profile(a)).mastered,1)
  await f.advance(33*day)
  await f.restart()
  assert.equal((await profile(a)).mastered,1)
  assert.equal((await a.send('followToday')).focus,null)
  assert.equal((await a.send('tutorToday')).next,undefined)
  await a.send('setGrade',{grade:7,previous:4})
  assert.deepEqual((await profile(a)).points,[])
  await f.advance(5000)
  await a.send('setGrade',{grade:4,previous:7})
  assert.equal((await profile(a)).mastered,1)
  const {revision,pack}=f.grants.find(p=>p.pack==='g4-math-5')
  await assert.rejects(a.send('practiceOpen',{pack,revision}),{status:412})
  const open=await a.send('practiceOpen',{pack,revision,reviewOnce:true})
  assert.ok(open.round)
  assert.equal((await profile(a)).mastered,1)
  const action={pack,revision,students:[a.actor],confirmed:true,request:id()}
  await assert.rejects(f.parent.send('practiceAssign',action),{status:412})
  const y=(await f.parent.send('practiceAssign',{...action,reviewOnce:true})).results[0].id
  await f.advance(2000)
  await f.act(a,y,'submit','999')
  assert.equal((await point(a)).errors,1)
  assert.equal((await point(a)).stage,'first')
  assert.equal((await profile(a)).mastered,0)
  assert.equal((await profile(b)).points.length,0)
  assert.equal((await f.ledger()).charges,0)
})
test('S8 七年级独立失败与有提示结果分开，不准第二个原题提前追考，缺题不算错',async t=>{
  const f=await lab(t,{grades:[7,7]})
  for(const k of f.kids){
    const task=await miss(f,k,4)
    await fix(f,k,task,4)
  }
  await f.advance(7*day)
  for(const [n,k] of f.kids.entries()){
    const [task]=(await k.state()).tasks,q=task.questions[0]
    assert.ok(q.repeat&&q.round)
    if(n)await k.send('stepHint',{id:task.id,index:0,round:q.round,repeat:true,previous:null})
    await f.act(k,task.id,'submit',n?answer(7,4,true):'999',true)
    const v=await point(k)
    assert.equal(v.next,f.now()+7*day)
    assert.equal(v.stage,'waiting')
    assert.equal((await k.send('followToday')).focus.strengthen,!n)
  }
  await f.advance(7*day-1)
  const focus=(await f.kids[0].send('followToday')).focus
  assert.equal(focus.mode,'back')
  assert.ok(focus.drill)
  const step=await f.kids[0].send('followPractice',{version:focus.drill})
  assert.ok(step.choices)
  await f.kids[0].send('followPractice',{version:focus.drill,answer:'0'})
  assert.equal((await point(f.kids[0])).next,f.now()+1)
  await f.advance(1)
  for(const [n,k] of f.kids.entries()){
    assert.equal((await k.send('followToday')).focus.mode,'missing')
    const r=(await f.report(k)).follow
    assert.equal(r.first.fail,n?0:1)
    assert.equal(r.first.assisted,n?1:0)
    assert.equal(r.all.missing,1)
    assert.equal(r.changes.rows[0].result,'缺少新题')
    assert.equal((await profile(k)).mastered,0)
  }
})
function simulated(grade=4){
  const at=Date.UTC(2027,2,1),student='A',space='X',tasks=[],slots=[]
  const add=(n,offset,correct=false)=>{
    const course=extra(grade,n),x=course.questions[0]
    const when=at+offset
    const event={action:'submit',event:id(),at:when,result:correct?'correct':'incorrect',assisted:false}
    const task={id:id(),space,student,subject:'数学',grade_snapshot:grade,created:when,progress:{0:{...event,trouble:!correct}},
      questions:[{...x,history:[event]}]}
    tasks.push(task)
    return task
  }
  const verify=t=>{
    const x=t.questions[0],round=id()
    const fixed={action:'submit',result:'correct',event:id(),at:t.created+1000}
    const due=fixed.at+7*day
    const e={action:'submit',event:id(),repeat:true,result:'correct',at:due,round,assisted:false}
    Object.assign(t.progress[0],fixed,{verified:true,due,correction:fixed.event,retest:e,lastReview:e})
    x.history.push(fixed,e)
    slots.push({round,task:t.id,idx:0,decision:'correct',correction:fixed.event,shape:shapeOf(x.alt.prompt),due,exposed:due})
  }
  const read=(n,options={})=>project({student,space,tasks,slots,now:at+n*day,grade,...options})
  return {add,verify,read,at,tasks,slots}
}
test('S8 影子差异。旧策略次日恢复候选，长期证据持续过滤重启、换数字和等价改名',()=>{
  for(const grade of [4,7]){
    const {add,verify,at,tasks,read}=simulated(grade)
    const x=add(4,0)
    verify(x)
    const old=[...replay(tasks,grade,at+40*day).values()][0]
    assert.equal(old.held,false)
    const plan=read(40),p=extra(grade,5).questions[0]
    assert.match(exclusion(plan,'数学',{...p,skill:'新版本的同一考法'}),/掌握/)
    assert.equal(exclusion(plan,'数学',{prompt:'已登记的其他考点',skill:grade===4?'小数比较':'数轴距离'}),'')
    assert.ok(exclusion(plan,'数学',{prompt:'未审的多能力题',skill:'未知关联'}))
    assert.equal(read(40).version,plan.version)
    assert.equal(read(40,{student:'B'}).groups.size,0)
    assert.equal(read(40,{space:'Y'}).groups.size,0)
    assert.equal(read(40,{slots:[]}).groups.values().next().value.stage,'unknown')
    const changed=x.questions[0].history
    changed.push({event:id(),at:at+39*day,action:'decide',repeat:true,result:'incorrect'})
    assert.ok(!read(40).groups.values().next().value.mastered)
  }
})
test('S8 相同数字模板只算一次，三个不同模板转前置，重复请求和兄弟姐妹记录不抬高难度',()=>{
  const {add,read,tasks}=simulated()
  const x=add(4,0)
  x.questions[0].history.push(x.questions[0].history[0])
  add(7,day)
  assert.equal(read(1).groups.values().next().value.errors.size,1)
  add(5,day*2)
  add(6,day*3)
  const g=read(4).groups.values().next().value
  assert.equal(g.errors.size,3)
  assert.equal(g.stage,'difficult')
  assert.equal(direction(read(4),tasks).focus.mode,'back')
  const other=tasks.map(t=>({...t,student:'B'}))
  assert.equal(read(4,{tasks:other}).groups.size,0)
  assert.equal(direction(read(4,{student:'B',tasks:other}),other).focus.mode,'back')
  assert.equal(direction(read(4,{quiet:true}),tasks).focus,null)
  assert.equal(direction(read(4,{exam:true}),tasks).focus,null)
})
test('S8 公网和非个性化实例不能继承本机学习策略',()=>{
  assert.equal(setupStudy({individual:true,personalized:true,publicApproved:true,spaces:new Set()},null,null,true).individual,false)
  assert.equal(setupStudy({individual:true},null,null,false).individual,false)
})

test('S8 跨两个学习日仍卡住只提醒一次，确认幂等，撤权后看不到旧建议',async t=>{
  const f=await lab(t),[a,b]=f.kids,student=a.actor
  const x=await miss(f,a,4)
  await f.act(a,x,'submit','999')
  assert.equal((await f.report(a)).follow.exceptions.length,0)
  await f.advance(day)
  await f.act(a,x,'submit','999')
  await f.act(a,x,'submit','999')
  const r=await f.report(a)
  assert.equal(r.follow.exceptions.length,1)
  const {version}=r.follow.exceptions[0]
  const payload={student,version}
  await assert.rejects(f.parent.send('followHandled',{...payload,student:b.actor}),{status:409})
  assert.deepEqual(await f.parent.send('followHandled',payload),await f.parent.send('followHandled',payload))
  await f.advance(day)
  assert.equal((await f.report(a)).follow.exceptions.length,0)
  const {drill}=(await a.send('followToday')).focus
  assert.ok(drill)
  f.update(v=>v.pack==='g4-math-4'?{...v,state:'revoked'}:v)
  assert.equal((await profile(a)).points.length,0)
  await assert.rejects(a.send('followPractice',{version:drill}),{status:409})
  assert.equal((await f.ledger()).charges,0)
})
test('S8 阅读只作原题辅导，未核映射不派题，切换回旧计划不会产生新的个人动作',async t=>{
  const f=await lab(t),[a]=f.kids,student=a.actor
  const q={skill:'人物动机',kind:'manual',prompt:'他为什么带了一把伞？',answer:'合理解释'}
  const {results}=await f.parent.send('assign',{students:[student],subject:'语文',title:'合成阅读',questions:[q],request:id()})
  const x=results[0].id
  await f.act(a,x,'submit','为了挡雨')
  await f.act(a,x,'decide','incorrect')
  await f.act(a,x,'submit','因为快要下雨了')
  await f.act(a,x,'decide','correct')
  await f.advance(8*day)
  const task=await f.task(a,x)
  assert.equal(task.progress[0].due,null)
  assert.equal(task.questions[0].repeat,undefined)
  const focus=(await a.send('followToday')).focus
  assert.equal(focus.mode,'manual')
  assert.equal(focus.drill,undefined)
  assert.equal(focus.actionable,false)
  const raw=JSON.stringify(await a.send('followProfile'))
  assert.doesNotMatch(raw,/为了挡雨|快要下雨|合理解释|他为什么|history|prompt|answer|round/)
  const y=await miss(f,a,1)
  await f.act(a,y,'submit','1')
  await f.advance(8*day)
  assert.equal((await f.task(a,y)).questions[0].reviewGate,'unknown')
  assert.equal((await f.task(a,y)).questions[0].repeat,undefined)
})
test('S8 同日复测失败不会被另一条到期记录抢先追考，改判后重算',async t=>{
  const f=await lab(t),[a]=f.kids
  const x=await miss(f,a,4)
  await fix(f,a,x,4)
  await f.advance(100)
  const y=await miss(f,a,5)
  await fix(f,a,y,5)
  await f.advance(7*day)
  await f.act(a,x,'submit','999',true)
  const r=await f.task(a,x),last=r.progress[0].lastReview
  assert.equal((await f.task(a,y)).questions[0].reviewGate,'combined')
  assert.equal((await f.task(a,y)).questions[0].repeat,undefined)
  await a.send('appeal',{repeat:true,id:x,index:0,previous:last.event,feedback:'合成复核',request:id()})
  await f.act(a,x,'decide','correct',true)
  assert.equal((await point(a)).stage,'mastered')
  assert.equal((await f.task(a,y)).questions[0].reviewGate,'covered')
  assert.equal((await f.report(a)).follow.first.pass,1)
})
test('S8 证据先后顺序和授权版本，历史错迟判不重新激活，证明撤销转待核',()=>{
  const {add,verify,at,read}=simulated()
  const root=add(4,0),old=add(5,day)
  verify(root)
  old.questions[0].history.push({event:id(),action:'decide',result:'incorrect',at:at+10*day})
  const master=read(12)
  assert.equal(master.groups.values().next().value.stage,'mastered')
  const copy=structuredClone(root)
  copy.historyOnly=true
  assert.equal(read(12,{tasks:[copy]}).groups.values().next().value.stage,'mastered')
  copy.progress.tutorWithdrawn=true
  assert.equal(read(12,{tasks:[copy]}).groups.size,0)
  assert.equal(read(12,{slots:[]}).groups.values().next().value.stage,'unknown')
  assert.equal(capability(4,'英语',root.questions[0]),null)
  assert.notEqual(groupKey(4,'数学',root.questions[0]),groupKey(4,'数学',{skill:'G4-M1',prompt:'未经审定'}))
})

test('S8 合成授权库存，首轮失败后使用非保留练习，次轮通过，改讲法不重置排期或奖励',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'s8-authorized-')),release=join(folder,'reviewed.json')
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  const f=await lab(t,{study:{personalized:true,individual:true,release}})
  const [a,b]=f.kids,g=mathGroup('G4-M1',47)
  const grant={...g,approvedHash:inspectGroup(g).watermark,state:'active',license:'SYNTHETIC TEST ONLY',
    reviewer:'TEST',publisher:'TEST',from:0,until:null,spaces:[f.parent.space]}
  writeFileSync(release,JSON.stringify({generation:1,groups:[grant]}))
  const task=await miss(f,a,4)
  await fix(f,a,task,4)
  await f.advance(7*day)
  await f.act(a,task,'submit','999',true)
  const deadline=(await point(a)).next
  await f.advance(day)
  const focus=(await a.send('followToday')).focus
  const version=focus.drill
  assert.ok(version)
  const step=await a.send('followPractice',{version})
  const candidate=g.items.find(v=>v.prompt===step.ask)
  assert.match(candidate.role,/^diagnostic/)
  assert.ok(!step.answer&&!step.explanation)
  await assert.rejects(b.send('followPractice',{version}),{status:409})
  const verdict=await a.send('followPractice',{version,answer:candidate.answer})
  assert.equal(verdict.ok,true)
  assert.equal((await point(a)).next,deadline)
  assert.equal((await profile(a)).mastered,0)
  await f.advance(6*day-1)
  assert.equal((await f.task(a,task)).questions[0].repeat,undefined)
  await f.advance(1)
  const q=(await f.task(a,task)).questions[0]
  const next=g.items.find(v=>v.prompt===q.repeat)
  assert.equal(next?.role,'review2')
  assert.equal(q.position,2)
  await assert.rejects(f.act(a,task,'submit',next.answer,true),{status:409})
  await a.send('submit',{id:task,index:0,request:id(),previous:null,repeat:true,round:q.round,answer:next.answer})
  const r=(await f.report(a)).follow
  assert.equal(r.first.fail,1)
  assert.equal(r.first.pass,0)
  assert.equal(r.all.pass,1)
  assert.equal(r.all.due,2)
  assert.equal(r.later.pass,1)
  assert.equal(r.later.due,1)
  assert.equal(r.profile.subjects[1].mastered,1)
  await f.advance(day)
  assert.equal((await a.send('followToday')).focus,null)
  assert.equal((await f.ledger()).balance,20)
  assert.equal((await f.ledger()).charges,0)
})

test('S8 只读对照输出，三份水位、决策与旧策略分歧可重复回放',t=>{
  const receipts=[]
  for(const [label,grade,kind] of [['A',4,'pass'],['B',4,'repeated'],['C',7,'first']]){
    const f=simulated(grade),first=f.add(4,0)
    if(kind==='pass')f.verify(first)
    if(kind==='repeated')f.add(5,day)
    const days=kind==='pass'?40:2
    const before=JSON.stringify(f.tasks)
    const plan=f.read(days)
    const old=[...replay(f.tasks,grade,plan.now).values()][0]
    const group=plan.groups.values().next().value
    const focus=direction(plan,f.tasks).focus
    const why=exclusion(plan,'数学',extra(grade,6).questions[0])
    assert.equal(plan.version,f.read(days).version)
    assert.equal(JSON.stringify(f.tasks),before)
    const action=focus?.mode??'stop'
    receipts.push({student:label,grade,days,watermark:group.events.length,stage:group.stage,
      oldHeld:old.held,newHeld:!!why,action,reason:why||focus.why})
  }
  assert.deepEqual(receipts.map(r=>r.action),['stop','change','later'])
  assert.deepEqual(receipts.map(r=>r.newHeld),[true,false,true])
  t.diagnostic(JSON.stringify(receipts))
})
