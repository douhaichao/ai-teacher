import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,example} from './tutor-fixture.mjs'
import {id} from '../db.mjs'
import {verifyPair,examples,selectPair} from '../tutor/verify.mjs'
import {plan} from '../tutor/plan.mjs'
import {measured} from '../tutor/policy.mjs'
const today=k=>k.send('tutorToday')
async function configure(f,a,mode='preview',minutes=15){
  const {revision}=await f.parent.send('tutorToday',{student:a.actor})
  return f.parent.send('tutorSettings',{student:a.actor,grade:a.grade,mode,minutes,revision,confirmed:true})
}
async function two(f,a){
  const keys=[]
  for(const n of [1,2]){
    const key=await f.assign(a,n)
    await f.act(a,key,'submit','88')
    await f.act(a,key,'submit',String(n+(a.grade===4?0:5)))
    keys.push(key)
  }
  return keys
}
test('V06 V07 两个考点轮换与独立验算，拒绝重复表征、单位缺失、歧义和错误参考值',()=>{
  for(const p of examples){
    assert.ok(verifyPair(p))
    assert.ok(!verifyPair({...p,answer:'123'}))
    assert.ok(!verifyPair({...p,repeat:{...p.repeat,answer:'999'}}))
    assert.ok(!verifyPair({...p,prompt:p.prompt+'或其他结果？'}))
    assert.ok(!verifyPair({...p,repeat:{...p.repeat,prompt:p.repeat.prompt.replace(/米|单位长度|位值表|计算/gu,'')}}))
  }
  for(const [grade,name] of [[4,'F07'],[7,'F08']]){
    const {input,expected}=example(name)
    const one=selectPair(grade,[])
    assert.deepEqual([one.prompt,one.answer,one.repeat.prompt,one.repeat.answer],[input.main,expected.main,input.variant,expected.variant])
    const tasks=[{course:{questions:[{prompt:'其他题',alt:one.repeat}]}}]
    const two=selectPair(grade,tasks)
    assert.ok(two&&two!==one)
    tasks[0].course.questions.push({prompt:two.prompt})
    assert.equal(selectPair(grade,tasks),undefined)
  }
  assert.ok(!verifyPair({...examples[2],repeat:{prompt:example('F09').input.variant,answer:'12'}}))
})
test('V04 同一题仅抵扣一次，0、3、15 分钟及多端时间并集',()=>{
  const x=example('F05').input
  const tasks=[{id:'a',course:{questions:[{alt:{}}]},progress:{0:{result:'correct',due:1}}}]
  const p={minutes:15,usedMs:(x.usedMinutes+x.requiredRemainingMinutes)*60000}
  const view=()=>plan({now:1},{},{tasks,goal:{name:'绝对值'},summary:{},items:[]},p).view
  assert.deepEqual([view().reason,view().available,view().reserved],['due',1,2])
  p.usedMs=15*60000
  assert.equal(view().reason,'time')
  p.usedMs=null
  assert.equal(view().available,13)
  assert.equal(measured([{started:1,ended:6},{started:3,ended:8},{started:10,ended:17}],2,14),10)
})
test('V04 两端心跳使用服务器时间并合并，忽略重试、长时间断网、跨天和伪造时长',async t=>{
  const f=await fixture(t)
  const [a,b]=f.kids,other=await a.login()
  const task=await f.assign(a)
  const pulse=(k,begin,request=id())=>k.send('tutorPulse',{task,begin,request})
  await assert.rejects(pulse(b,true),{status:404})
  await assert.rejects(a.send('tutorPulse',{task,begin:true,request:id(),minutes:10}),{status:422})
  await pulse(a,true)
  assert.equal((await today(a)).usedMs,null)
  await f.advance(5000);await pulse(other,true)
  await f.advance(10000);await pulse(a,false)
  const request=id()
  await f.advance(5000);await pulse(other,false,request)
  await f.advance(2000);await pulse(other,false,request)
  assert.equal((await today(a)).usedMs,20000)
  await f.advance(31000);await pulse(other,false)
  assert.equal((await today(a)).usedMs,20000)
  await f.advance(Date.parse('2026-12-26T23:59:55+08:00')-f.now())
  await pulse(a,true);await f.advance(15000);await pulse(a,false)
  assert.equal((await today(a)).usedMs,10000)
  assert.equal((await today(b)).usedMs,null)
})
test('V05 旧报告、家长确认和双平板共用一份专项，唯一奖励且备用题不下发',async t=>{
  const f=await fixture(t,{auto:true})
  const {parent,kids:[a]}=f,student=a.actor,other=await a.login()
  await two(f,a)
  assert.equal((await today(a)).reason,'unconfirmed')
  await configure(f,a,'auto')
  const before=await f.ledger()
  const plan=await today(a),{version}=plan
  assert.equal(plan.reason,'new')
  assert.deepEqual(plan,await today(other))
  assert.doesNotMatch(JSON.stringify(plan),/prompt|answer|repeat|source|counts|token|reservedQuestion/)
  await assert.rejects(a.send('tutorPreview',{version}),{status:403})
  await assert.rejects(a.send('tutorPublish',{version,confirmed:true}),{status:403})
  const preview=await parent.send('tutorPreview',{student,version})
  const report=await f.report(a)
  assert.equal(report.tutor.version,version)
  assert.equal(report.plan.focus.preview.token,version)
  assert.equal(preview.answer,'3')
  assert.deepEqual(await f.ledger(),before)
  const results=await Promise.all([a.send('tutorStart',{version}),parent.send('assignFocus',{student,token:version,confirmed:true,days:30}),
    other.send('tutorStart',{version}),parent.send('tutorPublish',{student,version,confirmed:true})])
  assert.equal(new Set(results.map(x=>x.id)).size,1)
  assert.equal(results.filter(x=>!x.replayed).length,1)
  const key=results[0].id
  const task=await f.task(a,key)
  assert.equal(task.questions[0].prompt,preview.prompt)
  assert.doesNotMatch(JSON.stringify(task),/彩带|参考答案|answer|reserved|repeatAnswer|recommendToken/)
  assert.equal((await today(a)).reason,'existing')
  const submit={request:id(),id:key,index:0,answer:preview.answer}
  await Promise.all([a.send('submit',submit),other.send('submit',submit)])
  const after=await f.ledger()
  assert.deepEqual([after.tasks-before.tasks,after.rewards-before.rewards,after.balance-before.balance,after.charges],[1,1,20,0])
  assert.equal((await today(a)).reason,'done')
  await f.advance(f.day)
  assert.equal((await today(a)).reason,'wait')
})

test('V05 V07 家长单独授权，学生无权开通，跳过跨设备生效，失权和改判使预览失效',async t=>{
  const f=await fixture(t)
  const {parent,kids:[a,b]}=f,student=b.actor
  const keys=await two(f,b)
  await assert.rejects(b.send('tutorSettings',{grade:7,mode:'auto',revision:null,confirmed:true,minutes:15}),{status:403})
  await assert.rejects(configure(f,b,'auto'),{status:409})
  await configure(f,b,'preview',10)
  assert.equal((await today(a)).minutes,15)
  const {version}=await today(b)
  const publish=v=>parent.send('tutorPublish',{student,version:v,confirmed:true})
  const prior=await f.ledger()
  await assert.rejects(b.send('tutorStart',{version}),{status:403})
  await assert.rejects(parent.send('tutorPublish',{student,version,confirmed:false}),{status:403})
  await parent.send('tutorSkip',{student,version})
  await assert.rejects(publish(version),{status:409})
  assert.equal((await today(await b.login())).reason,'skipped')
  await f.advance(f.day)
  const next=await today(b)
  assert.equal(next.reason,'new')
  await assert.rejects(publish(version),{status:409})
  f.update(g=>g.pack==='g7-math-2'?{...g,state:'revoked'}:g)
  await assert.rejects(publish(next.version),{status:409})
  assert.deepEqual(await f.ledger(),prior)
  f.update()
  const valid=await today(b)
  assert.equal(valid.reason,'new')
  await f.act(b,keys[1],'appeal')
  await assert.rejects(publish(valid.version),{status:409})
  assert.equal((await today(b)).reason,'review')
  await f.act(b,keys[1],'decide','correct')
  const fresh=await today(b)
  assert.equal(fresh.reason,'new')
  const result=await publish(fresh.version)
  assert.equal((await f.task(b,result.id)).questions[0].prompt,'计算 |−9|。')
  await configure(f,b,'off')
  assert.ok(await f.task(b,result.id))
})
test('V05 关闭或暂停撤回未开始自动项，已有作答仍可继续，原作业不动',async t=>{
  const f=await fixture(t,{auto:true})
  const {parent,kids:[a,b]}=f
  for(const k of [a,b]){
    await two(f,k);await configure(f,k,'auto')
    const {version}=await today(k)
    const {id:key}=await k.send('tutorStart',{version})
    if(k===a)await configure(f,k,'preview')
    else{
      await f.act(k,key,'submit','66')
      await parent.send('studyPreference',{student:k.actor,paused:true})
    }
    await assert.rejects(k.send('tutorStart',{version}))
    if(k===a){
      assert.equal((await f.task(k,key)),undefined)
      await assert.rejects(k.send('submit',{id:key,index:0,answer:'3',request:id()}),{status:404})
      assert.equal((await k.state()).tasks.length,2)
      assert.equal((await today(k)).reason,'done')
    }else{
      assert.equal((await today(k)).reason,'paused')
      await f.act(k,key,'submit','9')
      assert.ok((await f.task(k,key)).completed)
    }
  }
})
test('V01 V02 被替换作业再授权不会复活，题对未授权不出题，空白年级保持原流程',async t=>{
  const f=await fixture(t)
  const {parent,kids:[a]}=f,student=a.actor
  const k=await f.assign(a)
  await f.act(a,k,'submit','12')
  f.update(g=>g.pack==='g4-math-1'?{...g,state:'revoked'}:g)
  await parent.send('assign',{request:id(),students:[student],replaces:k,subject:'数学',title:'替代作业',questions:[{kind:'number',prompt:'2+2',skill:'加法',answer:'4'}]})
  f.update()
  assert.deepEqual((await parent.send('tutorEvidence',{student})).references,[])
  const replacement=(await a.state()).tasks[0]
  await f.act(a,replacement.id,'submit','4')
  await two(f,a)
  await configure(f,a)
  delete f.tutor.materials
  const p=await today(a)
  assert.equal(p.reason,'no_verified_pair')
  assert.equal((await f.report(a)).plan.focus.preview,undefined)
  await a.send('setGrade',{previous:4,grade:5})
  assert.equal((await today(a)).reason,'outside')
  assert.equal((await f.report(a)).tutor,undefined)
})

test('V05 V06 V07 旧确认在年级往返和暂停后失效，历史只读不得转派，验算只留服务端',async t=>{
  const f=await fixture(t,{auto:true})
  const {parent,kids:[a]}=f,student=a.actor
  await two(f,a);await configure(f,a,'auto')
  const version=async()=>(await today(a)).version
  const start=version=>a.send('tutorStart',{version})
  const old=await version()
  await a.send('setGrade',{previous:4,grade:7})
  assert.equal((await today(a)).automatic,false)
  await a.send('setGrade',{previous:7,grade:4})
  await assert.rejects(start(old),{status:409})
  const next=await version()
  await parent.send('studyPreference',{student,paused:true})
  await parent.send('studyPreference',{student,paused:false})
  await assert.rejects(start(next),{status:409})
  f.update(g=>({...g,state:'history'}))
  assert.equal((await today(a)).reason,'unavailable')
  assert.equal((await a.state()).tasks.length,2)
  f.update()
  const {id:key}=await start(await version())
  const bundle=await f.app.db.tx(q=>q.one('SELECT content FROM bundles b JOIN assignments a ON a.bundle=b.id AND a.space=b.space WHERE a.space=$1 AND a.id=$2',a.space,key))
  const proof=bundle.content.tutorProof
  assert.equal(proof.purpose,'isolated-tests')
  assert.notEqual(proof.main.form,proof.reserved.form)
  assert.equal(proof.reserved.verified,'0.7')
  assert.doesNotMatch(JSON.stringify(await a.state()),/tutorProof|verified":"0.7|彩带|parameters/)
})
test('V10 V11 复测未通过则换表征，首轮改判生效后取消建议',async t=>{
  const f=await fixture(t)
  const {parent,kids:[,b]}=f,student=b.actor
  const key=await f.assign(b)
  await configure(f,b)
  await f.act(b,key,'submit','13')
  await f.act(b,key,'submit','6')
  await f.advance(f.day*7)
  assert.equal((await today(b)).reason,'due')
  await f.act(b,key,'submit','14',true)
  const draft=await today(b)
  assert.equal(draft.reason,'new')
  const proposal=await parent.send('tutorPreview',{student,version:draft.version})
  assert.equal(proposal.prompt,'计算 |−9|。')
  const {event}= (await f.task(b,key)).progress[0].lastReview
  await b.send('appeal',{request:id(),id:key,index:0,repeat:true,previous:event,feedback:'请复核'})
  assert.equal((await today(b)).reason,'review')
  await f.act(b,key,'decide','correct',true)
  assert.equal((await today(b)).reason,'verified')
  await assert.rejects(parent.send('tutorPublish',{student,version:draft.version,confirmed:true}),{status:409})
  assert.equal((await f.ledger()).balance,20)
})
