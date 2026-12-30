import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registration} from '../registration.mjs'
import {openPilot} from '../app.mjs'
import {id} from '../db.mjs'

test('家长验证码 · 错码限制、限流、重发、到期及发信失败',async()=>{
  let now=Date.now(),code
  const mail={enabled:()=>true,send:async(_,value)=>{code=value}}
  const signup=registration(mail,()=>now)
  const email='test+mail@example.org'
  await assert.rejects(signup.send({email:'mail@example.org\r\nBCC: another@example.org'}),{status:422})
  const old=await signup.send({email})
  const first=code
  assert.match(code,/^\d{6}$/)
  await assert.rejects(signup.send({email}),{status:429})
  now+=60000
  const {challenge}=await signup.send({email})
  assert.throws(()=>signup.verify({email,challenge:old.challenge,code:first}),{status:422})
  for(let i=0;i<5;i++)assert.throws(()=>signup.verify({email,challenge,code:'invalid'}),{status:422})
  assert.throws(()=>signup.verify({email,challenge,code}),{status:422})
  now+=60000
  const retry=await signup.send({email})
  now+=600000
  assert.throws(()=>signup.verify({email,challenge:retry.challenge,code}),{status:422})
  mail.send=async()=>{throw Error('provider private text')}
  await assert.rejects(signup.send({email}),e=>e.status===503&&!e.message.includes('private'))
  assert.equal(signup.enabled(),true)
})
test('家长验证码 · 重放只建立一个家庭，重复邮箱事务回滚，已有账号登录不受影响',async t=>{
  let now=Date.now(),code,enabled=false
  const mail={enabled:()=>enabled,send:async(_,value)=>{code=value}}
  const app=await openPilot({mail,now:()=>now})
  t.after(app.close)
  const form=()=>({kind:'family',label:'家长',consent:true,password:id(),login:'t'+id().slice(0,10)})
  const existing=form()
  await app.call('register',existing)
  enabled=true
  await app.call('login',existing)
  const email='parent@example.org',email2=email.toUpperCase()
  const ticket=await app.call('signupCode',{email})
  const auth={email,code,challenge:ticket.challenge}
  const results=await Promise.allSettled([app.call('register',{...form(),...auth}),app.call('register',{...form(),...auth})])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  now+=61000
  const next=await app.call('signupCode',{email:email2})
  await assert.rejects(app.call('register',{...form(),email:email2,code,challenge:next.challenge}),{status:409})
  const counts=await app.db.tx(q=>q.one('SELECT (SELECT count(*)::int FROM accounts) AS users,(SELECT count(*)::int FROM spaces) AS families,(SELECT count(*)::int FROM parent_emails) AS emails'))
  assert.deepEqual(counts,{users:2,families:2,emails:1})
})
