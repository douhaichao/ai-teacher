import test from 'node:test'
import assert from 'node:assert/strict'
import {id} from '../db.mjs'
import {content} from '../learning.mjs'
import {fixture} from './tutor-fixture.mjs'
import {localDay} from '../tutor/policy.mjs'
import {schedule} from '../study/blueprint.mjs'

const examples=['一次','二次','三次','四次'].map((v,i)=>({grade:4,...content({
  id:'g4-cn-'+(20+i),subject:'语文',title:'模拟阅读'+v,passage:'第'+v+'，小明在上学的路上遇到小林。'.repeat(12),
  questions:[{kind:'choice',prompt:'第'+v+'，小明遇到的是谁？',answer:'A',options:['甲','乙','丙','丁'],skill:'人物定位',explanation:'核对人物的原文证据'}]},true)}))
async function prep(t,study={},disk=false){
  const f=await fixture(t,{study,extras:examples,disk,second:true})
  const [a,b]=f.kids,student=a.actor,owner=f.parent
  async function link(pack,term='下册'){
    const v=await owner.send('lessonOverview',{student})
    const o=v.options.find(x=>x.pack===pack)
    const item=await owner.send('lessonConfirm',{student,version:v.version,subject:o.subject,key:o.key,confirmed:true,
      ...(term?{term,unit:'第一单元',edition:'测试版'}:{})})
    return item.id
  }
  const start=localDay(f.now()),options=(lessons,changes={})=>({kind:'week',student,term:'下册',lessons,start,spacing:1,minutes:30,...changes})
  const preview=body=>owner.send('periodicBlueprint',body)
  const publish=(body,v,more={})=>owner.send('periodicPublish',{...body,confirmed:true,request:id(),version:v.version,dates:v.segments.map(x=>x.day),...more})
  return {f,a,b,owner,student,link,start,options,preview,publish}
}
test('F1 五种范围，跨学期同名点，缺题、已见、缩卷与日程逐项确认，撤权及隔离',async t=>{
  const {f,a,b,owner,student,link,start,options,preview,publish}=await prep(t)
  const up=await link('g4-math-1','上册'),down=await link('g4-math-2'),unknown=await link('g4-cn-20',null)
  for(const kind of ['week','unit','month','mid','final']){
    const p=await preview(options([up,down],{kind}))
    assert.equal(p.items.length,1)
    assert.equal(p.items[0].lesson,down)
    assert.equal(p.items[0].term,'下册')
    assert.equal(p.gaps.length,1)
  }
  assert.equal((await preview(options([up],{cross:true}))).items[0].term,'上册')
  assert.equal((await preview(options([unknown],{term:'专项'}))).incomplete,true)
  await assert.rejects(f.other.parent.send('periodicBlueprint',options([down])))
  await assert.rejects(a.send('periodicBlueprint',options([down])))
  await assert.rejects(preview(options([id()])))
  const body=options([down,unknown]),v=await preview(body)
  await assert.rejects(publish(body,v),{status:422})
  await assert.rejects(publish(body,v,{acceptGaps:true,dates:[]}),{status:422})
  const request=id(),result=await publish(body,v,{request,acceptGaps:true})
  assert.equal((await publish(body,v,{request,acceptGaps:true})).id,result.id)
  assert.equal((await preview(options([down]))).items.length,0)
  await assert.rejects(b.send('periodicOpen',result))
  await assert.rejects(f.other.kids[0].send('periodicOpen',result))
  assert.equal((await a.send('paperPreview')).reason,'periodic')
  const pack='g4-math-2',revision=f.grants.find(v=>v.pack===pack).revision
  for(const k of ['practiceOpen','practiceCheck'])await assert.rejects(a.send(k,{pack,revision}),{status:409})
  await assert.rejects(owner.send('practiceAssign',{pack,revision,confirmed:true,request:id(),students:[student]}),{status:409})
  const e=await a.send('periodicOpen',result)
  assert.ok(e.questions[0].prompt)
  assert.doesNotMatch(JSON.stringify(e),/备用说明|原题说明|rule|reference|explanation|repeat|alt"/)
  await assert.rejects(a.send('periodicResult',result))
  assert.equal((await a.state()).tasks.length,0)
  assert.equal((await a.send('export')).tasks.length,0)
  f.update(g=>g.pack===pack?{...g,state:'revoked'}:g)
  await assert.rejects(a.send('periodicOpen',result))
  await assert.rejects(a.send('paperFinish',{...result,revision:e.revision,confirmed:true,mode:'practice',request:id()}))
  await owner.send('periodicCancel',{student,...result,revision:e.revision,confirmed:true})
  assert.equal((await a.send('periodicList')).items.length,0)
  assert.equal((await f.ledger()).rewards,0)
})
test('F2 四段重连、改期、应用重启、停发后续做、并发交卷、奖励只给一次',async t=>{
  const study={}, {f,a,b,owner,student,link,start,options,preview,publish}=await prep(t,study,true)
  await owner.send('paperSettings',{student,mode:'confirm',subjects:['语文'],minutes:10,grade:4,revision:null,confirmed:true})
  const lessons=[]
  for(const v of examples)lessons.push(await link(v.pack))
  const body=options(lessons,{kind:'final',minutes:60}),plan=await preview(body)
  assert.equal(plan.segments.length,4)
  assert.equal(plan.total,1440)
  const r=await publish(body,plan)
  const other=await a.login()
  let revision
  for(let i=0;i<4;i++){
    const x=await a.send('periodicOpen',r)
    assert.equal(x.questions.length,1)
    assert.ok(x.questions[0].passage)
    const save={...r,revision:x.revision,answers:{[lessons[i]]:'A'}}
    const saved=await a.send('periodicSave',save)
    await assert.rejects(other.send('periodicSave',save),{status:409})
    const paused=await a.send('periodicPause',{...r,revision:saved.revision})
    await assert.rejects(other.send('periodicOpen',r))
    await other.send('periodicResume',{...r,revision:paused.revision})
    const re=await other.send('periodicOpen',r)
    assert.equal(re.questions[0].answer,'A')
    assert.equal((await f.ledger()).events,0)
    revision=re.revision
    if(i===3)break
    const next=await a.send('periodicNext',{...r,revision,confirmed:true})
    assert.equal((await a.send('periodicOpen',r)).blocked,'future')
    if(!i){
      await f.advance(2*f.day)
      assert.equal((await other.send('periodicOpen',r)).blocked,'late')
      await owner.send('periodicMove',{student,...r,revision:next.revision,dates:[start+2,start+3,start+4]})
      study.periodic=false
      await f.restart(false)
      await assert.rejects(preview(body))
    }else await f.advance(f.day)
    assert.equal((await a.send('paperPreview')).reason,'periodic')
  }
  const finish={...r,request:id(),confirmed:true,mode:'submit',revision}
  const replies=await Promise.all([a,other,a].map(u=>u.send('paperFinish',finish)))
  assert.equal(replies.filter(x=>x.replayed).length,2)
  const result=await a.send('periodicResult',r)
  assert.equal(result.right,4)
  assert.equal(result.focus,null)
  assert.equal((await f.ledger()).balance,20)
  const report=await f.report(a)
  assert.deepEqual([report.finished,report.published,report.earned],[1,1,20])
  await assert.rejects(b.send('periodicResult',r))
  await f.act(a,result.items[0].id,'decide','incorrect')
  assert.equal((await a.send('periodicResult',r)).wrong,1)
  await f.act(a,result.items[0].id,'submit','A')
  assert.equal((await f.ledger()).balance,20)
  assert.equal((await a.send('periodicResult',r)).corrected,1)
  await f.advance(8*f.day)
  assert.equal((await f.report(a)).follow.all.due,0)
})
test('F2 提前结束、求助转练习、漏答不判错、同一目标两次首错只给一个补救点',async t=>{
  const {f,a,owner,student,link,start,options,preview,publish}=await prep(t)
  const lessons=[]
  for(const v of examples.slice(0,3))lessons.push(await link(v.pack))
  const body=options(lessons),v=await preview(body),r=await publish(body,v)
  const open=await a.send('periodicOpen',r)
  const {revision}=await a.send('periodicSave',{...r,revision:open.revision,answers:{[lessons[0]]:'B',[lessons[1]]:'C'}})
  const end={...r,revision,request:id(),confirmed:true}
  await assert.rejects(a.send('paperFinish',{...end,mode:'submit'}))
  await a.send('paperFinish',{...end,mode:'practice'})
  const view=await a.send('periodicResult',r)
  assert.deepEqual([view.blank,view.wrong,view.focus.n],[1,2,2])
  assert.equal((await f.ledger()).balance,0)
  for(const x of view.items)await f.act(a,x.id,'submit','A')
  const state=(await a.state()).tasks.find(z=>z.practiceOnly)
  assert.ok(state.progress[0].assisted)
  assert.equal((await a.send('periodicResult',r)).blank,1)
  assert.equal((await f.ledger()).balance,20)
  const more=options([await link('g4-cn-23')])
  const plan=await preview(more)
  assert.ok(plan.shifted)
  const second=await publish(more,plan)
  await f.advance(f.day)
  const x=await a.send('periodicOpen',second)
  await a.send('paperFinish',{...second,request:id(),confirmed:true,revision:x.revision,mode:'early'})
  assert.equal((await a.send('periodicResult',second)).blank,1)
  assert.equal((await f.ledger()).balance,20)
})
test('F1 每段不超过 12 题，跳过已占用日期且不突破总时长',()=>{
  const {segments,total}=schedule(Array.from({length:30},(_,lesson)=>({seconds:1,lesson})),5,2,d=>d===5?0:100,25)
  assert.deepEqual(segments.map(v=>[v.day,v.ids.length]),[[6,12],[8,12],[10,1]])
  assert.equal(total,25)
})

test('F1/F2 发布后撤回只释放未见材料，心跳按个人计时，不给其他孩子显示',async t=>{
  const {f,a,owner,student,link,options,preview,publish}=await prep(t)
  const l=await link('g4-cn-20'),body=options([l])
  const first=await publish(body,await preview(body))
  const e=(await owner.send('periodicList',{student})).items[0]
  await owner.send('periodicCancel',{student,id:first.id,revision:e.revision,confirmed:true})
  const v=await preview(body)
  assert.equal(v.items.length,1)
  const second=await publish(body,v),view=await a.send('periodicOpen',second)
  const pulse=async begin=>a.send('periodicPulse',{begin,task:second.id,request:id()})
  await pulse(true)
  await f.advance(12000)
  await pulse(false)
  assert.equal((await f.report(a)).follow.service.ms,12000)
  assert.equal((await f.report(f.kids[1])).follow.service.ms,null)
  await owner.send('periodicCancel',{student,id:second.id,revision:view.revision,confirmed:true})
  assert.equal((await preview(body)).items.length,0)
  await assert.rejects(pulse(false))
})
