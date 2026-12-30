import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fixture} from './tutor-fixture.mjs'
import {gradeFixture} from './grade-fixture.mjs'
import {id,day} from '../db.mjs'
import {releaseControl} from '../study/rollout.mjs'
import {validateGradeBank} from '../study/grade-bank.mjs'
import {checkedExtra} from '../study/supplement-check.mjs'
import {shapeOf} from '../study/support.mjs'
const draft={prompt:'架上有十本书，分成五组，每组几本？',answer:'2',steps:['10','5','/'],hint:'先圈出总数和组数。',explanation:'平均分，十除以五得到二。'}
const answer=body=>({usage:{prompt_tokens:251,completion_tokens:90},choices:[{finish_reason:'stop',message:{content:JSON.stringify(body)}}]})
async function setup(t,respond=async()=>answer(draft)){
  const dir=mkdtempSync(join(tmpdir(),'adaptive-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path=join(dir,'data.json'),data=gradeFixture(path)
  const sent=[]
  const model={enabled:true,verifiedRates:true,spaces:new Set(),send:async x=>{sent.push(x);return respond(x)}}
  const f=await fixture(t,{study:{individual:true,personalized:true,gradeBank:path,model},enabled:false,grades:[4,4],disk:true})
  model.spaces.add(f.parent.space)
  const [a,b]=f.kids
  const view=(kid=a,mode='mix')=>f.parent.send('gradePreview',{student:kid.actor,mode})
  async function save(kid=a,links={L4M1:{kind:'book'}}){
    const student=kid.actor,topics=[]
    for(const [id,chapter] of Object.entries(links)){
      const {ticket}=await f.parent.send('gradeInspect',{student,topic:id})
      topics.push({ticket,id,chapter})
    }
    return f.parent.send('gradeScope',{student,topics,schedule:topics.length?'self':'manual',weekday:6,grade:4,confirmed:true,version:(await view(kid)).scopeVersion})
  }
  async function assign(kid=a){
    const p=await view(kid)
    const {id:paper}=await kid.send('gradePublish',{version:p.version,mode:p.mode,request:id(),confirmed:true})
    return (await kid.state()).tasks.find(x=>x.paper?.id===paper)
  }
  const dataFor=async(k=a,topic='L4M1')=>({student:k.actor,topic,version:(await view(k)).scopeVersion})
  const generate=async(k=a,topic='L4M1')=>({...await dataFor(k,topic),request:id(),confirmed:true,level:(await view(k)).topics.find(x=>x.id===topic).adaptive.target})
  const review=({student,topic,version,request},decision='approved')=>f.parent.send('gradeReview',{student,topic,version,request,decision,confirmed:true})
  return {f,view,save,a,b,path,data,assign,generate,review,dataFor,sent}
}
test('S10 保持知识点身份，目录指纹和难度变更使预览失效，拒绝伪造版本',t=>{
  const dir=mkdtempSync(join(tmpdir(),'tier-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const raw=gradeFixture(join(dir,'one.json')),first=validateGradeBank(raw),r=raw.topics[0]
  r.levels='321321'
  const other=validateGradeBank(raw)
  assert.equal(first.topics.get(r.id).revision,other.topics.get(r.id).revision)
  assert.notEqual(first.version,other.version)
  r.reference.sha='b'.repeat(64)
  assert.throws(()=>validateGradeBank(raw))
  delete r.reference
  r.levels='111111'
  assert.throws(()=>validateGradeBank(raw))
})
test('S10 章节按家庭孩子和学科隔离，章节卷限范围，课时撤销即停止，不能串用课时',async t=>{
  const {a,b,save,view,f}=await setup(t)
  const manual={kind:'manual',edition:'练习版',term:'上册',unit:'第一课',lesson:'课后巩固'}
  const overview=()=>f.parent.send('lessonOverview',{student:a.actor})
  await f.parent.send('lessonConfirm',{student:a.actor,confirmed:true,version:(await overview()).version,
    skill:'测试单元',subject:'语文',edition:'合成版',unit:'第一单元',term:'下册'})
  const lesson=(await view()).lessons[0]
  await assert.rejects(save(b,{L4C1:lesson}))
  await assert.rejects(save(a,{L4M2:lesson}))
  await save(a,{L4M1:{kind:'book'},L4M2:{kind:'book'},L4C1:lesson,L4E1:manual})
  const s=await a.send('gradePreview')
  assert.equal(s.topics.length,4)
  assert.ok(!s.lessons&&!s.topics.some(x=>x.reference||x.chapter))
  const unit=s.topics.find(x=>x.id==='L4M1').unitKey
  assert.equal((await a.send('gradePreview',{mode:unit})).selected.length,2)
  assert.equal(s.topics.find(x=>x.id==='L4E1').chapterName,'练习版 · 上册 · 第一课 · 课后巩固')
  await assert.rejects(b.send('gradePreview',{mode:unit}))
  await f.parent.send('lessonRemove',{id:lesson.id,student:a.actor,version:(await overview()).version})
  assert.ok((await view()).topics.find(x=>x.id==='L4C1').stale)
  assert.equal((await a.send('gradePreview')).topics.length,3)
  await assert.rejects(a.send('gradePublish',{version:s.version,mode:'mix',request:id(),confirmed:true}))
})
test('S10 同龄学生轨迹分离，订正只记一次，多错换讲法，独立成功换层，跨七天停练',async t=>{
  const {a,b,f,view,save,assign}=await setup(t)
  for(const k of [a,b])await save(k)
  const current=async k=>(await view(k)).topics.find(x=>x.allowed)
  assert.equal((await current(a)).level,2)
  const x=await assign(a),y=await assign(b)
  await f.act(a,x.id,'submit','5')
  await f.act(a,x.id,'submit','3')
  await f.act(a,x.id,'submit','2')
  await f.act(b,y.id,'submit','2')
  await f.advance(day)
  const p=await current(a)
  assert.equal(p.adaptive.attempts,1)
  assert.equal(p.level,1)
  assert.equal(p.adaptive.method,'step')
  assert.equal((await current(b)).level,3)
  const z=await assign()
  const hint=await a.send('stepHint',{id:z.id,index:0,repeat:false,previous:null})
  assert.match(hint.text,/已知量/)
  await f.act(a,z.id,'submit','2')
  await f.advance(day)
  assert.equal((await current(a)).adaptive.method,'contrast')
  const w=await assign()
  await f.act(a,w.id,'submit','2')
  await f.advance(7*day-1)
  assert.equal((await view(a)).reason,'none')
  await f.advance(1)
  assert.equal((await current(a)).level,2)
  const v=await assign()
  await f.act(a,v.id,'submit','2')
  await f.restart()
  assert.equal((await current(a)).adaptive.method,'stop')
  assert.equal((await current(a)).count,2)
  assert.equal((await current(b)).count,1)
  assert.equal((await current(a)).refill,false)
})
test('S10 AI 补题只传四个字段，家长审核前隔离，同单幂等、撤回与重绑不复活',async t=>{
  const {f,a,b,view,save,generate,review,dataFor,sent}=await setup(t)
  for(const kid of [a,b])await save(kid)
  const body=await generate()
  const call=()=>f.parent.send('gradeGenerate',body)
  await assert.rejects(a.send('gradeGenerate',body))
  await assert.rejects(f.parent.send('gradeGenerate',{...body,level:3}))
  await assert.rejects(f.parent.send('gradeGenerate',{...body,confirmed:false}))
  const results=await Promise.allSettled([call(),call()])
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
  assert.equal(sent.length,1)
  assert.deepEqual(JSON.parse(sent[0].messages[1].content),{grade:4,subject:'数学',skill:'算术4-1',level:'应用'})
  assert.equal((await f.ledger()).charges,1)
  const opts=await dataFor()
  await assert.rejects(a.send('gradeDrafts',opts))
  await assert.rejects(f.parent.send('gradeGenerate',await generate()))
  const {items}=await f.parent.send('gradeDrafts',opts)
  assert.equal(items[0].answer,'2')
  await assert.rejects(review({...body,...await dataFor(b)}))
  assert.equal((await a.send('gradePreview')).topics[0].remaining,6)
  await review(body)
  await assert.rejects(review(body))
  await f.restart()
  const learner=await a.send('gradePreview')
  assert.equal(learner.topics[0].remaining,7)
  assert.ok(!JSON.stringify(learner).includes(draft.prompt))
  assert.equal((await b.send('gradePreview')).topics[0].remaining,6)
  await review(body,'rejected')
  assert.equal((await a.send('gradePreview')).topics[0].remaining,6)
  const another=await generate()
  await f.parent.send('gradeGenerate',another)
  await review(another)
  await save(a,{})
  await save(a)
  assert.equal((await view()).topics.find(t=>t.allowed).remaining,6)
  assert.equal((await f.ledger()).tasks,0)
})

test('S10 算式核验拒绝错误、除零和表达式执行，三科重复与错误选项会退回',()=>{
  const make=(subject,v,seen=new Set())=>checkedExtra(JSON.stringify(v),{id:'L4M1',skill:'测试',subject},1,id(),seen)
  assert.equal(make('数学',{...draft,steps:['0.1','0.2','+'],answer:'0.3'}).rule.answer,'0.3')
  assert.equal(make('数学',{...draft,steps:['1','3','/'],answer:'1/3'}).rule.answer,'1/3')
  for(const steps of [['1','0','/'],['2'],['4','2','return'],['9','1','+'],['1','3','+','2']])
    assert.throws(()=>make('数学',{...draft,steps}))
  assert.throws(()=>make('数学',draft,new Set([shapeOf(draft.prompt)])))
  const words={prompt:'请选择正确的词语。',answer:'A',options:['甲','乙','丙','丁'],hint:'先读一读。',explanation:'注意语境中的搭配。'}
  for(const s of ['语文','英语']){
    assert.equal(make(s,words).options.length,4)
    for(const change of [{answer:'E'},{options:['A','a','b','c']},{hint:'答案是甲。'},{prompt:'https://bad.invalid'},{role:'system'}])
      assert.throws(()=>make(s,{...words,...change}))
  }
})
test('S10 生成时家长撤回授权，完成后必须再核权限并结算，云端关闭拒发请求',async t=>{
  let start,finish
  const gate=new Promise(r=>{start=r})
  const {f,a,save,generate,sent,dataFor}=await setup(t,async()=>{start();return new Promise(r=>{finish=r})})
  await save()
  const pending=f.parent.send('gradeGenerate',await generate())
  await gate
  await save(a,{})
  finish(answer(draft))
  await assert.rejects(pending)
  await save()
  assert.equal((await f.parent.send('gradeDrafts',await dataFor())).items.length,0)
  assert.equal((await f.parent.state()).budget.pending,0)
  await f.app.db.tx(async q=>{
    const actor=id(),{revision}=await releaseControl(q,actor,f.now(),{action:'status'})
    await releaseControl(q,actor,f.now(),{action:'update',confirmed:true,revision,stage:'live',scope:'keep',cloud:false})
  })
  await assert.rejects(f.parent.send('gradeGenerate',await generate()))
  assert.equal(sent.length,1)
})
test('S10 失败响应只结算有凭证的调用，每日上限生效，次日可重试',async t=>{
  const {f,a,save,generate,sent,dataFor}=await setup(t,async()=>{
    if(!sent.length||sent.length===1)throw Error('unavailable')
    return answer({...draft,answer:'9'})
  })
  await save()
  for(let n=0;n<6;n++)await assert.rejects(f.parent.send('gradeGenerate',await generate()))
  await assert.rejects(f.parent.send('gradeGenerate',await generate()),e=>e.status===429)
  assert.equal((await f.parent.state()).budget.pending,1)
  assert.equal((await f.ledger()).charges,6)
  assert.equal((await f.parent.send('gradeDrafts',await dataFor())).items.length,0)
  await f.advance(day)
  await assert.rejects(f.parent.send('gradeGenerate',await generate()),e=>e.status===422)
  assert.equal(sent.length,7)
})
test('S10 题目用尽时按薄弱层补一题，审核后才可作答，换题与学习豆仍归原知识点',async t=>{
  const {a,f,save,view,assign,generate,review}=await setup(t)
  await save()
  for(let i=0;i<6;i++){
    const task=await assign()
    await f.act(a,task.id,'submit','3')
    await f.act(a,task.id,'submit','2')
    await f.advance(day)
  }
  const before=(await view()).topics.find(t=>t.allowed)
  assert.equal(before.remaining,0)
  assert.ok(before.needed)
  const request=await generate()
  assert.equal(request.level,before.adaptive.target)
  await f.parent.send('gradeGenerate',request)
  assert.equal((await view()).reason,'none')
  await review(request)
  assert.equal((await view()).selected[0].skill,before.skill)
  const x=await assign()
  assert.equal(x.questions[0].prompt,draft.prompt)
  assert.equal(x.questions[0].steps,undefined)
  assert.equal(x.questions[0].answer,undefined)
  await f.act(a,x.id,'submit','2')
  assert.equal((await view()).topics.find(t=>t.allowed).count,1)
  assert.equal((await f.ledger()).balance,140)
})
