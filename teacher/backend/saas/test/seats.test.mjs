import test from 'node:test'
import assert from 'node:assert/strict'
import {id,day} from '../db.mjs'
import {openPilot} from '../app.mjs'
import {price} from '../catalog.mjs'
import {acceptReceipt,simulate,deliver} from '../billing.mjs'

const creds=()=>({login:'s'+id().slice(0,10),password:id()})
const child=(name,grade=4)=>({...creds(),name,grade,consent:true,request:id()})
const reject=(promise,status)=>assert.rejects(promise,e=>e.status===status)
test('家庭套餐与账号管理',async t=>{
  let now=Date.now()
  const app=await openPilot({now:()=>now})
  t.after(app.close)
  const advance=async days=>{
    now+=days*day
    await app.db.tx(q=>q.run('UPDATE sessions SET expires=expires+$1',days*day))
  }
  async function session(action,body){
    const {sid}=await app.call(action,body)
    const state=()=>app.call('state',{},sid)
    const {stamp,actor}=await state()
    return {state,actor,send:(a,b)=>app.call(a,b,sid,stamp)}
  }
  const parent=creds(),register=(p,quantity)=>session('register',{...p,quantity,label:'测试家庭',kind:'family',consent:true})
  const open=async p=>p.send('simulate',{order:(await p.state()).orders[0].id})
  const p=await register(parent),other=await register(creds(),2)
  const a=child('小叶'),b=child('小舟',7),c=child('小湖')
  let first,kid,second,add,baseEnd
  await t.test('F14 基础一席、增购和合计都是整数分，机构不套用家庭价',async()=>{
    assert.deepEqual([1,2,3,4].map(n=>price('family',n)),[1990,2990,3990,4990])
    for(const n of [0,1.5,'2',-1,null,10000])assert.equal(price('extra',n),null)
    assert.equal((await p.state()).orders[0].amount,1990)
    assert.equal((await other.state()).orders[0].amount,2990)
    await reject(p.send('createChild',a),403)
    await open(p);await open(other)
    baseEnd=(await p.state()).period.ends
    assert.equal((await p.state()).capacity.capacity,1)
    await reject(p.send('order',{request:id(),sku:'extra',quantity:1,amount:1}),409)
    await reject(p.send('order',{request:id(),sku:'sample'}),422)
  })
  await t.test('F03 并发建号和邀请共用最后一席，过期释放，重发只作废旧码',async()=>{
    const result=await Promise.allSettled([p.send('createChild',a),p.send('invite',b)])
    assert.equal(result.filter(x=>x.status==='fulfilled').length,1)
    assert.equal(result.find(x=>x.status==='rejected').reason.status,409)
    const [left,right]=await Promise.all([other.send('invite',a),other.send('invite',b)])
    await app.call('preview',{ticket:left.ticket})
    const replacement=await other.send('resend',{id:left.id})
    await reject(session('join',{...creds(),ticket:left.ticket}),404)
    await reject(app.call('preview',{ticket:left.ticket}),404)
    await session('join',{...creds(),ticket:right.ticket})
    await reject(session('join',{...creds(),ticket:right.ticket}),404)
    await advance(1)
    await reject(session('join',{...creds(),ticket:replacement.ticket}),404)
    assert.equal((await other.state()).capacity.available,1)
    if(!(await p.state()).students.length)await p.send('createChild',a)
    first=(await p.state()).students[0].actor
    assert.equal((await p.send('createChild',a)).actor,first)
    await reject(p.send('createChild',{...a,login:'newname'}),409)
    await reject(p.send('createChild',b),409)
  })
  await t.test('F15 未付款、错金额、跨户都不增席，20 次重放及恢复仅加一席',async()=>{
    const body={request:id(),sku:'extra',quantity:1,amount:1000}
    add=await p.send('order',body)
    assert.equal(add.id,(await p.send('order',body)).id)
    await reject(p.send('simulate',{order:add.id,amount:1990}),409)
    await reject(other.send('simulate',{order:add.id}),404)
    const packet=simulate(add,now)
    assert.equal((await p.state()).capacity.available,0)
    await app.db.tx(async q=>{
      for(let i=0;i<20;i++)assert.equal(await acceptReceipt(q,packet,now),true)
    })
    assert.equal((await p.state()).capacity.capacity,1)
    await app.db.tx(async q=>{await deliver(q,now);await deliver(q,now)})
    const s=await p.state()
    assert.equal(s.capacity.available,1)
    assert.equal(s.period.ends,baseEnd)
    assert.equal(s.capacity.plus,1)
  })
  await t.test('F04 三名孩子独立接收作业，登录名冲突回滚占位，按发布年级归档',async()=>{
    await reject(p.send('createChild',{...b,login:a.login}),409)
    assert.equal((await p.state()).capacity.available,1)
    second=(await p.send('createChild',b)).actor
    const extra=await p.send('order',{request:id(),sku:'extra'})
    await p.send('simulate',{order:extra.id})
    const third=(await p.send('createChild',c)).actor
    const dist=await p.send('assign',{request:id(),students:[first,second,third,third,other.actor],subject:'数学',title:'练习',edition:'示例版',
      questions:[{kind:'integer',skill:'除法',prompt:'12÷3',answer:'4'}]})
    assert.equal(dist.results.filter(x=>x.id).length,3)
    assert.equal(dist.results.filter(x=>x.denied).length,1)
    kid=await session('login',a)
    const st=await kid.state()
    assert.equal(st.tasks.length,1)
    assert.equal(st.orders,undefined)
    await kid.send('submit',{id:st.tasks[0].id,request:id(),index:0,answer:'4'})
    await kid.send('buy',{request:id(),product:'meal'})
    await kid.send('setGrade',{previous:4,grade:8})
    const [task]=(await kid.state()).tasks
    assert.deepEqual([task.grade_snapshot,task.edition],[4,'示例版'])
    const report=await p.send('report',{student:first,grade:4,days:1})
    assert.deepEqual([report.published,report.right,report.balance,report.details.length],[1,1,10,1])
    assert.equal((await p.send('report',{student:first,grade:8})).published,0)
    await reject(kid.send('report',{student:second}),403)
    await reject(other.send('report',{student:first}),404)
    await reject(p.send('report',{student:first,days:0}),422)
    await reject(kid.send('device',{actor:second}),403)
    await reject(other.send('device',{actor:first}),404)
    await reject(other.send('logoutChild',{actor:first}),404)
  })
  await t.test('F05/F06 验证本人、设备码、会话撤销、重新登录保留作业与宠物',async()=>{
    const verify=async()=> (await p.send('device',{actor:first})).binding
    const expired=await verify()
    const before=now
    now+=600000
    await reject(session('login',{...a,binding:expired}),403)
    now=before
    const once=await verify()
    for(let i=0;i<2;i++)assert.equal((await app.call('preview',{ticket:once,device:true})).grade,8)
    await reject(session('login',{...b,binding:once}),403)
    const bound=await session('login',{...a,binding:once})
    await reject(session('login',{...a,binding:once}),403)
    const old=await verify(),latest=await verify()
    await reject(session('login',{...a,binding:old}),403)
    const sib=await session('login',b)
    const reset={actor:first,password:id(),parentPassword:parent.password}
    await reject(p.send('resetChild',{...reset,parentPassword:'wrong'}),403)
    await reject(other.send('resetChild',reset),404)
    await reject(p.send('resetChild',{...reset,password:'short'}),422)
    await p.send('resetChild',reset)
    await reject(kid.state(),401);await reject(bound.state(),401)
    await reject(session('login',a),401)
    a.password=reset.password
    await reject(session('login',{...a,binding:latest}),403)
    assert.equal((await sib.state()).actor,second)
    kid=await session('login',a)
    const st=await kid.state()
    assert.ok(st.tasks[0].completed)
    assert.equal(st.wallets.reduce((n,w)=>n+w.delta,0),10)
    assert.equal(st.wallets.find(x=>x.product==='meal').quantity,1)
    await p.send('logoutChild',{actor:first})
    await reject(kid.state(),401)
    kid=await session('login',a)
    assert.equal((await p.state()).capacity.used,3)
    assert.ok(!JSON.stringify(await p.state()).includes(latest))
  })
  await t.test('F16 退款只退对应增购、按优先级保留、到期暂停、续购恢复，不重复发豆',async()=>{
    const order=await p.send('order',{sku:'family',quantity:2,request:id()})
    await p.send('cancelOrder',{order:order.id})
    await reject(p.send('simulate',{order:order.id}),409)
    await p.send('retain',{actor:second})
    await p.send('refund',{order:add.id})
    await p.send('refund',{order:add.id})
    assert.equal((await p.state()).capacity.capacity,2)
    assert.equal((await p.state()).paused.length,1)
    await advance(30)
    const stopped=await p.state()
    assert.equal(stopped.period,null)
    const paused=stopped.orders.find(o=>o.sku==='extra'&&o.status==='granted')
    assert.equal(paused.remaining,day)
    assert.ok(paused.paused)
    await advance(1)
    const renewal=await p.send('order',{request:id()})
    await p.send('simulate',{order:renewal.id})
    assert.equal((await p.state()).capacity.capacity,2)
    await advance(1)
    const s=await p.state()
    assert.equal(s.capacity.capacity,1)
    assert.equal(s.students[0].actor,second)
    await reject(p.send('report',{student:first}),404)
    assert.ok((await kid.state()).grace)
    await reject(kid.send('buy',{request:id(),product:'meal'}),403)
    await advance(7)
    assert.equal((await kid.state()).tasks.length,0)
    await p.send('retain',{actor:first})
    assert.ok((await kid.state()).tasks[0].completed)
    assert.equal((await kid.state()).wallets.find(x=>x.product==='reward').quantity,1)
    const renewal2=await p.send('order',{request:id(),quantity:3})
    await p.send('simulate',{order:renewal2.id})
    await advance(22)
    assert.equal((await p.state()).students.length,3)
    assert.equal((await p.state()).tasks.length,3)
  })
})

import {trustedSite,shareLinks} from '../sharing.mjs'
test('F06/F08 专属链接仅对明确允许的 HTTPS 站点生成，凭证不进请求路径',()=>{
  const site='https://study.example.org'
  const code=id()
  assert.equal(trustedSite(site,''),null)
  for(const value of ['https://localhost','https://study.localhost','https://127.0.0.1','https://[::1]','http://study.example.org',site+'/login',site+'#x','https://user@study.example.org']){
    assert.equal(trustedSite(value,value),null)
  }
  assert.equal(shareLinks(null,{ticket:code}).link,undefined)
  const link=shareLinks(trustedSite(site,site),{ticket:code}).link
  const url=new URL(link)
  assert.equal(url.pathname+url.search,'/invite')
  assert.equal(url.hash,'#join='+code)
  assert.equal(shareLinks(site,{binding:code}).link,site+'/device#device='+code)
})
