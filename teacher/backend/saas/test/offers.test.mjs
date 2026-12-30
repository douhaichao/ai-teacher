import test from 'node:test'
import assert from 'node:assert/strict'
import {id,day} from '../db.mjs'
import {setup,packet} from './solo-fixture.mjs'
import {quotaWindow,prices} from '../solo/offers.mjs'
import {payments,signature,reference} from '../live/payments.mjs'
import {install,onlyUsers} from '../../../bos/server/store.mjs'
import {report} from '../../../bos/metrics/report.mjs'

async function prepare(t,online=false){
  const env=await setup(t,online)
  // Legacy trial scenarios explicitly enable the optional introductory offer.
  await env.app.db.tx(q=>q.run('UPDATE solo_prices SET trial_on=true WHERE singleton'))
  const a=await env.user()
  await a.call('cancelOrder',{order:(await a.state()).orders[0].id})
  const offers=async()=>Object.fromEntries((await a.state()).offers.map(x=>[x.plan,x]))
  const order=(item,request=id())=>a.call('order',{sku:'solo',quantity:1,request,plan:item.plan,amount:item.amount,revision:item.revision})
  const save=patch=>env.app.db.tx(async q=>prices(q,{...await prices(q),...patch,action:'publish'}))
  return {...env,a,offers,order,save}
}

test('运营调价和下架 · 服务端计价、防重放与未付老单保价',async t=>{
  const {a,offers,order,save}=await prepare(t)
  const {trial,month,year}=await offers()
  assert.deepEqual([trial.amount,trial.percent,month.amount,year.amount],[10,10,990,9900])
  for(const changes of [{year:0},{month:1.5},{trial_on:1},{trial_percent:101},{trial_percent:0}])
    await assert.rejects(save(changes),{status:422})
  await assert.rejects(order({...year,amount:10}),{status:409})
  await assert.rejects(order({...month,plan:'forged'}),{status:409})
  await save({trial_percent:15,trial:20})
  await assert.rejects(save({revision:1}),{status:409})
  await assert.rejects(order(trial),{status:409})
  const fresh=(await offers()).trial,key=id()
  const row=await order(fresh,key)
  assert.equal(row.amount,20)
  await save({trial_on:false,year:9700,month:1050})
  assert.equal((await offers()).trial,undefined)
  assert.equal((await order(fresh,key)).id,row.id)
  await assert.rejects(order(fresh),{status:409})
  await a.pay()
  const s=await a.state()
  assert.equal(s.aiPolicy.cycle,45)
  assert.equal(s.aiPolicy.daily,30)
  assert.equal(s.period.ends-s.period.starts,30*day)
  await save({trial_on:true})
  assert.ok(!(await offers()).trial)
  await a.call('refund',{order:row.id})
  assert.ok(!(await offers()).trial)
  const offer=(await offers()).month
  const m=await order(offer)
  assert.equal(m.amount,1050)
  await a.pay()
  assert.equal((await a.state()).aiPolicy.cycle,300)
})

test('试用后续年卡 · 到期衔接，12 个连续额度周期，旧用量不跨期扣除',async t=>{
  const {a,offers,order,advance,now,replies,app}=await prepare(t)
  await order((await offers()).trial)
  await a.pay()
  assert.equal((await a.state()).aiPolicy.cycle,30)
  assert.ok(!(await offers()).trial)
  const annual=await order((await offers()).year)
  await a.pay()
  assert.equal((await a.state()).nextBase,now()+395*day)
  advance(30*day)
  await a.renew()
  let s=await a.state()
  assert.equal(s.period.ordered,annual.id)
  assert.ok(s.orders.every(x=>!x.reward),'模拟支付不赠豆')
  assert.equal(s.aiPolicy.count,12)
  assert.equal(s.aiPolicy.number,1)
  assert.equal(s.period.ends-s.period.starts,365*day)
  replies.push(packet('先看等号两边。',8000,5500))
  await a.call('agentSend',{request:id(),text:'解方程怎么移项？',version:0})
  assert.ok((await a.state()).aiBalance.calls===1)
  const firstEnd=s.aiPolicy.until
  advance(firstEnd-now())
  await a.renew()
  s=await a.state()
  assert.equal(s.aiPolicy.number,2)
  assert.equal(s.aiBalance.cycle,100)
  assert.equal(s.aiBalance.calls,0)
  let at=s.period.starts
  for(let i=1;i<=12;i++){
    const w=await app.db.tx(q=>quotaWindow(q,{period:s.period,now:at},{cycle:300,daily:30}))
    assert.equal(w.number,i)
    assert.equal(w.from,at)
    assert.ok(w.until>w.from)
    at=w.until
  }
  assert.equal(at,s.period.ends)
  advance(at-now())
  await a.renew()
  assert.equal((await a.state()).period,null)
  assert.equal((await offers()).trial,undefined)
})

test('年卡和试用支付回调 · 签名、报价、重复通知与已下架订单',async t=>{
 const {a,app,offers,order,now,save}=await prepare(t,true)
 const key='9'.repeat(64)
 const bridge=payments(app.db,key,async(url,opt)=>{
   const o=JSON.parse(opt.body)
   assert.equal(o.offer,'trial')
   assert.equal(o.amount,10)
   assert.equal(opt.headers['X-DT-Signature'],signature(key,'create',opt.headers['X-DT-Time'],opt.body))
   const ts=String(now()/1000),raw=JSON.stringify({trade:o.trade,amount:o.amount,qr:'https://api.xunhupay.com/mock.png'})
   return new Response(raw,{headers:{'x-dt-time':ts,'x-dt-signature':signature(key,'qr',ts,raw)}})
 },now)
 const row=await order((await offers()).trial)
 const {sid,stamp}=a.ref()
 const qr=await bridge.order('checkout',{order:row.id},sid,stamp)
 assert.equal(qr.amount,10)
 await save({trial_on:false})
 const pay=(amount,k=key)=>{
   const ts=String(now()/1000),raw=JSON.stringify({trade:reference(row.id),amount,status:'OD',currency:'CNY',event:'receipt1',txn:'txn1'})
   return bridge.notify(raw,{'x-dt-time':ts,'x-dt-signature':signature(k,'paid',ts,raw)})
 }
 await assert.rejects(pay(990),{status:409})
 await assert.rejects(pay(10,'f'.repeat(64)),{status:403})
 assert.equal((await a.state()).period,null)
 await pay(10);await pay(10)
 const s=await a.state()
 assert.ok(!s.orders.find(x=>x.id===row.id).reward)
 assert.deepEqual(await bridge.order('claimBonus',{order:row.id,claim:id()},sid,stamp),{beans:0})
 assert.equal(s.nextBase,now()+30*day)
 assert.equal(s.aiPolicy.cycle,30)
 await install(app.db,{},now())
 const snapshot=await onlyUsers(app.db,{individual:true},now())
 const overview=report(snapshot,{},'overview')
 assert.equal(overview.users.entitled,1)
 assert.equal(overview.receipts.orders,1)
 assert.equal(overview.receipts.buyers,1)
 assert.equal(overview.receipts.netFen,10)
 assert.equal(overview.receipts.plans[0].grossFen,10)
})

test('月卡、年卡各一笔奖励 · 重复回调、并发领取、重试和跨账号隔离',async t=>{
 const {a,app,offers,order,now,user}=await prepare(t,true)
 const other=await user('guest2')
 const {sid,stamp}=a.ref()
 const key='8'.repeat(64)
 const bridge=payments(app.db,key,async(url,opt)=>{
   const {trade,amount}=JSON.parse(opt.body)
   const ts=String(now()/1000),raw=JSON.stringify({trade,amount,qr:'https://api.xunhupay.com/mock.png'})
   return new Response(raw,{headers:{'x-dt-time':ts,'x-dt-signature':signature(key,'qr',ts,raw)}})
 },now)
 for(const plan of ['month','year']){
   const row=await order((await offers())[plan])
   await bridge.order('checkout',{order:row.id},sid,stamp)
   const read=async()=> (await a.state()).orders.find(o=>o.id===row.id)
   const claim=(claim,ref={sid,stamp})=>bridge.order('claimBonus',{order:row.id,claim,beans:99999},ref.sid,ref.stamp)
   await assert.rejects(claim(id()),{status:409})
   const ts=String(now()/1000),raw=JSON.stringify({trade:reference(row.id),amount:row.amount,status:'OD',currency:'CNY',event:'evt'+plan,txn:'txn'+plan})
   const notify=()=>bridge.notify(raw,{'x-dt-time':ts,'x-dt-signature':signature(key,'paid',ts,raw)})
   await notify()
   assert.deepEqual((await read()).reward,{beans:20,claimed:false})
   await assert.rejects(claim(id(),other.ref()),{status:404})
   const ids=[id(),id()]
   const both=await Promise.all(ids.map(x=>claim(x)))
   assert.deepEqual(both.map(x=>x.beans).sort((x,y)=>x-y),[0,20])
   await notify()
   const winner=ids[both.findIndex(x=>x.beans===20)]
   assert.deepEqual(await claim(winner),{beans:20})
   assert.deepEqual(await claim(id()),{beans:0})
   const saved=await read()
   assert.deepEqual(saved.reward,{beans:20,claimed:true})
   assert.ok(!JSON.stringify(saved).includes(winner))
 }
 assert.equal((await a.state()).orders.filter(x=>x.reward).length,2)
})
