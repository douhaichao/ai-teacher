import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {mkdtemp,writeFile,rename,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {id,day} from '../db.mjs'
import {openPilot} from '../app.mjs'
import {content} from '../learning.mjs'
import {buildPilot,fingerprint} from '../cloud/rights.mjs'
import {loadPilotCatalog} from '../cloud/pilot-catalog.mjs'
import {payments,reference,signature,verify} from '../live/payments.mjs'
import {install,materialize} from '../../../bos/server/store.mjs'
import {report} from '../../../bos/metrics/report.mjs'

test('A17 · 磁盘库切换、资料中断、授权撤回、迟到通知失败恢复与重放 20 次',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'pilot-rehearsal-'))
  const path=join(dir,'pg'),policy=join(dir,'policy.json'),key=randomBytes(32).toString('hex')
  let app,pay,library,generation=0,requests=0,ts=Date.parse('2026-05-04T02:00:00Z')
  const now=()=>ts
  t.after(async()=>{await app?.close();await rm(dir,{recursive:true})})
  const save=(file,v)=>writeFile(file,JSON.stringify(v))
  const versions=[]
  for(const n of [1,2]){
    const p={grade:4,...content({id:'g4-math-'+n,title:'演练',subject:'数学',questions:[
      {kind:'number',prompt:n+'+1',skill:'加法',answer:String(n+1),explanation:'测试',repeat:{prompt:n+'+2',answer:String(n+2),explanation:'复测'}}]},true)}
    const grant={pack:p.pack,revision:fingerprint(p),audience:'paid-families',spaces:[],purpose:'family-practice',evidence:'mock',from:0,until:null,state:'active'}
    const {version,bundle}=buildPilot([p],[grant],now())
    await save(join(dir,version+'.json'),bundle)
    versions.push({grant,version})
  }
  const publish=async(index,other='history',enabled=true)=>save(policy,{format:1,enabled,generation:++generation,
    version:versions[index].version,grants:[versions[index].grant,{...versions[1-index].grant,state:other}]})
  const sign=(method,raw)=>{
    const time=String(Math.floor(now()/1000))
    return {'x-dt-time':time,'x-dt-signature':signature(key,method,time,raw)}
  }
  async function stub(url,{body,headers}){
    requests++
    assert.equal(url,'https://www.xiats.com/api/pay/deeptutor/create')
    verify(key,'create',Object.fromEntries(new Headers(headers)),body,now())
    const {trade,amount}=JSON.parse(body)
    const raw=JSON.stringify({trade,amount,qr:'https://api.xunhupay.com/mock.png'})
    return new Response(raw,{headers:sign('qr',raw)})
  }
  async function restart(){
    await app?.close()
    library=loadPilotCatalog(dir)
    app=await openPilot({dir:path,library,hooks:{online:true},now})
    await install(app.db,{},now())
    pay=payments(app.db,key,stub,now)
  }
  const who=()=>({login:'u'+id().slice(0,8),password:id(),consent:true})
  async function session(action,user){
    const {sid}=await app.call(action,{...user,kind:'family',label:'演练家庭'})
    const state=()=>app.call('state',{},sid)
    const {stamp,actor}=await state()
    return {actor,state,call:(a,b)=>app.call(a,b,sid,stamp),order:(action,order)=>pay.order(action,{order},sid,stamp)}
  }
  const stats=()=>app.db.tx(q=>q.one(`SELECT
    (SELECT count(*) FROM receipts)::int receipts,(SELECT count(*) FROM outbox)::int issued,
    (SELECT count(*) FROM outbox WHERE delivered IS NOT NULL)::int delivered,
    (SELECT count(*) FROM periods)::int periods,(SELECT count(*) FROM audit WHERE action='subscription.granted')::int grants`))
  const metrics=async pilotReports=>report(await materialize(app.db,{pilotReports},null,null,now(),library.reporting(now())),{},'overview')
  await publish(0);await restart()
  const user=who(),kid=who(),extra=who()
  let p=await session('register',user)
  const order=(await p.state()).orders[0].id
  assert.equal((await p.order('checkout',order)).amount,1990)
  const data={trade:reference(order),event:'mock-event',txn:'mock-txn',amount:1990,status:'OD',currency:'CNY'}
  const raw=JSON.stringify(data),expired=sign('paid',raw)
  // The first fresh notification arrives only after switching back with the catalog disabled.
  await publish(1)
  assert.equal(library.status().version,versions[1].version)
  await publish(0,'history',false)
  ts+=30*60*1000
  await restart()
  assert.equal(library.status().source,'disabled')
  assert.equal((await p.order('paymentStatus',order)).status,'pending')
  const headers=sign('paid',raw)
  const wrong=JSON.stringify({...data,amount:1000})
  await assert.rejects(pay.notify(raw,expired),{status:403})
  await assert.rejects(pay.notify(raw,sign('paid',wrong)),{status:403})
  await assert.rejects(pay.notify(wrong,sign('paid',wrong)),{status:409})
  // Synthetic disk only. Fail after receipt and outbox writes to check atomic rollback.
  await app.db.tx(q=>q.run('ALTER TABLE periods RENAME TO suspended_periods'))
  await assert.rejects(pay.notify(raw,headers),{code:'42P01'})
  await app.db.tx(q=>q.run('ALTER TABLE suspended_periods RENAME TO periods'))
  assert.deepEqual(await stats(),{receipts:0,issued:0,delivered:0,periods:0,grants:0})
  assert.equal((await p.order('paymentStatus',order)).status,'pending')
  async function paid(){
    const ack=await pay.notify(raw,headers)
    verify(key,'ack',ack.headers,ack.payload,now())
    assert.equal(JSON.parse(ack.payload).granted,true)
  }
  await paid()
  await Promise.all(Array.from({length:10},paid))
  assert.equal((await p.order('paymentStatus',order)).status,'granted')
  await publish(0)
  await p.call('createChild',{...kid,request:id(),name:'同学',grade:4})
  const child=await session('login',kid)
  const students=[child.actor]
  const assign=async index=>{
    const {revision,pack}=versions[index].grant
    return (await p.call('practiceAssign',{revision,pack,students,confirmed:true,request:id()})).results[0].id
  }
  const first=await assign(0)
  assert.equal((await metrics(true)).metricVersion,2)
  await publish(1)
  const second=await assign(1)
  await rename(policy,policy+'.off')
  assert.equal((await child.state()).unavailableTasks,2)
  assert.equal((await metrics(false)).metricVersion,1)
  await session('register',extra)
  const manual=(await p.call('assign',{students,title:'人工练习',subject:'数学',questions:[{kind:'number',skill:'加法',prompt:'3+1',answer:'4'}],request:id()})).results[0].id
  const submit=(task,answer)=>child.call('submit',{id:task,index:0,answer,request:id()})
  assert.equal((await submit(manual,'4')).result,'correct')
  await child.call('buy',{product:'meal',request:id()})
  assert.equal((await p.order('paymentStatus',order)).status,'granted')
  await rename(policy+'.off',policy)
  await publish(0,'revoked',false)
  assert.equal(library.status().source,'disabled')
  const begin=performance.now()
  await restart()
  p=await session('login',user)
  assert.equal((await p.state()).capacity.capacity,1)
  assert.equal((await p.order('paymentStatus',order)).status,'granted')
  t.diagnostic('restart, login and order read in '+Math.ceil(performance.now()-begin)+' ms')
  assert.equal((await session('login',extra)).actor.length,36)
  await Promise.all(Array.from({length:10},paid))
  await publish(0,'revoked')
  assert.equal(library.status().source,'verified-cache')
  assert.equal((await submit(first,'2')).result,'correct')
  await assert.rejects(submit(second,'3'))
  await restart()
  const final=await child.state(),parent=await p.state()
  assert.equal(final.unavailableTasks,1)
  assert.deepEqual(final.tasks.map(t=>t.id).sort(),[first,manual].sort())
  assert.ok(final.tasks.every(t=>t.completed))
  assert.equal(final.wallets.reduce((n,x)=>n+x.delta,0),30)
  assert.equal(parent.period.ends-parent.period.starts,30*day)
  assert.equal(parent.capacity.capacity,1)
  assert.equal(parent.orders.length,1)
  assert.equal((await metrics(true)).metricVersion,2)
  assert.deepEqual(await stats(),{receipts:1,issued:1,delivered:1,periods:1,grants:1})
  assert.equal(requests,1)
})
