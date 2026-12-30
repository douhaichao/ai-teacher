import test from 'node:test'
import assert from 'node:assert/strict'
import {id,day,scoped} from '../db.mjs'
import {openPilot} from '../app.mjs'
import {acceptReceipt,simulate,deliver} from '../billing.mjs'
import {context} from '../access.mjs'
import {budget,reserve,settle,rate} from '../advisor.mjs'

test('星芽岛合成数据验收',async t=>{
  let now=Date.now(),ai=0
  let pause=()=>Promise.resolve()
  const app=await openPilot({now:()=>now,send:async payload=>{
    ai++;assert.equal(payload.model,rate.model)
    await pause()
    return {usage:{prompt_tokens:100,completion_tokens:30},choices:[{message:{content:'请核对意象。'}}]}
  }})
  t.after(app.close)
  const qtx=app.db.tx,request=app.call
  // Jump only the teaching clock. Session expiry is checked independently below.
  async function advance(delta){
    now+=delta
    await qtx(q=>q.run('UPDATE sessions SET expires=expires+$1',delta))
  }
  const login=()=>({login:'x'+id().slice(0,14),password:id()})
  async function user({sid}){
    const state=()=>request('state',{},sid)
    const s=await state()
    return {sid,s,state,send:(key,b={})=>request(key,b,sid,s.stamp)}
  }
  const register=async (kind,quantity=1)=>user(await request('register',{...login(),label:'同名空间',kind,quantity,consent:true}))
  const invite=(p,n='学生甲')=>p.send('invite',{name:n,grade:4,consent:true})
  const join=async ticket=>user(await request('join',{ticket,...login()}))
  const okcount=items=>items.filter(x=>x.status==='fulfilled').length
  const refused=async (promise,status=403)=>assert.rejects(promise,e=>e.status===status)
  const a=await register('family',2),b=await register('family'),s=await register('school'),z=await register('school')
  const o=await qtx(q=>q.one('SELECT * FROM orders WHERE id=$1',a.s.orders[0].id))
  await t.test('SA-04 付款前拒绝开通，验签与金额错误均不发权益，回调重放和发件箱恢复',async()=>{
    await refused(invite(a))
    const packet=simulate(o,now)
    await qtx(async q=>{
      assert.equal(await acceptReceipt(q,{...packet,body:packet.body+' '},now),false)
      assert.equal(await acceptReceipt(q,simulate({...o,amount:1},now),now),false)
    })
    assert.equal((await a.state()).period,null)
    for(let i=0;i<20;i++)await qtx(q=>acceptReceipt(q,packet,now))
    assert.equal((await a.state()).orders[0].status,'paid')
    await qtx(q=>deliver(q,now))
    await qtx(q=>deliver(q,now))
    assert.equal((await a.state()).period.ends,now+30*day)
    await refused(b.send('simulate',{order:o.id}),404)
    await b.send('simulate',{order:b.s.orders[0].id})
  })
  await t.test('SA-05 续购接续权益，退回第二段且旧通知无法恢复',async()=>{
    const next=await a.send('order',{request:id()})
    await qtx(q=>acceptReceipt(q,simulate(next,now),now))
    await qtx(q=>deliver(q,now))
    let st=await a.state()
    assert.equal(st.orders.find(x=>x.id===next.id).starts,st.period.ends)
    await a.send('refund',{order:next.id})
    await qtx(q=>acceptReceipt(q,simulate(next,now),now))
    await qtx(q=>deliver(q,now))
    st=await a.state()
    assert.equal(st.orders.filter(x=>x.status==='granted').length,1)
    assert.equal(st.period.ordered,o.id)
  })
  let first,second,other,child,withdrawal
  await t.test('SA-01 两个名额三个并发邀请，重复领取、过期码和旧页面失效',async()=>{
    const all=await Promise.allSettled(['同名学生','学生乙','学生丙'].map(label=>invite(a,label)))
    assert.equal(okcount(all),2)
    const [i,j]=all.filter(x=>x.status==='fulfilled').map(x=>x.value)
    first=await join(i.ticket)
    await refused(join(i.ticket),404)
    second=await join(j.ticket)
    assert.equal((await a.state()).students.length,2)
    await refused(request('buy',{product:'meal',request:id()},second.sid,first.s.stamp),409)
    const expired=await invite(b)
    await advance(day)
    await refused(join(expired.ticket),404)
    other=await join((await invite(b,'同名学生')).ticket)
  })
  await t.test('SA-03 机构监护授权不占席，未授权无法加入，两机构互斥',async()=>{
    for(const p of [s,z])assert.equal(p.s.orders[0].amount,0)
    const inv=await invite(s)
    await refused(join(inv.ticket))
    await refused(z.send('revoke',{id:inv.id}),404)
    withdrawal=(await request('approve',{ticket:inv.guardian,consent:true})).withdrawal
    await refused(request('approve',{ticket:inv.guardian,consent:true}),404)
    child=await join(inv.ticket)
    assert.equal((await s.state()).students.length,1)
    assert.equal((await z.state()).students.length,0)
  })
  const course={request:id(),title:'同一课题',subject:'数学',questions:[
    {prompt:'写成两位小数',skill:'位值',answer:'0.50',kind:'decimal',places:2},
    {prompt:'1+2',skill:'加法',answer:'3',kind:'integer',repeat:{prompt:'2+2',answer:'4'}},
    {prompt:'5+5',skill:'加法',answer:'10',kind:'integer'}]}
  let task
  const answer=(i,value,extra={})=>({id:task,index:i,answer:value,request:id(),...extra})
  const find=async(p,i)=>(await p.state()).tasks.find(x=>x.id===task).progress[i]
  await t.test('SA-02/06 同名学生跨空间拦截，部分派发后补发，行策略隔离',async()=>{
    const missing=await a.send('assign',{...course,students:[first.s.actor,other.s.actor]})
    assert.equal(missing.results[1].denied,true)
    task=missing.results[0].id
    await a.send('assign',{...course,students:[first.s.actor,second.s.actor]})
    assert.equal((await a.state()).tasks.length,2)
    assert.equal((await first.state()).tasks.length,1)
    assert.equal((await other.state()).tasks.length,0)
    assert(!JSON.stringify((await first.state()).tasks).includes('0.50'))
    for(const p of [other,second])await refused(p.send('submit',answer(0,'0.50')),404)
    await refused(first.send('assign',{...course,students:[first.s.actor]}))
    await refused(first.send('order',{request:id()}))
    await qtx(async q=>{
      const c=await context(q,b.sid,now,b.s.stamp)
      await scoped(q,c,async()=>{
        assert.equal((await q.all('SELECT * FROM assignments')).length,0)
        assert.equal((await q.one('SELECT assigned_content($1) AS item',task)).item,null)
        assert.equal((await q.one('SELECT current_user AS name')).name,'pilot_work')
      })
    })
  })
  await t.test('SA-07 约分答案不满足格式时须复核，成人给提示，学生重答',async()=>{
    assert.equal((await first.send('submit',answer(0,'1/2'))).result,'needs_review')
    const previous=(await find(first,0)).event
    await a.send('decide',{...answer(0,'',{previous}),result:'incorrect',feedback:'请写小数'})
    await first.send('submit',answer(0,'0.50',{previous:(await find(first,0)).event}))
    const hit=await first.send('submit',answer(1,'4'));assert.equal(hit.result,'incorrect')
    await first.send('submit',answer(2,'10'))
    assert.equal((await first.state()).wallets.length,0)
  })
  await t.test('SA-06/09 断网重试 20 次，争议重判和并发喂养',async()=>{
    const submission=answer(1,'3',{previous:(await find(first,1)).event})
    await Promise.all(Array.from({length:20},()=>first.send('submit',submission)))
    await refused(first.send('submit',{...submission,answer:'8'}),409)
    assert.equal((await first.send('export')).history.length,6)
    await first.send('appeal',answer(2,'',{previous:(await find(first,2)).event,feedback:'再看一次'}))
    await a.send('decide',answer(2,'',{previous:(await find(first,2)).event,result:'correct',feedback:'确认无误'}))
    assert.equal((await first.state()).wallets[0].delta,20)
    const one={product:'meal',request:id()}
    await first.send('buy',one);await first.send('buy',one)
    assert.equal(okcount(await Promise.allSettled([1,2].map(()=>first.send('buy',{product:'meal',request:id()})))),1)
    assert.equal((await first.state()).wallets.reduce((v,x)=>v+x.delta,0),0)
    assert.equal((await second.state()).wallets.length,0)
    assert.equal(ai,0)
  })
  await t.test('SA-08 仅为错题学生补充一次复测，不影响同批同学',async()=>{
    const patch={id:task,index:0,repeat:{prompt:'把五分之一改成两位小数',answer:'0.20'}}
    await refused(first.send('variant',patch))
    await a.send('variant',patch)
    await refused(a.send('variant',patch),409)
    assert.equal((await first.state()).tasks[0].questions[0].hasRepeat,true)
    assert.equal((await second.state()).tasks[0].questions[0].hasRepeat,false)
    assert(!JSON.stringify((await first.state()).tasks).includes('五分之一'))
  })
  await t.test('SA-08 第七天换题复测，缺席不计错，复测不再发豆',async()=>{
    const re=answer(1,'4',{repeat:true})
    await refused(first.send('submit',re),409)
    await advance(8*day)
    assert.equal((await find(first,1)).result,'correct')
    await first.send('submit',re)
    assert.equal((await find(first,1)).verified,true)
    assert.match((await first.state()).tasks[0].questions[0].repeat,/五分之一/)
    assert(!JSON.stringify((await first.state()).tasks).includes('0.20'))
    assert.equal((await first.state()).wallets.find(w=>w.product==='reward').quantity,1)
  })
  await t.test('SA-10 预算并发预留、80% 提醒和重复迟到用量',async()=>{
    const item={student:first.s.actor,evidence:id()}
    const call=async key=>qtx(async q=>reserve(q,await context(q,a.sid,now,a.s.stamp),key,item,rate.limit*.8))
    const ids=[id(),id()]
    const outcomes=await Promise.allSettled(ids.map(call))
    assert.equal(okcount(outcomes),1)
    assert.equal(outcomes.find(o=>o.status==='rejected').reason.status,429)
    const key=ids[outcomes.findIndex(v=>v.status==='fulfilled')]
    const st=await a.state()
    assert.equal(st.budget.warn,true)
    for(const expected of [true,false])assert.equal(await qtx(q=>settle(q,a.s.space,item.student,key,100,30)),expected)
    assert.equal((await a.state()).budget.used,800)
  })
  await t.test('SA-07 诗词多解转人工，未作答不能领奖，模型只能给建议',async()=>{
    const pack=await b.send('assign',{subject:'语文',title:'送别',students:[other.s.actor],request:id(),
      questions:[{kind:'manual',skill:'诗歌',prompt:'请写出表达送别的诗句。',answer:'核对离别意象与语境。'}]})
    const ref={id:pack.results[0].id,index:0}
    await other.send('help',{...ref,request:id()})
    const latest=async()=> (await other.state()).tasks[0].progress[0].event
    await refused(b.send('decide',{...ref,request:id(),feedback:'通过',result:'correct',previous:await latest()}),409)
    await b.send('decide',{...ref,request:id(),feedback:'想想朋友分别的场景',result:'incorrect',previous:await latest()})
    const response=await other.send('submit',{...ref,request:id(),answer:'海内存知己，天涯若比邻。',previous:await latest()})
    assert.equal(response.result,'needs_review')
    const advice=await b.send('advice',{...ref,request:id(),confirm:true})
    assert.match(advice.suggestion,/意象/)
    assert.equal((await other.state()).wallets.length,0)
    assert.equal((await other.state()).tasks[0].progress[0].result,'needs_review')
    await b.send('decide',{...ref,request:id(),feedback:'符合语境',result:'correct',previous:await latest()})
    assert.equal((await other.state()).wallets[0].delta,20)
    assert.equal(ai,1)
  })
  await t.test('SA-03/14 撤回监护，阻止正在生成的建议返回，禁用高价模型',async()=>{
    const pack=await s.send('assign',{...course,students:[child.s.actor]})
    task=pack.results[0].id
    await child.send('submit',answer(0,'1/2'))
    const data={id:task,index:0,confirm:true,request:id()}
    await refused(s.send('advice',{...data,model:'lite'}),422)
    await refused(child.send('advice',data))
    assert.equal(ai,1)
    pause=async()=>{await request('withdraw',{ticket:withdrawal,consent:true})}
    await refused(s.send('advice',data),404)
    await refused(child.state(),401)
    assert.equal((await s.state()).tasks.length,0)
    assert.equal((await s.state()).budget.used,800)
  })
  await t.test('SA-13 到期只读七天，允许导出和续购',async()=>{
    await advance((await a.state()).period.ends-now)
    assert.equal((await first.state()).grace,true)
    await refused(first.send('buy',{request:id(),product:'meal'}))
    assert((await first.send('export')).history.length)
    await advance(7*day)
    await refused(first.send('export'))
    assert.equal((await first.state()).tasks.length,0)
    const newOrder=await a.send('order',{request:id()})
    await a.send('simulate',{order:newOrder.id})
    assert.equal((await first.state()).tasks.length,1)
    now+=day
    await refused(first.state(),401)
  })
})
