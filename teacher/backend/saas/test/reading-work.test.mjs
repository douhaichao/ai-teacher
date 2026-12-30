import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './tutor-fixture.mjs'
import {gradeShelf,readingPayload,validateQuestions} from '../study/reading.mjs'
import {id,hash} from '../db.mjs'

test('家长分日布置、范围出题、错题订正、首答和学习豆在重启/跨天后均保持隔离',async t=>{
  const calls=[]
  const model={enabled:true,verifiedRates:true,spaces:new Set(),send:async payload=>{
    calls.push(payload)
    const questions=[1,2,3].map(n=>({prompt:['第一处细节是什么？','可以推断出什么？','这段文字主要讲了什么？'][n-1],correct:'乙',wrongOne:'甲',wrongTwo:'丙',why:'结合原文可以确定。',evidence:1}))
    return {usage:{prompt_tokens:400,completion_tokens:240},
      choices:[{finish_reason:'stop',message:{content:JSON.stringify({questions})}}]}
  }}
  const f=await fixture(t,{disk:true,second:true,study:{personalized:true,individual:true,model},grades:[4,4]})
  const [a,b]=f.kids,p=f.parent
  model.spaces.add(a.space)
  for(const u of [a,b,p,f.other.parent])await f.app.db.tx(q=>q.run('UPDATE sessions SET native_digest=$1 WHERE actor=$2',hash(u.actor),u.actor))
  const state=async(u=p)=>(await u.state()).readWork
  const {today,catalog}=await state()
  const {id:book,version}=catalog[4].find(x=>x.id==='zh-race')
  const ref={id:book,version}
  const publish={...ref,student:a.actor,grade:4,through:true,start:2,daily:2,date:today,request:id()}
  const plan=(changes={})=>p.send('readingAssign',{...publish,request:id(),...changes})
  await assert.rejects(a.send('readingAssign',publish))
  await assert.rejects(f.other.parent.send('readingAssign',publish))
  for(const data of [{start:0},{daily:0},{start:5},{date:'2026-02-31'},{grade:3},{version:'x'},{through:'true'}])
    await assert.rejects(plan(data))
  assert.equal((await p.send('readingAssign',publish)).days,2)
  assert.equal((await p.send('readingAssign',publish)).replayed,true)
  await assert.rejects(plan())
  await assert.rejects(plan({start:1,request:publish.request}))
  const [one,two]=(await state()).jobs
  assert.deepEqual([one.start,one.end,two.start,two.end],[2,3,4,4])
  assert.equal((await state(a)).jobs.length,1)
  assert.equal((await state(b)).jobs.length,0)
  assert.equal((await state(f.other.parent)).jobs.length,0)
  await plan({student:b.actor,through:false})
  const cancelled=(await state(b)).jobs[0].job
  await assert.rejects(f.other.parent.send('readingCancel',{job:cancelled}))
  await p.send('readingCancel',{job:cancelled})
  await assert.rejects(b.send('readingOpen',{...ref,job:cancelled}))
  const work={...ref,job:one.job},later={...ref,job:two.job}
  await assert.rejects(a.send('readingOpen',later))
  await assert.rejects(b.send('readingOpen',work))
  await assert.rejects(p.send('readingOpen',work))
  await assert.rejects(a.send('readingOpen',{...work,id:'en-fake'}))
  const pages=gradeShelf(4).get(book).pages.slice(1,3)
  assert.deepEqual((await a.send('readingOpen',work)).pages,pages)
  await assert.rejects(p.send('readingCancel',{job:one.job}))
  await assert.rejects(a.send('readingFinish',work))
  await assert.rejects(a.send('readingQuiz',{...work,request:id(),confirmed:true}))
  assert.equal(calls.length,0)
  await a.send('readingPage',{...work,previous:1,page:2})
  assert.equal((await state()).jobs[0].progress.page,2)
  await a.send('readingFinish',work)
  const quiz=data=>a.send('readingQuiz',{...data,request:id(),confirmed:true})
  const qs=await quiz(work)
  assert.deepEqual(qs,await quiz(work))
  assert.equal(calls.length,1)
  assert.equal(calls[0].messages[1].content,readingPayload({...gradeShelf(4).get(book),pages}).messages[1].content)
  assert.ok(!qs.questions[0].answer&&!JSON.stringify(calls).includes(a.actor))
  const wrongType={choices:[{finish_reason:'stop',message:{content:JSON.stringify({questions:[1,2,3].map(n=>({
    prompt:['谁去比赛？','可以推断出什么？','双方是谁？'][n-1],correct:'乙',wrongOne:'甲',wrongTwo:'丙',why:'结合原文可以确定。',evidence:1
  }))})}}]}
  assert.throws(()=>validateQuestions({pages,job:one.job},wrongType),/推断和主旨/)
  const answers=qs.questions.map(q=>'ABC'[q.options.indexOf('乙')])
  const submit=values=>a.send('readingSubmit',{...work,answers:values})
  await assert.rejects(submit(['A']))
  const first=await submit(['ABC'.replace(answers[0],'')[0],...answers.slice(1)])
  assert.equal(first.progress.score,2)
  assert.equal(first.progress.completed,false)
  assert.deepEqual(await submit(answers),first)
  const key=first.progress.task
  const task=await f.task(a,key)
  assert.equal(task.passage,pages.join('\n\n'))
  assert.equal(task.progress[0].trouble,true)
  assert.equal(task.progress[0].result,'incorrect')
  assert.equal((await f.ledger()).balance,0)
  assert.equal((await a.send('readingShelf')).books.find(x=>x.id===book).progress.reached,0)
  assert.ok(!await f.task(b,key))
  await f.act(a,key,'submit',answers[0])
  await f.restart()
  const result=(await state()).jobs[0]
  assert.deepEqual(result.first,[false,true,true])
  assert.equal(result.progress.completed,true)
  assert.equal(result.progress.score,2)
  assert.equal((await submit(answers)).progress.completed,true)
  assert.equal((await f.ledger()).balance,20)
  assert.equal((await f.ledger()).events,4)
  assert.equal((await f.ledger()).tasks,1)
  assert.equal((await f.task(a,key)).progress[0].due,null)
  await f.advance(f.day)
  assert.equal((await state(a)).jobs.length,2)
  assert.equal((await a.send('readingOpen',later)).pages.length,1)
  await a.send('readingFinish',later)
  const next=await quiz(later)
  const full={...later,answers:next.questions.map(q=>'ABC'[q.options.indexOf('乙')])}
  await Promise.all([a.send('readingSubmit',full),a.send('readingSubmit',full)])
  assert.equal((await f.ledger()).balance,40)
  assert.equal((await f.ledger()).events,7)
  assert.equal((await f.ledger()).charges,2)
  assert.equal(calls.length,2)
  assert.equal((await state()).jobs[1].progress.completed,true)
  assert.ok((await f.report(a)).student===a.actor)
})
