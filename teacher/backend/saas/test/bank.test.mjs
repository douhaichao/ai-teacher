import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openPilot} from '../app.mjs'
import {id,day} from '../db.mjs'
import {readBank} from '../bank.mjs'

test('独立题库按年级展示，未答不泄题，作业支持订正、七天复测与奖励',async t=>{
  const papers=mkdtempSync(join(tmpdir(),'dt-bank-'))
  t.after(()=>rmSync(papers,{recursive:true,force:true}))
  const base=join(papers,'专项练习')
  mkdirSync(base)
  const reading={grade:4,id:'g4-cn-1',subject:'语文',title:'荷花',passage:'这一朵荷花是白色的。',questions:[
    {kind:'choice',prompt:'花是什么颜色？',options:['红','黄','蓝','白'],answer:'D',explanation:'原文写的是白色。',skill:'定位'}]}
  const math={grade:4,id:'g4-math-1',subject:'数学',title:'演算',questions:[
    {kind:'number',prompt:'10+7',answer:'17',explanation:'十加七。',skill:'加法',repeat:{prompt:'12+7',answer:'19',explanation:'十二加七。'}}]}
  writeFileSync(join(base,'g4.json'),JSON.stringify([reading,math]))
  writeFileSync(join(base,'g7.json'),JSON.stringify([{...math,grade:7,id:'g7-math-1'}]))
  assert.equal(readBank(papers).size,3)
  assert.equal(readBank(null).size,0)
  let now=Date.now()
  const app=await openPilot({papers,now:()=>now})
  t.after(app.close)
  let {sid}=await app.call('demo')
  const state=()=>app.call('state',{},sid)
  let s=await state()
  const call=(key,b)=>app.call(key,b,sid,s.stamp)
  const child=s.students.find(u=>u.grade===4).actor
  const other=s.students.find(u=>u.grade===7).actor
  const change=async actor=>{sid=(await call('persona',{actor})).sid;s=await state()}
  assert.deepEqual(s.practiceGrades,[4,7])
  assert.equal((await call('practiceOpen',{pack:reading.id})).questions[0].answer,'D')
  const request={pack:math.id,request:id(),students:[child],questions:[],answer:'99'}
  await assert.rejects(call('practiceAssign',{...request,students:[other]}),{status:422})
  const assigned=await call('practiceAssign',request)
  assert.deepEqual(await call('practiceAssign',request),assigned)
  await change(child)
  assert.deepEqual(s.practiceGrades,[4])
  await assert.rejects(call('practiceAssign',request),{status:403})
  await assert.rejects(call('practiceList',{grade:7}),{status:403})
  await assert.rejects(call('practiceOpen',{pack:'g7-math-1'}),{status:404})
  assert.equal((await call('practiceList',{grade:4})).items.length,2)
  const draft=await call('practiceOpen',{pack:reading.id})
  assert.equal(draft.passage,reading.passage)
  assert.deepEqual(draft.questions[0].options,reading.questions[0].options)
  for(const k of ['answer','rule','explanation'])assert.equal(k in draft.questions[0],false)
  const practice=answers=>call('practiceCheck',{pack:reading.id,answers})
  await assert.rejects(practice([]),{status:422})
  assert.equal((await practice(['B'])).results[0].explanation,undefined)
  assert.equal((await practice(['d'])).results[0].explanation,reading.questions[0].explanation)
  assert.deepEqual((await state()).wallets,s.wallets)
  assert.deepEqual((await state()).tasks,s.tasks)
  const taskid=assigned.results[0].id
  assert.deepEqual(await call('practiceCheck',{pack:math.id,answers:['17']}),{task:taskid})
  assert.deepEqual(await call('practiceOpen',{pack:math.id}),{task:taskid})
  const task=async()=>(await state()).tasks.find(a=>a.id===taskid)
  assert.equal((await task()).questions[0].explanation,undefined)
  const submit=async(answer,previous,repeat=false)=>call('submit',{request:id(),id:taskid,index:0,answer,previous,repeat})
  await submit('11')
  assert.equal((await task()).questions[0].explanation,undefined)
  await submit('17',(await task()).progress[0].event)
  assert.equal((await task()).questions[0].repeat,undefined)
  assert.equal((await task()).questions[0].explanation,math.questions[0].explanation)
  now+=7*day
  await app.db.tx(q=>q.run('UPDATE sessions SET expires=expires+$1',7*day))
  const question=(await task()).questions[0]
  assert.equal(question.repeat,'12+7')
  assert.equal(question.repeatAnswer,undefined)
  assert.equal(question.repeatExplanation,undefined)
  await submit('19',null,true)
  assert.equal((await task()).progress[0].verified,true)
  assert.equal((await task()).questions[0].repeatExplanation,'十二加七。')
  assert.equal((await state()).wallets.find(w=>w.product==='reward').delta,20)
  await change(other)
  assert.equal(s.tasks.some(t=>t.id===taskid),false)
})
