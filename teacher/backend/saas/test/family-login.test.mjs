import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomInt,scryptSync} from 'node:crypto'
import {openPilot} from '../app.mjs'
import {id} from '../db.mjs'

test('家庭试点 · 既有短口令仅限登录，年级严格按当前学生修改', async t=>{
  const app=await openPilot()
  t.after(app.close)
  const short=String(randomInt(100000,1000000))
  const login='lab-'+id().slice(0,10)
  const form={label:'合成家庭',kind:'family',consent:true,login,password:short}
  for(const action of ['register','join'])await assert.rejects(app.call(action,form),{status:422})
  const {sid}=await app.call('register',{...form,password:id()})
  const owner=await app.call('state',{},sid)
  const salt=randomBytes(16).toString('hex')
  const verifier=salt+'.'+scryptSync(short,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024}).toString('hex')
  await app.db.tx(q=>q.run('UPDATE accounts SET verifier=$2 WHERE id=$1',owner.actor,verifier))
  await assert.rejects(app.call('login',{login,password:'different'}),{status:401})
  const signed=await app.call('login',{login,password:short})
  const s=await app.call('state',{},signed.sid)
  assert.equal(s.actor,owner.actor)
  await assert.rejects(app.call('setGrade',{grade:6,previous:null},signed.sid,s.stamp),{status:403})
  const demo=await app.call('demo')
  const p=await app.call('state',{},demo.sid)
  const one=p.students.find(x=>x.grade===4),two=p.students.find(x=>x.grade===7)
  const a=await app.call('persona',{actor:one.actor},demo.sid,p.stamp)
  const before=await app.call('state',{},a.sid)
  for(const grade of [0,10,4.5,'1'])await assert.rejects(app.call('setGrade',{grade,previous:4},a.sid,before.stamp),{status:422})
  await app.call('setGrade',{grade:6,previous:4,actor:two.actor},a.sid,before.stamp)
  await assert.rejects(app.call('setGrade',{grade:3,previous:4},a.sid,before.stamp),{status:409})
  const after=await app.call('state',{},a.sid)
  assert.equal(after.grade,6)
  assert.deepEqual(after.tasks,before.tasks)
  assert.deepEqual(after.wallets,before.wallets)
  const switcher=await app.call('persona',{actor:two.actor},a.sid,after.stamp)
  assert.equal((await app.call('state',{},switcher.sid)).grade,7)
})
