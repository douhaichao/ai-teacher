import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {openPilot} from '../app.mjs'
import {day,id} from '../db.mjs'
import {soloTutor} from '../solo/tutor.mjs'
import {learnerCenter} from '../live/profile.mjs'
import {registrationPolicy} from '../live/legal.mjs'
import {clock,tick,installSchedule,practiceSummary} from '../live/schedule.mjs'
import {legalVersion} from '../catalog.mjs'
import {originalPool} from '../agent/daily-bank.mjs'
import {pointOf} from '../agent/transfer-bank.mjs'
import {subjectFor} from '../agent/scan.mjs'

const config={action:'schedule',zone:'Asia/Shanghai',at:'14:00',quietFrom:'21:00',quietTo:'07:00',days:[1,2,3,4,5,6,7],subjects:['英语'],level:'normal',stage:'auto',resume:'',subscribe:true,personal:false}
async function fixture(t){
  let ts=Date.UTC(2026,9,8,6)
  const now=()=>ts,hooks={online:false,soloStore:true},calls=[],replies=[]
  const app=await openPilot({hooks,now}),db=app.db
  hooks.acceptLegal=await registrationPolicy(db,true)
  const profiles=hooks.profiles=await learnerCenter(db,hooks.acceptLegal,null,{practice:true,now,automatic:false})
  const send=async body=>{
    calls.push(body)
    const out=replies.shift()
    if(typeof out==='function')return out()
    return {usage:{prompt_tokens:100,completion_tokens:50},choices:[{message:{content:out?JSON.stringify({items:[out]}):'OK'}}]}
  }
  hooks.solo=await soloTutor(app,{now,send,master:randomBytes(32),provider:()=>send,profiles})
  await profiles.install()
  t.after(async()=>{await profiles.stop();await app.close()})
  async function student(guardian=false){
    const login='p3'+id().slice(0,8),password=id(),proof=guardian?id():password
    const auth={login,password}
    let {sid}=await app.call('register',{...auth,kind:'family',label:'练习',solo:true,grade:7,city:'北京市',district:'通州区',modelPlan:'official',consent:true,name:'小云',province:'北京市',school:'实验校',schoolConsent:true,photoConsent:true,paperPermission:true,declaredAs:guardian?'guardian':'self',ageBand:guardian?'under14':'adult',guardianPassword:guardian?proof:undefined,termsConsent:true,privacyConsent:true,childConsent:guardian,legalVersion})
    const state=()=>app.call('state',{},sid)
    let st=await state(),stamp=st.stamp
    await app.call('simulate',{order:st.orders.find(o=>o.status==='pending').id},sid,stamp)
    const call=(key,b)=>hooks.solo.run('agentSheet'+key,b,{sid,stamp})
    const act=(action,rest={})=>call('Reminder',{action,...rest})
    const read=()=>profiles.request({action:'read'},{sid,stamp})
    const save=async extra=>profiles.request({revision:(await read()).revision,proof,...extra},{sid,stamp})
    const renew=async()=>{sid=(await app.call('login',auth)).sid;stamp=(await state()).stamp}
    const model=b=>hooks.solo.run('agentModel',b,{sid,stamp})
    const scan=b=>hooks.solo.run('agentScan',b,{sid,stamp})
    return {act,read,save,call,renew,model,state,password,scan}
  }
  return {db,student,now,advance:n=>{ts+=n},calls,replies,run:()=>db.tx(q=>tick(q,ts))}
}
test('时间窗口与原创题源',()=>{
 const stamp=Date.UTC(2026,9,8,6)
 assert.equal(clock(stamp-1,config).due,false)
 assert.equal(clock(stamp,config).due,true)
 assert.equal(clock(stamp+7*3600000,config).due,false)
 assert.equal(clock(stamp,{...config,zone:'America/Los_Angeles'}).date,'2026-10-07')
 assert.equal(clock(stamp,{...config,days:[6]}).due,false)
 assert.equal(clock(stamp,{...config,resume:'2026-10-09'}).due,false)
 for(let i=1;i<=9;i++){
   const pool=originalPool(i)
   assert.ok(pool.every(x=>!x.reserved&&pointOf(x)))
   assert.equal(new Set(pool.map(t=>t.subject??subjectFor(pointOf(t)))).size,3)
 }
})
test('分开授权、跨人隔离、静默、重启去重、暂停、撤回、后台零消费',async t=>{
 const {db,student,run,calls,advance}=await fixture(t)
 const a=await student(true),b=await student()
 assert.equal((await a.read()).schedule.enabled,false)
 assert.equal(await a.act('read'),null)
 await assert.rejects(a.save({...config,proof:a.password}),{status:422})
 await assert.rejects(a.save({...config,personal:true}),{status:422})
 await a.save({...config,personal:true,personalConsent:true})
 await run()
 await installSchedule(db)
 await run()
 const {token}=await a.act('read')
 assert.equal((await db.tx(q=>q.all('SELECT * FROM learner_notices'))).length,1)
 assert.equal(await b.act('read'),null)
 await assert.rejects(b.act('start',{token}),{status:409})
 await a.save({action:'generic',proof:''})
 await assert.rejects(a.act('start',{token}),{status:409})
 assert.equal((await a.act('read')).personal,false)
 await a.save({...config,resume:'2026-10-09'})
 assert.equal(await a.act('read'),null)
 advance(day)
 await a.renew()
 await run()
 const next=await a.act('read')
 assert.equal(next.kind,'daily')
 await a.act('dismiss',{token:next.token})
 assert.equal(await a.act('read'),null)
 await a.save({action:'unsubscribe',proof:''})
 advance(day)
 await run()
 assert.equal((await db.tx(q=>q.all('SELECT * FROM learner_notices'))).length,2)
 assert.equal(calls.length,0)
})
test('错题两天独立答对，七天换题失败重练，再复测掌握停练',async t=>{
 const {student,advance,db,calls,run}=await fixture(t),a=await student()
 await a.save({...config,personal:true,personalConsent:true})
 const shapes=new Set()
 async function answer(kind,right){
   const card=await a.act('read')
   assert.equal(card?.kind,kind)
   assert.equal(card.answer,undefined)
   const {sheet,formal}=await a.act('start',{token:card.token})
   const v=await a.call('View',{sheet})
   const item=(await db.tx(q=>q.one('SELECT snapshot FROM family_sheets WHERE id=$1',sheet))).snapshot.items[0]
   assert.equal(shapes.has(item.shape),false)
   shapes.add(item.shape)
   const value=right?item.answer:item.answer==='A'?'B':'A'
   const result=await a.call(formal?'Finish':'Answer',{request:id(),sheet,confirm:true,version:v.version,index:0,value})
   assert.equal(result.graded[0].correct,right)
   assert.equal(await a.act('read'),null)
 }
 const days=async n=>{advance(day*n);await a.renew();await run()}
 await answer('daily',false)
 for(const pass of [false,true]){
   await days(1);await answer('practice',true)
   await days(1);await answer('practice',true)
   await days(6);assert.equal((await a.act('read')).kind,'daily')
   await days(1);await answer('retest',pass)
 }
 await days(1)
 assert.equal((await a.act('read')).kind,'daily')
 assert.equal(calls.length,0)
})
const sample={id:1,subject:'英语',skill:'时间介词',stem:'The music lesson begins ___ 8:15 a.m. tomorrow.',correct:'at',wrong1:'in',wrong2:'on',ref:0}
const verdict={id:1,unique:true,complete:true,novel:true,gradeFit:true,sameSkill:true,confidence:'high',pick:'at',calc:'',why:'具体钟点前应当使用介词 at。'}
test('两种费用来源、明示确认、独立验题、重复点击不收费、换密钥旧卡失效',async t=>{
 const {student,calls,replies,run,db,now}=await fixture(t)
 for(const personal of [false,true]){
   const a=await student()
   await a.save(config)
   const previous=await a.act('read')
   const generate=(card,extra={})=>a.call('Quiz',{action:'generate',reminder:true,token:card.token,billing:card.billing,request:id(),...extra})
   if(personal){
     await a.model({action:'save',revision:0,confirmed:true,key:randomBytes(24).toString('hex')})
     await assert.rejects(generate(previous,{confirmed:true}),{status:409})
   }
   const count=calls.length
   await run()
   const card=await a.act('read')
   assert.equal(card.billing,personal?'personal':'official')
   assert.equal(!!card.balance,!personal)
   await assert.rejects(generate(card),{status:409})
   await assert.rejects(generate(card,{confirmed:true,billing:'wrong'}),{status:409})
   await assert.rejects(a.call('Quiz',{request:id(),grade:7}),{status:409})
   assert.equal(calls.length,count)
   replies.push(sample,verdict)
   const result=await generate(card,{confirmed:true})
   assert.ok(result.sheet)
   assert.equal(calls.length,count+2)
   assert.equal((await a.act('read')).sheet,result.sheet)
   await assert.rejects(generate(card,{confirmed:true}),{status:409})
   assert.equal(calls.length,count+2)
 }

 const stats=await db.tx(q=>practiceSummary(q,now()))
 assert.equal(stats.own,2)
 assert.equal(stats.official,2)
 assert.ok(stats.yuan>0)
})
test('缺题不自动调用，先选通用或明确补题，按本人的错题独立验算',async t=>{
 const {student,advance,calls,replies,run}=await fixture(t),a=await student()
 await a.save({...config,personal:true,personalConsent:true})
 replies.push({no:'1',subject:'英语',skill:'时间介词',prompt:'It starts ___ Friday.',answer:'at',key:'on',why:'具体日期用 on。',point:'other',proof:'老师画叉',signal:'cross',visibility:'legible'})
 await a.scan({source:'It starts ___ Friday.',confirmed:true,request:id()})
 advance(day);await a.renew();await run()
 const gap=await a.act('read')
 assert.equal(gap.kind,'gap')
 assert.equal(gap.canGenerate,true)
 const general=await a.act('read',{alternative:true})
 assert.equal(general.kind,'daily')
 assert.doesNotMatch(JSON.stringify(general),/Friday|时间介词/)
 assert.equal((await a.call('Plan',{})).manualSupply,true)
 assert.equal(calls.length,1)
 replies.push({id:1,stem:'She has her piano lesson ___ nine in the evening.',correct:'at',wrong1:'on',wrong2:'in'},verdict)
 await a.call('Quiz',{action:'generate',reminder:true,token:gap.token,confirmed:true,billing:'official',request:id()})
 assert.equal(calls.length,3)
 const card=await a.act('read')
 assert.equal(card.kind,'practice')
 const {sheet}=await a.act('start',{token:card.token})
 assert.equal((await a.call('View',{sheet})).item.verified,true)
})
test('额度不足、未通过验题、撤销后中断后续调用',async t=>{
 const {student,db,calls,replies}=await fixture(t),a=await student()
 await a.save(config)
 const card=await a.act('read')
 const generate=()=>a.call('Quiz',{action:'generate',reminder:true,token:card.token,billing:'official',request:id(),confirmed:true})
 await db.tx(q=>q.run('UPDATE solo_policy SET enabled=false'))
 await assert.rejects(generate(),{status:429})
 assert.equal(calls.length,0)
 await db.tx(q=>q.run('UPDATE solo_policy SET enabled=true'))
 replies.push(sample,{...verdict,unique:false})
 await assert.rejects(generate(),{status:422})
 assert.equal(calls.length,2)
 assert.equal((await a.act('read')).canGenerate,false)
 const second=await student()
 await second.save(config)
 const next=await second.act('read')
 replies.push(async()=>{
   await second.save({action:'unsubscribe'})
   return {usage:{prompt_tokens:50,completion_tokens:50},choices:[{message:{content:JSON.stringify({items:[sample]})}}]}
 })
 await assert.rejects(second.call('Quiz',{action:'generate',reminder:true,token:next.token,billing:'official',request:id(),confirmed:true}),{status:409})
 assert.equal(calls.length,3)
 assert.equal((await db.tx(q=>q.all('SELECT * FROM family_sheets'))).length,0)
})
test('并发开题只保留一张，手动小测与提醒共享进度，撤回 AI 不会自动续订',async t=>{
 const {student,calls,replies}=await fixture(t),a=await student()
 await a.save({...config,subjects:['语文','数学','英语']})
 const {token,count}=await a.act('read')
 assert.equal(count,3)
 const batch=await Promise.allSettled([a.act('start',{token}),a.act('start',{token})])
 assert.equal(batch.filter(r=>r.status==='fulfilled').length,1)
 const current=await a.act('read')
 assert.equal(current.sheet,batch.find(r=>r.value).value.sheet)
 assert.equal(calls.length,0)
 await a.save({action:'purposes',ai:false,photo:false})
 assert.equal((await a.read()).schedule.enabled,false)
 await a.save({action:'purposes',ai:true,photo:true})
 assert.equal(await a.act('read'),null)
 const b=await student()
 await b.save(config)
 const view=await b.call('Day',{})
 replies.push(sample,verdict)
 const quiz=await b.call('Quiz',{request:id(),grade:7,subject:'英语',prompt:'一道题',stage:'auto',today:view.today,confirmed:true,billing:'official'})
 assert.equal((await b.act('read')).sheet,quiz.sheet)
 await b.call('Answer',{sheet:quiz.sheet,request:id(),version:quiz.version,index:0,value:'A'})
 assert.equal(await b.act('read'),null)
})
