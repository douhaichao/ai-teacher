import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openPilot} from '../app.mjs'
import {day,id} from '../db.mjs'
import {content} from '../learning.mjs'
import {fingerprint,buildPilot} from '../cloud/rights.mjs'
import {loadPilotCatalog} from '../cloud/pilot-catalog.mjs'
const question=n=>({kind:'number',skill:'测试加法',prompt:n+' 加 1',answer:String(n+1),explanation:'测试原题解析',
  repeat:{prompt:n+' 加 3',answer:String(n+3),explanation:'测试备用解析'}})
const pack={grade:4,...content({title:'测试旧组',subject:'数学',id:'g4-math-5',questions:[1,2,3].map(question)},true)}
const revision=fingerprint(pack)
const grant={pack:pack.pack,revision,audience:'paid-families',spaces:[],purpose:'family-practice',evidence:'mock',from:0,until:null,state:'active'}
const ref={revision,pack:pack.pack,confirmed:true}
const manual={subject:'数学',title:'自主出题',questions:[{...question(7),repeat:null}]}
const refused=(p,status=409)=>assert.rejects(p,{status})
async function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'dt-rules-'))
  let generation=0,now=Date.parse('2026-04-01T11:00:00Z')
  const {version,bundle}=buildPilot([pack],[grant],now)
  const save=(file,o)=>writeFileSync(join(dir,file+'.json'),JSON.stringify(o))
  const policy=(state='active')=>save('policy',{format:1,version,enabled:true,generation:++generation,grants:[{...grant,state}]})
  policy();save(version,bundle)
  const library=loadPilotCatalog(dir)
  const app=await openPilot({library,now:()=>now})
  t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true})})
  const advance=async time=>{now+=time;await app.db.tx(q=>q.run('UPDATE sessions SET expires=expires+$1',time))}
  const who=()=>({password:id(),login:'u'+id().slice(0,8)})
  async function session(action,body){
    const {sid}=await app.call(action,body)
    const state=()=>app.call('state',{},sid)
    const {actor,stamp}=await state()
    return {actor,state,send:(a,b)=>app.call(a,b,sid,stamp)}
  }
  const parent=await session('register',{...who(),quantity:2,label:'验收家庭',kind:'family',consent:true})
  await parent.send('simulate',{order:(await parent.state()).orders[0].id})
  const children=[]
  for(const name of ['甲','乙']){
    const user=who()
    await parent.send('createChild',{...user,grade:4,request:id(),name,consent:true})
    children.push(await session('login',user))
  }
  const [kid,peer]=children
  const assign=async()=> (await parent.send('practiceAssign',{...ref,request:id(),students:[kid.actor]})).results[0].id
  const report=()=>parent.send('report',{student:kid.actor,days:30})
  const task=async key=>(await kid.state()).tasks.find(t=>t.id===key)
  async function act(key,index,action,value,repeat=false){
    const p=(await task(key)).progress[index]
    const previous=(repeat?p?.retest:p)?.event??null
    const user=action==='decide'?parent:kid
    return user.send(action,{id:key,index,request:id(),previous,repeat,...(action==='decide'?{feedback:'重新核对',result:value}:action==='submit'?{answer:value}:{feedback:'请核实'})})
  }
  return {parent,kid,peer,policy,advance,assign,act,task,report,app,version,library}
}
test('A08 误判复核通过后不再安排复测，真正订正从首次有效通过时刻起算',async t=>{
  const {assign,act,task,report,advance}=await setup(t)
  const key=await assign()
  await act(key,0,'submit','9')
  await act(key,0,'appeal')
  await act(key,0,'decide','correct')
  const state=(await task(key)).progress[0]
  assert.equal(state.trouble,false)
  assert.equal(state.due,null)
  await act(key,1,'submit','9')
  await act(key,1,'submit','3')
  const due=(await task(key)).progress[1].due
  await advance(day)
  await act(key,1,'decide','correct')
  assert.equal((await task(key)).progress[1].due,due)
  await advance(6*day)
  const r=await report()
  assert.deepEqual([r.wrong,r.corrected,r.due,r.joined],[1,1,1,0])
  assert.equal((await task(key)).questions[0].repeat,undefined)
})
test('A07–08 复测求助收到提示后立即作答，辅助通过不算独立，下轮独立通过只结算一次',async t=>{
  const {kid,assign,act,task,report,advance}=await setup(t)
  const key=await assign()
  await act(key,0,'submit','2')
  await act(key,1,'submit','3')
  await act(key,2,'submit','9')
  await act(key,2,'help')
  await act(key,2,'decide','incorrect')
  assert.equal((await kid.state()).wallets.length,0)
  await act(key,2,'submit','4')
  const balance=async()=> (await kid.state()).wallets.reduce((n,x)=>n+x.delta,0)
  assert.equal(await balance(),20)
  await advance(7*day-1000)
  const queue=async()=> (await report()).plan.schedule
  assert.equal((await queue())[0].status,'upcoming')
  assert.equal((await queue())[0].due-(await queue())[0].correctedAt,7*day)
  assert.doesNotMatch(JSON.stringify(await queue()),/备用解析|answer|prompt|history|event/)
  await refused(act(key,2,'submit','6',true))
  await advance(1000)
  assert.equal((await queue())[0].status,'ready')
  await act(key,2,'help',null,true)
  assert.equal((await report()).joined,0)
  assert.equal((await queue())[0].status,'pending')
  await act(key,2,'decide','incorrect',true)
  assert.ok((await task(key)).questions[2].repeat)
  assert.equal((await queue())[0].status,'ready')
  await act(key,2,'submit','6',true)
  const first=await report()
  assert.equal(first.plan.schedule[0].status,'upcoming')
  assert.equal(first.plan.schedule[0].retry,true)
  assert.equal(first.plan.schedule[0].assisted,true)
  assert.deepEqual([first.due,first.joined,first.assisted,first.independent,first.verified],[1,1,1,0,0])
  assert.equal((await task(key)).progress[2].verified,false)
  await advance(7*day)
  await act(key,2,'submit','6',true)
  const end=await report()
  assert.deepEqual(end.plan.schedule,[])
  assert.deepEqual([end.due,end.joined,end.assisted,end.independent,end.verified],[2,2,1,1,1])
  assert.equal(await balance(),20)
  await kid.send('buy',{product:'meal',request:id()})
  assert.equal(await balance(),10)
})
test('A06 题组快照与学生集合固定，调换顺序、并发重复投递不多派',async t=>{
  const {parent,kid,peer,app,version}=await setup(t)
  const users=[peer.actor,kid.actor],packet={...ref,students:users,request:id()}
  const calls=await Promise.all([users,users.slice().reverse(),[...users,kid.actor]].map(students=>parent.send('practiceAssign',{...packet,students})))
  assert.deepEqual(calls,[calls[0],calls[0],calls[0]])
  await refused(parent.send('practiceAssign',{...packet,students:[kid.actor]}))
  const {content:course}=await app.db.tx(q=>q.one('SELECT content FROM bundles WHERE id=$1',calls[0].bundle))
  assert.equal(course.catalogVersion,version)
  assert.equal(new Set(course.questions.map(x=>x.questionId)).size,3)
  assert.ok(course.questions[0].skillId)
  assert.equal(course.questions[0].skillId,course.questions[1].skillId)
  const draft={...manual,request:id(),students:[kid.actor]}
  await parent.send('assign',draft)
  await refused(parent.send('assign',{...draft,students:[peer.actor]}))
  await refused(parent.send('assign',{...draft,request:id(),students:[kid.actor,id()]}),422)
  assert.equal((await kid.state()).tasks.length,2)
})
test('A09 撤回后按原学生替换，重试、改判、重新授权均不可再次发豆',async t=>{
  const {kid,peer,parent,policy,assign,task,act,report}=await setup(t)
  const key=await assign()
  for(let i=0;i<3;i++)await act(key,i,'submit',String(i+2))
  await act(key,2,'decide','incorrect')
  assert.equal((await kid.state()).wallets[0].quantity,1)
  policy('history')
  assert.ok(await task(key))
  assert.deepEqual((await parent.state()).practiceGrades,[])
  policy('revoked')
  const hidden=await parent.state()
  assert.equal(hidden.unavailableTasks,1)
  assert.ok(!JSON.stringify(hidden).includes('测试旧组'))
  assert.equal(hidden.replacements[0].id,key)
  assert.equal((await kid.state()).replacements,undefined)
  const request={...manual,request:id(),replaces:key,students:[kid.actor]}
  await refused(parent.send('assign',{...request,students:[peer.actor]}),404)
  const first=await parent.send('assign',request)
  assert.deepEqual(await parent.send('assign',request),first)
  await refused(parent.send('assign',{...request,request:id()}))
  const replacement=first.results[0].id
  await act(replacement,0,'submit','8')
  assert.equal((await kid.state()).wallets[0].quantity,1)
  policy('active')
  assert.equal(await task(key),undefined)
  assert.equal((await report()).published,1)
  await refused(kid.send('help',{id:key,index:2,request:id()}),404)
  assert.ok(!JSON.stringify(await parent.send('export')).includes('测试旧组'))
})
test('A08 缺变式不进分母，家长补题后才开放。复测答错后有反馈，并从实际提交再排七天',async t=>{
  const {kid,parent,task,act,advance,report}=await setup(t)
  const key=(await parent.send('assign',{...manual,students:[kid.actor],request:id()})).results[0].id
  await act(key,0,'submit','6')
  await act(key,0,'submit','8')
  await advance(8*day)
  assert.equal((await report()).due,0)
  assert.equal((await report()).missing,1)
  await parent.send('variant',{id:key,index:0,repeat:{prompt:'7 加 4',answer:'11'}})
  assert.equal((await report()).missing,0)
  await act(key,0,'submit','12',true)
  const p=(await task(key)).progress[0]
  assert.equal(p.lastReview.result,'incorrect')
  assert.equal((await report()).independent,1)
  await advance(7*day-1)
  assert.equal((await task(key)).questions[0].repeat,undefined)
  await advance(1)
  await act(key,0,'submit','11',true)
  assert.equal((await report()).verified,1)
  assert.equal((await kid.state()).wallets[0].quantity,1)
  // A contested retest is regraded on the original round, not counted as two attempts.
  const second=(await parent.send('assign',{...manual,questions:[question(1)],students:[kid.actor],request:id()})).results[0].id
  await act(second,0,'submit','8')
  await act(second,0,'submit','2')
  await advance(7*day)
  await act(second,0,'submit','5',true)
  const last=(await task(second)).progress[0].lastReview
  await refused(kid.send('submit',{id:second,index:0,repeat:true,previous:last.event,request:id(),answer:'4'}))
  await kid.send('appeal',{id:second,index:0,repeat:true,previous:last.event,request:id(),feedback:'核实复测'})
  assert.equal((await task(second)).progress[0].retest.result,'needs_review')
  await act(second,0,'decide','correct',true)
  const fixed=(await task(second)).progress[0]
  assert.equal(fixed.verified,true)
  assert.equal(fixed.relapses,0)
  assert.equal((await report()).verified,2)
})


test('A11 重连重放、设备冲突、升年级、套餐到期和撤回',async t=>{
  const {kid,parent,assign,act,task,advance,app,policy}=await setup(t)
  const key=await assign()
  const payload={request:id(),id:key,index:0,repeat:false,previous:null,answer:'2'}
  const replies=await Promise.all([kid.send('submit',payload),kid.send('submit',payload)])
  assert.equal(replies.filter(x=>x.replayed).length,1)
  await refused(kid.send('submit',{...payload,answer:'3'}))
  await refused(kid.send('submit',{...payload,request:id()}))
  await kid.send('setGrade',{previous:4,grade:5})
  assert.equal((await task(key)).grade_snapshot,4)
  await act(key,1,'submit','3')
  const last={request:id(),id:key,index:2,repeat:false,previous:null,answer:'4'}
  await kid.send('submit',last)
  assert.equal((await kid.send('submit',last)).replayed,true)
  const childReport=grade=>parent.send('report',{student:kid.actor,days:7,grade})
  assert.equal((await childReport(4)).finished,1)
  assert.equal((await childReport(5)).published,0)
  const tally=()=>app.db.tx(async q=>[
    Number((await q.one('SELECT count(*) n FROM evidence WHERE task=$1',key)).n),
    Number((await q.one('SELECT sum(delta) n FROM beans WHERE student=$1',kid.actor)).n)])
  assert.deepEqual(await tally(),[3,20])
  policy('revoked')
  await refused(kid.send('submit',last),404)
  assert.equal(await task(key),undefined)
  policy()
  await advance(30*day)
  assert.ok((await kid.state()).grace)
  await refused(kid.send('submit',last),403)
  assert.equal((await kid.state()).practiceGrades.length,0)
  assert.deepEqual(await tally(),[3,20])
  await advance(7*day)
  const after=await kid.state()
  assert.equal(after.grace,false)
  assert.equal(after.tasks.length,0)
})
