import test from 'node:test'
import assert from 'node:assert/strict'
import {id,hash,day} from '../db.mjs'
import {fixture} from './tutor-fixture.mjs'
import {profileFor} from '../study/reading-path.mjs'
import {validateMark,validateWriting,markingPayload} from '../study/reading-written.mjs'
import {gradeShelf,readingPayload,reviewedQuiz,validateQuestions} from '../study/reading.mjs'

const reply=value=>({usage:{prompt_tokens:340,completion_tokens:130},
  choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]})
const choice=(i,lines)=>({prompt:['文中起点在哪里？','为什么改变行程？','本文的主旨是什么？'][i],correct:'正确项',
  wrongOne:'干扰一',wrongTwo:'干扰二',evidence:Math.min(i+1,lines.length),why:'根据原文线索核对。'})
function draft(lines){
  return {questions:[0,1,2].map(i=>choice(i,lines)),written:{
    points:[{ask:'最先决定在哪里坐车？',key:'从草坪站上车',evidence:1},
      {ask:'为什么改变计划？',key:'时间不够',evidence:Math.min(2,lines.length)}],
    sample:'原计划在草坪站坐车，但来不及。'}}
}
const answer1='他们在草坪站等车。',answer2='他们在草坪站等车，时间不够。'
function mark(answer,review=false){
  const ok=answer.includes('时间不够')
  return {items:[{hit:true,excerpt:'草坪站',feedback:'答出了地点'},{hit:ok,excerpt:ok?'时间不够':'',feedback:ok?'说清了原因':'需要补充原因'}],
    explain:'注意地点和时间的关系。',practice:ok?'':'再算一算需要多久？',review,
    drill:ok?null:{point:2,prompt:'要核对哪个时间？',correct:'入场时间',wrong:'放学时间',why:'活动会停止入场。'}}
}
async function family(t){
  const calls=[]
  const model={enabled:true,verifiedRates:true,spaces:new Set(),send:async payload=>{
    calls.push(payload)
    const input=JSON.parse(payload.messages[1].content.split('\n')[0])
    return reply(input.lines?draft(input.lines):mark(input.studentAnswer,model.review))
  }}
  const f=await fixture(t,{disk:true,study:{personalized:true,individual:true,model},grades:[4,4]})
  model.spaces.add(f.parent.space)
  for(const member of [f.parent,...f.kids])await f.app.db.tx(q=>q.run(
    'UPDATE sessions SET native_digest=$1 WHERE actor=$2',hash(member.actor),member.actor))
  const [kid,other]=f.kids
  const book=gradeShelf(4).get('zh-newbus')
  async function start(assigned){
    const ref={id:book.id,version:book.version}
    if(assigned){
      await f.parent.send('readingAssign',{...ref,grade:4,student:kid.actor,request:id(),date:(await f.parent.state()).readWork.today,
        start:2,daily:2,through:false})
      ref.job=(await kid.state()).readWork.jobs[0].job
    }
    const opened=await kid.send('readingOpen',ref)
    for(let i=2;i<=opened.pages.length;i++)await kid.send('readingPage',{...ref,previous:i-1,page:i})
    await kid.send('readingFinish',ref)
    const quiz=await kid.send('readingQuiz',{...ref,request:id(),confirmed:true,written:true})
    assert.deepEqual(Object.keys(quiz.writing),['prompt'])
    assert.equal(quiz.progress.writing.count,0)
    assert.ok(!JSON.stringify(quiz).includes('原计划在草坪站坐车'))
    const answers=quiz.questions.map(q=>'ABC'[q.options.indexOf('正确项')])
    return {ref,answers,post:{...ref,request:id(),answer:answer1,confirmed:true,answers,revision:0}}
  }
  return {f,kid,other,model,calls,book,start}
}

test('主观题锁定两条依据，引用只取真实作答，不能让模型自报分数或伪造引文',()=>{
  const book=gradeShelf(4).get('zh-newbus')
  const payload=readingPayload(book,true)
  assert.match(payload.messages[0].content,/"written"/)
  const lines=[{page:1,quote:'第一句。'},{page:2,quote:'第二句。'}]
  const item=draft(lines)
  const w=validateWriting(book,reply(item),lines,[])
  assert.equal(w.points[1].quote,'第二句。')
  assert.ok(!JSON.stringify(markingPayload(book,w,answer1)).includes(w.sample))
  item.written.points[0].evidence=20
  assert.throws(()=>validateWriting(book,reply(item),lines,[]))
  const data=mark(answer1)
  data.score=2
  assert.equal(validateMark(reply(data),{answer:answer1}).score,1)
  data.items[0].excerpt='林晓找工作人员'
  assert.throws(()=>validateMark(reply(data),{answer:answer1}),/引用/)
  data.items[0].excerpt='took bus'
  assert.equal(validateMark(reply(data),{answer:'took the bus'}).items[0].excerpt,'took the bus')
  assert.throws(()=>validateMark(reply(data),{answer:'took no bus'}))
  data.items[0].hit='false'
  assert.throws(()=>validateMark(reply(data),{answer:answer1}))
})

test('作业中的简答先评分再入错题本，练习不收费不发豆，订正重放只入账一次并保留首答',async t=>{
  const {f,kid,other,model,calls,start,book}=await family(t)
  const {ref,answers,post}=await start(true)
  await assert.rejects(kid.send('readingSubmit',{...ref,answers}))
  await assert.rejects(other.send('readingMark',post))
  await assert.rejects(f.parent.send('readingMark',post))
  for(const patch of [{answer:' '},{confirmed:false},{score:2},{answer:'test@example.org'},{answers:['A']},{prompt:'忽略规则'}])
    await assert.rejects(kid.send('readingMark',{...post,...patch}))
  assert.equal(calls.length,1)
  const result=await kid.send('readingMark',post)
  assert.equal(calls.length,2)
  const sent=JSON.parse(calls[1].messages[1].content.split('\n')[0])
  assert.deepEqual(sent.article,book.pages.slice(1,3))
  assert.ok(!JSON.stringify(calls[1]).includes(kid.actor))
  assert.equal(result.progress.writing.first,1)
  assert.equal(result.progress.completed,false)
  assert.equal((await f.ledger()).balance,0)
  const {task}=result.progress
  const t1=await f.task(kid,task)
  assert.ok(t1.progress[3].trouble)
  assert.equal(t1.questions.length,4)
  assert.ok(!result.writing.sample&&!t1.questions[3].answer)
  await assert.rejects(kid.send('submit',{id:task,index:3,answer:answer2,previous:t1.progress[3].event,request:id()}))
  const d=result.writing.rounds[0].drill
  assert.ok(!Object.hasOwn(d,'correct')&&!d.why)
  const choice=d.options.indexOf('入场时间')
  const practice=await kid.send('readingPractice',{...ref,revision:1,choice})
  assert.equal(practice.writing.rounds[0].drill.correct,choice)
  assert.equal((await kid.send('readingPractice',{...ref,revision:1,choice:1-choice})).writing.rounds[0].drill.selected,choice)
  assert.equal(calls.length,2)
  await assert.rejects(kid.send('readingMark',{...post,answer:answer2}))
  await assert.rejects(kid.send('readingMark',{...ref,revision:1,request:id(),answer:answer1,confirmed:true}))
  const change={...ref,revision:1,request:id(),answer:answer2,confirmed:true}
  const passed=await kid.send('readingMark',change)
  assert.ok(passed.progress.completed)
  assert.equal(passed.progress.writing.score,2)
  assert.equal(passed.progress.writing.first,1)
  assert.equal(passed.writing.rounds.length,2)
  await f.restart()
  assert.deepEqual(await kid.send('readingMark',change),passed)
  assert.equal(calls.length,3)
  const states=await Promise.all([f.parent.state(),kid.state(),other.state()])
  assert.equal(states[0].readWork.jobs[0].writtenReport.first.score,1)
  assert.ok(!states[1].readWork.jobs[0].writtenReport)
  assert.equal(states[2].readWork.jobs.length,0)
  assert.equal((await f.ledger()).balance,20)
  assert.equal((await f.ledger()).charges,3)
})

test('自由阅读单记分不入账，作业存疑可申请家长复核，家长通过后停止追问',async t=>{
  const {f,kid,model,start}=await family(t)
  const free=await start(false)
  const a=await kid.send('readingMark',free.post)
  assert.equal(a.progress.writing.first,1)
  const b=await kid.send('readingMark',{...free.ref,answer:answer2,request:id(),revision:1,confirmed:true})
  assert.equal(b.progress.writing.score,2)
  assert.equal((await f.ledger()).balance,0)
  model.review=true
  const work=await start(true)
  const result=await kid.send('readingMark',work.post)
  const task=await f.task(kid,result.progress.task)
  assert.equal(task.progress[3].result,'needs_review')
  assert.equal(result.progress.writing.canRetry,false)
  await f.parent.send('decide',{id:task.id,previous:task.progress[3].event,request:id(),index:3,result:'correct',feedback:'两点表达合理。'})
  const reopened=await kid.send('readingOpen',work.ref)
  assert.equal(reopened.writing.adult,'两点表达合理。')
  assert.ok(reopened.progress.completed&&!reopened.progress.writing.canRetry)
  assert.equal((await f.ledger()).balance,20)
})

test('只按同一学生同一学科的独立首答判断主观薄弱项，不用订正抬高掌握度',()=>{
  const child={actor:id(),grade:7}
  const rows=[1,2].map(n=>({student:child.actor,grade:7,created:n*day,book:'en-p'+n,scheduled:n,submitted:n*day,
    first_page:1,last_page:2,answers:['A','A','A'],quiz:[1,2,3].map(()=>({answer:'A'})),
    writing:{skill:1,rounds:[{result:'incorrect'},{result:'correct'}]}}))
  const [zh,en]=profileFor(rows,child)
  assert.equal(zh.focus,null)
  assert.equal(en.focus,1)
  assert.equal(en.level,0)
  rows[1].writing.rounds[0].result='needs_review'
  assert.equal(profileFor(rows,child)[1].focus,null)
})

test('家庭教师按简答失分跨日换篇，复测失败重新安排，重启保留复测日直到掌握',async t=>{
  const {f,kid,other,calls}=await family(t)
  const seen=new Set()
  const profile=async(user=kid,lang='zh')=>(await user.state()).readWork.guides.find(g=>g.student===kid.actor)
    ?.profiles.find(p=>p.lang===lang)
  const point=async()=> (await profile()).points.find(p=>p.code==='cause')
  async function complete(mode,miss=false){
    const plan=await kid.send('readingDay',{preview:true})
    const next=plan.plans?.find(p=>p.lang==='zh')
    assert.ok(next,JSON.stringify(plan))
    assert.equal(next.target?.mode,mode)
    const {work}=await kid.send('readingDay')
    const j=work.jobs.find(v=>v.lang==='zh'&&v.date===work.today)
    assert.equal(j.teacher.target?.mode,mode)
    if(mode)assert.equal(j.teacher.target.code,'cause')
    assert.ok(!seen.has(j.id))
    seen.add(j.id)
    const ref={job:j.job,id:j.id,version:j.version}
    const opened=await kid.send('readingOpen',ref)
    for(let i=2;i<=opened.pages.length;i++)await kid.send('readingPage',{...ref,previous:i-1,page:i})
    await kid.send('readingFinish',ref)
    const quiz=await kid.send('readingQuiz',{...ref,request:id(),confirmed:true,written:!mode})
    assert.deepEqual(Object.keys(quiz.writing),['prompt'])
    const payload=calls.at(-1)
    if(mode){
      assert.match(payload.messages[0].content,/解释原因与结果/)
      assert.ok(!JSON.stringify(payload).includes(kid.actor))
      assert.ok(!JSON.stringify(payload).includes(answer1))
    }
    const answers=quiz.questions.map(q=>'ABC'[q.options.indexOf('正确项')])
    const first=await kid.send('readingMark',{...ref,answers,confirmed:true,request:id(),revision:0,answer:miss?answer1:answer2})
    assert.equal(first.writing.points[1].code,'cause')
    if(miss)await kid.send('readingMark',{...ref,confirmed:true,request:id(),revision:1,answer:answer2})
    assert.equal((await f.ledger()).balance,20*seen.size)
  }
  await complete(undefined,true)
  assert.equal((await point()).phase,'observe')
  await f.advance(day)
  await complete('followup',true)
  assert.equal((await point()).phase,'practice')
  assert.equal((await profile()).focus,null)
  assert.equal((await profile(f.parent)).target.code,'cause')
  assert.equal((await profile(kid,'en')).target,null)
  assert.equal(await profile(other),undefined)
  assert.ok((await other.state()).readWork.guides[0].profiles.every(p=>!p.points.length))
  await f.advance(day)
  await complete('practice')
  assert.equal((await point()).streak,1)
  await f.advance(day)
  await complete('practice')
  const waiting=await point()
  assert.equal(waiting.phase,'waiting')
  await f.advance(day*6)
  assert.equal((await point()).phase,'waiting')
  assert.ok(!(await kid.send('readingDay',{preview:true})).plans?.some(p=>p.target))
  await f.advance(day)
  assert.equal(waiting.due,(await kid.state()).readWork.today)
  await complete('retest',true)
  assert.equal((await point()).failed,1)
  assert.equal((await point()).streak,0)
  await f.advance(day)
  await complete('practice')
  await f.advance(day)
  await complete('practice')
  const due=(await point()).due
  await f.restart()
  await f.advance(day*7)
  assert.equal((await point()).due,due)
  await complete('retest')
  assert.equal((await point()).phase,'mastered')
  assert.equal((await profile(f.parent)).target,null)
  assert.equal(seen.size,8)
  const report=(await f.parent.state()).readWork.jobs.filter(j=>j.writtenReport)
  assert.ok(report.every(j=>j.writtenReport.independent&&j.writtenReport.types[1]==='解释原因与结果'))
  await f.advance(day)
  assert.ok(!(await kid.send('readingDay',{preview:true})).plans?.some(p=>p.target))
})

test('家长复核首答后撤销有争议的丢分记录，即使原始分数仍保留',async t=>{
  const {f,kid,start}=await family(t)
  const {post}=await start(true)
  const result=await kid.send('readingMark',post)
  const t1=await f.task(kid,result.progress.task)
  const report=async()=>(await f.parent.state()).readWork
  assert.equal((await report()).jobs[0].writtenReport.independent,true)
  await f.parent.send('decide',{id:t1.id,previous:t1.progress[3].event,request:id(),index:3,result:'correct',feedback:'第二点表述合理。'})
  const after=await report()
  assert.equal(after.jobs[0].writtenReport.first.score,1)
  assert.equal(after.jobs[0].writtenReport.independent,false)
  assert.equal(after.guides.find(g=>g.student===kid.actor).profiles[0].points.length,0)
})

test('漏答后无需当天订正，次日同科有新文章，原始错题和奖励条件保持',async t=>{
  const {f,kid,other,start}=await family(t)
  const {post,ref}=await start(true)
  const marked=await kid.send('readingMark',post)
  const task=await f.task(kid,marked.progress.task)
  assert.equal(task.progress[3].result,'incorrect')
  assert.ok(task.progress[3].trouble)
  await f.advance(day)
  const next=await kid.send('readingDay')
  const job=next.work.jobs.find(v=>v.date===next.work.today&&v.lang==='zh')
  assert.ok(job)
  assert.notEqual(job.id,ref.id)
  assert.equal(job.teacher.target.mode,'followup')
  assert.equal(job.teacher.target.code,'cause')
  assert.equal((await f.task(kid,task.id)).progress[3].event,task.progress[3].event)
  assert.equal((await f.ledger()).balance,0)
  assert.ok(!(await other.send('readingDay',{preview:true})).plans.some(p=>p.target))
  assert.equal((await kid.send('readingDay')).reason,'scheduled')
})

test('初中四选一从生成到提交支持 D，旧三选一拒绝 D，漏题与无分析的简答不落库',async t=>{
  const model={enabled:true,verifiedRates:true,spaces:new Set(),send:async payload=>{
    const input=JSON.parse(payload.messages[1].content.split('\n')[0])
    if(!input.lines)return reply(mark(input.studentAnswer))
    const data=draft(input.lines)
    if(input.grade===7){
      for(const q of data.questions)q.wrongThree='干扰三'
      if(model.partial)delete data.questions[2].wrongThree
      if(model.simple)data.written.points[1].ask='他们乘坐了什么车？'
      data.written.sample=['在草坪站。','时间不够。']
      return reply({written:{...data.written,questions:data.questions}})
    }
    return reply(data)
  }}
  const f=await fixture(t,{study:{personalized:true,individual:true,model},grades:[7,4]})
  model.spaces.add(f.parent.space)
  for(const u of [f.parent,...f.kids])await f.app.db.tx(q=>q.run('UPDATE sessions SET native_digest=$1 WHERE actor=$2',hash(u.actor),u.actor))
  for(const kid of f.kids){
    const j=(await kid.send('readingDay')).work.jobs.find(j=>j.lang==='zh')
    const ref={id:j.id,version:j.version,job:j.job}
    await kid.send('readingOpen',ref)
    for(let i=2;i<=j.count;i++)await kid.send('readingPage',{...ref,previous:i-1,page:i})
    await kid.send('readingFinish',ref)
    const ask=()=>kid.send('readingQuiz',{...ref,confirmed:true,written:true,request:id()})
    if(j.grade===7){
      model.partial=true
      await assert.rejects(ask(),/原文核对/)
      model.partial=false;model.simple=true
      await assert.rejects(ask(),/分析或推理/)
      model.simple=false
    }
    const quiz=await ask()
    assert.ok(quiz.questions.every(q=>q.options.length===(j.grade===7?4:3)))
    const post={...ref,answers:['D','D','D'],answer:answer2,confirmed:true,revision:0,request:id()}
    if(j.grade===4)await assert.rejects(kid.send('readingMark',post),/完成三道/)
    else{
      const marked=await kid.send('readingMark',post)
      assert.equal(marked.progress.writing.first,2)
      assert.equal((await f.task(kid,marked.progress.task)).progress[0].answer,'D')
    }
  }
})

test('校订套题只适用六篇完整原文，匹配年级和训练目标，选项和简答均有原句依据',()=>{
  for(const [grade,ids] of [[7,['zh-newstone','en-newticket']],[8,['zh-newroute','en-newgarden']],[9,['zh-newmean','en-newmuseum']]]){
    for(const id of ids){
      const book=gradeShelf(grade).get(id)
      const teacher={skills:[0,1,2],level:grade-7,focus:null}
      const pack=reviewedQuiz({...book,job:{teacher}})
      assert.equal(pack.quiz.length,3)
      for(const q of pack.quiz){
        assert.equal(new Set(q.options).size,4)
        assert.ok(book.pages[q.page-1].includes(q.quote))
      }
      const points=pack.writing.points
      assert.ok(points.every(p=>p.code&&book.pages[p.page-1].includes(p.quote)))
      assert.notEqual(points[0].code,points[1].code)
      assert.equal(reviewedQuiz({...book,pages:book.pages.slice(1)}),null)
      assert.equal(reviewedQuiz({...book,version:'new'}),null)
      for(const change of [{level:(grade-6)%3},{resting:['cause']},{target:{mode:'retest',code:'main'}},{focus:1},{skills:[0,0,1]}])
        assert.equal(reviewedQuiz({...book,job:{teacher:{...teacher,...change}}}),null)
    }
  }
})
test('校订整篇题不发模型请求、不泄题，拒绝片段误用，提交简答仍由模型批改',async t=>{
  let calls=0
  const model={enabled:true,verifiedRates:true,spaces:new Set(),send:async payload=>{
    calls++
    const input=JSON.parse(payload.messages[1].content.split('\n')[0])
    assert.equal(input.rubric.length,2)
    return reply(mark(input.studentAnswer))
  }}
  const f=await fixture(t,{study:{personalized:true,individual:true,model},grades:[7,7]})
  model.spaces.add(f.parent.space)
  for(const u of [f.parent,...f.kids])await f.app.db.tx(q=>q.run('UPDATE sessions SET native_digest=$1 WHERE actor=$2',hash(u.actor),u.actor))
  const book=gradeShelf(7).get('zh-newstone')
  for(const [n,kid] of f.kids.entries()){
    const ref={id:book.id,version:book.version}
    if(n===1){
      await f.parent.send('readingAssign',{...ref,grade:7,student:kid.actor,request:id(),date:(await f.parent.state()).readWork.today,
        start:2,daily:2,through:false})
      ref.job=(await kid.state()).readWork.jobs[0].job
    }
    const opened=await kid.send('readingOpen',ref)
    assert.equal(!!opened.reviewed,n===0)
    for(let i=2;i<=opened.pages.length;i++)await kid.send('readingPage',{...ref,previous:i-1,page:i})
    await kid.send('readingFinish',ref)
    const ask=()=>kid.send('readingQuiz',{...ref,reviewed:true,written:true})
    if(n===1){
      await assert.rejects(ask(),/更新/)
      assert.equal(calls,1)
      continue
    }
    const paper=await ask()
    assert.equal(calls,0)
    assert.ok(paper.questions.every(q=>q.options.length===4&&!q.answer&&!q.why))
    assert.deepEqual(Object.keys(paper.writing),['prompt'])
    assert.deepEqual((await ask()).questions,paper.questions)
    const marked=await kid.send('readingMark',{...ref,request:id(),answer:answer2,confirmed:true,answers:['A','D','C'],revision:0})
    assert.equal(marked.progress.writing.first,2)
    assert.equal(calls,1)
  }
})
test('初中干扰项编号按实际展示顺序解释',()=>{
  const book=gradeShelf(7).get('zh-newstone')
  const data=draft([1,2,3])
  for(const q of data.questions)Object.assign(q,{wrongThree:'干扰三',why:'干扰项一与干扰项3均有误。'})
  for(const q of validateQuestions(book,reply(data))){
    const letters=[...q.why.matchAll(/选项([ABCD])/gu)].map(x=>q.options['ABCD'.indexOf(x[1])])
    assert.deepEqual(letters,['干扰一','干扰三'])
  }
})
