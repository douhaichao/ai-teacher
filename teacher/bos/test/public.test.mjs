import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {id} from '../../backend/saas/db.mjs'
import {createPortal} from '../../backend/saas/portal.mjs'
import {makeOperator} from '../server/auth.mjs'
import {site,reference,signature} from '../../backend/saas/live/payments.mjs'

test('公网运营 · 同站 HTTPS、角色边界、防冒领、登录限频、快照导出及退出',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'public-ops-')),operatorFile=join(dir,'ops.json')
  const admin={login:'admin',password:id()}
  const config={enabled:true,legacy:false,island:false,practice:false,operators:[await makeOperator(admin.login,admin.password,true)]}
  await writeFile(operatorFile,JSON.stringify(config))
  const secret=randomBytes(32).toString('hex')
  function signed(action,raw){
    const ts=String(Math.floor(Date.now()/1000))
    return {'x-dt-time':ts,'x-dt-signature':signature(secret,action,ts,raw)}
  }
  const send=async(_,options)=>{
    const {trade,amount}=JSON.parse(options.body)
    const body=JSON.stringify({trade,amount,qr:'https://api.xunhupay.com/mock.png'})
    return new Response(body,{headers:signed('qr',body)})
  }
  let generation=1
  const library={packs:new Map(),reporting:()=>({tag:generation,canLabel:()=>false})}
  const portal=await createPortal({library,publicSite:{origin:site,operatorFile,secret,send}})
  t.after(async()=>{await portal.close();await unlink(operatorFile);await rmdir(dir)})
  let cookie='',stamp='',ip='192.0.2.1'
  const call=async(p,input={},status=200,origin=site,headers={})=>{
    const req=Readable.from([Buffer.from(JSON.stringify(input))])
    req.method=input===null?'GET':'POST'
    req.headers={host:'study.invalid',cookie,origin,'x-real-ip':ip,'x-session-stamp':stamp,'content-type':'application/json',...headers}
    const res={setHeader(k,v){
      if(k==='Set-Cookie'){
        assert.match(v[0],/^__Host-dt=.*Path=\/; HttpOnly; SameSite=Strict;.*; Secure$/)
        cookie=v[0].split(';')[0]
      }
    },writeHead(code,h){this.code=code;this.h=h},end(body){this.data=body?.toString()}}
    await portal.handle(req,res,p)
    assert.equal(res.code,status,p)
    if(res.h?.['Content-Type']?.includes('application/json')){
      const out=JSON.parse(res.data)
      if(out.stamp)stamp=out.stamp
      return out
    }
    return res
  }
  assert.equal((await call('/bos/reviews',null,302)).h.Location,'/?next=%2Fbos%2Freviews')
  await call('/bos/api/overview',{},401)
  await call('/bos/server/auth.mjs',null,404)
  await call('/v1/register',{...admin,login:'ＡＤＭＩＮ',consent:true},409)
  const parent={login:'test-home',password:id(),consent:true}
  await call('/v1/register',parent)
  const parentCookie=cookie
  for(const section of ['overview','users','learning','reviews','access','export']){
    await call('/bos/api/'+section,{},403)
  }
  await call('/bos',null,403)
  await call('/v1/simulate',{},403)
  for(let i=0;i<5;i++)await call('/v1/login',{login:'admin',password:id()},401)
  await call('/v1/login',admin,429)
  ip='192.0.2.2'
  assert.equal((await call('/v1/login',admin)).operations,true)
  assert.notEqual(cookie,parentCookie)
  assert.equal((await call('/',null,302)).h.Location,'/bos')
  await call('/v1/state',{},401)
  for(const p of ['/bos','/bos/','/bos/users','/bos/learning','/bos/reviews','/bos/app.css','/bos/app.mjs'])await call(p,null)
  for(const origin of ['http://study.invalid','https://pay.invalid','https://other.invalid','null'])await call('/bos/api/access',{},403,origin)
  await call('/bos/api/access')
  const before=await call('/bos/api/overview',{})
  assert.equal(before.users.total,1)
  assert.equal(before.users.parent,1)
  assert.equal(before.growth.today,1)
  assert.equal(before.coverage.legacy,'off')
  assert.equal(before.coverage.island,'off')
  const file=await call('/bos/api/export',{section:'overview',filters:before.filters,snapshotId:before.snapshotId})
  assert.match(file.data,/累计账号/)
  assert.doesNotMatch(file.data,/test-home|password|@/)
  generation++
  await call('/bos/api/export',{section:'overview',filters:before.filters,snapshotId:before.snapshotId},409)
  const adminCookie=cookie
  await call('/bos/api/logout',{})
  cookie=adminCookie
  await call('/bos/api/access',{},401)
  cookie=parentCookie
  await call('/v1/state',{},401)
  await call('/v1/login',parent)
  await call('/bos/api/access',{},403)
  const order=(await call('/v1/state')).orders[0].id
  await call('/v1/checkout',{order})
  const receipt={status:'OD',trade:reference(order),currency:'CNY',amount:1990,txn:'mockTX',event:'mockEV'}
  await call('/internal/deeptutor/paid',receipt,200,site,signed('paid',JSON.stringify(receipt)))
  const child={login:'test-student',password:id()}
  await call('/v1/createChild',{...child,grade:4,request:id(),name:'学生',consent:true})
  await call('/v1/login',child)
  assert.equal((await call('/v1/state')).owner,false)
  for(const p of ['/bos','/bos/users','/bos/learning','/bos/reviews'])await call(p,null,403)
  for(const section of ['overview','users','learning','reviews','access','export'])await call('/bos/api/'+section,{},403)
  await call('/v1/login',admin)
  await call('/bos/api/access')
  const updated=await call('/bos/api/overview',{refresh:true})
  assert.deepEqual([updated.users.student,updated.users.parent,updated.growth.today],[1,1,2])
})
