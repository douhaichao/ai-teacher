import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {randomBytes,randomUUID as id} from 'node:crypto'
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {makeOperator} from '../../../bos/server/auth.mjs'
import {createPortal} from '../portal.mjs'
import {site} from '../live/payments.mjs'
import {legalVersion} from '../catalog.mjs'

const signup=()=>({login:'case'+id().slice(0,6),password:id(),grade:7,city:'北京市',district:'通州区',solo:true,modelPlan:'personal',
  consent:true,name:'小云',province:'北京市',school:'实验校',schoolConsent:true,photoConsent:true,paperPermission:false,declaredAs:'self',ageBand:'adult',childConsent:false,termsConsent:true,privacyConsent:true,legalVersion})
const guardian=()=>({...signup(),declaredAs:'guardian',childConsent:true,ageBand:'under14',guardianPassword:id()})
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'learner-center-')),operatorFile=join(dir,'ops.json')
 const admin={login:'admin',password:id()},reader={login:'reader',password:id()}
 await writeFile(operatorFile,JSON.stringify({enabled:true,operators:[await makeOperator(admin.login,admin.password,true),await makeOperator(reader.login,reader.password)]}))
 const calls=[]
 const send=async body=>{
   calls.push(body)
   return {choices:[{message:{content:'OK'}}],usage:{prompt_tokens:30,completion_tokens:1}}
 }
 const portal=await createPortal({publicSite:{origin:site,profiles:true,operatorFile,secret:randomBytes(32).toString('hex')},
    solo:{send,master:randomBytes(32),personalProvider:()=>send},library:{packs:new Map()}})
 t.after(async()=>{await portal.close();await unlink(operatorFile);await rmdir(dir)})
 let num=0
 function client(){
  let cookie='',stamp='',ip='192.0.2.'+(++num),rev=0
  return async function call(name,b={},expected=200){
    const req=Readable.from([Buffer.from(JSON.stringify(b))])
    req.method='POST'
    req.headers={origin:site,host:'study.invalid',cookie,'x-real-ip':ip,'x-session-stamp':stamp,'x-model-revision':String(rev),'content-type':'application/json'}
    const res={setHeader(k,v){if(k==='Set-Cookie')cookie=v[0].split(';')[0]},writeHead(n){this.n=n},end(v){this.data=JSON.parse(v)}}
    await portal.handle(req,res,name.startsWith('/')?name:'/v1/'+name)
    assert.equal(res.n,expected,name+' '+(b.action||'')+' '+(res.data.error||''))
    if(res.data.stamp)stamp=res.data.stamp
    rev=res.data.modelAccess?.revision??rev
    return res.data
  }
 }
 return {client,calls,admin,reader}
}
test('个人中心 · 监护密码、学校单独确认、身份隔离和修订冲突',async t=>{
 const {client}=await fixture(t),a=client(),b=client(),u=guardian()
 await a('register',{...u,guardianPassword:u.password},422)
 await a('register',{...u,school:'示例中学',schoolConsent:false},422)
 await a('register',{...u,ageBand:'adult'},422)
 await a('register',u)
 assert.ok((await a('state')).privacy.ready)
 const read=()=>a('agentPrivacy',{action:'read'})
 const x=await read()
 assert.equal(x.receipts[0].edition,legalVersion)
 assert.ok(x.guardian&&!x.photo&&x.ai)
 assert.ok(!JSON.stringify(x).includes(u.guardianPassword))
 const save={action:'profile',school:'<东校区> / 示例实验',province:'北京',previous:7,grade:6,city:'北京',district:'西城区',
   revision:x.revision,areaRevision:x.areaRevision,proof:u.guardianPassword}
 await a('agentPrivacy',save,422)
 save.schoolConsent=true
 await a('agentPrivacy',{...save,proof:u.password},422)
 const changed=await a('agentPrivacy',save)
 assert.equal(changed.grade,6)
 assert.equal(changed.school,save.school)
 assert.equal((await a('state')).grade,6)
 await a('agentPrivacy',save,409)
 await b('register',signup())
 const other=await b('state')
 assert.equal((await b('agentPrivacy',{action:'read'})).school,'实验校')
 await a('agentPrivacy',{action:'read',actor:other.actor},403)
 await a('agentPrivacy',{...save,previous:6,grade:7,revision:changed.revision,areaRevision:changed.areaRevision,school:'',schoolConsent:false})
 assert.equal((await read()).school,'')
 const doc=await a('agentPrivacy',{action:'edition',edition:legalVersion})
 assert.match(doc.text,/隐私协议/)
})
test('个人中心 · 拒绝拍题仍可文字答疑，撤回后多设备和模型调用均受限',async t=>{
 const {client,calls}=await fixture(t),a=client(),b=client(),u=signup()
 await a('register',u);await a('state')
 await a('agentModel',{action:'save',revision:0,confirmed:true,key:randomBytes(24).toString('hex')})
 assert.equal((await a('state')).agent.scans,false)
 await a('agentScan',{},403)
 await a('agentSend',{text:'英语怎么学？',request:id(),version:0})
 assert.equal(calls.length,2)
 await b('login',{login:u.login,password:u.password});await b('state')
 const write=(action,revision,args={})=>a('agentPrivacy',{action,proof:u.password,revision,...args})
 assert.equal((await write('purposes',1,{ai:true,photo:true})).photo,true)
 assert.equal((await b('state')).agent.scans,true)
 await write('purposes',2,{ai:false,photo:false})
 await b('agentSend',{text:'test',request:id()},403)
 await b('agentSheetQuiz',{},403)
 await b('agentModel',{action:'personal',revision:1,confirmed:true},403)
 await b('agentHome')
 const result=await write('others',3)
 assert.equal(result.devices,1)
 await b('state',{},401)
 assert.equal(calls.length,2)
})
test('个人中心 · 注销工单去重、撤销、受理权限、核验和最终本人确认',async t=>{
 const {client,admin,reader}=await fixture(t),a=client(),u=signup()
 await a('register',u);await a('state')
 const write=(action,revision,more)=>a('agentPrivacy',{action,revision,proof:u.password,...more})
 const req={kind:'close',confirm:'注销学习号'}
 const x=await write('request',1,req)
 assert.ok(x.closing&&!x.ai)
 const y=await write('request',x.revision,req)
 assert.equal(y.tickets.length,1)
 const z=await write('cancel',y.revision,{ticket:x.tickets[0].id})
 assert.ok(!z.closing&&!z.ai)
 const {tickets,revision}=await write('request',z.revision,req)
 const ticket=tickets[0].id
 const route='/bos/api/privacyCases'
 await a(route,{action:'list'},403)
 const ops=client(),limited=client()
 await limited('login',reader);await limited('/bos/api/access')
 await limited(route,{action:'list'},403)
 await ops('login',admin);assert.ok((await ops('/bos/api/access')).privacyCases)
 const inbox=await ops(route,{action:'list'})
 assert.equal(inbox.items.length,1);assert.ok(!JSON.stringify(inbox).includes(u.login))
 await ops(route,{action:'verified',ticket,previous:'open',confirmed:true},422)
 await ops(route,{action:'handling',ticket,previous:'open',confirmed:true})
 await ops(route,{action:'verified',ticket,previous:'handling',confirmed:true})
 const result=await write('finish',revision,{ticket,confirm:'确认永久注销'})
 assert.equal(result.closed,true)
 await a('state',{},401)
 await a('login',{login:u.login,password:u.password},401)
 assert.equal((await ops(route,{action:'list'})).items.length,0)
})

test('个人中心 · 存量账号补确认，原始记录、订单、会话及监护身份不被替换',async t=>{
 const {openPilot}=await import('../app.mjs')
 const {registrationPolicy}=await import('../live/legal.mjs')
 const {learnerCenter}=await import('../live/profile.mjs')
 const {soloTutor}=await import('../solo/tutor.mjs')
 const hooks={online:true,soloStore:true}
 const app=await openPilot({hooks,library:{packs:new Map()}})
 t.after(()=>app.close())
 hooks.solo=await soloTutor(app,{master:randomBytes(32),send:()=>assert.fail('model')})
 const u={...guardian(),kind:'family',label:'测试',modelPlan:'official'}
 const {sid}=await app.call('register',u)
 const old=await app.call('state',{},sid)
 hooks.acceptLegal=await registrationPolicy(app.db,true)
 await app.db.tx(async q=>{
  await q.run("INSERT INTO learning_legal_editions VALUES('previous','old','{}')")
  await q.run("INSERT INTO learning_legal_receipts VALUES($1,'previous','register','guardian',true,true,true,true,$2)",old.actor,Date.now()-86400000)
 })
 const p=await learnerCenter(app.db,hooks.acceptLegal)
 await p.install()
 const get=b=>p.request(b,{sid,stamp:old.stamp})
 const before=await get({action:'read'})
 assert.equal(before.ready,false)
 assert.equal(before.receipts.length,1)
 const next={...u,action:'confirm',revision:0,proof:u.password}
 await assert.rejects(get({...next,declaredAs:'self',ageBand:'adult',childConsent:false}),{status:403})
 await assert.rejects(get({...next,termsConsent:false}),{status:422})
 const info=await get(next)
 assert.equal(info.guardian,true)
 assert.equal(info.receipts.length,2)
 assert.equal(info.receipts[1].edition,'previous')
 assert.equal((await app.call('state',{},sid)).orders[0].id,old.orders[0].id)
 await assert.rejects(get(next),{status:409})
})

test('个人中心 · 改名、换登录密码同时校验监护人授权，资料保留并撤销其他会话',async t=>{
 const {client}=await fixture(t),a=client(),other=client(),u=guardian()
 await a('register',u);await a('state')
 await other('login',{login:u.login,password:u.password});await other('state')
 const read=()=>a('agentPrivacy',{action:'read'})
 const p=await read()
 const x=await a('agentPrivacy',{action:'profile',name:'星云',previous:7,grade:7,city:'北京',district:'海淀区',province:'北京市',
   school:'测试初中',schoolConsent:true,revision:p.revision,areaRevision:p.areaRevision,proof:u.guardianPassword})
 assert.equal(x.name,'星云')
 const b={action:'credentials',previousLogin:u.login,newLogin:'new_student',newPassword:id(),proof:u.guardianPassword,currentPassword:u.password,revision:x.revision}
 await a('agentPrivacy',{...b,proof:u.password},422)
 await a('agentPrivacy',{...b,currentPassword:id()},422)
 await a('agentPrivacy',{...b,newPassword:u.guardianPassword},422)
 await a('agentPrivacy',{...b,newLogin:'admin'},409)
 await a('agentPrivacy',b)
 await other('state',{},401)
 const sign=client()
 await sign('login',{login:b.newLogin,password:b.newPassword})
 assert.equal((await sign('state')).name,'星云')
 assert.equal((await sign('agentPrivacy',{action:'read'})).school,'测试初中')
})

test('分步注册 · 仅建立账号，完成必填资料后才可授权，主动选月卡才建单',async t=>{
 const {client,calls}=await fixture(t),a=client(),password=id()
 const input={login:'study'+id().slice(0,6),password,confirmPassword:password,solo:true,simple:true,legalVersion,consent:true,termsConsent:true,privacyConsent:true}
 assert.equal((await a('signupOptions')).simple,true)
 for(const patch of [{confirmPassword:id()},{termsConsent:false},{privacyConsent:false},{ageBand:'under14'},{school:'test'},{grade:7},{guardianPassword:id()}]){
   await a('register',{...input,...patch},422)
 }
 await a('register',input)
 const pending=await a('state')
 assert.equal(pending.grade,null)
 assert.equal(pending.setup,'profile')
 assert.deepEqual(pending.orders,[])
 const order={sku:'solo',quantity:1,request:id(),amount:990}
 await a('order',order,403)
 await a('agentPrivacy',{action:'read'},403)
 await a('setGrade',{grade:6},403)
 const profile={action:'complete',legalVersion,childConsent:true,grade:7,province:'北京市',city:'北京市',district:'通州区'}
 const enable={action:'activate',legalVersion,ai:true,photo:false}
 await a('setupLearner',enable,409)
 await a('setupLearner',{...profile,student:id()},403)
 for(const patch of [{childConsent:false},{grade:0},{grade:undefined},{province:''},{city:''},{district:''},{city:'杭州市'},{school:'未确认'}]){
   await a('setupLearner',{...profile,...patch},422)
 }
 assert.equal((await a('state')).setup,'profile')
 await a('setupLearner',profile)
 await a('setupLearner',profile,409)
 await a('order',order,403)
 const read=()=>a('agentPrivacy',{action:'read'})
 const initial=await read()
 assert.equal(initial.ageBand,null)
 assert.ok(!initial.guardian&&!initial.ai&&!initial.photo&&!initial.school)
 assert.equal(initial.receipts[0].declared_as,'guardian')
 const edit={action:'profile',proof:password,previous:7,grade:6,province:'北京市',city:'北京市',district:'昌平区',name:'小叶',revision:initial.revision,areaRevision:initial.areaRevision}
 await a('agentPrivacy',{...edit,province:''},422)
 await a('agentPrivacy',edit)
 assert.equal((await a('state')).setup,'services')
 await a('setupLearner',{...enable,ai:false},422)
 await a('setupLearner',enable)
 await a('setupLearner',enable,409)
 const ok=await read()
 assert.equal(ok.name,'小叶')
 assert.ok(ok.ai&&!ok.photo)
 assert.deepEqual((await a('state')).orders,[])
 await a('order',order)
 assert.equal((await a('state')).orders.length,1)
 await a('agentPrivacy',{action:'purposes',ai:false,photo:false,revision:ok.revision,proof:password})
 await a('setupLearner',enable,409)
 assert.equal((await read()).ai,false)
 assert.deepEqual(calls,[])
})
