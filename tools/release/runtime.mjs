import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {resolve,join,relative,sep,isAbsolute} from 'node:path'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'

const scratch=fs.realpathSync(process.argv[2]||tmpdir())
const rel=relative(fs.realpathSync('.'),scratch)
assert(isAbsolute(rel)||rel.startsWith('..'+sep))
const root=fs.mkdtempSync(join(scratch,'profile-'))
const home=join(root,'home')
fs.mkdirSync(home,{mode:0o700})
const profile=join(home,'deployment.json')
const source=join(root,'fixture.json')
const env={HOME:home,USERPROFILE:home,TMP:root,TEMP:root,LOCALAPPDATA:home,APPDATA:home,
  TEACHER_HOME:home,FAMILY_NODE:process.execPath,PYTHONNOUSERSITE:'1',PYTHONUTF8:'1'}
for(const k of ['SystemRoot','windir','PATH','PATHEXT','COMSPEC','PROGRAMFILES','PROGRAMDATA'])if(process.env[k])env[k]=process.env[k]
let count=0
const run=(success,exe,args,more={})=>{
  const r=spawnSync(exe,args,{env:{...env,...more},windowsHide:true,stdio:'pipe',encoding:'utf8'})
  count++
  if(r.status===null||(r.status===0)!==success)throw Error('profile step '+count)
  return r.stdout
}
const migrate=(success,action='from-profile')=>run(success,process.execPath,['tools/release/migrate.mjs',action,source])
const boot=(ok,online=false,extra={})=>run(ok,resolve('.venv/Scripts/python.exe'),
  ['-B','teacher/start.py','--check-config',...(online?['--public']:[])],extra)
const put=(file,data)=>fs.writeFileSync(file,typeof data==='string'?data:JSON.stringify(data),{mode:0o600})
const settings={TEACHER_ORIGIN:'https://study.invalid',TEACHER_PAYMENT_URL:'https://pay.invalid/create',
  TEACHER_PAYMENT_HOST:'pay.invalid',TEACHER_CONTACT:'help@study.invalid',TEACHER_OPERATOR:'Fixture'}
const demo=Object.fromEntries(Object.entries(settings).map(([k,v])=>[k,v.replace('.invalid','.fixture')]))
const check=(ok)=>{if(!ok)throw Error('profile check '+count)}
try{
  check(boot(true).includes('none'))
  boot(false,true)
  put(source,settings)
  migrate(false)
  put(source,demo)
  migrate(true)
  const initial=fs.readFileSync(profile)
  migrate(true)
  check(initial.equals(fs.readFileSync(profile)))
  put(source,{...demo,TEACHER_OPERATOR:randomUUID()})
  migrate(false)
  check(initial.equals(fs.readFileSync(profile)))
  migrate(true,'rollback')
  check(!fs.existsSync(profile))
  put(profile,demo)
  const dir=join(home,'service/secrets')
  fs.mkdirSync(dir,{recursive:true})
  for(const key of ['bridge','classroom-ark'])put(join(dir,key),randomUUID())
  put(join(home,'service/bos.json'),{})
  check(boot(true).includes('file'))
  check(boot(true,true).includes('file'))
  check(boot(true,false,{DT_SOLO_KEY:randomUUID()}).includes('explicit'))
  check(boot(true,false,{DT_SOLO_USE_CLASSROOM:'0'}).includes('none'))
  boot(false,true,{TEACHER_ORIGIN:settings.TEACHER_ORIGIN})
  boot(false,true,{TEACHER_PAYMENT_HOST:settings.TEACHER_PAYMENT_HOST})
  put(profile,{...demo,DT_SOLO_USE_CLASSROOM:'0'})
  check(boot(true).includes('none'))
  check(boot(true,true,{DT_SOLO_USE_CLASSROOM:'1'}).includes('file'))
  for(const bad of [{UNKNOWN:'1'},{TEACHER_REGISTER:false},{TEACHER_REGISTER:'INVALID_VALUE'},
    '{"TEACHER_REGISTER":"0","TEACHER_REGISTER":"1"}']){
    put(profile,bad)
    boot(false)
  }
  put(profile,demo)
  fs.linkSync(profile,join(root,'alias'))
  boot(false)
  check(!fs.existsSync(join(home,'service.lock')))
  console.log('Offline configuration passed',count)
}finally{
  if(fs.realpathSync(root)===root&&relative(scratch,root).startsWith('profile-'))
    fs.rmSync(root,{recursive:true,maxRetries:5})
}
