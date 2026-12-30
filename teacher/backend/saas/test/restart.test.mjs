import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,realpath} from 'node:fs/promises'
import {basename,dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {openPilot} from '../app.mjs'
import {id} from '../db.mjs'
import {acceptReceipt,simulate} from '../billing.mjs'

test('SA-04/09 磁盘数据库关闭重开，首次收款自动补开通，学生余额保持一致',async t=>{
  const root=await realpath(tmpdir())
  const dir=await mkdtemp(join(root,'star-pilot-verify-'))
  let app
  t.after(async()=>{
    await app?.close()
    const here=await realpath(dir)
    if(here===dir&&dirname(here)===root&&/^star-pilot-verify-\w{6}$/.test(basename(here)))
      await rm(here,{recursive:true})
  })
  app=await openPilot({dir})
  const {sid}=await app.call('register',{login:'test-'+id().slice(0,8),password:id(),consent:true,label:'合成空间',kind:'family'})
  const {space}=await app.call('state',{},sid)
  const order=await app.db.tx(q=>q.one('SELECT * FROM orders WHERE space=$1',space))
  const packet=simulate(order,Date.now())
  await app.db.tx(q=>acceptReceipt(q,packet,Date.now()))
  const demo=await app.call('demo')
  const family=await app.call('state',{},demo.sid)
  const student=family.students.find(s=>s.grade===7)
  const who=await app.call('persona',{actor:student.actor},demo.sid,family.stamp)
  const child=await app.call('state',{},who.sid)
  const task=child.tasks.find(x=>x.subject==='英语')
  const body={id:task.id,index:0,request:id(),answer:'library'}
  await app.call('submit',body,who.sid,child.stamp)
  await app.call('buy',{product:'meal',request:id()},who.sid,child.stamp)
  await app.close()
  app=await openPilot({dir})
  const restored=await app.call('state',{},sid)
  assert.equal(restored.period.ordered,order.id)
  assert.equal(restored.orders[0].status,'granted')
  assert.equal((await app.call('submit',body,who.sid,child.stamp)).replayed,true)
  const studentResult=await app.call('state',{},who.sid)
  assert.equal(studentResult.wallets.reduce((n,v)=>n+v.delta,0),10)
  assert.equal(studentResult.tasks.find(x=>x.id===task.id).questions[0].history.length,1)
})
