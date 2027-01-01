// Exercises the normal supervisor with only a newly-created private home.
// No real login, model call, payment or external endpoint is requested.
import fs from 'node:fs'
import {spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {join,resolve,relative,isAbsolute} from 'node:path'
import {once} from 'node:events'
import {randomUUID,randomBytes} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {legalVersion} from '../../teacher/backend/saas/catalog.mjs'

const ensure=(ok,stage)=>{if(!ok)throw Error(stage)}
const root=fs.realpathSync('.')
const tmp=fs.realpathSync(process.argv[2]||tmpdir())
const rel=relative(root,tmp)
ensure(isAbsolute(rel)||rel.startsWith('..'),'external scratch')
const home=fs.mkdtempSync(join(tmp,'lesson-'))
const python=join(root,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python')
const env={}
for(const k of ['SystemRoot','windir','PATH','PATHEXT','COMSPEC','PROGRAMFILES','PROGRAMDATA'])
  if(process.env[k])env[k]=process.env[k]
Object.assign(env,{USERPROFILE:home,HOME:home,APPDATA:home,LOCALAPPDATA:home,TEMP:home,TMP:home,
  TEACHER_HOME:home,FAMILY_NODE:process.execPath,PYTHONNOUSERSITE:'1',PYTHONUTF8:'1',
  HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',NEXT_TELEMETRY_DISABLED:'1',DO_NOT_TRACK:'1'})
const local='127.0.0.1'
async function listen(){
  const s=createServer()
  s.listen(0,local)
  await once(s,'listening')
  return s
}
let phase='prepare',diagnostic=''
async function exercise(enabled){
  fs.writeFileSync(join(home,'deployment.json'),JSON.stringify({TEACHER_REGISTER:enabled?'1':'0'}),{mode:0o600})
  const sockets=await Promise.all(Array.from({length:4},listen))
  const flags=['--port','--api-port','--web-port','--model-port']
  const args=sockets.flatMap((s,i)=>[flags[i],String(s.address().port)])
  const origin='http://'+local+':'+args[1]
  await Promise.all(sockets.map(s=>new Promise(r=>s.close(r))))
  phase='launch'
  const proc=spawn(python,['-B','teacher/start.py','--desktop',...args],
    {env,cwd:root,stdio:['pipe','pipe','pipe'],windowsHide:true})
  const exited=once(proc,'exit')
  const capture=b=>{diagnostic=(diagnostic+b.toString()).slice(-64000)}
  proc.stdout.on('data',capture)
  proc.stderr.on('data',capture)
  let jar='',stamp=''
  const request=async(path,body,status=200)=>{
    const res=await fetch(origin+path,{method:body?'POST':'GET',redirect:'manual',
      headers:{origin,cookie:jar,'content-type':'application/json','x-session-stamp':stamp},
      body:body&&JSON.stringify(body),signal:AbortSignal.timeout(12000)})
    const data=await res.text()
    ensure(res.status===status,'response')
    if(res.headers.has('set-cookie'))jar=res.headers.getSetCookie()[0].split(';')[0]
    if(!res.headers.get('content-type')?.includes('json'))return data
    const obj=JSON.parse(data)
    if(obj.stamp)stamp=obj.stamp
    return obj
  }
  try{
    let ok=false
    for(let i=0;i<480&&proc.exitCode===null;i++){
      try{if((await request('/healthz')).ok){ok=true;break}}catch{}
      await wait(250)
    }
    ensure(ok,'health')
    phase='settings'
    const status=await request('/account/status')
    ensure(status.registration===enabled&&status.preview&&!status.checkout,'local configuration')
    if(!enabled){await request('/v1/register',{},403);return}
    phase='home'
    ensure((await request('/')).includes('data-teacher="local"'),'landing')
    phase='registration'
    const password=randomUUID()
    const account={login:'demo'+randomBytes(4).toString('hex'),password}
    await request('/v1/register',{...account,confirmPassword:password,legalVersion,
      consent:true,termsConsent:true,privacyConsent:true,solo:true,simple:true})
    phase='learning account'
    const state=await request('/v1/state',{})
    ensure(Array.isArray(state.offers)&&state.orders.length===0,'state')
    phase='identity'
    ensure((await request('/api/auth/status')).authenticated,'workspace')
    phase='workspace'
    ensure((await request('/chat')).includes('<html'),'chat')
    phase='payment blocked'
    await request('/v1/order',{},403)
    phase='logout'
    await request('/api/auth/logout',{})
    ensure(!(await request('/api/auth/status')).authenticated,'logout')
    phase='login'
    await request('/v1/login',account)
    ensure((await request('/api/auth/status')).authenticated,'session')
  }finally{
    if(proc.exitCode===null)proc.stdin.end()
    await exited
  }
}
try{
  await exercise(false)
  await exercise(true)
  console.log('Offline smoke passed: restart, registration, account, workspace, payment denied, logout and login')
}catch{
  const missing=diagnostic.match(/No module named '([a-zA-Z_][a-zA-Z_0-9.]{0,45})'/)
  const types=['SyntaxError','RuntimeError','ModuleNotFoundError','ImportError','TypeError','ValueError','PermissionError','ERR_MODULE_NOT_FOUND','Address already in use'].filter(k=>diagnostic.includes(k))
  console.error('Smoke failed',phase,types,missing?.[1]||'')
  process.exitCode=1
}finally{
  if(fs.realpathSync(home)===home&&relative(tmp,home).startsWith('lesson-'))
    fs.rmSync(home,{recursive:true,force:false,maxRetries:6})
}
