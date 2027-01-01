import test from 'node:test'
import assert from 'node:assert/strict'
import {id,day} from '../db.mjs'
import {setup} from './solo-fixture.mjs'
import {install} from '../../../bos/server/store.mjs'
import {gift} from '../../../bos/server/gift.mjs'
import {makeOperator} from '../../../bos/server/auth.mjs'
import {Readable} from 'node:stream'
import {randomBytes} from 'node:crypto'
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createPortal} from '../portal.mjs'
import {site} from '../live/payments.mjs'
import {legalVersion} from '../catalog.mjs'

const issue=(preview,plan='month')=>({action:'issue',login:preview.login,request:preview.request,
  preview:preview.preview,plan,reason:'support',confirmed:true})

async function ledger(t){
  const env=await setup(t),db=env.app.db
  await install(db,{},env.now())
  const session={actor:id(),stamp:id()}
  const run=(b,who=session,profiles)=>db.tx(q=>gift(q,b,who,profiles,env.now()))
  const lookup=(login='solo1')=>run({action:'lookup',login})
  const a=await env.user()
  return {...env,run,db,a,lookup}
}

test('运营赠送 · 防止双发、串号与改价，真实消费计量并保持试用资格',async t=>{
  const {db,a,lookup,run,now,user}=await ledger(t)
  await db.tx(q=>q.run('UPDATE solo_prices SET trial_on=true WHERE singleton'))
  const b=await user('other')
  const q=await lookup(),old=await lookup()
  const request=issue(q,'year')
  assert.ok(q.pending)
  const [one,two]=await Promise.all([run(request),run(request)])
  assert.notEqual(one.repeated,two.repeated)
  assert.equal(one.ends,now()+365*day)
  await assert.rejects(run(issue(old)),{bosStatus:409})
  await assert.rejects(run({...request,login:'other'}),{bosStatus:409})
  await assert.rejects(run({...request,plan:'month'}),{bosStatus:409})
  await assert.rejects(run({...request,amount:0}),{bosStatus:422})
  assert.equal((await b.state()).period,null)
  let s=await a.state()
  assert.equal(s.aiPolicy.count,12)
  assert.equal(s.aiPolicy.plan,'year')
  assert.equal(s.gifts.length,1)
  assert.equal(s.orders.length,1)
  assert.equal(s.orders[0].status,'pending')
  assert.ok(s.offers.some(x=>x.plan==='trial'))
  assert.ok(!JSON.stringify(s).includes('support'))
  await assert.rejects(a.call('simulate',{order:s.period.ordered}),{status:404})
  await a.call('agentSend',{request:id(),text:'一元一次方程怎么解？',version:0})
  assert.equal((await a.state()).aiBalance.calls,1)
  await db.tx(async tx=>{
    for(const table of ['receipts','outbox'])assert.equal((await tx.all('SELECT * FROM '+table)).length,0)
    assert.equal((await tx.all("SELECT * FROM bos.audit WHERE action='gift.issue'")).length,1)
    assert.equal((await tx.all("SELECT * FROM orders WHERE paid IS NOT NULL OR status='granted'")).length,0)
  })
  await a.pay()
  s=await a.state()
  assert.equal(s.nextBase,now()+395*day)
  assert.equal(s.orders[0].starts,one.ends)
  assert.ok(!s.offers.some(x=>x.plan==='trial'))
})

test('付款后重新预览，赠送在到期后衔接，过期重新开通，审计失败整体回滚',async t=>{
  const {a,run,lookup,advance,now,db}=await ledger(t)
  const before=await lookup()
  await a.pay()
  await assert.rejects(run(issue(before)),{bosStatus:409})
  const p=await lookup(),req=issue(p)
  assert.equal(p.until,now()+30*day)
  await assert.rejects(run(req,{actor:id(),stamp:id()}),{bosStatus:409})
  await assert.rejects(run(req,undefined,{permissions:async()=>({closing:true})}),{bosStatus:409})
  await db.tx(q=>q.run("ALTER TABLE bos.audit ADD CONSTRAINT test_stop CHECK(action<>'gift.issue')"))
  await assert.rejects(run(req))
  assert.equal((await a.state()).nextBase,p.until)
  await db.tx(q=>q.run("ALTER TABLE bos.audit DROP CONSTRAINT test_stop"))
  const r=await run(req)
  assert.equal(r.starts,p.until)
  assert.equal(r.ends,now()+60*day)
  advance(30*day);await a.renew()
  assert.equal((await a.state()).period.starts,r.starts)
  advance(32*day);await a.renew()
  assert.equal((await a.state()).period,null)
  const again=await run(issue(await lookup()))
  assert.equal(again.starts,now())
  assert.equal((await lookup()).recent.length,2)
})

test('公网 · 操作权限、精确账号、二次确认、密钥选择和未授权的新用户',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'gift-')),operatorFile=join(dir,'ops.json')
  const admin={login:'admin',password:id()},reader={login:'reader',password:id()}
  const operators=[await makeOperator(admin.login,admin.password,true),await makeOperator(reader.login,reader.password,true)]
  const save=()=>writeFile(operatorFile,JSON.stringify({enabled:true,operators}))
  await save()
  const send=async()=>({choices:[{message:{content:'OK'}}],usage:{prompt_tokens:2,completion_tokens:1}})
  const portal=await createPortal({publicSite:{origin:site,profiles:true,operatorFile,secret:randomBytes(32).toString('hex')},
     solo:{send,master:randomBytes(32),personalProvider:()=>send},library:{packs:new Map()}})
  t.after(async()=>{await portal.close();await unlink(operatorFile);await rmdir(dir)})
  function client(){
    let cookie='',stamp=''
    return async(path,b={},expected=200,extra={})=>{
      const req=Readable.from([Buffer.from(JSON.stringify(b))])
      req.method='POST'
      req.headers={host:'study.invalid',origin:site,'x-real-ip':'192.0.2.1',cookie,'x-session-stamp':stamp,'content-type':'application/json',...extra}
      const res={setHeader(n,v){if(n==='Set-Cookie')cookie=v[0].split(';')[0]},writeHead(n){this.code=n},end(v){this.body=JSON.parse(v)}}
      await portal.handle(req,res,path.startsWith('/')?path:'/v1/'+path)
      assert.equal(res.code,expected,path+' '+(res.body.error||''))
      if(res.body.stamp)stamp=res.body.stamp
      return res.body
    }
  }
  const ops=client(),r=client(),u=client(),path='/bos/api/gift',access='/bos/api/access'
  const lookup={action:'lookup',login:'sample27'}
  await ops(path,lookup,401)
  await r('login',reader)
  assert.ok(!(await r(access)).gift)
  await r(path,lookup,403)
  await r(path,{action:'list'},403)
  await ops('login',admin)
  assert.equal((await ops(access)).gift,true)
  await ops(path,lookup,409)
  const password=id().slice(0,6)
  await u('register',{login:lookup.login,consent:true,password,confirmPassword:password,legalVersion,termsConsent:true,privacyConsent:true,simple:true,solo:true})
  await u('state')
  await u(path,lookup,403)
  await u(path,{action:'list'},403)
  const accounts=await ops(path,{action:'list',query:'sample'})
  assert.equal(accounts.items[0].login,lookup.login)
  assert.equal(accounts.items[0].until,null)
  await ops(path,{action:'list'},409,{'x-session-stamp':id()})
  await ops(path,lookup,409,{'x-session-stamp':id()})
  await ops(path,lookup,403,{origin:'https://example.invalid'})
  await ops(path,{...lookup,login:'%'},422)
  const p=await ops(path,lookup)
  assert.equal(p.needsProfile,true)
  const data=issue(p)
  await ops(path,{...data,confirmed:false},422)
  await ops(path,{...data,days:700},422)
  await ops(path,{...data,plan:'forever'},422)
  await ops(path,data)
  assert.equal((await u('state')).setup,'profile')
  await u('setupLearner',{action:'complete',legalVersion,childConsent:true,grade:7,name:'',province:'北京市',city:'北京市',district:'通州区',school:'',schoolConsent:false})
  const first=await u('state')
  assert.equal(first.setup,'services')
  assert.ok(!first.privacy.ai&&!first.privacy.photo&&!first.agent.enabled)
  assert.equal(first.orders.length,0)
  assert.equal(first.gifts.length,1)
  assert.equal((await ops(path,{action:'list'})).total,1)
  await u('setupLearner',{action:'activate',legalVersion,ai:true,photo:false})
  assert.equal((await u('state')).agent.enabled,true)
  await u('agentModel',{action:'save',revision:0,key:id(),confirmed:true})
  const personal=await ops(path,lookup)
  assert.ok(personal.personal)
  await ops(path,issue(personal,'year'))
  const after=await u('state')
  assert.equal(after.modelAccess.mode,'personal')
  assert.ok(!after.privacy.photo)
  assert.equal(after.nextBase,after.period.starts+395*day)
  operators[0].grantControl=false
  await save()
  await ops(path,lookup,403)
  await ops('login',admin)
  assert.ok(!(await ops(access)).gift)
  await ops(path,lookup,403)
})

test('用户目录 · 关键词查询、状态、精确优先、翻页和共享账号只读',async t=>{
  const {db,lookup,run,a,now}=await ledger(t)
  const list=(fields={})=>run({action:'list',...fields})
  const users=await list()
  assert.equal(users.total,1)
  assert.deepEqual(Object.keys(users.items[0]).sort(),['blocked','joined','last_login','login','logins','until'])
  assert.equal(users.items[0].until,null)
  await run(issue(await lookup()))
  assert.equal((await list({query:'ＳＯＬ'})).items[0].until,now()+30*day)
  await db.tx(async q=>{
    const {space}=await q.one("SELECT space FROM members LIMIT 1")
    for(const login of ['solo11','solo12','solo13','solo14','solo15','solo16','solo17','solo18','solo19','solo1_test','solo1closed','solo1demo','solo1shared']){
      const actor=id()
      await q.run("INSERT INTO accounts(id,login,demo) VALUES($1,$2,$3)",actor,login,login.endsWith('demo'))
      const place=login.endsWith('shared')?space:id()
      if(place!==space)await q.run("INSERT INTO spaces VALUES($1,'solo','family',$2,false,$3)",place,actor,now())
      await q.run(`INSERT INTO members(space,actor,label,role,grade,joined,revoked)
        VALUES($1,$2,'Learner','student',7,$3,$4)`,place,actor,now(),login.endsWith('closed')?now():null)
    }
  })
  const page=await list({query:'solo1'})
  assert.equal(page.total,11)
  assert.equal(page.items.length,10)
  assert.equal(page.items[0].login,'solo1')
  assert.equal((await list({offset:10})).items.length,1)
  assert.equal((await list({query:'_'})).total,1)
  assert.equal((await list({query:'solo1shared'})).total,0)
  await assert.rejects(list({status:'shared'}),{bosStatus:422})
  assert.equal((await list({query:'not-found'})).total,0)
  for(const data of [{query:'%'},{offset:-1},{limit:1000},{data:'*'},{status:'evil'}])
    await assert.rejects(list(data),{bosStatus:422})
  await assert.rejects(lookup('solo1shared'),{bosStatus:409})
  assert.equal((await a.state()).gifts.length,1)
})

test('指定日期开通 · 北京时间含当日、接续、月额度、幂等、失效与无收款',async t=>{
  const {run,lookup,a,advance,db,now}=await ledger(t)
  const until=(p,endDate)=>({...issue(p,'custom'),endDate})
  const first=await lookup()
  for(const date of ['2026-11-31','2027-02-29','300','',123,null])
    await assert.rejects(run(until(first,date)),{bosStatus:422})
  await assert.rejects(run(until(first,'2026-10-07')),{bosStatus:409})
  await assert.rejects(run({...issue(first),endDate:'2026-12-31'}),{bosStatus:422})
  const data=until(first,'2026-11-20'),r=await run(data)
  assert.equal(r.starts,now())
  assert.equal(r.ends,Date.parse('2026-11-21T00:00:00+08:00'))
  assert.ok((await run(data)).repeated)
  await assert.rejects(run({...data,endDate:'2026-12-31'}),{bosStatus:409})
  const p=await lookup()
  await assert.rejects(run(until(p,'2026-11-20')),{bosStatus:409})
  await assert.rejects(run(until(p,'2026-11-11')),{bosStatus:409})
  const after=await run(until(p,'2026-11-22'))
  assert.equal(after.starts,r.ends)
  const s=await a.state()
  assert.equal(s.aiPolicy.plan,'custom')
  assert.equal(s.aiPolicy.count,2)
  assert.equal(s.aiPolicy.until,now()+30*day)
  assert.equal(s.nextBase,after.ends)
  await db.tx(async q=>{
    assert.equal((await q.all('SELECT * FROM receipts')).length,0)
    assert.equal((await q.all("SELECT * FROM bos.audit WHERE action='gift.issue'")).length,2)
  })
  advance(30*day);await a.renew()
  assert.equal((await a.state()).aiPolicy.number,2)
  assert.equal((await a.state()).aiPolicy.until,r.ends)
  advance(after.ends-now()-1);await a.renew()
  assert.equal((await a.state()).period.ends,after.ends)
  advance(1)
  assert.equal((await a.state()).period,null)
  assert.equal((await run({action:'list'})).total,1)
})
