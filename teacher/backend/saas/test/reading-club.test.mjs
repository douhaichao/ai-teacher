import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {fixture} from './tutor-fixture.mjs'
import {gradeShelf,readingPayload,validateQuestions} from '../study/reading.mjs'
import {id,hash} from '../db.mjs'

const sample=i=>({prompt:'第 '+i+' 条线索是什么？',correct:'乙',wrongOne:'甲',wrongTwo:'丙',why:'结合原文可以确定。',evidence:i})
const mock=()=>({usage:{prompt_tokens:440,completion_tokens:260},
  choices:[{finish_reason:'stop',message:{content:JSON.stringify({questions:[1,2,3].map(sample)})}}]})
test('九个年级有独立的站内书目，插图、署名、分页、正文证据完整',()=>{
  const ids=new Set()
  for(let g=1;g<=9;g++){
    const rows=[...gradeShelf(g).values()]
    for(const lang of ['zh','en'])assert.ok(rows.filter(b=>b.lang===lang).length>15)
    for(const b of rows){
      assert.ok(!ids.has(b.id))
      ids.add(b.id)
      assert.ok(b.credit&&b.title&&b.caption)
      const data=JSON.parse(readingPayload(b).messages[1].content)
      assert.ok(data.lines.length&&data.lines.every(([,s])=>b.pages.some(p=>p.includes(s))))
      if(b.art){
        assert.ok(['3.0','4.0'].includes(b.license))
        b.pages.forEach((p,i)=>assert.ok(existsSync(new URL('../../ui/reader-pictures/'+b.art+'/'+String(i+1).padStart(2,'0')+'.jpg',import.meta.url))))
      }
    }
  }
  const fake=mock()
  fake.choices[0].message.content=JSON.stringify({questions:[1,2,99999].map(sample)})
  assert.throws(()=>validateQuestions(gradeShelf(4).get('zh-race'),fake))
})
test('本人续读、读完确认、分级过滤、隔离、出题计费一次、首次提交与重启回看',async t=>{
  const calls=[]
  const model={enabled:true,verifiedRates:true,spaces:new Set(),send:async payload=>{calls.push(payload);return mock()}}
  const f=await fixture(t,{disk:true,study:{personalized:true,individual:true,model},grades:[4,4]})
  const [a,b]=f.kids
  model.spaces.add(a.space)
  for(const kid of [a,b])await f.app.db.tx(q=>q.run('UPDATE sessions SET native_digest=$1 WHERE actor=$2',hash(kid.actor),kid.actor))
  await assert.rejects(f.parent.send('readingShelf'))
  const shelf=await a.send('readingShelf')
  assert.equal(shelf.books.length,gradeShelf(4).size)
  const pick=shelf.books.find(x=>x.id==='zh-race')
  const args={id:pick.id,version:pick.version}
  const open=()=>a.send('readingOpen',args)
  const quiz=()=>a.send('readingQuiz',{...args,request:id(),confirmed:true})
  assert.ok(!pick.pages)
  await assert.rejects(a.send('readingOpen',{...args,id:'zh-asp0087'}))
  await assert.rejects(a.send('readingOpen',{...args,student:b.actor}))
  const initial=await open()
  assert.equal(initial.pages.length,4)
  await assert.rejects(a.send('readingPage',{...args,previous:1,page:3}))
  await assert.rejects(a.send('readingFinish',args))
  await assert.rejects(quiz())
  for(let page=2;page<=4;page++)
    await a.send('readingPage',{...args,page,previous:page-1})
  assert.equal((await open()).progress.page,4)
  assert.equal((await b.send('readingOpen',args)).progress.page,1)
  await assert.rejects(quiz())
  await a.send('readingFinish',args)
  assert.equal(calls.length,0)
  const first=await quiz()
  assert.equal(first.questions.length,3)
  assert.ok(first.questions.every(x=>!x.answer&&!x.quote&&!x.why))
  assert.deepEqual(await quiz(),first)
  assert.equal(calls.length,1)
  assert.ok(!JSON.stringify(calls).includes(a.actor))
  const submit=answers=>a.send('readingSubmit',{...args,answers})
  await assert.rejects(submit(['A']))
  const right=first.questions.map(q=>'ABC'[q.options.indexOf('乙')])
  const result=await submit([right[0]==='A'?'B':'A',right[1],right[2]])
  assert.equal(result.progress.score,2)
  assert.ok(result.questions.every(x=>initial.pages[x.page-1].includes(x.quote)))
  assert.deepEqual(await submit(right),result)
  await assert.rejects(b.send('readingSubmit',{...args,answers:['B','B','B']}))
  assert.equal((await f.ledger()).charges,1)
  await f.restart()
  assert.equal((await open()).progress.score,2)
  assert.equal((await f.parent.state()).budget.pending,0)
  assert.equal((await b.send('readingOpen',args)).questions,null)
})
