import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,example} from './tutor-fixture.mjs'
import {id} from '../db.mjs'

test('V01/V02 · 关闭辅导时两个家庭、同名学生、重复提交、七天复测与改判保留原口径',async t=>{
  const f=await fixture(t,{enabled:false,second:true})
  const [a,b]=f.kids
  const key=await f.assign(a)
  const req={id:key,index:0,answer:'9',request:id()}
  await a.send('submit',req)
  assert.equal((await a.send('submit',req)).replayed,true)
  await assert.rejects(b.send('submit',{...req,request:id()}),{status:404})
  await assert.rejects(f.other.parent.send('report',{student:a.actor}),{status:404})
  await f.act(a,key,'submit','1')
  const r=await f.report(a)
  assert.deepEqual([r.wrong,r.corrected,r.due,r.balance],[1,1,0,20])
  assert.equal(r.plan.schedule[0].due,Date.parse(example('F13').expected.dueAt))
  await f.advance(7*f.day-1000)
  await assert.rejects(f.act(a,key,'submit','0.6',true),{status:409})
  await f.advance(1000)
  await f.act(a,key,'submit','0.6',true)
  const end=await f.report(a)
  assert.deepEqual([end.due,end.independent,end.verified,end.balance],[1,1,1,20])
  const other=await f.assign(b)
  await f.act(b,other,'submit','8')
  await f.act(b,other,'appeal')
  await f.act(b,other,'decide','correct')
  assert.equal((await f.report(b)).wrong,0)
  assert.deepEqual(await f.ledger(),{tasks:2,events:6,rewards:2,balance:40,charges:0,orders:2})
})
