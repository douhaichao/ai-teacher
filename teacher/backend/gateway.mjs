// Local student and BOS gateway. The native bridge is retained for existing student logins.
import http from 'node:http'
import {pipeline} from 'node:stream'
import {nativeStream} from './saas/native-stream.mjs'
import net from 'node:net'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {randomUUID,createHash} from 'node:crypto'
const env=process.env
const host='127.0.0.1', port=Number(env.FAMILY_PORT), api=Number(env.BACKEND_PORT), front=Number(env.FRONTEND_PORT)
const origin='http://'+host+':'+port
const ui=fileURLToPath(new URL('./ui',import.meta.url))
const island=path.join(env.FAMILY_GAME,'public')
const {initial,rotate,act}=await import(pathToFileURL(path.join(island,'engine.mjs')))
const saveRoot=path.join(env.FAMILY_HOME,'family')
fs.mkdirSync(path.join(saveRoot,'island'),{recursive:true,mode:0o700})
const accountFile=(kind,key)=>path.join(saveRoot,kind,createHash('sha256').update(key).digest('hex')+'.json')
const read=(file,defaultValue)=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):defaultValue
function save(file,obj){
 const t=file+'.'+randomUUID()+'.tmp'
 fs.writeFileSync(t,JSON.stringify(obj),{mode:0o600,flag:'wx'})
 fs.renameSync(t,file)
}
function fail(status,msg){throw Object.assign(Error(msg),{status})}
const json=(res,data,status=200)=>{
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
 res.end(JSON.stringify(data))
}
async function parse(req){
 if(!req.headers['content-type']?.startsWith('application/json'))fail(415,'请求格式有误')
 let bytes=0,b=[]
 for await(const piece of req){
  if((bytes+=piece.length)>1048576)fail(413,'请求过大')
  b.push(piece)
 }
 try{return JSON.parse(Buffer.concat(b).toString('utf8'))}catch{fail(400,'需要 JSON')}
}
function client(req){
 const call=async (p,body)=>{
  const r=await fetch('http://'+host+':'+api+'/api/'+p,{method:body?'PUT':'GET',
    headers:{cookie:req.headers.cookie||'',origin,'content-type':'application/json'},
    body:body&&JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(60000)})
  if(!r.ok)fail(r.status,r.status===401?'请重新登录':'知伴-AI私教 未能处理请求（'+r.status+'）')
  return r.json()
 }
 return call
}
async function game(call,u,a,play){
 const profile=(await call('auth/profile/learner-profile')).learner_profile
 const grade=profile?.grade_level||''
 const g=/七|初一|7/.test(grade)?7:/四|4/.test(grade)?4:null
 if(!g)fail(403,'当前年级没有旧宠物存档。')
 const file=accountFile('island','dt-island:'+u.user_id+'-'+g)
 let s=read(file,null)
 if(!s){s=initial(g);s.rev=0}
 const date=s.today.date
 rotate(s)
 if(date!==s.today.date){s.rev++;save(file,s)}
 let result=null
 if(play){
  if(a.rev!==s.rev||a.grade!==g)fail(409,'进度已更新，请刷新')
  try{result=act(s,a.action)}catch(e){fail(422,e.message)}
  s.rev++
  save(file,s)
 }
 return {s,result,admin:false,guest:false}
}
async function studentGame(req,res,p){
 if(req.method!=='POST')fail(405,'需要 POST')
 const call=client(req),u=await call('auth/status')
 if(!u.enabled||!u.authenticated||!u.user_id||u.is_admin)fail(401,'请使用学生账号登录')
 if(req.headers['x-family-user']!==u.user_id)fail(409,'账号已切换，请刷新页面')
 return json(res,await game(call,u,await parse(req),p.endsWith('/play')))
}
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.woff2':'font/woff2'}
function asset(res,root,rel){
 if(rel.includes('..')||!/^[\w/.-]+\.[\w]+$/.test(rel)||!mime[path.extname(rel)])fail(404,'文件不存在')
 const file=path.resolve(root,rel)
 if(!file.startsWith(path.resolve(root)+path.sep)||!fs.existsSync(file))fail(404,'文件不存在')
 let data=fs.readFileSync(file)
 // Keep the standalone game distribution intact; use its existing engine and UI.
 if(root===island&&rel==='app.mjs'){
  data=data.toString('utf8').replace("fetch('/api/'+route","fetch('/family/game/'+route")
   .replace("'X-Island':'1'","'X-Island':'1','X-Family-User':new URLSearchParams(location.search).get('user')||''")
   .replace("if(cmd==='logout'){await request('logout');closeModal();view='today';await init();return}","if(cmd==='logout'){parent.postMessage('family-logout',location.origin);return}")
   .replace("catch{use({guest:true},4);toast('当前使用本机体验进度，请检查连接')}","catch(e){document.body.textContent=e.message;parent.postMessage('family-check',location.origin)}")
   .replace("closeModal();await init();login()","closeModal();parent.postMessage('family-check',location.origin)")
   .replace('退出星芽岛' ,'退出学习账号').replace('共用平板时，记得同时退出 AI家教。','退出后将同时退出知伴-AI私教。')
 }
 if(root===island&&rel==='app.mjs')data+=String.raw`
addEventListener('message',async event=>{
 if(event.origin!==location.origin||event.source!==parent||event.data!=='family-sync'||!s||guest)return
 const grade=s.grade
 try{
  const fresh=await request('state',{grade})
  if(s.grade===grade&&fresh.s.rev>s.rev)use(fresh,grade)
 }catch{parent.postMessage('family-check',location.origin)}
})
`
 if(root===island&&rel==='index.html')data=data.toString().replace('href="/tutor" target="_blank"','href="/#chat" target="_top"').replace('href="./"','href="/#island" target="_top"')
 res.writeHead(200,{'Content-Type':mime[path.extname(rel)],'Cache-Control':'no-store','X-Frame-Options':'SAMEORIGIN','Content-Security-Policy':"frame-ancestors 'self'; base-uri 'self'; object-src 'none'"})
 res.end(data)
}
function upstream(p){return /^\/(api|ws|health|openapi\.json)(\/|$)/.test(p)?api:front}
function headers(req){
 const h={...req.headers}
 delete h['x-family-bridge']
 if(h.cookie)h.cookie=h.cookie.split(/;\s*/).filter(part=>!part.startsWith('family_device=')).join('; ')
 for(const name of Object.keys(h))if(name.startsWith('x-forwarded-')||name==='forwarded')delete h[name]
 return h
}
function proxy(req,res,p){
 const out=http.request({hostname:host,port:upstream(p),method:req.method,path:req.url,headers:headers(req)},r=>{
  const h={...r.headers}
  if(h.location)h.location=h.location.replace(/^http:\/\/(127\.0\.0\.1|localhost):\d+\//,origin+'/')
  res.writeHead(r.statusCode,h)
  if(portal&&p.startsWith('/api/')){
   pipeline(r,nativeStream(()=>portal.nativeAllowed(req,p==='/api/auth/status')),res,err=>{if(err)res.destroy()})
  }else r.pipe(res)
  res.on('close',()=>r.destroy())
 })
 out.on('error',()=>res.headersSent?res.destroy():json(res,{error:'本机知伴-AI私教暂时不可用'},502))
 req.on('aborted',()=>out.destroy())
 req.pipe(out)
}
function valid(req){
 const h=req.headers.host
 return [host+':'+port,'localhost:'+port].includes(h)&&/^\/(?!\/)/.test(req.url)&&
 (!req.headers.origin||req.headers.origin==='http://'+h)
}
if(!env.FAMILY_PORTAL_DIR)throw Error('缺少本机学习服务数据目录，请通过 launch.py 启动。')
const portal=await (await import('./saas/portal.mjs')).createPortal({
 dir:env.FAMILY_PORTAL_DIR,api,opsHome:saveRoot,solo:{device:true},
 opsFile:path.resolve(env.FAMILY_PORTAL_DIR,'../bos.json')
})
const server=http.createServer(async(req,res)=>{
 try{
  if(!valid(req))return json(res,{error:'仅限本机访问'},403)
  const p=new URL(req.url,origin).pathname
  if(/^\/bos(?:[/?#]|$)/i.test(req.url)&&(!portal||!(p==='/bos'||p.startsWith('/bos/'))))return json(res,{error:'未找到该入口'},404)
  if(p.startsWith('/_family_agent'))return json(res,{error:'未找到该入口'},404)
  if(p==='/family/health')return json(res,{service:'family-local',unified:true,edition:'student',continuity:portal.continuity(),practice:'off'})
  if(portal.matches(p))return await portal.handle(req,res,p)
  if(['/login','/register','/signup'].includes(p)){
   res.writeHead(302,{Location:'/', 'Cache-Control':'no-store'});return res.end()
  }
  if(/^\/api\/auth\/(register|login|device-login|session-handoff)(\/|$)/.test(p))return json(res,{error:'请使用统一登录入口'},403)
  if(/^\/(admin|knowledge-bases)(\/|$)/.test(p))return json(res,{error:'未开放'},404)
  if(p.startsWith('/family/')&&!['/family/tools','/family/game/state','/family/game/play','/family/ui/family.mjs','/family/ui/learner-tools.mjs','/family/ui/embedded.css'].includes(p))
   return json(res,{error:'该入口已停用'},404)
  if(p.startsWith('/api/')||p.startsWith('/family/')||p.startsWith('/island/')||p==='/chat'||p.startsWith('/learning/')){
   if(!await portal.nativeAllowed(req,p==='/api/auth/status'))return json(res,{error:'请先登录学习账号'},401)
  }
  if(p==='/family/tools')return asset(res,ui,'index.html')
  if(p.startsWith('/family/ui/'))return asset(res,ui,p.slice(11))
  if(p.startsWith('/island/'))return asset(res,island,p.slice(8)||'index.html')
  if(p.startsWith('/family/game/'))return await studentGame(req,res,p)
  proxy(req,res,p)
 }catch(e){if(!res.headersSent)json(res,{error:e.status?e.message:'操作未完成，请检查本机服务。'},e.status||500)}
})
server.on('upgrade',async(req,sock,head)=>{
 if(!valid(req)||/^\/bos(?:[/?#]|$)/i.test(req.url)||portal&&!await portal.nativeAllowed(req).catch(()=>false))return sock.destroy()
 const remote=net.connect(api,host,()=>{
  remote.write('GET '+req.url+' HTTP/1.1\r\n'+Object.entries(headers(req)).map(([k,v])=>k+': '+v).join('\r\n')+'\r\n\r\n')
  if(head.length)remote.write(head)
  if(portal){
   pipeline(remote,nativeStream(()=>portal.nativeAllowed(req)),sock,err=>{if(err)sock.destroy()})
   sock.pipe(remote)
  }else remote.pipe(sock).pipe(remote)
  if(portal){
   let checking=false
   const guard=setInterval(async()=>{
    if(checking)return
    checking=true
    if(!await portal.nativeAllowed(req).catch(()=>false))sock.destroy()
    checking=false
   },1200)
   guard.unref()
   sock.once('close',()=>clearInterval(guard))
  }
 })
 remote.on('error',()=>sock.destroy());sock.on('error',()=>remote.destroy())
 sock.on('close',()=>remote.destroy());remote.on('close',()=>sock.destroy())
})
server.listen(port,host)
