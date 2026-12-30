import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './tutor-fixture.mjs'
import {id,scoped} from '../db.mjs'
import {roles,inspectGroup,available,hold} from '../study/release.mjs'

test('A1 自练须同意，首次提交去重，撤回后清除，跨家庭与无授权不留痕',async t=>{
  const f=await fixture(t,{study:{},second:true})
  const [kid,sibling]=f.kids,student=kid.actor
  const {pack,revision}=f.grants[0]
  const open=()=>kid.send('practiceOpen',{pack,revision})
  const send=(r,v='81')=>kid.send('practiceCheck',{pack,revision,round:r.round,answers:[v]})
  const read=()=>kid.send('lessonOverview')
  const change=(version,enabled)=>f.parent.send('lessonConsent',{student,version,enabled})
  const raw=()=>f.app.db.tx(q=>q.all('SELECT * FROM study.signals'))
  const old=await open()
  assert.ok((await send(old)).results[0].hint)
  assert.equal((await raw()).length,0)
  await assert.rejects(kid.send('lessonConsent',{version:null,enabled:true}),{status:403})
  await assert.rejects(f.other.parent.send('lessonOverview',{student}),{status:404})
  await assert.rejects(sibling.send('lessonOverview',{student}),{status:404})
  const {version}=await change(null,true)
  await assert.rejects(change(null,false),{status:409})
  await send(old)
  assert.equal((await raw()).length,0)
  const r=await open()
  await Promise.all([send(r),send(r)])
  await send(r,'1')
  assert.equal((await raw()).length,1)
  assert.equal((await read()).personal.items.length,1)
  assert.equal((await f.report(kid)).wrong,0)
  assert.equal((await f.ledger()).balance,0)
  assert.equal((await f.parent.send('tutorEvidence',{student})).summary.wrong,0)
  await send(await open())
  assert.equal((await read()).personal.items.length,1)
  f.update(x=>x.pack===pack?{...x,state:'revoked'}:x)
  assert.equal((await read()).personal.items.length,0)
  await change(version,false)
  assert.equal((await raw()).length,0)
  await f.advance(31*f.day)
  await assert.rejects(read(),{status:403})
})

test('A2 双端提示、掉线重试、关闭后的辅助事实与复核锁分开',async t=>{
  const f=await fixture(t,{study:{},disk:true,second:true})
  const k=f.kids[0],other=await k.login(),key=await f.assign(k)
  await f.act(k,key,'submit','98')
  const previous=(await f.task(k,key)).progress[0].event
  const b={id:key,index:0,repeat:false,previous}
  await assert.rejects(f.other.kids[0].send('stepHint',b),{status:404})
  await assert.rejects(k.send('stepHint',{...b,previous:null}),{status:409})
  const one=await k.send('stepHint',b)
  assert.deepEqual(await k.send('stepHint',b),one)
  assert.ok(one.assisted&&one.text&&!one.answer)
  assert.ok(!(await f.task(k,key)).progress.tutorHints)
  await f.restart(false)
  await other.send('submit',{...b,request:id(),answer:'1'})
  const saved=await f.task(k,key)
  assert.equal(saved.progress[0].assisted,true)
  assert.equal(saved.progress[0].result,'correct')
  const next=await f.assign(k,2)
  await f.act(k,next,'help')
  await assert.rejects(f.act(k,next,'stepHint'),{status:409})
  await assert.rejects(f.act(k,next,'submit','2'),{status:409})
  await f.act(k,next,'decide','incorrect')
  await f.act(k,next,'submit','2')
  assert.equal((await f.ledger()).balance,40)
})

test('B1 已学范围、映射版本、跨年级与学生排除',async t=>{
  const f=await fixture(t,{study:{},second:true})
  const kid=f.kids[0],student=kid.actor
  const read=()=>f.parent.send('lessonOverview',{student})
  const v=await read()
  const b={student,subject:'数学',key:v.options[0].key,version:v.version,confirmed:true,lesson:'第六课'}
  await assert.rejects(kid.send('lessonConfirm',b),{status:403})
  await assert.rejects(f.other.parent.send('lessonConfirm',b),{status:404})
  await assert.rejects(f.parent.send('lessonConfirm',{...b,edition:'未确认'}),{status:422})
  const one=await f.parent.send('lessonConfirm',b)
  assert.ok(one.id&&one.revision)
  await assert.rejects(f.parent.send('lessonConfirm',b),{status:409})
  const after=await read()
  assert.equal(after.lessons[0].detail.term,null)
  const two=await f.parent.send('lessonConfirm',{...b,key:null,skill:'位置',edition:'实验版',term:'上册',unit:'单元甲',version:after.version})
  const studentView=await kid.send('lessonOverview')
  assert.equal(studentView.lessons.length,2)
  assert.ok(!studentView.options&&!studentView.lessons[0].source)
  const choose=selected=>kid.send('lessonChoose',{selected,version:studentView.version})
  await assert.rejects(choose([id()]),{status:409})
  await choose([two.id])
  assert.deepEqual((await read()).selected,[two.id])
  await assert.rejects(choose([one.id]),{status:409})
  const current=await read()
  await f.parent.send('lessonConfirm',{...b,id:two.id,lesson:'第七课',version:current.version})
  assert.deepEqual((await read()).selected,[])
  const history=await f.app.db.tx(q=>q.all('SELECT revision,detail FROM study.lesson_versions WHERE id=$1',two.id))
  assert.equal(history.length,2)
  assert.equal(history.find(r=>r.revision===two.revision).detail.lesson,'第六课')
  await kid.send('setGrade',{grade:7,previous:4})
  assert.equal((await read()).lessons.length,0)
  await kid.send('setGrade',{grade:4,previous:7})
  await assert.rejects(choose([]),{status:409})
  f.update(x=>x.pack===b.pack||x.pack===v.options[0].pack?{...x,state:'revoked'}:x)
  assert.equal((await read()).lessons.length,0)
})

function reading(n){
  const topic='G4-C'+n
  return {grade:4,subject:'语文',topic,revision:'1',items:roles.map((role,j)=>{
    const tag=String.fromCharCode(65+n)+String.fromCharCode(97+j)
    return {role,prompt:'题干'+tag,answer:'A',form:'形式'+tag,difficulty:1,source:'合成',reason:'依据',
      passage:'原文'+tag,quote:tag,rubric:'评分说明',distractors:'干扰项理由'}
  })}
}
test('B3/B4 合成 2、6、30 点覆盖、阅读证据与并发占用',async t=>{
  const f=await fixture(t,{study:{}})
  const k=f.kids[0],c={space:f.parent.space,actor:k.actor,owner:false,now:f.now()}
  const run=fn=>f.app.db.tx(q=>scoped(q,c,()=>fn(q)))
  const bad=reading(0)
  bad.items[0].quote='找不到的证据'
  assert.throws(()=>inspectGroup(bad))
  const same=reading(1)
  same.items[1].passage=same.items[0].passage
  assert.throws(()=>inspectGroup(same))
  const inventory=Array.from({length:30},(_,i)=>inspectGroup(reading(i)))
  for(const size of [2,6,30]){
    const selected=await run(q=>available(q,c,k,inventory.slice(0,size)))
    assert.equal(selected.filter(g=>g.items.length===6).length,size)
  }
  const book=ref=>run(q=>hold(q,c,k.actor,[inventory[0].items[0]],ref))
  const writes=await Promise.allSettled([book('x'),book('y')])
  assert.equal(writes.filter(x=>x.status==='fulfilled').length,1)
  assert.equal((await run(q=>available(q,c,k,inventory)))[0].items.length,5)
})

import {execFileSync} from 'node:child_process'
test('B2 私有 PDF 失败可重试，共用文件跨空间去重隔离，删除后无派生课时',async t=>{
  const f=await fixture(t,{study:{},second:true})
  const {parent,other}=f,child=f.kids[0],student=child.actor
  const data=execFileSync(process.env.FAMILY_PDF_PYTHON||'python',['-I','-c',
    "import pymupdf,sys; doc=pymupdf.open();doc.new_page().insert_text((80,80),'Unit 2');doc.new_page();sys.stdout.buffer.write(doc.tobytes())"]).toString('base64')
  const doc={title:'private.pdf',data}
  await assert.rejects(child.send('lessonUpload',doc),{status:403})
  await assert.rejects(parent.send('lessonUpload',{...doc,reference:'book-deadbeefdeadbeef'}),{status:404})
  await assert.rejects(parent.send('lessonUpload',{...doc,data:'JVBERi0xLjQK'}),{status:422})
  assert.equal((await parent.send('lessonMaterials')).files.length,0)
  const a=await parent.send('lessonUpload',doc)
  const copy=await parent.send('lessonUpload',doc)
  assert.ok(copy.replayed&&a.id===copy.id)
  const b=await other.parent.send('lessonUpload',doc)
  assert.notEqual(a.id,b.id)
  const preview=await parent.send('lessonOutline',a)
  assert.equal(preview.outline[0].title,'Unit 2')
  assert.ok(preview.outline[1].uncertain)
  await assert.rejects(child.send('lessonOutline',a),{status:403})
  await assert.rejects(other.parent.send('lessonOutline',a),{status:404})
  const {version}=await parent.send('lessonOverview',{student})
  const lesson={subject:'英语',skill:'阅读',source:a.id,confirmed:true,student,version}
  await assert.rejects(parent.send('lessonConfirm',{...lesson,page:3}),{status:422})
  await parent.send('lessonConfirm',{...lesson,page:1})
  assert.equal((await child.send('lessonOverview')).lessons.length,1)
  await parent.send('lessonRemoveFile',{id:a.id,confirmed:true})
  assert.equal((await child.send('lessonOverview')).lessons.length,0)
  assert.equal((await f.app.db.tx(q=>q.all('SELECT * FROM study.lesson_versions WHERE source=$1',a.id))).length,0)
  assert.equal((await other.parent.send('lessonMaterials')).files.length,1)
  await assert.rejects(parent.send('lessonOutline',a),{status:404})
})

test('B3 验题拒绝仅换数字、错误答案与不匹配的小点',async()=>{
  const {solveTopic}=await import('../study/math.mjs')
  const {verifyPair}=await import('../tutor/verify.mjs')
  const q={grade:4,skill:'小数位值',kind:'number',prompt:'在 2.731 中，数字 1 表示多少个千分之一？',answer:'1',
    repeat:{prompt:'把 1 平均分成 1000 份，取其中 2 份。用小数表示。',answer:'0.002'}}
  assert.ok(verifyPair(q))
  assert.ok(!verifyPair({...q,answer:'0.001'}))
  assert.ok(!verifyPair({...q,repeat:{prompt:'在 1.273 中，数字 3 表示多少个千分之一？',answer:'3'}}))
  assert.ok(!solveTopic('在 2.73 中，数字 3 表示多少个百分之一？'))
  assert.ok(!solveTopic('计算 |−8|。'))
  assert.equal(solveTopic('计算 ∣−8∣ − ∣3∣。')[2],'5')
})

test('A1 活跃账户的过期线索清理，B1 跨日取消今日选择',async t=>{
  const f=await fixture(t,{study:{}})
  const k=f.kids[0],student=k.actor
  const action=async()=>k.send('lessonOverview')
  const parentScope=await f.parent.send('lessonOverview',{student})
  await f.parent.send('lessonConsent',{student,version:null,enabled:true})
  const {id:lesson}=await f.parent.send('lessonConfirm',{student,subject:'数学',skill:'个位',confirmed:true,version:parentScope.version})
  await k.send('lessonChoose',{selected:[lesson],version:(await action()).version})
  const {pack,revision}=f.grants[0]
  const {round}=await k.send('practiceOpen',{pack,revision})
  await k.send('practiceCheck',{pack,revision,round,answers:['77']})
  assert.equal((await action()).personal.items.length,1)
  await f.advance(f.day)
  assert.deepEqual((await action()).selected,[])
  await f.app.db.tx(q=>q.run('UPDATE study.signals SET at=at-$1',30*f.day))
  await f.advance(f.day)
  assert.equal((await action()).personal.items.length,0)
  assert.equal((await f.app.db.tx(q=>q.all('SELECT * FROM study.signals'))).length,0)
})

test('A3 不重复开放已消耗的核验题，原判定仍可申诉和更正',async t=>{
  const f=await fixture(t,{study:{}})
  const k=f.kids[0],key=await f.assign(k)
  await f.act(k,key,'submit','99')
  await f.act(k,key,'submit','1')
  await f.advance(7*f.day)
  await f.act(k,key,'submit','8',true)
  const p=(await f.task(k,key)).progress[0]
  assert.ok(p.awaitingNew)
  await k.send('appeal',{id:key,index:0,request:id(),previous:p.lastReview.event,repeat:true,feedback:'复核一次'})
  await f.act(k,key,'decide','correct',true)
  const fixed=(await f.task(k,key)).progress[0]
  assert.ok(fixed.verified&&!fixed.awaitingNew)
  assert.equal((await f.ledger()).balance,20)
})

test('A1 既有教学空间可以维护课时，老师不能代替家庭同意',async t=>{
  const f=await fixture(t,{study:{}})
  const space=f.parent.space,student=f.kids[0].actor
  await f.app.db.tx(q=>q.run("UPDATE spaces SET kind='school' WHERE id=$1",space))
  const v=await f.parent.send('lessonOverview',{student})
  await f.parent.send('lessonConfirm',{version:v.version,student,confirmed:true,subject:'数学',skill:'角度'})
  assert.equal((await f.kids[0].send('lessonOverview')).lessons.length,1)
  await assert.rejects(f.parent.send('lessonConsent',{student,version:null,enabled:true}),{status:403})
})
test('B4 计划覆盖按完整小点去重，缺一个位置不计入，候选号与 OpenSpec 一致',async()=>{
  const {targets,coverage}=await import('../study/coverage.mjs')
  const {readFileSync}=await import('node:fs')
  const plan=readFileSync(new URL('../../openspec/private-tutor/curriculum.md',import.meta.url),'utf8')
  assert.deepEqual([...plan.matchAll(/^\| (G[47]-[MCE]\d) \| [47] \|/gm)].map(m=>m[1]).sort(),[...targets].sort())
  const groups=targets.map(topic=>({topic,items:roles}))
  for(const n of [2,6,30]){
    const covered=groups.slice(0,n)
    if(n<30)covered.push({...groups[n],items:roles.slice(1)})
    const result=coverage([...covered,groups[0]])
    assert.equal(result.complete,n)
    assert.equal(result.total,30)
    assert.equal(result.gaps.length,30-n)
  }
})
