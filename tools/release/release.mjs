#!/usr/bin/env node
import {parse,project,templatePath} from './schema.mjs'
import {openSync,fsyncSync,renameSync,closeSync,accessSync,constants as C,existsSync,linkSync,lstatSync,mkdirSync,readFileSync,
  realpathSync,unlinkSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {dirname,join,relative,resolve,sep,isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'
import {bytes,entries,git,inspector,need,Rejected,root} from './policy.mjs'

const here=dirname(fileURLToPath(import.meta.url))
const slashes=s=>process.platform==='win32'?s.replaceAll('\\','/'):s
const cli=process.argv.slice(2)
const decode=b=>new TextDecoder('utf8',{fatal:true}).decode(b)
const digest=b=>createHash('sha256').update(b).digest('hex')

function runHook(name,args,checker) {
  need(['pre-commit','pre-push'].includes(name),'hook')
  const input=name==='pre-push'?readFileSync(0):Buffer.alloc(0)
  const previous=JSON.parse(readFileSync(join(here,'previous.json'),'utf8'))
  const file=join(previous.path,name)
  if(existsSync(file)){
    let enabled=true
    try{accessSync(file,C.X_OK)}catch(e){
      if(e.code!=='EACCES'||process.platform==='win32')throw e
      enabled=false
    }
    if(enabled){
      const old=spawnSync('sh',['-c','exec "$@"','prior-hook',slashes(file),...args],
        {input,stdio:['pipe','inherit','inherit'],windowsHide:true})
      need(!old.error&&old.status===0,'prior-hook')
    }
  }
  if(name==='pre-commit')checker.tree(undefined,previous.legacy)
  else checker.push(decode(input))
}
const quote=s=>"'"+slashes(s).replaceAll("'","'\\''")+"'"
function install(action){
  const legacy=action==='install-legacy'
  const common=resolve(git('rev-parse','--git-common-dir'))
  const current=resolve(git('rev-parse','--git-path','hooks'))
  const config=join(common,'config'), lock=config+'.lock'
  need(lstatSync(config).isFile()&&lstatSync(config).nlink===1,'local-config')
  const before=readFileSync(config)
  const programs=['policy.mjs','release.mjs','schema.mjs','packages.mjs']
  const source=programs.map(n=>readFileSync(join(here,n)))
  const stamp=digest(Buffer.concat(source))
  const managed=dirname(current)===common&&/teacher-guard-[\da-f-]+$/.test(current)
  let original=before,prior=current
  if(managed){
    const meta=JSON.parse(readFileSync(join(current,'previous.json'),'utf8'))
    prior=meta.path
    need(meta.size<=before.length&&digest(before.subarray(0,meta.size))===meta.original&&
      digest(before)===meta.installed,'configuration-changed')
    original=before.subarray(0,meta.size)
    if(action!=='uninstall'&&meta.stamp===stamp&&meta.legacy===legacy){
      need(programs.every((n,i)=>readFileSync(join(current,n)).equals(source[i]))&&
        ['pre-commit','pre-push'].every(n=>readFileSync(join(current,n),'utf8')===wrapper(n))&&
        digest(readFileSync(join(current,'include.conf')))===meta.include,'hook-changed')
      console.log('Guard already installed')
      return
    }
  }else{
    need(action!=='uninstall','not-installed')
    const cfg=git('config','--name-only','--list').split('\n')
    need(!cfg.some(k=>/^filter\.teacher-mask\./i.test(k)),'filter-conflict')
    if(cfg.includes('core.hookspath')){
      const custom=git('config','--get','core.hooksPath')
      need(custom&&!/(?:^|[\\/])(?:dev[\\/]null|nul)[\\/]?$/i.test(custom)&&
        existsSync(current)&&lstatSync(current).isDirectory(),'disabled-hooks')
    }
  }
  need(!/[\r\n%]/.test(prior+common),'hooks-path')
  const fd=openSync(lock,'wx',0o600)
  let closed=false,published=false
  try{
    need(readFileSync(config).equals(before),'concurrent-install')
    let after=original
    if(action!=='uninstall'){
      const guard=join(common,'teacher-guard-'+randomUUID())
      mkdirSync(guard,{mode:0o700})
      const create=(file,data,mode=0o600)=>writeFileSync(join(guard,file),data,{flag:'wx',mode})
      programs.forEach((n,i)=>create(n,source[i]))
      for(const hook of ['pre-commit','pre-push'])create(hook,wrapper(hook),0o755)
      for(const hook of ['applypatch-msg','pre-applypatch','post-applypatch','pre-merge-commit',
        'prepare-commit-msg','commit-msg','post-commit','pre-rebase','post-checkout',
        'post-merge','post-rewrite','pre-auto-gc','pre-receive','update','proc-receive',
        'post-receive','post-update','push-to-checkout','reference-transaction',
        'sendemail-validate','fsmonitor-watchman','post-index-change','p4-changelist',
        'p4-prepare-changelist','p4-post-changelist','p4-pre-submit']){
        if(existsSync(join(prior,hook)))
          create(hook,"#!/bin/sh\np="+quote(join(prior,hook))+"\nif test -x \"$p\"; then exec \"$p\" \"$@\"; fi\nexit 0\n",0o755)
      }
      const include=slashes(join(guard,'include.conf'))
      git('config','--file',include,'core.hooksPath',slashes(guard))
      const clean='node '+quote(join(guard,'release.mjs'))+' clean %f'
      git('config','--file',include,'filter.teacher-mask.clean',clean)
      git('config','--file',include,'filter.teacher-mask.smudge','cat')
      git('config','--file',include,'filter.teacher-mask.required','true')
      need(resolve(git('config','--file',include,'--get','core.hooksPath'))===guard,'hook-config')
      need(git('config','--file',include,'--get','filter.teacher-mask.clean')===clean,'filter')
      after=Buffer.concat([original,Buffer.from('\n[include]\n\tpath = '+JSON.stringify(include)+'\n')])
      create('previous.json',JSON.stringify({path:prior,stamp,legacy,size:original.length,
        original:digest(original),installed:digest(after),include:digest(readFileSync(include))}))
    }
    writeFileSync(fd,after)
    fsyncSync(fd)
    closeSync(fd)
    closed=true
    need(readFileSync(config).equals(before)&&resolve(git('rev-parse','--git-path','hooks'))===current,'concurrent-install')
    renameSync(lock,config)
    published=true
    console.log(action==='uninstall'?'Previous config restored':'Guard installed')
  }finally{
    if(!closed)closeSync(fd)
    if(!published)unlinkSync(lock)
  }
}
function wrapper(name){
  return '#!/bin/sh\nexec node "$(dirname "$0")/release.mjs" hook '+name+' "$@"\n'
}

function readProfile(file){
  if(!file)return {}
  const stat=lstatSync(file)
  const outside=relative(realpathSync('.'),realpathSync(file))
  need((isAbsolute(outside)||outside.startsWith('..'+sep))&&stat.isFile()&&stat.nlink===1&&
    stat.size<128*1024&&(process.platform==='win32'||!(stat.mode&0o077)),'profile-permissions')
  return parse(readFileSync(file))
}

function materialize(data,files,clean){
  let offset=-1
  const remaining=new Map(files)
  const field=b=>decode(b.subarray(0,b.indexOf(0)<0?b.length:b.indexOf(0)))
  let pos=0,pax=null
  while(pos<data.length){
    const h=data.subarray(pos,pos+512)
    need(h.length===512,'tar')
    if(!h.some(Boolean)){need(!data.subarray(pos).some(Boolean),'tar-tail');break}
    const size=parseInt(field(h.subarray(124,136)),8)
    need(Number.isSafeInteger(size)&&size>=0,'tar-size')
    pos+=512
    const body=data.subarray(pos,pos+size)
    pos+=Math.ceil(size/512)*512
    need(body.length===size,'tar-truncated')
    const type=String.fromCharCode(h[156])
    if(type==='g')continue
    if(type==='x'){
      pax=decode(body).match(/(?:^|\n)\d+ path=([^\n]+)\n/)?.[1]??null
      continue
    }
    const prefix=field(h.subarray(345,500))
    const name=pax||((prefix?prefix+'/':'')+field(h.subarray(0,100)))
    pax=null
    if(type==='5'){need(!name.startsWith('/')&&!name.split('/').includes('..'),'tar-dir');continue}
    need(type==='0'&&remaining.has(name),'tar-entry')
    let member=body
    if(name===templatePath){
      need(offset===-1&&clean.length===size,'template-drift')
      offset=body.byteOffset-data.byteOffset
      member=clean
    }
    const id=createHash('sha1').update('blob '+member.length+'\0').update(member).digest('hex')
    need(id===remaining.get(name).id,'tar-contents')
    remaining.delete(name)
  }
  need(offset>=0&&!remaining.size&&!pax,'tar-incomplete')
  // Supply the generated member rather than forwarding the archived template.
  return Buffer.concat([data.subarray(0,offset),clean,data.subarray(offset+clean.length)])
}
function publish(dest,id,profile){
  const auto=process.env.TEACHER_HOME&&join(process.env.TEACHER_HOME,'deployment.json')
  const profileValues=readProfile(profile||(auto&&existsSync(auto)?auto:null))
  const st=lstatSync(templatePath)
  need(st.isFile()&&st.nlink===1&&st.size<131072,"template")
  const local=parse(readFileSync(templatePath),true)
  const committed=bytes(["cat-file","blob",id+":"+templatePath])
  const clean=project(committed,{...local,...profileValues},process.env)
  need(dest,'destination')
  const out=realpathSync(dest),inside=relative(realpathSync('.'),out)
  need(lstatSync(out).isDirectory()&&(isAbsolute(inside)||inside==='..'||inside.startsWith('..'+sep)),'outside-repo')
  const path=join(out,'ai-teacher-'+id+'.tar')
  const raw=bytes(['-c','tar.umask=0022','archive','--format=tar',id])
  const data=materialize(raw,entries(id),clean)
  if(existsSync(path)){
    need(lstatSync(path).isFile()&&digest(readFileSync(path))===digest(data),'existing-output')
    console.log('Verified existing archive',id)
    return
  }
  const temp=join(out,'.pending-'+randomUUID())
  let created=false
  try{
    writeFileSync(temp,data,{flag:'wx',mode:0o600})
    created=true
    need(digest(readFileSync(temp))===digest(data),'short-write')
    linkSync(temp,path)
    console.log('Published local archive',id)
  }finally{
    if(created)unlinkSync(temp)
  }
}
try{
  const [action,...args]=cli
  if(action==='clean'){
    need(args.length===1&&args[0]===templatePath,'filter-path')
    process.stdout.write(project(readFileSync(0)))
  }else{
  root()
  if(['install','uninstall','install-legacy'].includes(action))install(action)
  else {
    const checker=inspector()
    if(action==='hook')runHook(args[0],args.slice(1),checker)
    else if(action==='stage')checker.tree()
    else if(action==='pre-push')checker.push(decode(readFileSync(0)))
    else if(action==='check'||action==='export'){
      const id=git('rev-parse','--verify','HEAD')
      checker.history([id])
      if(action==='export'){
        need(args.length===1||(args.length===3&&args[1]==='--profile'&&args[2]),'arguments')
        publish(args[0],id,args[2])
      }
    }else need(false,'usage')
    console.log('Guard passed',checker.metrics())
  }
  }
}catch(e){
  console.error('Release blocked:',e instanceof Rejected?e.message:'operation-failed')
  process.exitCode=1
}
