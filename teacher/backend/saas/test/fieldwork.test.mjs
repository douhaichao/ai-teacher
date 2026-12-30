import test from 'node:test'
import assert from 'node:assert/strict'
import {releaseControl} from '../study/rollout.mjs'
import {fixture} from './tutor-fixture.mjs'
import {id} from '../db.mjs'

const study={personalized:true,individual:true}
test('M5 三类任务只走证据与过程反馈，阻断跨孩子、伪造评分和重复提交',async t=>{
  const f=await fixture(t,{enabled:false,second:true,study})
  const before=await f.ledger()
  const [a,b]=f.kids
  for(const [k,code,first,second] of [[a,'shadow1','不同意','十二厘米变成二十六厘米'],[b,'slope1','甲','同样高度，水平距离只有一半'],[a,'pencils1','按使用顺序排','把铅笔放在靠近拉链处']]){
    const student=k.actor
    const {version,fieldwork}=await f.parent.send('lessonOverview',{student})
    assert.ok(fieldwork.find(x=>x.code===code).guide)
    const assign={version,student,code,confirmed:true}
    await assert.rejects(k.send('lessonFieldAssign',assign))
    await assert.rejects(f.parent.send('lessonFieldAssign',{...assign,code:k===a?'slope1':'shadow1'}))
    const {field}=await f.parent.send('lessonFieldAssign',assign)
    assert.equal((await f.parent.send('lessonFieldAssign',assign)).field,field)
    const work={student,version,id:field,first,second}
    await assert.rejects(f.parent.send('lessonFieldReview',work))
    await assert.rejects(k.send('lessonFieldSubmit',{...work,score:100}))
    await assert.rejects(k.send('lessonFieldSubmit',{...work,recording:'bytes'}))
    await assert.rejects(k.send('lessonFieldSubmit',{...work,second:' '}))
    for(const s of [f.other.kids[0],k===a?b:a]){
      await assert.rejects(s.send('lessonFieldSubmit',work))
      await assert.rejects(s.send('lessonFieldSubmit',{...work,student:s.actor,version:(await s.send('lessonOverview')).version}))
    }
    const view=async()=>(await k.send('lessonOverview')).fieldwork.find(x=>x.id===field)
    assert.equal((await view()).guide,undefined)
    for(let i=0;i<2;i++)await k.send('lessonFieldSubmit',work)
    await assert.rejects(k.send('lessonFieldSubmit',{...work,first:'覆盖'}))
    await assert.rejects(f.parent.send('lessonFieldWithdraw',{student,id:field,version}))
    await assert.rejects(k.send('lessonFieldReview',work))
    const note={...work,first:'具体的观察',second:'换种方法再说一次'}
    for(let i=0;i<2;i++)await f.parent.send('lessonFieldReview',note)
    assert.deepEqual((await view()).feedback,[note.first,note.second])
    assert.deepEqual((await view()).work,[first,second])
    assert.ok(!JSON.stringify(await f.report(k)).includes(second))
  }
  assert.deepEqual(await f.ledger(),before)
  const task=await f.assign(a)
  const input={id:task,index:0,previous:null,repeat:false,request:id(),answer:'1'}
  await a.send('submit',input)
  await a.send('submit',input).catch(e=>assert.equal(e.status,409))
  await a.state()
  const order={product:'meal',request:id()}
  await a.send('buy',order);await a.send('buy',order)
  const after=await f.ledger()
  assert.equal(after.balance-before.balance,10)
  assert.equal(after.rewards-before.rewards,2)
  const pending=await f.assign(b,2)
  const student=b.actor
  const {version}=await f.parent.send('lessonOverview',{student})
  await f.app.db.tx(async q=>{
    const actor=id(),{revision}=await releaseControl(q,actor,f.now(),{action:'status'})
    await releaseControl(q,actor,f.now(),{action:'update',confirmed:true,revision,stage:'off',scope:'keep',cloud:false})
  })
  assert.equal((await b.send('lessonOverview')).fieldwork,undefined)
  await assert.rejects(f.parent.send('lessonFieldAssign',{student,version,code:'pencils1',confirmed:true}))
  assert.equal((await f.report(b)).follow.brief.observation.allowed,false)
  await f.act(b,pending,'submit','7')
  assert.equal((await f.ledger()).balance,after.balance+20)
})
