import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {randomBytes,randomUUID as id,createDecipheriv} from 'node:crypto'
import {mkdtemp,writeFile,mkdir,rm,cp,readdir,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {makeOperator} from '../../../bos/server/auth.mjs'
import {casework} from '../../../bos/server/casework.mjs'
import {createPortal} from '../portal.mjs'
import {site} from '../live/payments.mjs'
import {legalVersion} from '../catalog.mjs'
import {database,day} from '../db.mjs'
import {lifecycle,sweep} from '../live/lifecycle.mjs'

const route='/bos/api/casework',desk='/bos/api/privacyCases'
const signup=()=>({login:'case'+id().slice(0,8),password:id(),grade:7,city:'北京市',district:'通州区',solo:true,modelPlan:'personal',
  school:'合成学校',schoolConsent:true,consent:true,name:'小云',province:'北京市',photoConsent:true,paperPermission:true,declaredAs:'self',ageBand:'adult',childConsent:false,termsConsent:true,privacyConsent:true,legalVersion})
async function fixture(t,disk=false){
 const home=await mkdtemp(join(tmpdir(),'privacy-lab-')),operatorFile=join(home,'ops.json'),restoreJournal=join(home,'journal')
 await mkdir(restoreJournal,{mode:0o700});await writeFile(join(restoreJournal,'anchor'),'deeptutor-privacy-v1')
 const creds={},operators=[]
 for(const role of ['admin','privacy','support','technical','finance','reader']){
   creds[role]={login:role,password:id()}
   const op=await makeOperator(role,creds[role].password,role==='admin')
   if(!['admin','reader'].includes(role))op.caseRole=role
   operators.push(op)
 }
 const save=()=>writeFile(operatorFile,JSON.stringify({enabled:true,operators}))
 await save()
 const send=async()=>({choices:[{message:{content:'OK'}}],usage:{prompt_tokens:30,completion_tokens:1}})
 const dir=disk?join(home,'pg'):undefined
 const opt={dir,publicSite:{origin:site,profiles:true,operatorFile,restoreJournal,secret:randomBytes(32).toString('hex')},
    solo:{send,master:randomBytes(32),personalProvider:()=>send},library:{packs:new Map()}}
 let portal=await createPortal(opt),num=0
 const stop=async()=>{await portal?.close();portal=null}
 t.after(async()=>{await stop();await rm(home,{recursive:true})})
 function client(){
   let cookie='',stamp='',ip='192.0.2.'+(++num),rev=0
   return async(name,b={},expected=200)=>{
    const req=Readable.from([Buffer.from(JSON.stringify(b))])
    req.method='POST'
    req.headers={origin:site,host:'study.invalid',cookie,'x-real-ip':ip,'x-session-stamp':stamp,'x-model-revision':String(rev),'content-type':'application/json'}
    const res={setHeader(k,v){if(k==='Set-Cookie')cookie=v[0].split(';')[0]},writeHead(n){this.n=n},end(v){this.data=JSON.parse(v)}}
    await portal.handle(req,res,name.startsWith('/')?name:'/v1/'+name)
    assert.equal(res.n,expected,name+' '+(b.action||'')+' '+(res.data.error||''));if(res.data.stamp)stamp=res.data.stamp
    rev=res.data.modelAccess?.revision??rev
    return res.data
   }
 }
 async function op(name){
   const c=client();await c('login',creds[name]);await c('/bos/api/access');return c
 }
 async function learner(u=signup()){
   const a=client();await a('register',u)
   const state=await a('state')
   let revision=1
   const change=async(action,args={},status=200)=>{
     const r=await a('agentPrivacy',{action,revision,proof:args.kind==='guardian'?u.password:u.guardianPassword||u.password,...args},status)
     revision=r.revision??revision
     return r
   }
   return {a,u,change,state}
 }
 return {client,learner,op,home,dir,restoreJournal,stop,start:async()=>{portal=await createPortal(opt)},operators,save}
}
const move=(c,ticket,action,previous='handling',code=200)=>c(desk,{action,previous,ticket,confirmed:true},code)
const work=(c,b,n)=>c(route,b,n)
const open=async(c,change,kind)=>{
 const t=(await change('request',{kind})).tickets.find(t=>t.kind===kind)
 await move(c,t.id,'handling','open')
 return t.id
}
test('P2 岗位隔离、投诉、双人审批、一次加密领取与撤销',async t=>{
 const f=await fixture(t)
 const admin=await f.op('admin'),service=await f.op('support'),reviewer=await f.op('privacy'),tech=await f.op('technical'),finance=await f.op('finance'),reader=await f.op('reader')
 const {a,change,u,state}=await f.learner({...signup(),modelPlan:'official'})
 for(const c of [a,reader,tech,finance])await work(c,{action:'queue'},403)
 await service(desk,{action:'list'},403);await service('/bos/api/overview',{},403)
 await work(tech,{action:'status'})
 const order={action:'order',order:state.orders[0].id,purpose:'reconcile'}
 const paid=await work(finance,order)
 assert.deepEqual(Object.keys(paid.order).sort(),['amount','id','paid','reconciled','refunded','status'])
 await work(admin,order,403)
 const complaint=await open(admin,change,'appeal')
 const details={action:'lookup',ticket:complaint,purpose:'identity'}
 const result=await work(service,details)
 assert.ok(result.masked&&!JSON.stringify(result).includes(u.login)&&!result.edition)
 await work(service,{...details,student:state.actor},422)
 await work(tech,details,403)
 await move(admin,complaint,'resolved')
 await work(service,details,409)
 const ticket=await open(admin,change,'copy')
 const apply={action:'apply',scope:'export',ticket,purpose:'fulfil',confirmed:true}
 const {grant}=await work(admin,apply)
 const approve={action:'approve',grant,confirmed:true}
 await work(admin,approve,403)
 await work(service,approve,403)
 await work(reviewer,approve)
 const key=randomBytes(32),redeem={action:'redeem',grant,confirmed:true,key:key.toString('hex')}
 await work(service,redeem,403)
 const {encrypted:e}=await work(admin,redeem)
 assert.ok(!JSON.stringify(e).includes(u.login))
 const body=Buffer.from(e.body,'base64'),d=createDecipheriv('aes-256-gcm',key,Buffer.from(e.iv,'base64'))
 d.setAuthTag(body.subarray(-16))
 const profile=JSON.parse(Buffer.concat([d.update(body.subarray(0,-16)),d.final()]))
 assert.equal(profile.school,u.school);assert.equal(profile.login,u.login)
 assert.ok(!JSON.stringify(profile).includes(u.password))
 await work(admin,redeem,409)
 const g=await work(service,{...apply,scope:'identity',purpose:'identity'})
 await work(admin,{...approve,grant:g.grant})
 await change('cancel',{ticket})
 await work(service,{action:'redeem',confirmed:true,grant:g.grant},409)
 const queue=await work(admin,{action:'queue'})
 assert.ok(queue.denied.length&&queue.audit.length)
 for(const x of [u.school,u.login,u.password,key.toString('hex')])assert.ok(!JSON.stringify(queue).includes(x))
})
test('P2 未授权儿童信息和安全事件，停止处理、核验、删除、通知与回执',async t=>{
 const f=await fixture(t),admin=await f.op('admin')
 const {a,change,u}=await f.learner({...signup(),ageBand:'under14',declaredAs:'guardian',childConsent:true,guardianPassword:id()})
 await a('agentModel',{action:'save',revision:0,confirmed:true,key:randomBytes(24).toString('hex')})
 await a('state');await a('agentSend',{text:'待清理的对话',request:id(),version:0})
 const dispute=await open(admin,change,'guardian')
 await a('agentSend',{text:'停止',request:id()},403)
 await change('purposes',{ai:true,photo:true},409)
 await move(admin,dispute,'resolved')
 const ticket=await open(admin,change,'delete')
 await move(admin,ticket,'resolved','handling',422)
 await move(admin,ticket,'verified')
 const erase={ticket,confirm:'确认删除学习资料'}
 await change('erase',{...erase,proof:u.password},422)
 await change('erase',{...erase,ticket:id()},409)
 const after=await change('erase',erase)
 assert.ok(!after.school&&!after.ai&&after.city===u.city)
 assert.ok((await a('state')).modelAccess.configured)
 await change('erase',erase,409)
 const task=step=>({ticket,action:'disposal',confirmed:true,step})
 await work(admin,task('ack'),409);await work(admin,task('sent'));await work(admin,task('ack'))
 await work(admin,task('retired'),409)
 assert.equal((await change('read')).tickets.find(x=>x.id===ticket).processor,'ack')
})
test('P2 恢复真实隔离磁盘快照，补清资料、密钥和授权，保留另一学习号；超时及清理',async t=>{
 const f=await fixture(t,true),{a,change,state}=await f.learner(),other=await f.learner()
 const admin=await f.op('admin')
 await a('agentModel',{action:'save',revision:0,confirmed:true,key:randomBytes(24).toString('hex')})
 await a('state');await a('agentSend',{text:'旧备份中的合成会话',request:id(),version:0})
 const ticket=await open(admin,change,'copy')
 const {grant}=await work(admin,{action:'apply',purpose:'identity',scope:'identity',ticket,confirmed:true})
 await f.stop()
 const before=join(f.home,'backup')
 await cp(f.dir,before,{recursive:true})
 await f.start()
 await a('state')
 await a('agentModel',{action:'remove',revision:1,confirmed:true})
 assert.ok(!(await a('state')).modelAccess.configured)
 const ops=await f.op('admin')
 const deletion=await open(ops,change,'delete')
 await move(ops,deletion,'verified')
 await change('erase',{ticket:deletion,confirm:'确认删除学习资料'})
 await f.stop()
 const db=await database(before,{study:true}),life=lifecycle(db,f.restoreJournal)
 t.after(async()=>{await life.stop();await db.close()})
 const n=async sql=>(await db.tx(q=>q.one(sql,state.actor))).n
 assert.equal(await n('SELECT count(*)::int n FROM solo_turns WHERE student=$1'),1)
 const now=Date.now(),[operator]=f.operators
 await assert.rejects(db.tx(q=>casework(q,operator.id,'privacy',{action:'approve',confirmed:true,grant},now+day+1,()=>true)),{bosStatus:409})
 await life.install()
 for(const table of ['solo_turns','family_tutor_threads','family_tutor_calls'])assert.equal(await n('SELECT count(*)::int n FROM '+table+' WHERE student=$1'),0)
 assert.equal(await n('SELECT count(*)::int n FROM solo_model_access WHERE student=$1 AND (encrypted IS NOT NULL OR personal OR hint IS NOT NULL)'),0)
 assert.equal(await n("SELECT count(*)::int n FROM learner_preferences WHERE student=$1 AND (school<>'' OR ai OR photo)"),0)
 assert.equal(await n('SELECT count(*)::int n FROM sessions WHERE actor=$1'),0)
 assert.equal((await db.tx(q=>q.one('SELECT school FROM learner_preferences WHERE student=$1',other.state.actor))).school,other.u.school)
 await db.tx(async q=>{
   await q.run("INSERT INTO family_scans(space,student,grade,request,actor,digest,subject,created,state) VALUES($1,$2,7,$3,$2,'digest','英语',$4,'failed')",state.space,state.actor,id(),now-9*day)
   assert.equal((await sweep(q,now)).scans,1)
   assert.equal((await sweep(q,now)).scans,0)
   const first=await q.one('SELECT count(*)::int n FROM sessions')
   assert.ok(first.n>0)
   assert.ok((await sweep(q,now+365*day)).sessions>0)
   assert.equal((await q.one('SELECT count(*)::int n FROM sessions')).n,0)
 })
 await life.stop();await life.install()
 assert.equal(await n('SELECT count(*)::int n FROM learner_permissions WHERE student=$1 AND event=\'restore\''),3)
 for(const name of await readdir(f.restoreJournal)){
   const raw=await readFile(join(f.restoreJournal,name),'utf8')
   for(const x of ['合成','schoolName',other.u.login,'encrypted'])assert.ok(!raw.includes(x))
 }
 await writeFile(join(f.restoreJournal,'incomplete'),'incomplete')
 await assert.rejects(life.install(),/Unexpected restore guard/)
})
