import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './tutor-fixture.mjs'
import {id} from '../db.mjs'
import {parsePaper} from '../../../frontend/web/worksheet-format.mjs'
import {frequent} from '../../../frontend/web/worksheet.mjs'
import {paperPayload} from '../study/worksheet.mjs'
import {content} from '../learning.mjs'

const material={title:'期中复习',questions:[
  {skill:'平均数',kind:'number',prompt:'两天分别读了 10 页和 14 页，平均每天读几页？',answer:'12'},
  {skill:'比较',kind:'choice',prompt:'下列数中哪个最小？',options:['4','6','3','9'],answer:'C'},
  {skill:'平均数',kind:'manual',prompt:'请说说平均数的意义。',answer:'结合总量与份数说明'}]}
const sheet={...parsePaper(JSON.stringify(material),'数学'),worksheet:true,reviewed:true,subject:'数学'}
const reply=data=>({usage:{prompt_tokens:555,completion_tokens:120},choices:[{finish_reason:'stop',message:{content:JSON.stringify(data)}}]})
test('批量解析跨模型 JSON、带选项的编号题、表格和缺失答案；不接受夹带答案及错误图片',()=>{
  const a=parsePaper('1. 0.5+0.4=?\n答案：0.9\n考点：小数\n2. 哪个最大？\nA. 6\nB. 8\nC. 12\nD. 2\n答案：C\n3. 请写出推导过程。','数学')
  assert.deepEqual(a.questions.map(x=>x.kind),['number','choice','manual'])
  assert.equal(a.questions[0].skill,'小数')
  assert.deepEqual(content(sheet).questions[1].options,material.questions[1].options)
  assert.deepEqual(parsePaper('1. 3×5 = ?\n2. 9-3 = ?\n参考答案：\n1. 15 2. 6','数学').questions.map(x=>x.answer),['15','6'])
  assert.throws(()=>parsePaper('1. 7+4\n2. 9-1\n参考答案：\n1. 11','数学'),/一一对应/)
  assert.equal(parsePaper('4+5 | 9 | 加法\n2+9 | 11 | 加法','数学').questions.length,2)
  assert.equal(parsePaper('1. 5×3\n答案：15\n2. 5×3\n答案：15','数学').duplicate,1)
  assert.equal(parsePaper('[{"题目":"library 中文意思","答案":"图书馆","考点":"词义"}]','英语').questions[0].answer,'图书馆')
  assert.throws(()=>parsePaper('{"questions":[{"prompt":"3+5 答案：8"}]}','数学'))
  assert.throws(()=>paperPayload({mode:'photo',subject:'数学',image:'https://example.com/foo'},4))
  assert.throws(()=>content({...sheet,reviewed:false}))
  assert.throws(()=>content({...sheet,questions:Array(41).fill(sheet.questions[0])}))
})
test('家长草稿和真布置分离，跨孩子隔离、整卷提交回滚、错题订正、人工评分和奖励幂等',async t=>{
  const calls=[]
  const model={enabled:true,verifiedRates:true,spaces:new Set(),send:async b=>{calls.push(b);return reply(material)}}
  const {parent,kids:[a,b],task}=await fixture(t,{study:{personalized:true,individual:true,model},enabled:false,grades:[4,7]})
  model.spaces.add(parent.space)
  const args={student:a.actor,subject:'数学',grade:4,mode:'generate',source:'平均数和比较',count:3,confirmed:true,request:id()}
  await assert.rejects(a.send('worksheetDraft',args))
  await assert.rejects(parent.send('worksheetDraft',{...args,confirmed:false}))
  await assert.rejects(parent.send('worksheetDraft',{...args,grade:7}))
  await assert.rejects(parent.send('worksheetDraft',{...args,student:id()}))
  assert.equal(calls.length,0)
  const draft=await parent.send('worksheetDraft',args)
  assert.deepEqual(draft.questions,sheet.questions)
  assert.equal(JSON.stringify(calls).includes(a.actor),false)
  await assert.rejects(parent.send('worksheetDraft',args))
  assert.equal(calls.length,1)
  const status=await parent.state()
  assert.equal(status.tasks.length,0)
  assert.equal(status.budget.pending,0)
  assert.equal(status.budget.used,3510)
  const r=await parent.send('assign',{...sheet,students:[a.actor],request:id()})
  const taskId=r.results[0].id
  const first=await task(a,taskId)
  assert.equal(first.worksheet,true)
  assert.ok(first.questions.every(x=>!('answer' in x)))
  assert.equal((await task(b,taskId)),undefined)
  const answers=['22','C','总和除以个数'].map(answer=>({answer,request:id()}))
  const pack={id:taskId,answers}
  await assert.rejects(b.send('worksheetSubmit',pack))
  await assert.rejects(parent.send('worksheetSubmit',pack))
  await assert.rejects(a.send('worksheetSubmit',{...pack,answers:answers.slice(0,2)}))
  await assert.rejects(a.send('worksheetSubmit',{...pack,answers:[...answers.slice(0,2),{answer:' ',request:id()}]}))
  assert.deepEqual((await task(a,taskId)).progress,{})
  const sent=await a.send('worksheetSubmit',pack)
  assert.deepEqual(sent.results.map(x=>x.result),['incorrect','correct','needs_review'])
  assert.ok((await a.send('worksheetSubmit',pack)).results.every(x=>x.replayed))
  const report=await parent.state()
  assert.equal(frequent(report,a.actor,'数学')[0].total,1)
  assert.equal(frequent(report,b.actor,'数学').length,0)
  const p=(await task(a,taskId)).progress
  await a.send('submit',{id:taskId,request:id(),index:0,answer:'12',previous:p[0].event})
  await parent.send('decide',{id:taskId,index:2,request:id(),previous:p[2].event,result:'correct',feedback:'概念正确'})
  assert.ok((await task(a,taskId)).completed)
  assert.equal((await a.state()).wallets.find(x=>x.product==='reward').delta,20)
  model.send=async()=>reply({...material,questions:material.questions.slice(0,1)})
  await assert.rejects(parent.send('worksheetDraft',{...args,request:id(),mode:'similar',source:material.questions[0].prompt,count:1}),/不同的新题/)
})
