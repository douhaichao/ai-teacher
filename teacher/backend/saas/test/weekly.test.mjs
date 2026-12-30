import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {openPilot} from '../app.mjs'
import {day,id} from '../db.mjs'
import {content} from '../learning.mjs'
import {loadPilotCatalog} from '../cloud/pilot-catalog.mjs'
import {buildPilot,fingerprint} from '../cloud/rights.mjs'
import {analyze} from '../study-focus.mjs'
import {nextPair,sample} from '../practice-templates.mjs'

test('A12 近七天按北京时间分日。改判、重放、跨学科、当前年级和独立复测',()=>{
  const now=Date.parse('2026-02-02T01:00:00+08:00'),start=now-6*day-3600000
  const member={actor:id(),grade:4}
  const f={now,start,days:7,subject:'',grade:null}
  const event=(at,result,repeat=false,action='submit')=>({at,result,action,repeat,event:id()})
  const item=(skill,history,progress,grade=4)=>({grade_snapshot:grade,student:member.actor,id:id(),created:start-1,
    subject:'数学',title:'合成作业',questions:[{skill,history,hasRepeat:true}],progress:{0:progress}})
  const mistake=event(start-1,'incorrect'),correction=event(start,'correct')
  const original=item('面积',[mistake,correction,correction],{result:'correct',trouble:true,due:start+7*day})
  const retry=item('面积',[event(start+1,'incorrect'),event(start+2,'correct'),event(start+day,'correct',true)],{result:'correct',trouble:true,verified:true})
  const miss=item('周长',[event(now-100,'incorrect')],{result:'incorrect',trouble:true})
  const other=item('旧年级',[event(now,'incorrect')],{result:'incorrect',trouble:true},3)
  const a=analyze([original,retry,other,miss],f,member,false)
  assert.equal(a.submissions,6)
  assert.equal(a.days[0].answers,3)
  assert.equal(a.days[1].reviews,1)
  assert.equal(a.activeDays,3)
  assert.equal(a.gain.kind,'verified')
  assert.equal(a.focus.skill,'周长')
  assert.equal(analyze([original,retry,other],f,member,false).focus,null)
  assert.equal(analyze([miss],f,member,true).focus,null)
  assert.equal(analyze([miss],{...f,subject:'语文'},member,false).submissions,0)
  const appeal=item('复核',[event(now,'needs_review',false,'appeal')],{result:'needs_review'})
  const b=analyze([miss,appeal],f,member,false)
  assert.equal(b.focus.action,'review')
  assert.equal(b.pending[0].reason,'申请复核')
  assert.equal(b.focus.preview,undefined)
})
test('一至九年级各档练习输入、数值与备用题检查',()=>{
  for(const [grade,skill,first,last] of [
    [1,'十几减几',2,9],[2,'平均分',2,9],[3,'经过时间',54,47],[4,'小数减法',3.46,10.46],
    [4,'分组合并',47,54],[4,'补足平均数',76,97],[5,'梯形面积',45,66],[6,'圆的面积',28.26,314],
    [7,'补角关系',115,108],[7,'去括号',-3,-10],[7,'绝对值',14,21],[8,'待定系数',2,9],[9,'根的判别式',32,4]]){
    assert.equal(+sample(grade,skill,1).answer,first)
    assert.equal(+sample(grade,skill,8).answer,last)
    const seen=new Set()
    for(let j=0;j<4;j++){
      const next=nextPair(grade,skill,j,seen)
      assert.notEqual(next.prompt,next.repeat.prompt)
      seen.add(next.prompt);seen.add(next.repeat.prompt)
      assert.equal(seen.size,2*j+2)
    }
    assert.equal(nextPair(grade,skill,0,seen),null)
  }
  assert.equal(sample(7,'constructor',1),null)
  assert.equal(sample(1,'绝对值',2),null)
})
test('A12 家长查看、按孩子暂停、检查授权、单题确认、重复提交与撤回',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'dt-week-'))
  const pack={grade:4,...content({id:'g4-math-1',subject:'数学',title:'专项',questions:[
    {kind:'number',prompt:'计算 1.2 + 1.2',skill:'小数加法',answer:'2.4',explanation:'测试解析',
      repeat:{prompt:'备用题专用字样',answer:'3.14',explanation:'测试复测说明'}}]},true)}
  const revision=fingerprint(pack)
  const grant={pack:pack.pack,revision,audience:'paid-families',spaces:[],from:0,until:null,purpose:'family-practice',state:'active',evidence:'mock'}
  const {bundle,version}=buildPilot([pack],[grant])
  const policy=(generation,state)=>writeFileSync(join(dir,'policy.json'),JSON.stringify({version,generation,enabled:true,format:1,grants:[{...grant,state}]}))
  policy(1,'active');writeFileSync(join(dir,version+'.json'),JSON.stringify(bundle))
  const library=loadPilotCatalog(dir)
  let now=Date.now()
  const app=await openPilot({library,now:()=>now})
  t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true})})
  const actor=()=>({login:'t'+id().slice(0,8),password:id()})
  async function session(action,body){
    const {sid}=await app.call(action,body)
    const state=()=>app.call('state',{},sid)
    const {stamp,actor}=await state()
    return {state,actor,send:(a,b)=>app.call(a,b,sid,stamp)}
  }
  const family=()=>session('register',{...actor(),kind:'family',label:'测试',quantity:2,consent:true})
  const parent=await family(),other=await family()
  for(const p of [parent,other])await p.send('simulate',{order:(await p.state()).orders[0].id})
  const child=async()=>{
    const user=actor()
    await parent.send('createChild',{...user,request:id(),name:'同名',consent:true,grade:4})
    return session('login',user)
  }
  const a=await child(),b=await child(),student=a.actor
  const report=(u=a)=>parent.send('report',{student:u.actor})
  const earned=async()=> (await a.state()).wallets.reduce((n,x)=>n+x.delta,0)
  assert.equal((await report()).plan.focus,null)
  const task=(await parent.send('practiceAssign',{pack:pack.pack,revision,confirmed:true,students:[student],request:id()})).results[0].id
  const send=(answer,previous)=>a.send('submit',{id:task,index:0,answer,previous,request:id()})
  await send('0')
  const initial=await report()
  assert.equal(initial.plan.focus.action,'correct')
  const stale=initial.plan.focus.preview.token
  const previous=(await a.state()).tasks[0].progress[0].event
  await send('2.4',previous)
  const summary=await report(),focus=summary.plan.focus
  assert.equal(summary.plan.submissions,2)
  assert.equal(summary.plan.gain.kind,'corrected')
  assert.equal(focus.action,'wait')
  assert.equal(focus.due,now+7*day)
  assert.equal(summary.due,0)
  assert.equal(summary.plan.schedule.length,1)
  assert.deepEqual((await report(b)).plan.schedule,[])
  assert.deepEqual((await parent.send('report',{student,subject:'英语'})).plan.schedule,[])
  assert.deepEqual((await parent.send('report',{student,grade:7})).plan.schedule,[])
  assert.equal(JSON.stringify(summary).includes('备用题专用字样'),false)
  assert.equal(JSON.stringify(summary).includes('proposal'),false)
  assert.equal((await report(b)).plan.focus,null)
  const post={student,token:focus.preview.token,confirmed:true}
  await assert.rejects(parent.send('assignFocus',{...post,token:stale}),{status:409})
  await assert.rejects(parent.send('assignFocus',{...post,student:b.actor}),{status:409})
  await assert.rejects(parent.send('assignFocus',{...post,confirmed:false}),{status:422})
  for(const k of ['report','assignFocus','studyPreference']){
    await assert.rejects(a.send(k,post),{status:403})
    await assert.rejects(other.send(k,post),{status:404})
  }
  await parent.send('studyPreference',{student,paused:true})
  assert.equal((await report()).plan.focus,null)
  assert.equal((await report(b)).plan.paused,false)
  assert.equal((await report()).plan.schedule[0].status,'upcoming')
  await assert.rejects(parent.send('assignFocus',post),{status:409})
  await parent.send('studyPreference',{student,paused:false})
  await a.send('setGrade',{previous:4,grade:7})
  await assert.rejects(parent.send('assignFocus',post),{status:409})
  await a.send('setGrade',{previous:7,grade:4})
  const calls=await Promise.all([1,2,3].map(()=>parent.send('assignFocus',{...post,answer:'123',students:[b.actor]})))
  assert.equal(new Set(calls.map(r=>r.id)).size,1)
  assert.equal(calls.filter(r=>!r.replayed).length,1)
  assert.equal((await b.state()).tasks.length,0)
  const assigned=(await a.state()).tasks.find(t=>t.targeted)
  assert.equal(assigned.questions.length,1)
  const x=assigned.questions[0]
  assert.equal(x.prompt,focus.preview.prompt)
  assert.equal(x.answer,undefined);assert.equal(x.repeat,undefined);assert.equal(x.reserved,undefined)
  assert.equal((await report()).plan.focus.preview,undefined)
  assert.equal(await earned(),20)
  await a.send('submit',{id:assigned.id,index:0,answer:focus.preview.answer,request:id()})
  assert.equal(await earned(),40)
  assert.equal((await report()).plan.focus.sent,true)
  policy(2,'revoked')
  assert.deepEqual((await report()).plan.schedule,[])
  assert.equal((await report()).plan.focus,null)
  assert.equal((await a.state()).tasks.length,0)
  assert.equal(await earned(),40)
  await assert.rejects(parent.send('assignFocus',post),{status:409})
})
