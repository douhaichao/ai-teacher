import {spawn} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createServer,request} from 'node:http'
import {readFile,mkdir} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {createPortal} from './backend/saas/portal.mjs'
import {cookieValue} from './backend/saas/native.mjs'
import {check} from './backend/saas/validation.mjs'
import {ark} from './backend/saas/advisor.mjs'
import {secretFor} from './backend/saas/solo/key-store.mjs'
import {quotaConnection,quotaStore} from './backend/saas/cloud/reason-quota.mjs'
import {site} from './backend/saas/live/payments.mjs'
import {models,sendCompletion} from './models.mjs'

const host='127.0.0.1'
const assets=new Map([['/account',['index.html','text/html']],['/account/app.mjs',['app.mjs','text/javascript']],
  ['/account/flow.mjs',['flow.mjs','text/javascript']],
  ['/account/preview.svg',['preview.svg','image/svg+xml']],
  ['/account/app.css',['app.css','text/css']],
  ['/account/workspace.css',['workspace.css','text/css']]])
const callback='/internal/deeptutor/paid'
const json=(res,status,data)=>{
  res.writeHead(status,{'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(data))
}
async function body(req,limit){
  check(req.headers['content-type']?.split(';')[0]==='application/json',415)
  let size=0
  const chunks=[]
  for await(const chunk of req){
    size+=chunk.length
    check(size<=limit,413,'请求过大')
    chunks.push(chunk)
  }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{check(false,400)}
}
function redirect(res,path){
  res.writeHead(303,{Location:path,'Cache-Control':'no-store'})
  res.end()
}
function fail(res,error,openai=false){
  if(res.headersSent)return res.destroy()
  const message=error.status?error.message:'服务暂时不可用'
  json(res,error.status||503,{error:openai?{message,type:'teacher_error'}:message})
}
function forwarded(req,user,bridge){
  const headers={...req.headers}
  for(const name of Object.keys(headers)){
    if(/^(?:x-teacher-|x-forwarded-|x-real-ip|forwarded|authorization|cookie|proxy-authorization|x-middleware-)/.test(name))delete headers[name]
  }
  if(user){
    headers['x-teacher-bridge']=bridge
    headers['x-teacher-actor']=user.actor
    if(user.ticket){
      headers['x-teacher-ticket']=user.ticket
      headers['x-teacher-provider']=user.provider
      headers['x-teacher-model']=user.model
    }
  }
  return headers
}
export async function gateway({dir,origin,api,web,bridge,operatorFile,official,publicSite=null,
  study=null,sendPersonal,master,legacy=null,registration=true}){
  const url=new URL(origin)
  check(origin===url.origin&&bridge&&(!publicSite||publicSite.origin===origin),500)
  let access,bos
  const portal=await createPortal({dir,publicSite,study,legacy,registration,
    opsFile:publicSite?null:operatorFile,solo:{device:true,send:official,master},
    deviceModel:(sid,c)=>access.device(sid,c),
    workspace:settings=>{
      bos=settings.bos
      access=models({...settings,sendPersonal})
    }
  })
  if(operatorFile&&existsSync(operatorFile)&&!bos){
    await portal.close()
    throw Error('运营账号配置无效或登录名冲突，服务未启动。')
  }
  const sid=req=>cookieValue(req,publicSite?'__Host-dt':'teacher_session')
  const allowed=req=>req.headers.host===url.host&&/^\/(?![\/\\])/.test(req.url)&&
    (!req.headers.origin||req.headers.origin===origin)
  const internal=createServer(async(req,res)=>{
    try{
      check(req.url==='/v1/chat/completions'&&req.method==='POST'&&!req.headers.origin,404)
      const ticket=/^Bearer ([a-zA-Z0-9_-]+)$/.exec(req.headers.authorization||'')?.[1]
      check(ticket,401)
      const input=await body(req,262144)
      sendCompletion(res,await access.complete(ticket,input),input.stream===true)
    }catch(e){fail(res,e,true)}
  })
  const server=createServer(async(req,res)=>{
    try{
      check(allowed(req),403)
      const target=new URL(req.url,origin),p=target.pathname
      check(target.origin===origin,403)
      if(p==='/healthz')return json(res,200,{ok:true,service:'ai-teacher'})
      if(p===callback&&publicSite)return await portal.handle(req,res,p)
      if(!['GET','HEAD'].includes(req.method))check(req.headers.origin===origin,403)
      if(!publicSite)delete req.headers['x-real-ip']
      if(p==='/login')return redirect(res,'/#login')
      if(p==='/signup'||p==='/register')return redirect(res,registration?'/#register':'/#login')
      if(assets.has(p)){
        if(p==='/account'){
          if(bos?.resolve(sid(req)))return redirect(res,'/bos')
          if(!sid(req))return redirect(res,'/?next=/account')
        }
        const [file,type]=assets.get(p)
        const content=await readFile(new URL('./account/'+file,import.meta.url))
        res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
          'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
          'Content-Security-Policy':"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; img-src 'self' https://*.xunhupay.com https://*.dpweixin.com https://xunhupay.com https://dpweixin.com"})
        return res.end(content)
      }
      if(p==='/account/status'){
        const user=await access.identity(sid(req))
        return json(res,200,{registration,preview:!publicSite,checkout:!!(publicSite&&official),
          provider:user?.provider,model:user?.model})
      }
      if(p==='/account/model'){
        check(req.method==='POST',405)
        return json(res,200,await access.configure(sid(req),req.headers['x-session-stamp'],await body(req,2048)))
      }
      if(p==='/api/auth/logout'&&req.method==='POST'){
        access.forget(sid(req))
        await portal.signOut(req,res)
        return json(res,200,{ok:true})
      }
      if(p==='/v1/register')check(registration,403,'注册暂未开放。')
      if(['/v1/order','/v1/checkout'].includes(p))check(publicSite&&official,403,'当前实例未开启收款。')
      if(portal.matches(p)){
        if(['/v1/login','/v1/register','/v1/logout'].includes(p))access.forget(sid(req))
        return await portal.handle(req,res,p)
      }
      if(p.startsWith('/internal/')||p.startsWith('/account/'))return json(res,404,{})
      const backend=/^\/(api|ws|files)(\/|$)/.test(p)
      const user=await access.identity(sid(req))
      if(!user){
        if(p==='/api/auth/status')return json(res,200,{enabled:true,authenticated:false})
        if(backend)return json(res,401,{error:'请先登录'})
        return redirect(res,bos?.resolve(sid(req))?'/bos':p==='/chat'?'/?next=/chat':'/')
      }
      if(/^\/api\/auth\/(login|register|device|device-login|devices|session-handoff|profile\/password)(\/|$)/.test(p))
        return json(res,403,{error:'请在统一账号页管理登录。'})
      const headers=forwarded(req,backend?user:null,bridge)
      if(['/api/auth/status','/api/auth/profile'].includes(p))headers['accept-encoding']='identity'
      const out=request({hostname:host,port:backend?api:web,method:req.method,path:req.url,headers},r=>{
        if(r.statusCode===200&&req.method==='GET'&&['/api/auth/status','/api/auth/profile'].includes(p)){
          const chunks=[]
          r.on('data',chunk=>chunks.push(chunk))
          r.on('end',async()=>{
            try{
              const info=JSON.parse(Buffer.concat(chunks))
              if(info.username)info.username=await access.username(user.actor)
              json(res,200,info)
            }catch(e){fail(res,e)}
          })
          return
        }
        const response={...r.headers}
        delete response['set-cookie']
        if(!backend&&r.headers['content-type']?.startsWith('text/html'))
          response['set-cookie']='teacher_ui=1; Path=/; SameSite=Strict'+(publicSite?'; Secure':'')
        res.writeHead(r.statusCode,response)
        r.pipe(res)
        res.on('close',()=>r.destroy())
      })
      out.on('error',e=>fail(res,e))
      req.on('aborted',()=>out.destroy())
      req.pipe(out)
    }catch(e){fail(res,e)}
  })
  server.on('upgrade',async(req,socket,head)=>{
    socket.on('error',()=>socket.destroy())
    try{
      const target=new URL(req.url,origin)
      if(!allowed(req)||req.headers.origin!==origin||!/^\/ws(?:\/|$)/.test(target.pathname)||
         target.searchParams.has('token'))return socket.destroy()
      const user=await access.identity(sid(req))
      if(!user)return socket.destroy()
      const out=request({hostname:host,port:api,path:req.url,headers:forwarded(req,user,bridge)})
      out.on('error',()=>socket.destroy())
      out.on('response',r=>{r.resume();socket.destroy()})
      out.on('upgrade',(r,remote,start)=>{
        socket.write('HTTP/1.1 101 Switching Protocols\r\n')
        for(const [k,v] of Object.entries(r.headers))if(k!=='set-cookie')socket.write(k+': '+v+'\r\n')
        socket.write('\r\n')
        if(start.length)socket.write(start)
        if(head.length)remote.write(head)
        const timer=setInterval(async()=>{
          const active=await access.identity(sid(req)).catch(()=>null)
          if(active?.actor!==user.actor||active.ticket!==user.ticket)socket.destroy()
        },3000).unref()
        socket.once('close',()=>{clearInterval(timer);remote.destroy()})
        remote.on('error',()=>socket.destroy())
        remote.once('close',()=>socket.destroy())
        socket.pipe(remote).pipe(socket)
      })
      out.end()
    }catch{socket.destroy()}
  })
  return {server,internal,async close(){
    access.close()
    for(const listener of [server,internal]){
      listener.close()
      listener.closeAllConnections()
    }
    await portal.close()
  }}
}

// Only accounts already bound to the imported store can use this verifier.
export function nativeLogin(file){
  return {imported:true,cookie:()=>'',async login(user,password){
    check(!user.native_admin,403)
    check(existsSync(file),503,'旧账号校验文件不可用，请联系管理员检查迁移配置。')
    const ok=await new Promise(resolve=>{
      const child=spawn(process.env.FAMILY_PYTHON,['-I','-B',fileURLToPath(new URL('./verify_native.py',import.meta.url)),file],
        {windowsHide:true,timeout:10000,stdio:['pipe','ignore','ignore'],env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH}})
      child.on('error',()=>resolve(false))
      child.on('close',code=>resolve(code===0))
      child.stdin.on('error',()=>resolve(false))
      child.stdin.end(JSON.stringify({login:user.login,id:user.native_id,password}))
    })
    check(ok,401,'登录名或密码不匹配')
    return null
  }}
}

async function start(){
  const env=process.env,port=Number(env.TEACHER_PORT)
  const root=env.TEACHER_SERVICE,dir=join(root,'pg')
  await mkdir(dir,{recursive:true,mode:0o700})
  const isPublic=env.TEACHER_PUBLIC==='1'
  const origin=isPublic?site:'http://'+host+':'+port
  const operatorFile=join(root,'bos.json')
  const readSecret=async name=>(await readFile(join(root,'secrets',name),'utf8')).trim()
  const journal=join(root,'privacy-journal')
  const key=env.DT_SOLO_KEY||((env.DT_SOLO_USE_CLASSROOM==='1')?await readSecret('classroom-ark'):null)
  const official=ark(key)
  const publicSite=isPublic?{origin,operatorFile,secret:env.TEACHER_PAYMENT_SECRET||await readSecret('bridge'),
    agreements:true,profiles:true,restoreJournal:journal,
    promotionFile:env.TEACHER_PROMOTION_FILE}:null
  if(isPublic&&(!official||!existsSync(operatorFile)))throw Error('公网模式需先配置豆包和 BOS。')
  const source=env.DT_REASON_MYSQL_TUNNEL?'rds-ssh':env.DT_REASON_MYSQL_FILE?'pipe':env.DT_REASON_MYSQL_TLS==='1'?'tls':null
  const study=!isPublic&&source?{individual:true,personalized:true,reasonQuota:{...quotaStore(()=>quotaConnection()),source}}:null
  const legacy=env.TEACHER_NATIVE_USERS?nativeLogin(env.TEACHER_NATIVE_USERS):null
  const g=await gateway({dir,operatorFile,official,origin,publicSite,study,legacy,registration:env.TEACHER_REGISTER!=='0',
    master:await secretFor({dir,desktop:true}),api:Number(env.BACKEND_PORT),web:Number(env.FRONTEND_PORT),
    bridge:env.TEACHER_BRIDGE})
  g.internal.listen(Number(env.TEACHER_MODEL_PORT),host,()=>g.server.listen(port,host,()=>console.log('知伴-AI私教 '+origin)))
  let closing=false
  const stop=async()=>{if(!closing){closing=true;await g.close();process.exit(0)}}
  process.on('SIGTERM',stop)
  process.on('SIGINT',stop)
  process.stdin.on('end',stop).resume()
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  start().catch(e=>{
    console.error('知伴-AI私教 启动失败，请检查端口、数据库、运营授权与私有配置。',e.code||e.name)
    process.exit(1)
  })
