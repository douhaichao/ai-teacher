import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {mkdtemp,realpath,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,dirname,basename} from 'node:path'
import {openPilot} from '../app.mjs'
import {createPortal} from '../portal.mjs'
import {id} from '../db.mjs'

test('统一入口 · 公开注册为家长，既有老师走同一登录接口，原版会话按 ID 校验',async t=>{
  const root=await realpath(tmpdir()),dir=await mkdtemp(join(root,'dt-unified-'))
  const school={login:'staff-'+id().slice(0,8),password:id()}
  const parent={login:'local-'+id().slice(0,8),password:id()}
  const source=await openPilot({dir})
  const nativeId=id()
  try{
    await source.call('register',{...school,kind:'school',label:'测试机构',consent:true})
    await source.call('register',{...parent,kind:'family',label:'测试家庭',consent:true})
    await source.db.tx(q=>q.run('UPDATE accounts SET native_id=$2,native_admin=true WHERE login=$1',parent.login,nativeId))
  }finally{await source.close()}
  let enabled=false,sent
  const mail={enabled:()=>enabled,setup:async()=>{enabled=true},send:async(email,code)=>{sent={email,code}}}
  const portal=await createPortal({dir,api:18804,mail})
  t.after(async()=>{
    await portal.close()
    const here=await realpath(dir)
    if(here===dir&&dirname(here)===root&&/^dt-unified-\w{6}$/.test(basename(here)))await rm(here,{recursive:true})
  })
  const host='127.0.0.1:3782'
  let cookie='',stamp=''
  const post=async(action,body={},expected=200)=>{
    const req=Readable.from([Buffer.from(JSON.stringify(body))])
    req.method='POST'
    req.headers={host,origin:'http://'+host,cookie,'content-type':'application/json','x-session-stamp':stamp}
    const res={setHeader(key,val){if(key==='Set-Cookie')cookie=val.map(v=>v.split(';')[0]).join('; ')},
      writeHead(code){this.code=code},end(data){this.body=JSON.parse(data)}}
    await portal.handle(req,res,'/v1/'+action)
    assert.equal(res.code,expected)
    if(res.body.stamp)stamp=res.body.stamp
    return res.body
  }
  for(const action of ['demo','createSpace','persona'])await post(action,{},403)
  await post('register',{kind:'school'},403)
  await post('register',{role:'teacher'},403)
  await post('register',{login:'new-'+id().slice(0,8),password:id(),consent:true,quantity:99})
  const first=await post('state')
  assert.deepEqual([first.kind,first.owner,first.native,first.orders[0].quantity],['family',true,false,1])
  assert.equal(first.mailAdmin,undefined)
  await post('setupGmail',{},403)
  await post('logout')
  await post('login',school)
  const teacher=await post('state')
  assert.deepEqual([teacher.kind,teacher.owner,teacher.native],['school',true,false])
  await post('logout')
  let principal=id()
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(new URL(url).pathname,'/api/auth/login')
    assert.equal(JSON.parse(opts.body).username,parent.login)
    return Response.json({username:parent.login,is_admin:true,user_id:principal},{headers:{'Set-Cookie':'dt_token='+id()+'; HttpOnly'}})
  })
  await post('login',parent,403)
  principal=nativeId
  await post('login',parent)
  assert.equal((await post('state')).native,true)
  assert.equal((await post('state')).mailAdmin.enabled,false)
  await post('setupGmail',{sender:'local@example.org',appPassword:'too-short',parentPassword:parent.password},422)
  assert.equal(enabled,false)
  await post('setupGmail',{sender:'local@example.org',appPassword:'abcd efgh ijkl mnop',parentPassword:parent.password})
  assert.equal((await post('state')).mailAdmin.enabled,true)
  const old={headers:{cookie}}
  assert.ok(await portal.nativeAllowed(old))
  await post('logout')
  assert.equal(await portal.nativeAllowed(old),false)
  assert.equal((await post('signupOptions')).emailRequired,true)
  const applicant={login:'mail-'+id().slice(0,8),password:id(),consent:true}
  await post('register',{...applicant,emailRequired:false},422)
  const email='signup@example.org'
  const ticket=await post('signupCode',{email})
  assert.equal(sent.email,email)
  assert.equal(ticket.code,undefined)
  await post('register',{...applicant,email:'mismatch@example.org',challenge:ticket.challenge,code:sent.code},422)
  const data={...applicant,email,challenge:ticket.challenge,code:sent.code}
  await post('register',data)
  const verified=await post('state')
  assert.equal(verified.owner,true)
  assert.equal(verified.native,false)
  assert.equal(verified.mailAdmin,undefined)
  assert.ok(!JSON.stringify(verified).includes(email))
  await post('register',{...data,login:'other-'+id().slice(0,8)},422)
  await post('simulate',{order:verified.orders[0].id})
  const inv=await post('invite',{grade:4,name:'学生',consent:true})
  await post('join',{ticket:inv.ticket,login:'student-'+id().slice(0,8),password:id()})
  assert.equal((await post('state')).owner,false)
  await post('setupGmail',{},403)
})
