// Windows. Publish only the five non-secret presentation fields. Never read
// credential files, import a database or start a service during migration.
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {BASE,need} from './policy.mjs'
import {parse} from './schema.mjs'
import {deployment} from '../../teacher/backend/saas/live/deployment.mjs'

const fields=['TEACHER_ORIGIN','TEACHER_PAYMENT_URL','TEACHER_PAYMENT_HOST','TEACHER_OPERATOR','TEACHER_CONTACT']
const read=f=>fs.readFileSync(f)
function outside(root,child){
  const r=path.relative(root,child)
  return path.isAbsolute(r)||r.startsWith('..'+path.sep)
}
function regular(f){
  const stat=fs.lstatSync(f)
  need(stat.isFile()&&stat.nlink===1&&stat.size<131072)
  return read(f)
}
function trusted(dir){
  // Compare ONLY current checkout bytes. No git show or fallback to old revisions.
  const run=(...args)=>{
    const r=spawnSync('git',['--no-optional-locks','--no-replace-objects','-C',dir,...args],
      {windowsHide:true,stdio:'pipe',env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'}})
    need(r.status===0)
    return r.stdout.toString().trimEnd()
  }
  need(run('rev-parse','HEAD')===BASE)
  function source(file){
    const rel='teacher/backend/saas/live/'+file+'.mjs'
    const full=path.resolve(dir,rel)
    need(path.relative(full,fs.realpathSync.native(full))==='')
    const bytes=regular(full)
    const text=new TextDecoder('utf8',{fatal:true}).decode(bytes).replaceAll('\r\n','\n')
    need(run('rev-parse','HEAD:'+rel)===blob(text))
    return text
  }
  const pay=source('payments'),legal=source('legal')
  const site=/^export const site=process\.env\.TEACHER_ORIGIN\|\|'([^']+)'$/m.exec(pay)?.[1]
  const endpoint=/^const gateway=process\.env\.TEACHER_PAYMENT_URL\|\|'([^']+)'$/m.exec(pay)?.[1]
  const displayName=/^const operator[=]'([^']+)'$/m.exec(legal)?.[1]
  const displayEmail=/^const email[=]'([^']+)'$/m.exec(legal)?.[1]
  return Object.fromEntries(fields.map((k,i)=>[k,[site,endpoint,new URL(endpoint).hostname,displayName,displayEmail][i]]))
}
import {createHash} from 'node:crypto'
function blob(text){
  const b=Buffer.from(text)
  return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')
}

// Paths go through the environment. No deployment values in commands, output or flags.
const acl=String.raw`
$ErrorActionPreference='Stop'
$me=[Security.Principal.WindowsIdentity]::GetCurrent().User
$sys=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$target=$env:PROFILE_TARGET
if($env:PROFILE_OP -eq 'mkdir'){
  $d=[Security.AccessControl.DirectorySecurity]::new()
  $d.SetAccessRuleProtection($true,$false)
  $d.SetOwner($me)
  foreach($who in @($me,$sys)){
    $d.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($who,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
  }
  if(Test-Path -LiteralPath $target){exit 2}
  [void][IO.Directory]::CreateDirectory($target,$d)
}
if($env:PROFILE_OP -eq 'move'){
  [IO.File]::Move($env:PROFILE_SOURCE,$target)
}
$obj=Get-Item -LiteralPath $target -Force
if($obj.Attributes -band [IO.FileAttributes]::ReparsePoint){exit 3}
$acl=Get-Acl -LiteralPath $target
$ok=@{}
foreach($r in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
  $who=$r.IdentityReference.Value
  if($who -notin @($me.Value,$sys.Value) -or $r.AccessControlType -ne 'Allow' -or $r.FileSystemRights -ne 'FullControl'){exit 4}
  $ok[$who]=1
}
if($ok.Count -ne 2 -or $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin @($me.Value,$sys.Value,'S-1-5-32-544')){exit 5}
`
function secure(target,op='inspect',source=''){
  const r=spawnSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-Command',acl],{windowsHide:true,stdio:'pipe',
    env:{...process.env,PROFILE_TARGET:target,PROFILE_OP:op,PROFILE_SOURCE:source}})
  need(r.status===0)
}

function main(){
  const [action,source]=process.argv.slice(2)
  const home=process.env.TEACHER_HOME
  need(process.platform==='win32'&&home&&path.isAbsolute(home)&&fs.lstatSync(home).isDirectory())
  need(!path.relative(home,fs.realpathSync.native(home))&&outside(fs.realpathSync('.'),home))
  const active=path.join(home,'deployment.json')
  const txn=path.join(home,'.teacher-config-recovery')
  const reference=path.join(txn,'initial.json')
  const pending=path.join(txn,'pending.json')
  const retired=path.join(txn,'withdrawn.json')
  if(action==='rollback'){
    secure(txn)
    secure(reference)
    secure(active)
    need(regular(active).equals(regular(reference)))
    secure(retired,'move',active)
    console.log('Initial absence restored')
    return
  }
  need(['from-local','from-profile','inspect'].includes(action)&&source&&path.isAbsolute(source))
  const obj=action==='from-profile'?parse(regular(source)):trusted(source)
  need(Object.keys(obj).length===fields.length&&fields.every(k=>typeof obj[k]==='string'&&obj[k]))
  deployment({...obj,TEACHER_PUBLIC:'1'})
  const data=Buffer.from(JSON.stringify(obj,null,2)+'\n')
  if(fs.existsSync(active)){
    secure(active)
    const prior=parse(regular(active))
    need(fields.every(k=>prior[k]===obj[k]))
    console.log('Existing profile matches, unchanged')
    return
  }
  if(action==='inspect'){console.log('Source validated, profile absent');return}
  // No overwrite. An interrupted preparation may be resumed only with identical bytes.
  if(!fs.existsSync(txn))secure(txn,'mkdir')
  else secure(txn)
  need(!fs.existsSync(retired))
  for(const f of [reference,pending]){
    if(!fs.existsSync(f))fs.writeFileSync(f,data,{flag:'wx',flush:true})
    secure(f)
    need(regular(f).equals(data))
  }
  secure(active,'move',pending)
  need(regular(active).equals(data))
  console.log('Installed and verified restricted profile')
}
try{main()}catch{console.error('Profile operation refused');process.exitCode=1}
