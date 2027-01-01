import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID as id} from 'node:crypto'
import {Readable} from 'node:stream'
import {openPilot} from '../app.mjs'
import {createPortal} from '../portal.mjs'
import {site} from '../live/payments.mjs'
import {legalPage,registrationPolicy} from '../live/legal.mjs'
import {legalVersion} from '../catalog.mjs'

const agree={termsConsent:true,privacyConsent:true,consent:true,legalVersion,declaredAs:'self',childConsent:false}
const guardian={...agree,declaredAs:'guardian',childConsent:true}
const signup={...agree,kind:'family',solo:true,login:'trialnew7',password:id(),grade:7,city:'北京',district:'通州区',name:'小云',province:'北京市',school:'实验校',schoolConsent:true,photoConsent:true,modelPlan:'personal'}
const setup=async t=>{
  const hooks={}
  const app=await openPilot({hooks,library:{packs:new Map()}})
  t.after(()=>app.close())
  return {hooks,app}
}
test('公网协议 · 三个公开入口及版本，非法路径不可读，协议与隐私分别校验',async t=>{
  const p=await createPortal({publicSite:{origin:site,secret:randomBytes(32).toString('hex')},solo:{master:randomBytes(32),send:()=>assert.fail('model')},library:{packs:new Map()}})
  t.after(p.close)
  async function request(path,method='GET',body={}){
    const req=Readable.from([Buffer.from(JSON.stringify(body))])
    req.method=method;req.headers={host:'study.invalid',origin:site,'content-type':'application/json'}
    const resp={setHeader(){},writeHead(code,head){this.code=code;this.head=head},end(r){this.text=r}}
    await p.handle(req,resp,path)
    return resp
  }
  for(const path of ['/terms','/privacy','/children']){
    assert.ok(p.matches(path))
    const res=await request(path)
    assert.equal(res.code,200);assert.match(res.head['Content-Type'],/text\/html/)
    assert.ok(res.text.includes(legalVersion))
    assert.doesNotMatch(res.text,/<script|<iframe/)
    assert.equal((await request(path,'HEAD')).text,undefined)
    assert.equal((await request(path,'POST')).code,404)
  }
  assert.match(legalPage('/privacy'),/最近至多三轮/)
  assert.match(legalPage('/privacy'),/运营管理后台/)
  assert.match(legalPage('/terms'),/试用和月卡有效期均为 30 天，年卡为 365 天，分 12 期/)
  assert.match(legalPage('/terms'),/以购买页展示为准/)
  assert.equal(legalPage('/toString'),undefined)
  assert.equal(p.matches('/live/legal.mjs'),false)
  for(const b of [{legalVersion:undefined},{legalVersion:'outdated'},{termsConsent:false},{privacyConsent:'true'},{declaredAs:'child'},{declaredAs:'guardian'},{childConsent:true},{consent:false},{photoConsent:false}]){
    const r=await request('/v1/register','POST',{...signup,...b})
    assert.equal(r.code,Object.hasOwn(b,'legalVersion')?409:422)
  }
  assert.equal((await request('/v1/register','POST',signup)).code,200)
  assert.equal((await request('/v1/register','POST',{...signup,login:'trialnew8',...guardian,modelPlan:'official'})).code,200)
})
test('协议留痕 · 不给存量账号代签，新建学生和邀请需监护确认，重复提交不重复写',async t=>{
  const {app,hooks}=await setup(t)
  const who={kind:'family',label:'旧家庭',consent:true,quantity:2,password:id(),login:'family_test'}
  const {sid}=await app.call('register',who)
  const state=()=>app.call('state',{},sid)
  const {stamp,orders}=await state()
  const post=(key,b)=>app.call(key,b,sid,stamp)
  await post('simulate',{order:orders[0].id})
  hooks.acceptLegal=await registrationPolicy(app.db,false)
  const list=()=>app.db.tx(q=>q.all('SELECT * FROM learning_legal_receipts ORDER BY confirmed_at'))
  const logged=await app.call('login',{login:who.login,password:who.password})
  assert.ok(logged.sid)
  assert.equal((await list()).length,0)
  const b={name:'案例甲',grade:7,login:'student88',password:id(),request:id(),...guardian}
  await assert.rejects(post('createChild',{...b,...agree}),{status:422})
  const a=await post('createChild',b)
  assert.equal((await post('createChild',b)).actor,a.actor)
  const {ticket}=await post('invite',{name:'案例乙',grade:4,consent:true})
  const join={ticket,login:'student99',password:id(),...guardian}
  await assert.rejects(app.call('join',{...join,childConsent:false}),{status:422})
  await app.call('join',join)
  assert.deepEqual((await list()).map(r=>r.channel),['createChild','join'])
  assert.ok((await list()).every(r=>r.child_data&&r.privacy&&r.terms&&!r.model_processing))
  assert.equal((await state()).students.length,2)
})
test('协议留痕 · 事务失败不建号，重复启动不伪造签约，版本内容不符拒绝覆盖',async t=>{
  const {app,hooks}=await setup(t)
  const policy=await registrationPolicy(app.db)
  const b={...signup,kind:'family',label:'合成账户'}
  hooks.acceptLegal=(action,data)=>async(...args)=>{await policy(action,data)(...args);throw Error('abort')}
  await assert.rejects(app.call('register',b),/abort/)
  const count=()=>app.db.tx(q=>q.one('SELECT (SELECT count(*)::int FROM accounts) AS n,(SELECT count(*)::int FROM learning_legal_receipts) AS r'))
  assert.deepEqual(await count(),{n:0,r:0})
  hooks.acceptLegal=await registrationPolicy(app.db)
  await app.call('register',b)
  assert.deepEqual(await count(),{n:1,r:1})
  const row=await app.db.tx(q=>q.one('SELECT * FROM learning_legal_receipts'))
  assert.ok(row.model_processing&&!row.child_data&&row.edition===legalVersion)
  assert.ok(!JSON.stringify(row).includes(b.login))
  await app.db.tx(q=>q.run("UPDATE learning_legal_editions SET content='changed'"))
  await assert.rejects(registrationPolicy(app.db),/new version/)
})
