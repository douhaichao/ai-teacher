import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer,request} from 'node:http'
import {randomBytes,randomUUID} from 'node:crypto'
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {makeOperator} from '../bos/server/auth.mjs'
import {gateway} from '../gateway.mjs'
import {prepareFirstJournal} from '../backend/saas/live/lifecycle.mjs'
import {database,day} from '../backend/saas/db.mjs'
import {readSQL} from '../sql.mjs'
import {changeLogin,credentials,identity} from '../backend/saas/access.mjs'
import {seats} from '../backend/saas/seats.mjs'
import {deliver} from '../backend/saas/billing.mjs'
import {gift} from '../bos/server/gift.mjs'
import {legalVersion} from '../backend/saas/catalog.mjs'
import {site,signature,reference,verify} from '../backend/saas/live/payments.mjs'

const host='127.0.0.1'
async function listen(server){
  server.listen(0,host)
  await once(server,'listening')
  return server.address().port
}
const answer=text=>({choices:[{message:{role:'assistant',content:text}}],usage:{prompt_tokens:100,completion_tokens:5}})
const input={model:'ai-teacher',messages:[{role:'user',content:'2 + 2'}]}

async function setup(t,live=false){
  const home=await mkdtemp(join(tmpdir(),'teacher-check-'))
  const operatorFile=join(home,'bos.json')
  const admin={login:'admin',password:randomUUID()}
  const reader={login:'reader',password:randomUUID()}
  const operators=await Promise.all([admin,reader].map(x=>makeOperator(x.login,x.password,x===admin)))
  await writeFile(operatorFile,JSON.stringify({enabled:true,operators}))
  const secret=randomBytes(32).toString('hex')
  const origin=live?site:'http://127.0.0.1:3783'
  const signed=(method,raw)=>{
    const time=String(Math.floor(Date.now()/1000))
    return {'x-dt-time':time,'x-dt-signature':signature(secret,method,time,raw)}
  }
  const send=async(url,opts)=>{
    verify(secret,'create',Object.fromEntries(new Headers(opts.headers)),opts.body,Date.now())
    const {trade,amount}=JSON.parse(opts.body)
    const raw=JSON.stringify({trade,amount,qr:'https://api.xunhupay.com/fake.png'})
    return new Response(raw,{headers:signed('qr',raw)})
  }
  const upstream=[]
  const api=createServer((req,res)=>{
    upstream.push(req.headers)
    res.end('{}')
  })
  const calls=[]
  const g=await gateway({origin,operatorFile,bridge:randomUUID(),api:await listen(api),master:randomBytes(32),
    publicSite:live?{secret,send,operatorFile,origin,profiles:true}:null,
    official:live?async payload=>{calls.push(payload.model);return answer('paid')}:null,
    sendPersonal:async(row,body)=>{
      calls.push(row.provider)
      if(row.model==='rejected')throw Object.assign(Error('个人 API Key 无效或已过期。'),{personalStatus:422})
      return answer(body.response_format?JSON.stringify({reply:'学习桌回复'}):'personal')
    }})
  const port=await listen(g.server),modelPort=await listen(g.internal)
  t.after(async()=>{api.close();await g.close();await rm(home,{recursive:true})})
  function client(){
    let cookie='',stamp=''
    return async(path,data,expected=200,extra={})=>{
      const headers={host:new URL(origin).host,origin,cookie,'content-type':'application/json','x-session-stamp':stamp,...extra}
      const req=request({hostname:host,port,method:data?'POST':'GET',path,headers})
      req.end(data?JSON.stringify(data):undefined)
      const [response]=await once(req,'response')
      if(response.headers['set-cookie'])cookie=response.headers['set-cookie'][0].split(';')[0]
      let raw=''
      for await(const chunk of response)raw+=chunk
      assert.equal(response.statusCode,expected,path+' '+raw.slice(0,100))
      const out=JSON.parse(raw)
      if(out.stamp)stamp=out.stamp
      return out
    }
  }
  async function complete(ticket,expected=200,body=input){
    const res=await fetch('http://'+host+':'+modelPort+'/v1/chat/completions',{method:'POST',
      headers:{Authorization:'Bearer '+ticket,'Content-Type':'application/json'},body:JSON.stringify(body)})
    assert.equal(res.status,expected)
    return res.text()
  }
  const learner={login:'member',password:randomUUID()}
  const u=client()
  await u('/v1/register',{...learner,confirmPassword:learner.password,legalVersion,
    consent:true,termsConsent:true,privacyConsent:true,solo:true,simple:true})
  const state=await u('/v1/state',{})
  async function page(path){
    const req=request({hostname:host,port,path,headers:{host:new URL(origin).host}})
    req.end()
    const [res]=await once(req,'response')
    let html=''
    for await(const chunk of res)html+=chunk
    return {status:res.statusCode,location:res.headers.location,html}
  }
  return {u,state,learner,complete,calls,client,upstream,admin,reader,signed,page}
}

test('个人 Key 隔离、退出、BOS 登录统计和停用后会话失效',async t=>{
  const {u,state,learner,client,admin,reader,upstream,calls,complete}=await setup(t)
  assert.deepEqual(state.offers.map(x=>x.amount),[990,9900])
  await u('/v1/order',{sku:'solo',plan:'month',quantity:1,amount:990,request:randomUUID()},403)
  await u('/v1/checkout',{order:randomUUID()},403)
  await u('/v1/simulate',{},403)
  assert.deepEqual((await u('/v1/state',{})).orders,[])
  await u('/account/model',{provider:'official',confirmed:true},403)
  const personal={key:randomUUID(),model:'qwen-plus',provider:'qwen',confirmed:true}
  await u('/account/model',personal,409,{'x-session-stamp':randomUUID()})
  await u('/account/model',{...personal,provider:'arbitrary'},422)
  await u('/account/model',personal)
  const settings=await u('/account/status')
  assert.equal(settings.provider,'qwen')
  assert.ok(!JSON.stringify(settings).includes(personal.key))
  await u('/api/test',null,200,{'x-teacher-actor':randomUUID(),authorization:'Bearer ignored'})
  const headers=upstream.at(-1),ticket=headers['x-teacher-ticket']
  assert.equal(headers['x-teacher-actor'],state.actor)
  assert.equal(headers.cookie,undefined)
  assert.equal(headers.authorization,undefined)
  assert.ok(ticket&&!JSON.stringify(headers).includes(personal.key))
  assert.match(await complete(ticket,200,{...input,stream:true}),/personal.*\n\n[\s\S]+\[DONE\]/)
  const other=client()
  await other('/v1/login',learner)
  assert.equal((await other('/account/status')).provider,undefined)
  await u('/api/auth/logout',{})
  await complete(ticket,401)
  await u('/api/test',null,401)
  const ops=client(),r=client()
  for(const [c,who] of [[ops,admin],[r,reader]]){
    await c('/v1/login',who)
    await c('/bos/api/access',{})
  }
  const entry=(await ops('/bos/api/gift',{action:'list'})).items[0]
  assert.equal(entry.logins,2)
  assert.ok(entry.last_login>=entry.joined)
  const block={login:learner.login,joined:entry.joined,blocked:true,confirmed:true}
  await r('/bos/api/loginControl',block,403)
  await ops('/bos/api/loginControl',block)
  await other('/api/test',null,401)
  await other('/v1/login',learner,401)
  await ops('/bos/api/loginControl',{...block,blocked:false})
  await other('/v1/login',learner)
  await other('/v1/state',{})
  const newLogin='renamed_member'
  await other('/v1/agentPrivacy',{action:'credentials',previousLogin:learner.login,newLogin,newPassword:'',proof:learner.password})
  const renamed=await other('/v1/state',{})
  assert.equal(renamed.login,newLogin)
  assert.equal(renamed.actor,state.actor)
  assert.deepEqual(calls,['qwen'])
})

for(const [plan,amount,days] of [['month',990,30],['year',9900,365]]){
  test(plan+' 付款回调验签、重复通知、豆包额度与个人模型互不替代',async t=>{
    const {u,state,complete,calls,upstream,signed}=await setup(t,true)
    const config={provider:'official',confirmed:true}
    const offer=state.offers.find(o=>o.plan===plan)
    const row=await u('/v1/order',{...offer,sku:'solo',quantity:1,request:randomUUID()})
    const qr=await u('/v1/checkout',{order:row.id})
    assert.equal(qr.amount,amount)
    assert.equal((await u('/v1/paymentStatus',{order:row.id})).status,'pending')
    const receipt={trade:reference(row.id),amount:qr.amount,status:'OD',currency:'CNY',event:'test',txn:'unique'}
    const paid='/internal/deeptutor/paid'
    await u(paid,receipt,403)
    const mismatch={...receipt,amount:plan==='year'?990:9900}
    await u(paid,mismatch,409,signed('paid',JSON.stringify(mismatch)))
    assert.equal((await u('/v1/paymentStatus',{order:row.id})).status,'pending')
    await u('/account/model',config,403)
    for(let i=0;i<2;i++)await u(paid,receipt,200,signed('paid',JSON.stringify(receipt)))
    assert.equal((await u('/v1/paymentStatus',{order:row.id})).status,'granted')
    const issued=await u('/v1/state',{})
    assert.equal(issued.orders.length,1)
    assert.equal(issued.period.ordered,row.id)
    assert.equal(issued.period.ends-issued.period.starts,days*day)
    assert.equal(issued.orders[0].plan,plan)
    assert.equal(issued.aiBalance.active,true)
    if(plan==='year'){
      assert.equal(issued.aiPolicy.number,1)
      assert.equal(issued.aiPolicy.count,12)
    }
    await u('/account/model',config)
    await u('/api/test')
    const ticket=upstream.at(-1)['x-teacher-ticket']
    await complete(ticket,422,{...input,model:'other'})
    assert.match(await complete(ticket,200,{...input,messages:[{role:'user',content:'a'.repeat(34000)}]}),/paid/)
    assert.deepEqual(calls,['doubao-seed-2-0-mini-260428'])
    assert.equal((await u('/v1/state',{})).aiBalance.calls,1)
    await u('/account/model',{provider:'off'})
    await complete(ticket,401)
  })
}

for(const live of [false,true]){
  test((live?'官网':'本机')+'使用知伴首页并保留工作台、注册和 BOS 入口',async t=>{
    const {page,u}=await setup(t,live)
    const settings=await u('/account/status')
    assert.equal(settings.preview,!live)
    assert.equal(settings.checkout,live)
    const flow=await page('/account/flow.mjs')
    assert.equal(flow.status,200)
    assert.match(flow.html,/官方订阅/)
    assert.match(flow.html,/自带 API Key/)
    assert.match((await page('/account/preview.svg')).html,/<svg\b/)
    const home=await page('/')
    assert.equal(home.status,200)
    assert.ok(home.html.includes('data-teacher="'+(live?'public':'local')+'"'))
    const canonical=live?'https://study.invalid/':'/'
    assert.ok(home.html.includes('<link rel="canonical" href="'+canonical+'">'))
    assert.ok(home.html.includes('property="og:url" content="'+canonical+'">'))
    assert.ok(!home.html.includes('__TEACHER_ORIGIN__'))
    if(!live)assert.ok(!home.html.includes('https://study.invalid/'))
    assert.ok(home.html.includes('<title>知伴-AI私教｜'))
    assert.ok((await page('/terms')).html.includes(' · 知伴-AI私教</title>'))
    assert.ok(home.html.includes('src="/pilot.mjs"'))
    assert.equal((await page('/?app=1')).html,home.html)
    assert.ok((await page('/pilot.mjs')).html.includes('试做一道题'))
    assert.ok((await page('/family-teacher.mjs')).html.includes('AI 工作台'))
    assert.equal((await page('/appearance.mjs')).status,200)
    assert.equal((await page('/account')).location,'/?next=/account')
    assert.equal((await page('/login')).location,'/#login')
    assert.equal((await page('/register')).location,'/#register')
    assert.equal((await page('/chat')).location,'/?next=/chat')
    assert.equal((await page('/bos/users')).location,'/?next=%2Fbos%2Fusers')
    assert.equal((await page('/ai-tutor')).status,200)
    if(live)assert.ok((await page('/sitemap.xml')).html.includes('https://study.invalid/ai-tutor'))
  })
}

test('个人模型验证失败保留旧配置，学习桌和工作台共用同一会话，切换后旧请求失效',async t=>{
  const {u,learner,client,calls}=await setup(t,true)
  const input={key:randomUUID(),provider:'qwen',model:'qwen-plus',confirmed:true,verify:true}
  await u('/account/model',input)
  const state=await u('/v1/state',{})
  assert.equal(state.selection.provider,'qwen')
  assert.ok(!JSON.stringify(state).includes(input.key))
  const fail=await u('/account/model',{...input,model:'rejected'},422)
  assert.match(fail.error,/Key 无效/)
  assert.ok(!fail.error.includes(input.key))
  const req=()=>({billing:'session',selectionRevision:state.selection.revision,request:randomUUID(),
    text:'1+1',grade:7,edition:legalVersion,confirmed:true})
  assert.equal((await u('/v1/agentSend',req())).answer,'学习桌回复')
  const other=client()
  await other('/v1/login',learner)
  assert.equal((await other('/v1/state',{})).selection.revision,0)
  await other('/v1/agentSend',req(),409)
  await u('/account/model',{provider:'off'})
  await u('/v1/agentSend',req(),409)
  assert.deepEqual(calls,['qwen','qwen','qwen'])
})

test('仅首次上线的本机库可以初始化恢复日志，已有公网库缺日志时拒绝重建',async t=>{
  const home=await mkdtemp(join(tmpdir(),'teacher-privacy-'))
  const db=await database()
  t.after(async()=>{await db.close();await rm(home,{recursive:true})})
  const journal=join(home,'journal')
  await prepareFirstJournal(db,journal)
  assert.equal((await readFile(join(journal,'anchor'),'utf8')).trim(),'deeptutor-privacy-v1')
  await db.tx(q=>q.exec('CREATE TABLE privacy_applied(event_id uuid)'))
  await prepareFirstJournal(db,journal)
  await assert.rejects(prepareFirstJournal(db,join(home,'missing')),{code:'PRIVACY_JOURNAL_REQUIRED'})
})

test('迁移的模拟订单只留历史记录，月卡立即开始、BOS 赠送接续真实权益',async t=>{
  const db=await database(undefined,{managed:true})
  t.after(()=>db.close())
  const [actor,space,sim,paid,operator]=Array.from({length:5},()=>randomUUID())
  const now=Date.now()
  await db.tx(async q=>{
    for(const name of ['05-family','06-subscriptions','07-bos','08-managed'])
      await q.exec(await readSQL('postgresql/'+name+'.sql'))
    await q.run("INSERT INTO accounts(id,login,verifier) VALUES($1,'learner','fixture')",actor)
    await q.run("INSERT INTO spaces VALUES($1,'个人','family',$2,false,$3)",space,actor,now)
    await q.run("INSERT INTO members(space,actor,label,role,joined) VALUES($1,$2,'学员','student',$3)",space,actor,now)
    for(const [ordered,kind,status] of [[sim,'sandbox','granted'],[paid,'hupijiao','paid']]){
      await q.run(`INSERT INTO orders(space,id,request,kind,amount,created,status,paid,sku,quantity,tariff)
        VALUES($1,$2,$3,$4,990,$5,$6,$5,'solo',1,2)`,space,ordered,randomUUID(),kind,now,status)
    }
    await q.run('INSERT INTO periods(space,ordered,starts,ends) VALUES($1,$2,$3,$4)',space,sim,now,now+29*day)
    assert.equal((await seats(q,space,now)).terms.length,0)
    await q.run("INSERT INTO receipts VALUES('hupijiao','fixture-event','fixture-txn',$1,990,$2)",paid,now)
    await q.run('INSERT INTO outbox(ordered) VALUES($1)',paid)
    await deliver(q,now)
    const current=(await seats(q,space,now)).current
    assert.equal(current.ordered,paid)
    assert.equal(current.ends,now+30*day)
    const session={actor:operator,stamp:randomUUID()}
    const preview=await gift(q,{action:'lookup',login:'learner'},session,null,now)
    const issued=await gift(q,{action:'issue',login:'learner',plan:'month',reason:'support',confirmed:true,
      request:preview.request,preview:preview.preview},session,null,now)
    assert.equal(issued.starts,current.ends)
    assert.equal(issued.ends,now+60*day)
    assert.equal((await q.one('SELECT count(*) AS n FROM periods')).n,3)
  })
})

test('共享学生确认后独立登录，改密时保留身份、旧空间和原始账号文件',async t=>{
  const db=await database(undefined,{managed:true})
  t.after(()=>db.close())
  const [actor,parent,shared,native,proof,newPassword]=Array.from({length:6},()=>randomUUID())
  const now=Date.now(),form={login:'imported',password:proof}
  let checks=0
  const bridge={imported:true,async login(user,password){
    checks++
    assert.equal(user.native_id,native)
    assert.equal(user.login,form.login)
    if(password!==proof)throw Object.assign(Error('invalid'),{status:401})
    return null
  }}
  const directory=q=>q.one('SELECT space,pending_workspace FROM teacher_directory WHERE id=$1',actor)
  await db.tx(async q=>{
    for(const name of ['05-family','06-subscriptions','07-bos','08-managed'])
      await q.exec(await readSQL('postgresql/'+name+'.sql'))
    await q.run("INSERT INTO accounts(id,login,verifier,native_id) VALUES($1,'imported','fixture',$2),($3,'parent','fixture',NULL)",actor,native,parent)
    await q.run("INSERT INTO spaces VALUES($1,'共享','family',$2,false,$3)",shared,parent,now)
    await q.run("INSERT INTO members(space,actor,label,role,joined) VALUES($1,$2,'学员','student',$3)",shared,actor,now)
    assert.equal((await directory(q)).pending_workspace,true)
  })
  const login=body=>credentials(db,'login',body,bridge,true,true)
  const auth=await login(form)
  const enter=(b,auth)=>db.tx(q=>identity(q,'login',b,auth,'',now))
  await assert.rejects(enter(form,auth),{status:428})
  await enter({...form,personalWorkspace:true,legalVersion,termsConsent:true,privacyConsent:true,confirmPassword:proof},auth)
  const personal=await db.tx(directory)
  assert.notEqual(personal.space,shared)
  assert.equal(personal.pending_workspace,false)
  const change=password=>db.tx(q=>changeLogin(q,{actor,space:personal.space,now,role:'student',solo:true,stamp:randomUUID()},
    {previousLogin:form.login,newLogin:'renamed',newPassword,proof:password},bridge))
  await assert.rejects(change(randomUUID()),{status:422})
  await change(proof)
  await assert.rejects(login({login:'renamed',password:proof}),{status:401})
  const updated={login:'renamed',password:newPassword}
  const current=await login(updated)
  assert.equal(current.actor,actor)
  await enter(updated,current)
  assert.deepEqual(await db.tx(directory),personal)
  assert.equal((await db.tx(q=>q.one('SELECT count(*) AS n FROM members WHERE actor=$1',actor))).n,2)
  assert.equal(checks,3)
})
