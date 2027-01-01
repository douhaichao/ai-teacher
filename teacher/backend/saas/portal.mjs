import {current as deployment} from './live/deployment.mjs'
import {join} from 'node:path'
import {readSQL} from '../../sql.mjs'
import {existsSync} from 'node:fs'
import {readFile} from 'node:fs/promises'
import {gmail} from './gmail.mjs'
import {openPilot} from './app.mjs'
import {hash} from './db.mjs'
import {check} from './validation.mjs'
import {deepTutor,cookieValue} from './native.mjs'
import {shareLinks} from './sharing.mjs'

const files=new Map([
  ['/appearance.mjs',['web/appearance.mjs','text/javascript']],
  ...['device','device-store','device-quiz','device-key'].map(n=>['/'+n+'.mjs',['web/'+n+'.mjs','text/javascript']]),
  ['/ai-tutor',['web/ai-tutor.html','text/html']],
  ...['/','/invite','/device','/guardian','/withdraw'].map(p=>[p,['web/index.html','text/html']]),
  ['/term-poems.mjs',['web/term-poems.mjs','text/javascript']],
  ['/chat-agents.mjs',['web/chat-agents.mjs','text/javascript']],
  ['/family-teacher.mjs',['web/family-teacher.mjs','text/javascript']],
  ['/real-paper.mjs',['web/real-paper.mjs','text/javascript']],
  ['/agent-notebook.mjs',['web/agent-notebook.mjs','text/javascript']],
  ['/agent-sheets.mjs',['web/agent-sheets.mjs','text/javascript']],
  ['/family-teacher.css',['web/family-teacher.css','text/css']],
  ['/classroom.mjs',['web/classroom.mjs','text/javascript']],
  ['/classroom.css',['web/classroom.css','text/css']],
  ['/legal.css',['web/legal.css','text/css']],
  ['/learner.mjs',['web/learner.mjs','text/javascript']],
  ...['region-data','region-options','region-picker'].map(file=>['/'+file+'.mjs',['web/'+file+'.mjs','text/javascript']]),
  ['/pilot.css',['web/pilot.css','text/css']],
  ['/exams.mjs',['web/exams.mjs','text/javascript']],
  ['/follow.mjs',['web/follow.mjs','text/javascript']],
  ['/coach.mjs',['web/coach.mjs','text/javascript']],
  ['/worksheet.mjs',['web/worksheet.mjs','text/javascript']],
  ['/worksheet-format.mjs',['web/worksheet-format.mjs','text/javascript']],
  ['/worksheet.css',['web/worksheet.css','text/css']],
  ['/teacher.mjs',['web/teacher.mjs','text/javascript']],
  ['/grade-desk.mjs',['web/grade-desk.mjs','text/javascript']],
  ['/paper.mjs',['web/paper.mjs','text/javascript']],
  ['/lessons.mjs',['web/lessons.mjs','text/javascript']],
  ['/promotion.js',['web/promotion.js','text/javascript']],
  ['/pilot.mjs',['web/pilot.mjs','text/javascript']],
  ['/reading-work.mjs',['web/reading-work.mjs','text/javascript']],
  ['/catalog.mjs',['catalog.mjs','text/javascript']],
  ['/mark.svg',['web/mark.svg','image/svg+xml']],
  ['/cottage.png',['../ui/cottage.png','image/png']],
  ['/kitten.png',['../pet/public/welcome.png','image/png']]
])
async function body(req,max=65536){
  const chunks=[]
  let size=0
  for await(const chunk of req){
    size+=chunk.length;check(size<=max,413,'请求过长');chunks.push(chunk)
  }
  const value=JSON.parse(Buffer.concat(chunks).toString('utf8'))
  check(value&&typeof value==='object'&&!Array.isArray(value),400,'请求格式错误')
  return value
}
import {protectedWork} from './study/exam-guard.mjs'
import {coachOptions} from './study/rollout.mjs'
export async function createPortal({dir,api,workspace=null,deviceModel=null,legacy=null,registration=true,send=null,fixture=false,classroomOptions=null,library=null,tutor=null,publicSite=null,study=null,solo=null,opsFile=null,opsHome=null,editorial=null,mail=dir&&api&&!fixture?gmail(dir):null}={}){
  const device=!!solo&&(solo.device===true||!!api&&!fixture)
  const hooks={managed:!!workspace,online:!!publicSite,soloStore:!!solo}
  // The integrated local family portal opts in. Public deployments require an explicit rollout.
  if(study===null&&dir&&api&&!publicSite&&!fixture&&process.env.FAMILY_STUDY!=='0')
    study={...(process.env.FAMILY_PERSONALIZED==='0'?{}:coachOptions()),release:process.env.FAMILY_LESSON_RELEASE,
      gradeBank:process.env.FAMILY_GRADE_BANK??(process.env.FAMILY_PAPERS&&join(process.env.FAMILY_PAPERS,'grade-practice','bank.json')),
      personalized:true,individual:true,localChallenges:true,guardOnly:process.env.FAMILY_PERSONALIZED==='0'||process.env.FAMILY_INDIVIDUAL==='0'}
  // Only a local, linked guardian may explicitly use the active classroom profile.
  // Never fall through an operator's allowlist to another model.
  if(study&&!study.model&&dir&&api&&!publicSite&&!fixture&&process.env.FAMILY_CLASSROOM!=='0'&&process.env.FAMILY_SUPPLEMENT!=='0'){
    const {localProvider}=await import('./classroom/ark.mjs')
    const provider=await localProvider(process.env.FAMILY_HOME,{supplement:true})
    if(provider)study={...study,localSupplement:provider}
  }
  if(!publicSite&&!fixture&&api&&dir&&study?.individual&&!study.reasonQuota){
    const {quotaStore,quotaConnection}=await import('./cloud/reason-quota.mjs')
    const source=process.env.DT_REASON_MYSQL_TUNNEL?'rds-ssh':process.env.DT_REASON_MYSQL_FILE?'pipe':'tls'
    study={...study,reasonQuota:{...quotaStore(()=>quotaConnection()),source}}
  }
  // Device learners generate and verify on demand, even when old catalogs are mounted.
  if(device){
    library=null
    if(study)study={...study,gradeBank:null,localChallenges:false,papersOn:false,periodic:false}
  }
  const app=await openPilot({dir,send,mail,library,hooks,tutor,study,...(device?{papers:null}:{})}),attempts=new Map()
  if(!fixture&&!publicSite&&api&&dir&&process.env.FAMILY_AGENT!=='0'&&process.env.FAMILY_HOME&&existsSync(join(process.env.FAMILY_HOME,'family','teacher-bridge.key'))){
    const {agents,localAgent}=await import('./agent/local.mjs')
    hooks.agent=await agents(app,localAgent(api,process.env.FAMILY_HOME),Date.now,
      {send:study?.localSupplement??study?.model?.send,quota:study?.reasonQuota})
  }
  let legalPage
  if(!publicSite&&solo)legalPage=(await import('./live/legal.mjs')).legalPage
  if(publicSite&&(solo||publicSite.agreements)){
    if(workspace&&publicSite.restoreJournal){
      const {prepareFirstJournal}=await import('./live/lifecycle.mjs')
      await prepareFirstJournal(app.db,publicSite.restoreJournal)
    }
    const legal=await import('./live/legal.mjs')
    hooks.acceptLegal=await legal.registrationPolicy(app.db,!!solo)
    legalPage=legal.legalPage
    if(solo&&publicSite.profiles){
      const {learnerCenter}=await import('./live/profile.mjs')
      hooks.profiles=await learnerCenter(app.db,hooks.acceptLegal,publicSite.restoreJournal,{practice:!device&&publicSite.practice===true})
    }
  }
  const agent=hooks.agent
  if(solo){
    const {soloTutor}=await import('./solo/tutor.mjs')
    const provider=solo.send??(!publicSite?study?.localSupplement:null)
    const {secretFor}=await import('./solo/key-store.mjs')
    const master=solo.master??await secretFor({dir,desktop:!publicSite&&api&&!fixture})
    if(publicSite&&!provider&&!master)throw Error('Solo model needs explicit configuration')
    if(device){
      const {deviceTutor}=await import('./solo/device.mjs')
      hooks.device=await deviceTutor(app.db,{deviceModel,legacyLogin:legacy,managed:!!workspace,official:provider,personal:solo.personalProvider,profiles:hooks.profiles})
    }
    hooks.solo=await soloTutor(app,{send:provider,master,profiles:hooks.profiles,provider:solo.personalProvider,sandbox:!publicSite&&!workspace},!!agent)
  }
  if(workspace)await app.db.tx(async q=>q.exec(await readSQL('postgresql/08-managed.sql')))
  await hooks.profiles?.install()
  const tick=()=>agent.tick().catch(()=>console.warn('family: daily preparation deferred'))
  const dailyClock=agent&&!device?setInterval(tick,10*60*1000).unref():null
  if(dailyClock)await tick()
  let desk
  // Keep the public family classroom isolated from the desktop tools and individual accounts.
  if(publicSite&&classroomOptions&&!device){
    const {classroom}=await import('./live/family-classroom.mjs')
    desk=await classroom(app,{...classroomOptions,library})
    hooks.classroom=true
  }
  if(!device&&!publicSite&&(api||fixture||classroomOptions)&&process.env.FAMILY_CLASSROOM!=='0'){
    const {classroom}=await import('./classroom/store.mjs')
    const {localProvider}=await import('./classroom/ark.mjs')
    const {localVoices}=await import('./classroom/voices.mjs')
    desk=await classroom(app,{voice:localVoices(),provider:api&&!fixture?await localProvider(process.env.FAMILY_HOME):null,...classroomOptions})
  }
  let pay
  if(publicSite){
    const {payments,site}=await import('./live/payments.mjs')
    if(fixture||api||opsFile||opsHome||publicSite.origin!==site)throw Error('Unsafe public configuration')
    pay=payments(app.db,publicSite.secret,publicSite.send,Date.now,hooks.device?{allowed:hooks.device.purchase}:hooks.profiles)
  }
  let bos
  const opsPath=p=>p==='/bos'||p.startsWith('/bos/')
  const operatorFile=publicSite?publicSite.operatorFile:opsFile
  if(operatorFile){
    try{
      const {createBos}=await import('../../bos/server/index.mjs')
      bos=hooks.bos=await createBos({promotionFile:publicSite?.promotionFile,file:operatorFile,profiles:hooks.profiles,mastery:!!agent||!!solo,solo:!!solo,official:!!hooks.solo?.official,editorial,reasonQuota:publicSite?null:study?.reasonQuota,localTutor:!publicSite&&study?.individual===true&&!study.guardOnly&&study.personalized===true&&study.newRounds!==false,home:opsHome,db:app.db,packs:library?.packs,catalog:library?.reporting,origin:publicSite?.origin})
    }catch{console.warn('运营模块未启用，请检查当前部署的授权文件及账号冲突')}
  }
  if(workspace)await workspace({db:app.db,profiles:hooks.profiles,bos,official:solo?.send})
  const cookie=publicSite?'__Host-dt':fixture?'family_test':workspace?'teacher_session':'family_session'
  function writeCookies(res,sid,token,device=agent?.clear){
    const attrs=value=>'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+(value?43200:0)
    if(workspace&&!publicSite){
      res.setHeader('Set-Cookie',[cookie+'='+sid+attrs(sid)])
      return
    }
    res.setHeader('Set-Cookie',publicSite?[cookie+'='+sid+attrs(sid)+'; Secure']:[cookie+'='+sid+attrs(sid),'dt_token='+token+attrs(token),...(device?[device]:[])])
  }
  async function nativeAllowed(req,reader=false){
    const token=cookieValue(req,'dt_token'),sid=cookieValue(req,cookie)
    if(!token||!sid)return false
    return app.db.tx(async q=>{
      const member=await q.one(`SELECT s.space,s.actor,m.role FROM sessions s JOIN members m ON (s.space,s.actor)=(m.space,m.actor)
      JOIN accounts a ON a.id=s.actor WHERE s.digest=$1 AND s.native_digest=$2 AND s.expires>$3
      AND a.native_id IS NOT NULL AND m.revoked IS NULL`,hash(sid),hash(token),Date.now())
      return !!member&&(!device||member.role==='student')&&!await protectedWork(q,member,reader)
    })
  }
  function consumeAttempt(key,ip,max){
    const ts=Date.now(),bucket=pay?key+':'+ip:key
    if(pay&&attempts.size>=5000)for(const [k,a] of attempts)if(a.at(-1)<=ts-60000)attempts.delete(k)
    if(pay)check(attempts.size<5000||attempts.has(bucket),429)
    const recent=(attempts.get(bucket)||[]).filter(t=>t>ts-60000)
    check(recent.length<max,429,'操作频繁，请稍后再试')
    attempts.set(bucket,[...recent,ts])
  }
  async function handle(req,res,p){
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'self'; frame-ancestors 'none'; form-action 'self'; connect-src 'self'; media-src "+(study||desk||solo||agent?"blob:":"'none'")+(pay?"; img-src 'self' https://*.xunhupay.com https://*.dpweixin.com https://xunhupay.com https://dpweixin.com":""))
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    const json=(code,obj)=>{
      res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(obj))
    }
    try{
      const session=cookieValue(req,cookie)
      if(pay&&p==='/internal/deeptutor/paid'){
        check(req.method==='POST'&&req.headers['content-type']==='application/json',403)
        const chunks=[]
        let size=0
        for await(const chunk of req){size+=chunk.length;check(size<4096,413);chunks.push(chunk)}
        const result=await pay.notify(Buffer.concat(chunks).toString('utf8'),req.headers)
        res.writeHead(200,result.headers);return res.end(result.payload)
      }
      if(opsPath(p))return bos?await bos.handle({req,res,p,sid:session,body,json,writeCookies}):json(404,{error:'未开放'})
      if(device&&['/invite','/device','/guardian','/withdraw'].includes(p)){
        res.writeHead(302,{Location:'/#login','Cache-Control':'no-store'});return res.end()
      }
      if(p==='/'&&req.method==='GET'&&bos?.resolve(session)){res.writeHead(302,{Location:'/bos'});return res.end()}
      if(legalPage&&['GET','HEAD'].includes(req.method)&&['/terms','/privacy','/children'].includes(p)){
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','X-Robots-Tag':'noarchive'})
        return res.end(req.method==='GET'?legalPage(p):undefined)
      }
      if((p==='/robots.txt'||p==='/sitemap.xml')&&['GET','HEAD'].includes(req.method)){
        const robot=p==='/robots.txt'
        res.writeHead(200,{'Content-Type':(robot?'text/plain':'application/xml')+'; charset=utf-8'})
        const policy=publicSite?'User-agent: *\nAllow: /\nDisallow: /bos\nDisallow: /v1/\nDisallow: /internal/\nDisallow: /invite\nDisallow: /device\nSitemap: '+(publicSite?.origin||'')+'/sitemap.xml\n':'User-agent: *\nDisallow: /\n'
        const pages=publicSite?['/','/ai-tutor']:[]
        const xml='<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+pages.map(url=>'<url><loc>'+(publicSite?.origin||'')+''+url+'</loc></url>').join('')+'</urlset>'
        return res.end(req.method==='HEAD'?undefined:robot?policy:xml)
      }
      if(files.has(p)&&['GET','HEAD'].includes(req.method)){
        if(!publicSite||(!['/','/ai-tutor'].includes(p)&&files.get(p)[1]==='text/html'))res.setHeader('X-Robots-Tag','noindex')
        const [file,mime]=files.get(p)
        const asset=publicSite&&classroomOptions&&['/classroom.mjs','/classroom.css'].includes(p)?'live'+p:file
        let data=p==='/promotion.js'&&!bos?.view?'':await readFile(new URL(asset.startsWith('web/')?'../../frontend/'+asset:asset,import.meta.url))
        if (mime === 'text/html' || ['/pilot.mjs','/learner.mjs','/promotion.js'].includes(p)) {
          data = data.toString('utf8').replaceAll('__TEACHER_ORIGIN__', publicSite?.origin || '')
            .replaceAll('__TEACHER_CONTACT__', publicSite ? deployment.email : '')
        }
        res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'})
        if(req.method==='HEAD')return res.end()
        if(p==='/'&&workspace){
          const mode=publicSite?'public':'local'
          return res.end(data.toString('utf8').replace('<body>',`<body data-teacher="${mode}" data-register="${registration}">`))
        }
        return res.end(data)
      }
      check(/^\/v1\/[a-zA-Z]+$/.test(p),404,'没有这个入口')
      const origin=publicSite?.origin||'http://'+req.headers.host
      check(req.method==='POST'&&req.headers.origin===origin&&req.headers['content-type']==='application/json',403)
      const key=p.slice(4)
      const privateView=req.headers.dnt==='1'||req.headers['sec-gpc']==='1'
      if(key==='promotion'){
        check(!!bos?.view,404)
        consumeAttempt(key,req.headers['x-real-ip']||'local',100)
        const data=await body(req,100)
        check(bos.validVisit(data?.visit)&&Object.keys(data).length===1,422)
        if(!privateView)await bos.view(data.visit)
        return json(200,{ok:true})
      }
      if(pay||workspace)check(!['simulate','refund','setupGmail','approve','withdraw','demo','persona','createSpace','advice'].includes(key))
      check(!['createSpace','persona','demo'].includes(key)||fixture&&key!=='createSpace',403,'请使用个人学习号注册')
      if(['register','join','approve','withdraw','login','createChild','resetChild','preview','setupGmail','signupCode'].includes(key)){
        consumeAttempt(key,req.headers['x-real-ip'],key==='setupGmail'?5:20)
      }
      const sid=cookieValue(req,cookie)
      const individual=sid&&hooks.solo&&await hooks.solo.owns(sid)
      if(device&&!individual){
        check(!['invite','join','approve','withdraw','preview','device','switch','createChild','resetChild','setupGmail','resend','revoke','retain','unlinkDevice','logoutChild'].includes(key),403,'请使用个人学习号。')
        if(sid&&!['register','login','logout','signupOptions'].includes(key)){
          const retired=await app.db.tx(q=>q.one(`SELECT 1 FROM sessions s JOIN members m ON (s.space,s.actor)=(m.space,m.actor)
            WHERE s.digest=$1 AND m.role='owner'`,hash(sid)))
          check(!retired,401,'请使用个人学习号重新登录。')
        }
      }
      if(device&&publicSite&&!individual)check(['register','login','logout','state','probe','signupOptions'].includes(key),403,'请使用个人学习号。')
      if(individual&&device)check(['state','probe','login','logout','signupOptions','order','cancelOrder','checkout','paymentStatus','claimBonus','agentPrivacy','agentSend','agentSheetQuiz','agentScan','agentModel'].includes(key)||!pay&&key==='simulate',403,'学习资料已改为保存在本机，请刷新页面。')
      if(individual&&!key.startsWith('agent')){
        check(['setupLearner','learnerAccount','state','probe','login','logout','signupOptions','order','checkout','paymentStatus','claimBonus','cancelOrder','simulate','setGrade'].includes(key),403,'个人学习号不支持该操作。')
        if(['order','checkout','simulate'].includes(key))check(hooks.solo.official,503,'当前部署未启用官方服务。')
        if(!device&&!['login','logout','state','probe'].includes(key))check(!await hooks.solo.locks(sid),423,'请先交卷。')
      }
      if(!individual&&agent&&sid&&!key.startsWith('agent')&&!['state','probe','logout','login','signupOptions','register','signupCode'].includes(key))
        check(!await agent.locks(sid),423,'请先完成正式卷，交卷后恢复。')
      if(key.startsWith('reading'))check(!pay&&await nativeAllowed(req,true),403,'请从家庭学习入口重新登录，或先完成独立测评。')
      if(key==='worksheetDraft'){
        check(!pay&&study&&sid,403)
        const who=await app.call('probe',{},sid,req.headers['x-session-stamp'])
        check(who.worksheetAI===true,403,'豆包出卷暂不可用')
      }
      if(key==='lessonUpload'){
        check(study&&sid,403)
        const who=await app.call('probe',{},sid,req.headers['x-session-stamp'])
        check(who.upload===true,403)
      }
      if(key==='agentModel'){
        check(individual,403)
        check(publicSite?publicSite.origin.startsWith('https://'):/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host),403,'请使用本机或 HTTPS 设置密钥。')
        consumeAttempt('solo.configure',req.headers['x-real-ip']||'local',15)
      }
      const input=await body(req,key==='agentModel'?1024:key==='lessonUpload'?9*1024*1024:['worksheetDraft','agentScan'].includes(key)?2500000:['assign','worksheetSubmit'].includes(key)?262144:65536)
      if(key==='learnerAccount'||key==='agentPrivacy'&&input.action==='credentials'){
        if(key==='learnerAccount')check(!publicSite,403)
        if(input.action==='credentials'){
          consumeAttempt('change.login',hash(sid),6)
          consumeAttempt('change.address',req.headers['x-real-ip']||'local',15)
          check(!bos?.reserved(String(input.newLogin).trim().normalize('NFKC').toLowerCase()),409,'该登录名不可用')
        }
      }
      if(device&&key.startsWith('agent')){
        check(individual,403)
        const address=req.headers['x-real-ip']||'local'
        consumeAttempt(key==='agentPrivacy'?'device.privacy':'solo.ai',address,key==='agentPrivacy'?20:60)
        if(key==='agentPrivacy')consumeAttempt('device.export',hash(sid),10)
        return json(200,await hooks.device.run(key,input,{sid,stamp:req.headers['x-session-stamp']}))
      }
      if(key==='agentPrivacy'){
        check(individual&&hooks.profiles,403)
        if(!['read','edition'].includes(input.action)){
          consumeAttempt('privacy.update',req.headers['x-real-ip']||'local',18)
          consumeAttempt('privacy.session',hash(sid),10)
        }
        const result=await hooks.profiles.request(input,{sid,stamp:req.headers['x-session-stamp']})
        if(['erase','finish'].includes(input.action))bos?.reset()
        return json(200,result)
      }
      if(key.startsWith('agent')){
        if(individual){
          if(['agentSend','agentScan','agentSheetQuiz'].includes(key)||key==='agentSheetPlan'&&input.confirmed===true)consumeAttempt('solo.ai',req.headers['x-real-ip']||'local',60)
          return json(200,await hooks.solo.run(key,input,{sid,stamp:req.headers['x-session-stamp'],modelRevision:req.headers['x-model-revision']??'0'}))
        }
        check(agent,404,'本机家庭教师服务尚未启动。')
        const o={sid,stamp:req.headers['x-session-stamp'],dt:cookieValue(req,'dt_token')}
        if(key==='agentResume'){
          consumeAttempt(key,'local',24)
          const grant=await agent.resume(req,sid)
          writeCookies(res,grant.sid,grant.dt,grant.header)
          return json(200,{ok:true})
        }
        if(key==='agentScan')consumeAttempt(key,'local',14)
        if(key==='agentSend')consumeAttempt(key,'local',30)
        if(key!=='agentStatus')await agent.checkDevice(o)
        return json(200,await agent.run(key,input,o))
      }
      if(!individual&&agent&&sid&&['state','probe'].includes(key))
        await agent.checkDevice({sid,dt:cookieValue(req,'dt_token')})
      if(key.startsWith('talk')){
        check(desk&&sid,403)
        return json(200,await desk.call(key,input,{sid,stamp:req.headers['x-session-stamp']}))
      }
      if(key==='claimBonus'){
        check(pay&&individual&&device)
        consumeAttempt('solo.claimBonus',hash(sid),20)
      }
      if(pay&&['checkout','paymentStatus','claimBonus'].includes(key))return json(200,await pay.order(key,input,sid,req.headers['x-session-stamp']))
      if((pay||workspace)&&['register','join','createChild'].includes(key)){
        check(!['admin','administrator','root','support','deeptutor'].includes(String(input.login).trim().normalize('NFKC').toLowerCase()),409,'该登录名不可用')
      }
      if(['login','register','join','createChild'].includes(key)&&bos?.reserved(input.login)){
        check(key==='login',409,'该登录名不可用')
        if(pay)consumeAttempt('bos.login',req.headers['x-real-ip'],5)
        const next=await bos.signIn(input,sid)
        await agent?.forget(req)
        writeCookies(res,next,'')
        return json(200,{ok:true,operations:true})
      }
      if(key==='register'){
        if(device)check(input.simple===true,422,'请刷新注册页面，个人资料只在设备上填写。')
        check((input.kind??'family')==='family'&&!input.role&&!input.is_admin,403,'请选择普通注册入口')
        if(solo)check(input.solo===true&&(input.simple===true||input.photoConsent===true),422,'请重新打开注册页，确认个人学习号的作业识别授权。')
        input.kind='family';input.label=solo?'我的学习':'我的家庭';input.quantity=1
      }
      const bridge=api?deepTutor(req,api,origin):key==='login'?legacy:null
      let response=await app.call(key,input,sid,req.headers['x-session-stamp'],bridge,key==='register'&&!privateView?req.headers['x-promo-visit']:null)
      if(['device','resend','invite'].includes(key))response=shareLinks(publicSite?.origin,response)
      if(!individual&&desk&&key==='state'&&(!publicSite||response.kind==='family'&&response.period)){
        response.classroom=true
        if(desk.paired)response.pairedTeachers=true
      }
      if(!individual&&desk?.observe&&['state','assign','practiceAssign','lessonFieldAssign','practiceOpen','practiceCheck','coachWords','coachWordDone'].includes(key))
        await desk.observe(key,response,input,{sid,stamp:req.headers['x-session-stamp']})
      if(pay&&key==='state')response.sharing=true
      if(Object.hasOwn(response,'sid')){
        bos?.drop(sid)
        const token=key==='switch'?cookieValue(req,'dt_token'):bridge?.cookie()||''
        const grant=await agent?.issued(req,response.sid,token,key==='login'&&input.trusted==='on')
        writeCookies(res,response.sid,token,grant?.header)
        return json(200,{ok:true,...(grant?.skipped?{skipped:true}:{})})
      }
      return json(200,response)
    }catch(e){
      if(!e.status&&!(e instanceof SyntaxError))console.error('family:',e.code||e.name)
      if(p==='/v1/logout'&&e.status===401){await agent?.forget(req);writeCookies(res,'','');return json(200,{ok:true})}
      return json(e.status??(e instanceof SyntaxError?400:500),{error:e.status?e.message:'未能完成请求，请刷新后再试',...(agent&&p==='/v1/state'&&e.status===401?{agent:true,renewable:!!cookieValue(req,'family_device')}:{})})
    }
  }
  const continuity=()=>publicSite?undefined:{...app.sourceStatus(),classroom:!!desk,...(solo?{subscription:'solo-v1'}:{}),...(agent?{agent:'s17.3-photo'}:{})}
  async function signOut(req,res){
    const sid=cookieValue(req,cookie)
    await app.db.tx(q=>q.run('DELETE FROM sessions WHERE digest=$1',hash(sid)))
    bos?.drop(sid)
    writeCookies(res,'','')
  }
  return {signOut,matches:p=>p==='/robots.txt'||p==='/sitemap.xml'||opsPath(p)||!!legalPage&&['/terms','/privacy','/children'].includes(p)||files.has(p)||p.startsWith('/v1/'),handle,nativeAllowed,continuity,close:async()=>{clearInterval(dailyClock);await hooks.profiles?.stop();await desk?.close();await bos?.close();await app.close()}}
}
