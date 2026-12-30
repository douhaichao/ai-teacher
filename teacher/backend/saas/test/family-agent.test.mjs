import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './tutor-fixture.mjs'
import {agents} from '../agent/local.mjs'
import {hash,id,day} from '../db.mjs'

const browser=header=>({headers:{cookie:header.split(';')[0],'user-agent':'Android'}})
async function setup(t){
  const f=await fixture(t,{second:true,disk:true,grades:[7,4],study:{personalized:true,individual:true}})
  const child=f.kids[0],parent=f.parent
  const session=x=>({sid:x.sid,dt:x.actor,stamp:x.stamp})
  await f.app.db.tx(async q=>{
    for(const x of [child,parent,f.other.kids[0],f.kids[1]]){
      await q.run('UPDATE sessions SET native_digest=$1 WHERE actor=$2',hash(x.actor),x.actor)
      await q.run('UPDATE accounts SET native_id=$1,native_admin=$3 WHERE id=$2','native-'+x.actor,x.actor,x===parent)
    }
  })
  let renews=0,wrong=false
  const remote=async b=>{
    if(b.action==='bind')return {proof:'mock'}
    if(b.action==='renew'){renews++;return {uid:wrong?'other':b.uid,login:b.login,token:id()}}
    if(b.action==='list')return {history:[]}
    if(b.action==='check')return {uid:b.uid}
    throw Error('unexpected operation')
  }
  const service=await agents(f.app,remote,f.now)
  const grant=(student=child.actor,trust=true)=>service.run('agentSettings',{student,enabled:true,trust},session(parent))
  const issue=(kid=child,want=true)=>service.issued(browser(''),kid.sid,kid.actor,want)
  return {f,service,child,parent,session,remote,grant,issue,wrong:()=>wrong=true,renews:()=>renews}
}
test('S17 · 家长授权和学生勾选缺一不可，设备凭证不明文入库，进入下一短会话只接受一次',async t=>{
  const {f,service,child,session,grant,issue,renews}=await setup(t)
  assert.equal((await issue()).skipped,true)
  await assert.rejects(grant(f.other.kids[0].actor),{status:403})
  await assert.rejects(service.run('agentSettings',{student:child.actor,enabled:true,trust:true},session(child)),{status:403})
  await grant()
  assert.match((await issue(child,false)).header,/Max-Age=0/)
  const data=await issue()
  assert.ok(data.header.includes('; HttpOnly')&&data.header.includes('; SameSite=Strict'))
  const grantRow=await f.app.db.tx(q=>q.one('SELECT * FROM family_devices'))
  assert.ok(!data.header.includes(grantRow.digest))
  assert.equal(grantRow.digest,hash(browser(data.header).headers.cookie.split('=')[1]))
  await f.app.db.tx(q=>q.run('UPDATE sessions SET expires=$1 WHERE actor=$2',f.now(),child.actor))
  await assert.rejects(child.state(),{status:401})
  const fresh=await service.resume(browser(data.header),'')
  assert.notEqual(fresh.header,data.header)
  assert.equal((await f.app.call('state',{},fresh.sid)).actor,child.actor)
  await assert.rejects(service.resume(browser(data.header),''),{status:401})
  await assert.rejects(f.app.call('state',{},fresh.sid),{status:401})
  assert.equal(renews(),1)
})
test('S17 · 重启后仍能找回自己的设备，闲置七天和满三十天均失效',async t=>{
  const {f,grant,issue,remote}=await setup(t)
  await grant()
  await grant(f.kids[1].actor)
  let first=await issue()
  const idle=await issue(f.kids[1])
  await f.restart()
  const svc=await agents(f.app,remote,f.now)
  await f.advance(6*day)
  first=await svc.resume(browser(first.header),'')
  await f.advance(day)
  await assert.rejects(svc.resume(browser(idle.header),''),{status:401})
  for(const d of [4,6,6,6]){
    await f.advance(d*day)
    first=await svc.resume(browser(first.header),'')
  }
  await f.advance(day)
  await assert.rejects(svc.resume(browser(first.header),''),{status:401})
})
test('S17 · 角色错配、家长关闭授权和测评锁均不能从家教旁路进入',async t=>{
  const {f,service,session,child,wrong,grant,issue}=await setup(t)
  await grant()
  const a=await issue()
  wrong()
  await assert.rejects(service.resume(browser(a.header),''),{status:401})
  await assert.rejects(service.run('agentHome',{},{...session(child),dt:'wrong'}),{status:403})
  const book=(await import('../study/reading.mjs')).gradeShelf(7).get('en-quietbus')
  await f.parent.send('readingAssign',{id:book.id,version:book.version,student:child.actor,grade:7,request:id(),date:(await f.parent.state()).readWork.today,start:1,daily:2,through:false})
  await f.app.db.tx(q=>q.run('UPDATE reader_jobs SET lesson_lock=true WHERE student=$1',child.actor))
  await assert.rejects(service.run('agentHome',{},session(child)),{status:403})
  await grant(child.actor,false)
  await assert.rejects(child.state(),{status:401})
  await assert.rejects(service.resume(browser(a.header),''),{status:401})
})
test('S17 · 同年级未订正学情按人读取，偏好清除后不再重建早期错题',async t=>{
  const {f,service,session,child,grant}=await setup(t)
  await grant()
  await grant(f.kids[1].actor)
  const task=await f.assign(child)
  await f.act(child,task,'submit','99')
  const home=kid=>service.run('agentHome',{},session(kid))
  const mine=await home(child)
  assert.equal(mine.skills[0].count,1)
  assert.deepEqual((await home(f.kids[1])).skills,[])
  await service.run('agentMemory',{revision:0,clear:true},session(child))
  assert.deepEqual((await home(child)).skills,[])
  await assert.rejects(service.run('agentMemory',{revision:0,focus:'old',style:'guide'},session(child)),{status:409})
  assert.equal((await f.task(child,task)).progress[0].result,'incorrect')
})
