import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './tutor-fixture.mjs'
import {id} from '../db.mjs'
import {content} from '../learning.mjs'
import {cardOf,branch,openResponse} from '../study/cards.mjs'
import {dailyWords} from '../study/words.mjs'
import {selectCard} from '../tutor/model.mjs'

const extras=[4,7].map(grade=>({grade,...content({id:'g'+grade+'-en-9',subject:'英语',title:'模拟内容',
  passage:'Usually I read at home. This week only, I read at school.',
  questions:[{kind:'choice',prompt:'Where do I read this week?',skill:'本周地点',answer:'B',options:['House','School','Park','Bus'],explanation:'测试依据'}]},true)}))
const valid={card:'G7-E1',action:'contrast',hypothesis:'limit',variant:null}
const reply=(v=valid)=>({usage:{prompt_tokens:100,completion_tokens:20},choices:[{message:{content:JSON.stringify(v)}}]})
test('D1 D2 D3 两年级六个分支，依据可核对，多解转成人，单词可遮词',()=>{
  const item=(grade,subject,prompt,answer)=>cardOf({grade_snapshot:grade,course:{subject,passage:'原文',questions:[{prompt,rule:{kind:'number',answer,places:null}}]}},0)
  const a=item(4,'数学','在 6.408 中，数字 8 表示多少个千分之一？','8')
  assert.equal(a.choices[a.correct],'6')
  assert.equal(branch(a,0).action,'check-unit-count')
  assert.equal(branch(a,1).visual,'grid')
  const b=item(7,'数学','计算 ∣−8∣ − ∣3∣。','5')
  assert.equal(branch(b,0).action,'number-line')
  assert.equal(branch(b,1).action,'check-operator')
  for(const grade of [4,7]){
    const cn=item(grade,'语文','为什么这样做？','A')
    assert.equal(branch(cn,0,'没有','有道理','原文').action,'evidence')
    assert.equal(branch(cn,0,'撑伞','所以想去接他','撑伞等候').action,'link')
    const en=item(grade,'英语',grade===7?'Where this week?':'Where?','A')
    assert.equal(branch(en,1).action,'locate')
    assert.equal(branch(en,0).action,'contrast')
    assert.equal(openResponse('poem','另一句；解释','参考句').result,'needs_review')
    assert.match(openResponse('dictate','白字','百字').reason,/第 1/)
  }
  for(const w of dailyWords(0,20))assert.ok(w.sentence.toLowerCase().includes(w.word)&&w.ipa&&w.meaning)
  for(const bad of [{...valid,answer:'x'},{...valid,card:'other'},{...valid,action:'http://invalid'},null])
    assert.equal(selectCard(JSON.stringify(bad),{code:valid.card,hypothesis:'limit',actions:['contrast']}),undefined)
})
async function setup(t,send,timeoutMs){
  const model={enabled:true,spaces:new Set(),verifiedRates:true,send,timeoutMs}
  const f=await fixture(t,{study:{model},extras})
  model.spaces.add(f.parent.space)
  const k=f.kids[1],student=k.actor,g=f.grants.at(-1)
  const policy=model=>f.parent.send('paperPreview',{student}).then(r=>f.parent.send('paperSettings',{student,grade:7,mode:'single',confirmed:true,minutes:15,subjects:[],model,revision:r.policy.revision,words:true}))
  await policy(['英语'])
  const key=(await f.parent.send('practiceAssign',{students:[student],request:id(),pack:g.pack,revision:g.revision,confirmed:true})).results[0].id
  const b={id:key,index:0,repeat:false,previous:null,request:id()}
  const hint=await k.send('stepHint',b)
  assert.equal(hint.card.code,'G7-E1')
  const resp=await k.send('coachReply',{...b,choice:0})
  assert.ok(resp.suggest)
  return {f,k,b,key,policy,model,ask:()=>k.send('coachSuggest',b),audit:()=>f.app.db.tx(q=>q.all('SELECT cost,purpose FROM usage'))}
}
test('D4 限定枚举、共用额度、重试不重复、模型不批改',async t=>{
  let calls=0
  const {ask,f,k,key,audit}=await setup(t,async body=>{
    calls++
    assert.doesNotMatch(JSON.stringify(body),/School|模拟|Where|student|home/)
    assert.equal(body.max_tokens,160)
    return reply()
  })
  const res=await Promise.all([ask(),ask()])
  assert.equal(res.filter(r=>r.path==='model').length,1)
  assert.equal(calls,1)
  assert.equal((await audit())[0].cost,600)
  await f.act(k,key,'submit','B')
  assert.equal((await f.ledger()).balance,20)
  assert.ok((await f.task(k,key)).progress[0].assisted)
})
test('D4 撤回授权只记实际用量，不采纳迟到选择',async t=>{
  let finish,start
  const idle=new Promise(r=>start=r)
  const {ask,policy,audit}=await setup(t,async()=>{start();return new Promise(r=>finish=r)})
  const pending=ask()
  await idle;await policy([]);finish(reply())
  assert.deepEqual(await pending,{path:'local'})
  assert.equal((await audit())[0].cost,600)
})
test('D4 超时、待核账、重复请求和开关',async t=>{
  let finish
  const {ask,audit,model,f,k,key}=await setup(t,()=>new Promise(r=>finish=r),15)
  model.enabled=false
  assert.equal((await ask()).path,'local')
  assert.equal((await audit()).length,0)
  model.enabled=true
  assert.equal((await ask()).path,'local')
  assert.equal((await audit())[0].cost,null)
  finish(reply())
  await new Promise(r=>setTimeout(r,30))
  assert.equal((await audit())[0].cost,600)
  assert.equal((await ask()).path,'local')
  assert.equal((await audit()).length,1)
  await f.act(k,key,'submit','B')
  assert.equal((await f.ledger()).balance,20)
})

test('D4 预算不足不出站，超限账单冻结，非法服务响应始终使用本地卡',async t=>{
  let calls=0
  const {ask,audit,f,k,b}=await setup(t,async()=>{calls++;return reply({...valid,answer:'A'})})
  await assert.rejects(k.send('coachSuggest',{...b,model:'other'}),{status:422})
  const request=id()
  await f.app.db.tx(q=>q.run(`INSERT INTO usage (space,student,request,purpose,ordered,evidence,reserved,created)
    SELECT space,$2,$3,'test',ordered,$4,40000000,$5 FROM periods WHERE space=$1`,k.space,k.actor,request,id(),f.now()))
  assert.equal((await ask()).path,'local')
  assert.equal(calls,0)
  await f.app.db.tx(q=>q.run('UPDATE usage SET cost=0 WHERE request=$1',request))
  assert.equal((await ask()).path,'local')
  assert.equal(calls,1)
  assert.equal((await audit()).length,2)
  await f.app.db.tx(q=>q.run('UPDATE usage SET cost=reserved+1 WHERE request=$1',request))
  assert.ok((await f.parent.state()).budget.frozen)
})
test('D2 诗词或听写转人工复核，老师反馈后可订正，没有阅读自动复测',async t=>{
  const f=await fixture(t,{study:{}})
  const k=f.kids[0],student=k.actor
  for(const kind of ['dictate','poem']){
    const key=(await f.parent.send('assign',{subject:'语文',students:[student],request:id(),title:'练习',
      questions:[{kind,prompt:'用合适的词句表达',skill:'情境',answer:'参考内容'}]})).results[0].id
    await f.act(k,key,'submit','不同内容；我自己的理由')
    assert.equal((await f.task(k,key)).progress[0].result,'needs_review')
    await f.act(k,key,'decide','incorrect')
    await f.act(k,key,'submit','订正内容；用词的理由')
    await f.act(k,key,'decide','correct')
    const p=(await f.task(k,key)).progress[0]
    assert.equal(p.due,null)
  }
  await f.advance(7*f.day)
  assert.equal((await f.report(k)).due,0)
  assert.equal((await f.ledger()).balance,40)
})
test('D1 D3 两次仍错停止追加，词表跨天续学，监护停用立即生效',async t=>{
  const {k,f,key,policy}=await setup(t,async()=>reply())
  await f.act(k,key,'submit','A')
  await f.act(k,key,'submit','C')
  const p=(await f.task(k,key)).progress[0]
  const hint=await k.send('stepHint',{id:key,index:0,repeat:false,previous:p.event})
  assert.ok(!hint.card&&hint.text.includes('先到这里'))
  const v=await k.send('coachWords')
  await k.send('coachWordDone',{today:v.today,index:0})
  await f.advance(f.day)
  const next=await k.send('coachWords')
  assert.equal(next.entry.word,'breakfast')
  await f.parent.send('studyPreference',{student:k.actor,paused:true})
  await assert.rejects(k.send('coachWords'),{status:409})
})
