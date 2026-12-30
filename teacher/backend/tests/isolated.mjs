// No native accounts, tokens, provider settings or home directories are read.
import {createHash} from 'node:crypto'
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('../',import.meta.url))
const host='127.0.0.1'
async function listen(server){
 server.listen(0,host)
 await once(server,'listening')
 return server.address().port
}
export async function fixture(opts={}){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'dt-isolated-'))
 const grants={a:[],b:[]}, users=['a','b'].map(id=>({id,username:id,role:'user',preset:'learner',disabled:false}))
 const info={p:{username:'parent',is_admin:true},a:{username:'a',preset:'learner'},b:{username:'b',preset:'learner'}}
 const pdf=opts.pdf
 if(pdf){
  const sha=createHash('sha256').update(pdf).digest('hex')
  const library=path.join(home,'国家课标与同步教材')
  const md=Buffer.from('sample search text')
  const book={id:'book-'+sha.slice(0,16),sha,grade:'七年级',term:'上册',subject:'数学',kind:'教材',
    edition:'模拟版',title:'模拟数学七上',pages:2,size:pdf.length,path:'原件/教材/数学/demo.pdf',
    text:'检索文档/数学/demo.md',textSha:createHash('sha256').update(md).digest('hex')}
  for(const [file,body] of [[book.path,pdf],[book.text,md],['manifest.json',JSON.stringify([book])]]){
   fs.mkdirSync(path.dirname(path.join(library,file)),{recursive:true})
   fs.writeFileSync(path.join(library,file),body)
  }
  const file='数学试卷增补/原件/demo.pdf'
  fs.mkdirSync(path.dirname(path.join(home,file)),{recursive:true})
  fs.writeFileSync(path.join(home,file),pdf)
  fs.writeFileSync(path.join(home,'数学选卷.json'),JSON.stringify([{id:'exam-'+sha.slice(0,16),sha,
   grade:'七年级',term:'上学期',area:'通州',kind:'月考',year:'2025',title:'模拟选卷测试',
   pages:2,tags:'有理数',fresh:true,path:file,url:'private'}]))
 }
 const backend=createServer(async(req,res)=>{
  const route=req.url.split('?')[0].replace(/^\/api\//,'')
  const json=(value,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value))}
  const user=req.headers.cookie?.match(/demo=([pab])\b/)?.[1]
  const raw=[]
  for await(const part of req)raw.push(part)
  const data=raw.length?JSON.parse(Buffer.concat(raw)):null
  if(route==='auth/login'&&Object.hasOwn(info,data.username)){
   res.setHeader('Set-Cookie','demo='+data.username+'; Path=/; HttpOnly; SameSite=Strict')
   return json({ok:true})
  }
  if(route==='auth/logout'){res.setHeader('Set-Cookie','demo=; Path=/; Max-Age=0');return json({ok:true})}
  if(route==='auth/status')return json({enabled:true,authenticated:!!user,is_admin:false,user_id:user,...info[user]})
  if(!user)return json({},401)
  if(route==='/chat'){
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
   return res.end('<button onclick="this.after(document.createTextNode(\'会话 2\'))">新建会话</button><div>会话 1</div>')
  }
  if(route==='multi-user/users'&&user==='p')return json({users})
  if(route.startsWith('multi-user/users/')&&user==='p'){
   const id=route.split('/')[2]
   if(data)grants[id]=data.grant.learning_policy.reading.material_ids
   return json({grant:{learning_policy:{reading:{material_ids:grants[id]}}}})
  }
  if(route.endsWith('learner-profile')){
   const id=user==='p'?route.split('/')[2]:user
   return json({learner_profile:{grade_level:id==='a'?'四年级':'七年级'}})
  }
  if(route==='reading/materials/sheet/raw'&&pdf&&user==='p'){
   res.writeHead(200,{'Content-Type':'application/pdf'});return res.end(pdf)
  }
  if(route==='reading/materials'||route==='reading/library/materials'){
   const materials=(user==='p'?['sheet']:grants[user]).map(material_id=>({material_id,filename:'demo.pdf'}))
   return json(route==='reading/materials'?materials:{materials})
  }
  json({},404)
 })
 const serverport=await listen(backend)
 let child,base
 async function start(){
  const reservation=createServer()
  const port=await listen(reservation)
  await new Promise(resolve=>reservation.close(resolve))
  base='http://'+host+':'+port
  const env={SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:os.tmpdir(),TMP:os.tmpdir(),
   FAMILY_HOME:home,FAMILY_PAPERS:home,FAMILY_GAME:path.resolve(root,'pet'),FAMILY_PORT:String(port),
   ...(opts.portal?{FAMILY_PORTAL_DIR:opts.portal,FAMILY_CLASSROOM:'0',FAMILY_SUPPLEMENT:'0'}:{}),
   FAMILY_PYTHON:process.env.FAMILY_PYTHON||'',BACKEND_PORT:String(serverport),FRONTEND_PORT:String(serverport),
   FAMILY_PRACTICE_AI:'0',FAMILY_AUTO_GRADING:opts.disableAuto?'0':'1',FAMILY_PRACTICE:opts.disablePractice?'0':'1'}
  child=spawn(process.execPath,['gateway.mjs'],{env,cwd:root,windowsHide:true,stdio:['ignore','ignore','inherit']})
  for(let i=0;i<(opts.portal?800:100);i++){
   if(child.exitCode!==null)break
   try{if((await fetch(base+'/family/health')).ok)return}catch{}
   await wait(25)
  }
  throw Error('Fixture failed to start')
 }
 async function stop(){
  if(child&&child.exitCode===null){const done=once(child,'exit');child.kill();await done}
 }
 async function close(){
  await stop()
  backend.closeAllConnections();backend.close()
  if(path.dirname(home)===os.tmpdir()&&path.basename(home).startsWith('dt-isolated-'))
   fs.rmSync(home,{recursive:true,force:true,maxRetries:4,retryDelay:75})
 }
 try{await start()}catch(e){await close();throw e}
 async function api(who,route,body,status=200,headers={}){
  const r=await fetch(base+'/family/'+route,{method:body?'POST':'GET',
   headers:{cookie:'demo='+who,'X-Family-User':who,'Content-Type':'application/json',...headers},
   body:body&&JSON.stringify(body)})
  const result=await r.json()
  assert.equal(r.status,status,route+' '+(result.error||''))
  return result
 }
 return {api,grants,home,get base(){return base},close,restart:async()=>{await stop();await start()}}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const f=await fixture({pdf:process.argv[2]?fs.readFileSync(process.argv[2]):null})
 console.log(f.base)
 process.stdin.once('data',async()=>{await f.close();process.exit()})
}
