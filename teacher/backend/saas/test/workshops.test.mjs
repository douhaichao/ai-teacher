import test from 'node:test'
import assert from 'node:assert/strict'
import {uploadSample} from './page-fixture.mjs'
import {fixture} from './tutor-fixture.mjs'
import {day} from '../db.mjs'
import {workshopList} from '../study/workshops.mjs'

const desk=(t,opts={})=>fixture(t,{enabled:false,second:true,study:{individual:true,personalized:true},...opts})
const scope=(f,k)=>f.parent.send('lessonOverview',{student:k.actor})
test('M4 两个年级六个示范点均需单独确认，换例、暂停、重进、反馈不计分且不跨家庭',async t=>{
  const f=await desk(t),before=await f.ledger()
  for(const k of f.kids){
    const student=k.actor
    assert.equal((await k.send('lessonOverview')).lessons.length,0)
    const demos=(await scope(f,k)).workshops
    assert.equal(demos.length,3)
    for(const v of demos){
      const body={student,version:(await scope(f,k)).version,subject:v.subject,workshop:v.id,skill:v.title,confirmed:true}
      await assert.rejects(f.parent.send('lessonConfirm',body),{status:422})
      await assert.rejects(f.parent.send('lessonConfirm',{...body,workshopConfirmed:true,workshop:workshopList(k.grade===4?7:4)[0].id}),{status:422})
      const {id}=await f.parent.send('lessonConfirm',{...body,workshopConfirmed:true})
      const view=await k.send('lessonOverview')
      assert.ok(view.lessons.find(l=>l.id===id).detail.guided)
      const args={version:view.version,id}
      const ask=(move,last)=>k.send('lessonGuide',{...args,...(move?{move,previous:last.step,day:last.day}:{})})
      await assert.rejects(f.other.kids[0].send('lessonGuide',args))
      await assert.rejects(f.kids.find(p=>p!==k).send('lessonGuide',args))
      const clarify=await ask(),a=await ask('first',clarify),b=await ask('another',a)
      assert.notEqual(a.example,b.example)
      assert.notEqual(a.question,b.question)
      assert.deepEqual(await ask(),b)
      await assert.rejects(ask('another',a),{status:409})
      const next=await ask('try',b)
      assert.ok(next.question&&!next.answer)
      if(v.subject==='语文')assert.match(next.note,/复核/)
      if(v.subject==='英语')assert.match(next.question,/___/)
      await ask('help',next)
    }
    const r=(await f.report(k)).follow.brief
    assert.equal(r.workshops.length,3)
    assert.equal(r.graded.due,0)
    assert.equal(r.actions,0)
    assert.ok(r.workshops.every(x=>x.need&&x.again))
    await k.send('followSkip')
    const v=await k.send('lessonOverview')
    await assert.rejects(k.send('lessonGuide',{id:v.lessons[0].id,version:v.version}),{status:409})
  }
  assert.deepEqual(await f.ledger(),before)
  await f.advance(7*day)
  assert.equal((await f.report(f.kids[0])).follow.brief.workshops,undefined)
})
test('M4 单页预览与分享绑定原件版本和指定孩子，答案页、图表依赖、跨户及失效确认拒绝',async t=>{
  const f=await desk(t,{grades:[4,4]}),[k,b]=f.kids,student=k.actor
  const {id:file}=await uploadSample(f,'小河边的风吹动一串银铃。')
  const get=(page,actor=f.parent)=>actor.send('lessonPage',{id:file,page})
  const page=await get(1)
  assert.equal(page.options.length,1)
  assert.ok(page.preview.startsWith('iVBOR'))
  assert.equal((await get(2)).options.length,0)
  await assert.rejects(get(3))
  await assert.rejects(get(1,k))
  await assert.rejects(get(1,f.other.parent))
  const lesson=await f.parent.send('lessonConfirm',{student,version:(await scope(f,k)).version,subject:'语文',skill:'修辞',source:file,page:1,confirmed:true})
  const snapshot=await scope(f,k)
  const args={student,id:lesson.id,version:snapshot.version}
  const line=page.options[0]
  const share={...args,line:line.number,stamp:line.stamp,rights:true,confirmed:true,checked:true}
  await assert.rejects(f.parent.send('lessonShare',{...share,rights:false}))
  await assert.rejects(f.parent.send('lessonShare',{...share,line:2}))
  await assert.rejects(f.parent.send('lessonShare',{...share,stamp:'old'}))
  await f.parent.send('lessonShare',share)
  const stored=await k.send('lessonOverview')
  const token=stored.clips[lesson.id]
  const ref={...args,token}
  const v=await k.send('lessonExcerpt',ref)
  assert.deepEqual(v,{subject:'语文',text:line.value,page:1,line:1})
  assert.ok(!JSON.stringify(stored).includes('银铃'))
  await assert.rejects(b.send('lessonExcerpt',ref))
  await assert.rejects(f.other.kids[0].send('lessonExcerpt',ref))
  assert.equal((await f.parent.send('lessonCandidate',{...ref,confirmed:true})).status,'manual')
  await assert.rejects(k.send('lessonSource',args))
  await f.parent.send('lessonRevoke',{...ref,confirmed:true})
  await assert.rejects(k.send('lessonExcerpt',ref))
  await assert.rejects(f.parent.send('lessonShare',share))
  assert.deepEqual((await k.send('lessonOverview')).clips,{})
  await f.parent.send('lessonRemoveFile',{id:file,confirmed:true})
  await assert.rejects(get(1))
  assert.equal((await k.send('lessonOverview')).lessons.length,0)
})
