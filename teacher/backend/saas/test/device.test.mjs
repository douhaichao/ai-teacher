import test from 'node:test'
import assert from 'node:assert/strict'
import {id} from '../db.mjs'
import {makeOperator} from '../../../bos/server/auth.mjs'
import {Readable} from 'node:stream'
import {randomBytes} from 'node:crypto'
import {mkdtemp,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createPortal} from '../portal.mjs'
import {site} from '../live/payments.mjs'
import {legalVersion} from '../catalog.mjs'

const issue=(preview,plan='month')=>({action:'issue',login:preview.login,request:preview.request,
 preview:preview.preview,plan,reason:"gift",confirmed:true})
import {rm} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {openPilot} from '../app.mjs'
import {soloTutor} from '../solo/tutor.mjs'
import {reviewPlan} from '../../../frontend/web/device-quiz.mjs'
import {solutionGuide} from '../agent/teaching-mode.mjs'

test('个人学习号启动不读取本地固定分级题库或已挂载的资料包',async t=>{
  const library={get packs(){assert.fail('不应读取预制题包')}}
  const portal=await createPortal({solo:{device:true,master:randomBytes(32),send:()=>assert.fail()},
    study:{gradeBank:'not-mounted/bank.json',personalized:true,individual:true,localChallenges:true},library})
  t.after(()=>portal.close())
  assert.equal(portal.continuity().subscription,'solo-v1')
  assert.deepEqual(portal.continuity().grades,{reason:'disabled'})
})

test('复测优先于高频错题，练过的等待到期，跨学科同名考点分开处理',()=>{
  const tracks=[
    {subject:'数学',name:'比较',phase:'mastered'},
    {subject:'英语',name:'比较',phase:'retest',due:5,misses:1},
    {subject:'语文',name:'词义',phase:'waiting',due:12,misses:6},
    {subject:'数学',name:'移项',phase:'practice',next:7,misses:2},
    {subject:'数学',name:'相反数',phase:'practice',next:8,misses:4},
    {subject:'数学',name:'数轴',phase:'practice',next:10,misses:9}]
  const p=reviewPlan(tracks,9)
  assert.deepEqual(p.review,[{subject:'英语',name:'比较'},{subject:'数学',name:'相反数'}])
  assert.deepEqual(p.exclude.map(x=>x.name),['比较','词义','数轴'])
  assert.deepEqual(reviewPlan(tracks,9,'数学').skills,['相反数','移项'])
})
test('个人学习模式只允许学生身份登录，旧家长不能凭原密码登录',async t=>{
  const hooks={}
  const app=await openPilot({hooks,library:{packs:new Map()}})
  t.after(()=>app.close())
  const old={login:'former_owner',password:id()}
  await app.call('register',{...old,consent:true,label:'旧版',kind:'family',quantity:1})
  assert.ok((await app.call('login',old)).sid)
  hooks.solo=await soloTutor(app,{send:async()=>assert.fail('登录不应调用模型')})
  hooks.device={}
  await assert.rejects(app.call('login',old),{status:401})
  const learner={login:'personal_learner',password:id()}
  await app.call('register',{...learner,kind:'family',label:'个人',solo:true,simple:true,
    termsConsent:true,privacyConsent:true,legalVersion,consent:true,confirmPassword:learner.password})
  assert.ok((await app.call('login',learner)).sid)
})
test('本机资料 · 账号、赠送、临时转发与存储边界',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'gift-')),operatorFile=join(dir,'ops.json')
  const admin={login:'admin',password:id()},reader={login:'reader',password:id()}
  const operators=[await makeOperator(admin.login,admin.password,true),await makeOperator(reader.login,reader.password,true)]
  const save=()=>writeFile(operatorFile,JSON.stringify({enabled:true,operators}))
  await save()
  const log=[]
  const send=async input=>{
    log.push(input)
    const out=input.max_tokens===7500?
      {items:[{no:'1',prompt:'22+15',subject:'数学',answer:'32',key:'37',visibility:'legible',signal:'cross',why:'进位',proof:'加法',skill:'整数加法'}]}:
      input.max_tokens===600?{answers:[0]}:input.max_tokens===1580?{items:[{subject:'数学',skill:'加法',prompt:'2+2',options:['4','2','3','5'],answer:0,why:'加二'}]}:{reply:'这是一次临时回复'}
    return {choices:[{message:{content:JSON.stringify(out)}}],usage:{prompt_tokens:2,completion_tokens:1}}
  }
  const pg=join(dir,'pg')
  let portal=await createPortal({dir:pg,publicSite:{origin:site,profiles:true,operatorFile,secret:randomBytes(32).toString('hex')},
     solo:{device:true,send,master:randomBytes(32),personalProvider:()=>send},library:{packs:new Map()}})
  let closed=false
  t.after(async()=>{if(!closed)await portal.close();await rm(dir,{recursive:true})})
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
  const ops=client(),u=client(),path='/bos/api/gift',login='solo_device',password=id().slice(0,6)
  const signup={login,consent:true,password,confirmPassword:password,legalVersion,termsConsent:true,privacyConsent:true,simple:true,solo:true}
  await u('register',{...signup,password:password.slice(0,5),confirmPassword:password.slice(0,5)},422)
  await u('register',{...signup,grade:7},422)
  await u('register',signup)
  const s=await u('state')
  assert.ok(s.device&&!s.period&&!s.legacy&&s.grade===null)
  const req=()=>({billing:'official',request:id(),edition:legalVersion,confirmed:true,grade:7})
  const body={...req(),text:'不允许入库的问题'}
  await u('agentSend',body,403)
  for(const key of ['setupLearner','agentDraft','agentMemory','agentSheetStart','setGrade'])await u(key,{grade:7},403)
  await u('agentPrivacy',{action:'profile'},403)
  await u('agentPrivacy',{action:'archive',confirmed:true,proof:password},403)
  await ops('login',admin)
  await ops('/bos/api/access')
  const preview=await ops(path,{action:'lookup',login})
  await ops(path,issue(preview,'year'))
  const after=await u('state')
  assert.equal(after.aiPolicy.count,12)
  assert.equal(after.gifts.length,1)
  assert.equal(after.orders.length,0)
  await u('agentSend',{...body,model:'bad'},422)
  await u('agentSend',{...body,confirmed:false},422)
  assert.equal(log.length,0)
  assert.equal((await u('agentSend',body)).answer,'这是一次临时回复')
  assert.ok(log[0].messages[0].content.includes(solutionGuide))
  await u('agentSend',body,409)
  const scan=await u('agentScan',{...req(),source:'不允许入库的原卷 22+15=32'})
  assert.equal(scan.records[0].status,'miss')
  const quiz=await u('agentSheetQuiz',{...req(),text:'出一道加法',mode:'daily',count:1,skills:['整数加法']})
  assert.equal(quiz.items[0].answer,0)
  assert.equal(log.length,4)
  assert.ok(log.slice(1).every(call=>!call.messages[0].content.includes(solutionGuide)))
  const personalKey=id()
  await u('agentModel',{...req(),billing:'personal',personalKey,action:'save'})
  const context=[{role:'user',text:'小明有24张彩纸，送出四分之一，还剩多少张？只给提示。'},
    {role:'assistant',text:'送出一份还剩几份？'}]
  for(const text of ['请直接告诉我答案','不要告诉我答案，再给一点提示']){
    await u('agentSend',{...req(),billing:'personal',personalKey,context,text,focus:'逐步提示'})
    const [system,user]=log.at(-1).messages
    assert.equal(system.content,log[0].messages[0].content)
    const turn=JSON.parse(user.content)
    assert.equal(turn.当前问题,text)
    assert.deepEqual(turn.对话,[['学生',context[0].text],['老师',context[1].text]])
  }
  const final=await u('state')
  assert.equal(final.aiBalance.calls,4)
  assert.equal(final.grade,null)
  const v=client()
  await v('register',{...signup,login:'solo_other'})
  const separate=await v('state')
  assert.ok(!separate.period&&separate.actor!==after.actor&&separate.space!==after.space)
  await v('agentSend',{...body,request:id()},403)
  await v('logout')
  await u('logout')
  await portal.close();closed=true
  const db=await PGlite.create(pg)
  try{
    for(const table of ['learner_preferences','family_quiz_region','solo_turns','family_scans','family_quiz_runs','family_sheets','family_tutor_threads','solo_model_access','learner_schedule','family_agents']){
      assert.equal((await db.query('SELECT 1 FROM '+table)).rows.length,0,table)
    }
    const usage=(await db.query('SELECT * FROM usage')).rows
    assert.equal(usage.length,4)
    assert.ok(usage.every(t=>t.cost>0))
    assert.equal((await db.query('SELECT grade FROM members')).rows[0].grade,null)
    const dump=await db.dumpDataDir('none')
    const bytes=Buffer.from(await dump.arrayBuffer())
    for(const v of [body.text,'这是一次临时回复','不允许入库的原卷',personalKey])assert.equal(bytes.includes(Buffer.from(v)),false)
    // Simulate a legacy learner in the isolated fixture, restart in device mode.
    await db.query("UPDATE members SET grade=7,label='legacy' WHERE actor=$1",[after.actor])
    await db.query("INSERT INTO solo_turns(space,student,grade,chat,turn,submission,question,reply,created) VALUES($1,$2,7,$3,$4,'old','prior prompt','answer',1)",[after.space,after.actor,id(),id()])
  }finally{await db.close()}
  portal=await createPortal({dir:pg,publicSite:{origin:site,profiles:true,operatorFile,secret:randomBytes(32).toString('hex')},
     solo:{device:true,send,master:randomBytes(32)},library:{packs:new Map()}})
  closed=false
  await u('login',{login,password})
  const old=await u('state')
  assert.ok(old.legacy&&old.grade===null&&!JSON.stringify(old).includes('prior prompt'))
  await u('agentPrivacy',{action:'archive',proof:id(),confirmed:true},422)
  const copy=await u('agentPrivacy',{action:'archive',proof:password,confirmed:true})
  assert.equal(copy.history[0].question,'prior prompt')
  assert.ok(!JSON.stringify(copy).includes('verifier'))
  await v('login',{login:'solo_other',password})
  await v('state')
  await v('agentPrivacy',{action:'archive',proof:password,confirmed:true,student:after.actor},403)
  await u('agentDraft',{text:'disallowed'},403)
  const updated=id().slice(0,6)
  await u('agentPrivacy',{action:'credentials',proof:password,previousLogin:login,newLogin:login,newPassword:updated})
  await u('logout')
  await u('login',{login,password:updated})
  assert.equal((await u('state')).actor,after.actor)
})
