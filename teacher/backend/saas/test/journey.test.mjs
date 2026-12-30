import test from 'node:test'
import assert from 'node:assert/strict'
import {id,hash,day} from '../db.mjs'
import {fixture} from './tutor-fixture.mjs'
import {gradeShelf} from '../study/reading.mjs'
import {protectedWork} from '../study/exam-guard.mjs'
const reply=data=>({usage:{prompt_tokens:300,completion_tokens:80},choices:[{finish_reason:'stop',message:{content:JSON.stringify(data)}}]})
async function prepare(t){
  const sent=[]
  const model={enabled:true,verifiedRates:true,spaces:new Set(),send:async payload=>{
    const question=JSON.parse(payload.messages[1].content.split('\n')[0])
    sent.push(question)
    if(question.line)return reply({meaning:'他们在校车上点人数。',focus:'从动作看人物的想法。',try:'再找一条原文依据。'})
    if(question.lines){
      const points=[{ask:'Why did the events take place?',key:'联系前因后果',evidence:1},
        {ask:'Which evidence supports the conclusion?',key:'提供另一处证据',evidence:2}]
      const questions=['Which statement correctly connects two facts in the passage?','What can we infer from the passage?','What is the main idea of the passage?'].map((prompt,k)=>({
        prompt,correct:'Synthetic answer for '+k,wrongOne:'Synthetic option X',wrongTwo:'Synthetic option Y',wrongThree:'Synthetic option Z',
        evidence:k+1,why:'对照两处信息检验推理。'}))
      return reply({questions,written:{points,sample:'A synthetic response for a contract check.'}})
    }
    if(question.rubric){
      const a=question.studentAnswer,hit=!a.includes('缺少')
      if(a.includes('待核'))return reply({items:[{hit:true,excerpt:'待核',feedback:'请核对。'},{hit:false,excerpt:'',feedback:'等待核对第二项。'}],review:true,practice:'再读一遍',explain:'需要人工核对。'})
      return reply({items:[{hit:true,excerpt:a.slice(0,2),feedback:'找到了原因。'},
        {hit,excerpt:hit?a.slice(-3):'',feedback:hit?'写出了证据。':'缺少原文依据。'}],explain:'请联系前后两个细节。',review:false,practice:hit?'':'找另一处证据。',drill:null})
    }
    throw Error('unexpected call')
  }}
  const f=await fixture(t,{study:{personalized:true,individual:true,model},second:true,grades:[4,7]})
  const [sibling,kid]=f.kids,p=f.parent
  model.spaces.add(kid.space)
  for(const m of [p,kid,sibling])await f.app.db.tx(q=>q.run('UPDATE sessions SET native_digest=$1 WHERE actor=$2',hash(m.actor),m.actor))
  const enable=journey=>p.send('readingCoach',{student:kid.actor,journey})
  const assign=async(book='en-quietbus')=>{
    const v=gradeShelf(7).get(book)
    await p.send('readingAssign',{id:v.id,version:v.version,student:kid.actor,grade:7,request:id(),
      date:(await p.state()).readWork.today,start:1,daily:v.pages.length,through:false})
    const j=(await kid.state()).readWork.jobs.find(j=>j.id===book)
    return {id:j.id,job:j.job,version:j.version}
  }
  return {f,kid,p,sibling,sent,enable,assign,model}
}
test('S16 · 独立开关、家长任务、单日预算、并发进桌、退出恢复',async t=>{
  const {f,kid,p,sibling,enable,assign,sent}=await prepare(t)
  await assert.rejects(kid.send('readingJourney'))
  await assert.rejects(kid.send('readingCoach',{student:kid.actor,journey:true}))
  await enable(true)
  await assert.rejects(sibling.send('readingJourney'))
  assert.equal((await kid.send('readingShelf')).work.jobs.length,0)
  assert.equal((await kid.send('readingDay')).work.jobs.length,0)
  const ref=await assign()
  const run=()=>kid.send('readingJourney')
  const [a,b]=await Promise.all([run(),run()])
  assert.equal(a.journey.queue[0].id,ref.job)
  assert.equal(a.journey.revision,b.journey.revision)
  assert.equal(a.work.jobs.filter(x=>x.lang==='en').length,1)
  assert.ok(a.journey.queue.reduce((n,x)=>n+x.seconds,0)<=15*60)
  assert.equal((await sibling.state()).readWork.jobs.length,0)
  await assert.rejects(sibling.send('readingOpen',ref))
  await assert.rejects(f.other.parent.send('readingCoach',{student:kid.actor,journey:true}))
  await kid.send('readingOpen',ref)
  const pos={...ref,page:1,part:1,revision:0}
  assert.equal((await kid.send('readingCheckpoint',pos)).revision,1)
  await assert.rejects(kid.send('readingCheckpoint',pos))
  assert.equal((await kid.send('readingOpen',ref)).progress.part,1)
  await f.advance(day)
  assert.equal((await run()).journey.queue[0].id,ref.job)
  await enable(false)
  assert.ok(!(await kid.state()).journey)
  assert.equal((await kid.send('readingOpen',ref)).progress.part,1)
  assert.equal(sent.length,0)
})

async function finish(kid,ref,count=8){
  for(let page=2;page<=count;page++)await kid.send('readingPage',{...ref,page,previous:page-1})
  await kid.send('readingFinish',ref)
  return kid.send('readingQuiz',{...ref,reviewed:true,written:true})
}
test('S16 · 英语长文、短期上下文、原题核验、奖豆与正餐均不可重放',async t=>{
  const {f,kid,p,sibling,enable,assign,sent}=await prepare(t)
  await enable(true)
  const ref=await assign()
  const book=await kid.send('readingOpen',ref)
  assert.equal(book.pages.length,8)
  const params={...ref,page:1,part:2,word:'passengers'}
  const local=await kid.send('readingExplain',{...params,local:true})
  assert.match(local.explanation.focus,/乘客/)
  assert.equal(sent.length,0)
  const ask=extra=>kid.send('readingExplain',{...params,confirmed:true,request:id(),...extra})
  const r=await ask({})
  await assert.rejects(ask({part:3,word:'',thread:r.thread,different:true}))
  await assert.rejects(sibling.send('readingExplain',{...params,thread:r.thread,different:true,confirmed:true,request:id()}))
  const second=await ask({thread:r.thread,question:'这句里数了什么？'})
  assert.equal(sent[1].previous.meaning,r.explanation.meaning)
  assert.equal(sent[1].question,'这句里数了什么？')
  await ask({thread:second.thread,different:true})
  assert.match(sent.at(-1).question,/例子/)
  assert.ok(!JSON.stringify(sent).includes(kid.actor))
  const quiz=await finish(kid,ref)
  assert.equal(quiz.questions.length,3)
  assert.ok(quiz.questions.every(v=>v.options.length===4&&!v.answer))
  await assert.rejects(ask({page:8,part:0,word:''}))
  const [stored]=await f.app.db.tx(q=>q.all('SELECT quiz FROM reader_jobs WHERE job=$1',ref.job))
  const answer={...ref,answers:stored.quiz.map(q=>q.answer),revision:0,answer:'排练那天取消了，还要数没上车的人',confirmed:true,request:id()}
  const mark=await kid.send('readingMark',answer)
  assert.equal(mark.progress.completed,true)
  await kid.send('readingMark',answer)
  await assert.rejects(kid.send('readingCheckpoint',{...ref,page:8,question:1,revision:0}))
  await assert.rejects(sibling.send('readingReceipt',ref))
  const receipt=()=>kid.send('readingReceipt',ref)
  assert.equal((await receipt()).balance,20)
  const packet={request:id(),product:'meal'}
  await Promise.all([kid.send('buy',packet),kid.send('buy',packet)])
  assert.equal((await receipt()).balance,10)
  const report=(await p.state()).readWork.jobs.find(j=>j.job===ref.job)
  assert.equal(report.reward,20)
  assert.ok(report.assisted&&!report.writtenReport.independent)
  const profile=(await kid.state()).readWork.guides[0].profiles[1]
  assert.equal(profile.target?.mode,'followup')
  assert.equal(profile.points.length,0)
  assert.equal(sent.length,4)
})
test('S16 · 七日独立复测跨标签保护、转普通练习、关停与校验',async t=>{
  const {f,kid,enable,assign,sent}=await prepare(t)
  await enable(true)
  const ref=await assign()
  const plan={paired:true,skills:[0,1,2],level:2,target:{mode:'retest',code:'evidence',name:'用原文支持观点'}}
  await f.app.db.tx(q=>q.run('UPDATE reader_jobs SET teacher=$1::jsonb WHERE job=$2',JSON.stringify(plan),ref.job))
  const locked=()=>f.app.db.tx(q=>protectedWork(q,{actor:kid.actor,space:kid.space}))
  await kid.send('readingOpen',ref)
  assert.ok(await locked())
  assert.equal((await kid.send('readingJourney')).journey.lock,ref.job)
  await assert.rejects(kid.send('readingExplain',{...ref,page:1,part:1,word:'',local:true}))
  await assert.rejects(kid.send('readingDay'))
  assert.equal(sent.length,0)
  await enable(false)
  assert.ok(await locked())
  await kid.send('readingRelease',ref)
  assert.equal(await locked(),false)
  assert.ok((await kid.send('readingOpen',ref)).progress.assisted)
})

for(const pass of [true,false])test('S16 · 真实调度与模拟模型，跨五篇英文的七日复测'+(pass?'通过停练':'失败恢复专项'),async t=>{
  const {f,kid,p,enable}=await prepare(t)
  await enable(true)
  const titles=new Set()
  for(const [index,step] of [0,1,1,1,7].entries()){
    if(step)await f.advance(step*day)
    const plan=await kid.send('readingJourney')
    const j=plan.work.jobs.find(v=>v.date===plan.work.today&&v.lang==='en')
    assert.ok(j,JSON.stringify(plan.status))
    assert.ok(!titles.has(j.title))
    titles.add(j.title)
    assert.equal(j.teacher.target?.mode,[undefined,'followup','practice','practice','retest'][index])
    const ref={id:j.id,version:j.version,job:j.job}
    await kid.send('readingOpen',ref)
    for(let page=2;page<=j.count;page++)await kid.send('readingPage',{...ref,page,previous:page-1})
    await kid.send('readingFinish',ref)
    await kid.send('readingQuiz',{...ref,written:true,confirmed:true,request:id()})
    const {quiz}=await f.app.db.tx(q=>q.one('SELECT quiz FROM reader_jobs WHERE job=$1',ref.job))
    const hit=index>=2&&(index!==4||pass)
    const packet={...ref,revision:0,answers:quiz.map(x=>x.answer),answer:hit?'原因和完整的依据已经写好':'只有原因，缺少另一处信息',request:id(),confirmed:true}
    const res=await kid.send('readingMark',packet)
    assert.equal(res.progress.completed,hit)
    const read=(await p.state()).readWork
    const profile=read.guides.find(g=>g.student===kid.actor).profiles[1]
    const track=profile.points.find(v=>v.code==='evidence')
    assert.equal(track.phase,['observe','practice','practice','waiting',pass?'mastered':'practice'][index])
    if(index===3)assert.equal(Date.parse(track.due)-Date.parse(read.today),7*day)
    if(index===4)assert.equal(profile.target?.mode,pass?undefined:'practice')
    if(index===0){
      const correct=await kid.send('readingMark',{...ref,revision:1,answer:'订正后补充了原文依据',request:id(),confirmed:true})
      assert.ok(correct.progress.completed)
    }
  }
  t.diagnostic([...titles].join(' / '))
})

test('S16 · 辅助标记写入失败不调用模型，过期、重放与撤权不泄露原文',async t=>{
  const {f,kid,p,enable,assign,sent}=await prepare(t)
  await enable(true)
  const ref=await assign()
  await kid.send('readingOpen',ref)
  const body={...ref,page:1,part:2,word:'passengers',confirmed:true,request:id()}
  await f.app.db.tx(q=>q.run('ALTER TABLE reader_jobs ADD CONSTRAINT s16_test_block CHECK(NOT lesson_help)'))
  await assert.rejects(kid.send('readingExplain',body))
  assert.equal(sent.length,0)
  await f.app.db.tx(q=>q.run('ALTER TABLE reader_jobs DROP CONSTRAINT s16_test_block'))
  const {thread}=await kid.send('readingExplain',body)
  await assert.rejects(kid.send('readingExplain',body))
  await f.advance(16*60000)
  await assert.rejects(kid.send('readingExplain',{...body,thread,different:true,request:id()}))
  assert.equal(sent.length,1)
  await p.send('readingCoach',{student:kid.actor,paused:true})
  const before=await f.ledger()
  const r=await kid.send('readingJourney')
  assert.equal(r.reason,'paused')
  assert.equal(r.journey.queue[0].id,ref.job)
  assert.deepEqual(await f.ledger(),before)
  await enable(false)
  await assert.rejects(kid.send('readingExplain',{...body,thread,question:'为什么',request:id()}))
})
test('S16 · 外部模型失败仍可本地拆句，旧版任务撤回、预算不足及待复核',async t=>{
  const {kid,p,f,enable,assign,model}=await prepare(t)
  await enable(true)
  const old=await assign()
  await p.send('readingCancel',{job:old.job})
  await assert.rejects(kid.send('readingOpen',old))
  const ref=await assign()
  const second=await assign('en-newlunch')
  const r=await kid.send('readingJourney')
  assert.equal(r.reason,'time')
  assert.equal(r.journey.queue.length,2)
  await kid.send('readingOpen',ref)
  const quiz=await finish(kid,ref)
  assert.ok(quiz.writing)
  const answers=await f.app.db.tx(async q=>(await q.one('SELECT quiz FROM reader_jobs WHERE job=$1',ref.job)).quiz.map(x=>x.answer))
  await kid.send('readingMark',{...ref,confirmed:true,answer:'待核对的第二点',revision:0,answers,request:id()})
  assert.equal((await kid.state()).journey.waiting,1)
  await assert.rejects(kid.send('readingReceipt',ref))
  await kid.send('readingOpen',second)
  model.send=async()=>{throw Error('offline')}
  const part={...second,page:1,part:0,word:''}
  await assert.rejects(kid.send('readingExplain',{...part,confirmed:true,request:id()}))
  assert.equal((await kid.send('readingExplain',{...part,local:true})).local,true)
  assert.equal((await f.ledger()).balance,0)
})
