// Local integration: no production profile, credential helper, network transport or user hooks.
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve,relative,isAbsolute} from 'node:path'
import {spawnSync,spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {boundaries} from './boundaries.mjs'
import {issues,literalRisk} from './policy.mjs'

const check=(ok,label)=>{if(!ok)throw Error(label)}
const base=fs.realpathSync(process.argv[2]||tmpdir())
const rel=relative(fs.realpathSync('.'),base)
check(isAbsolute(rel)||rel.startsWith('..'),'external-scratch')
const folder=fs.mkdtempSync(join(base,'guard-'))
const repo=join(folder,'checkout'), target=join(folder,'target.git')
const settings={}
for(const k of ['SystemRoot','PATH','PATHEXT','COMSPEC','WINDIR','LANG'])if(process.env[k])settings[k]=process.env[k]
Object.assign(settings,{HOME:folder,USERPROFILE:folder,TMP:folder,TEMP:folder,
  GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',
  GIT_TERMINAL_PROMPT:'0',GIT_ALLOW_PROTOCOL:'file',GIT_NO_LAZY_FETCH:'1',
  GIT_TEMPLATE_DIR:folder+'/empty',GIT_AUTHOR_NAME:'Fixture',GIT_COMMITTER_NAME:'Fixture',
  GIT_AUTHOR_EMAIL:'fixture@example.invalid',GIT_COMMITTER_EMAIL:'fixture@example.invalid',
  NODE_DISABLE_COMPILE_CACHE:'1'})
fs.mkdirSync(settings.GIT_TEMPLATE_DIR)
let assertions=0
function execute(cmd,args,{cwd=repo,input,fail=false}={}){
  const res=spawnSync(cmd,args,{cwd,env:settings,input,encoding:'utf8',windowsHide:true,stdio:['pipe','pipe','pipe']})
  if(!fail&&res.status!==0){
    const category=res.stderr.match(/Release blocked: ([a-z-]+)/)?.[1]
    console.error('failure',assertions,category||'git',res.status)
  }
  check(!res.error&&res.status!==null&&(fail?res.status!==0:res.status===0),'subprocess '+assertions)
  if(fail)check(fail==='guard'?/Release blocked:/.test(res.stderr):fail==='filter'?/filter|clean/i.test(res.stderr):/Release blocked|prior-hook|existing-output/.test(res.stderr),'wrong refusal '+assertions)
  assertions++
  return res.stdout.trim()
}
const git=(...args)=>execute('git',args)
const cli='tools/release/release.mjs'
const run=(...args)=>execute(process.execPath,[cli,...args])
const block=(...args)=>execute(process.execPath,[cli,...args],{fail:true})
const file=n=>join(repo,n)
const write=(n,s)=>fs.writeFileSync(file(n),s)
const read=n=>fs.readFileSync(file(n),'utf8')
const safe='public-note.txt'
const fake=['s','k','-'].join('')+randomBytes(23).toString('hex')
try{
  const synthetic=randomBytes(12).toString('hex')
  const denied=[synthetic]
  check(literalRisk('app.'+synthetic+'.desktop',denied)&&literalRisk(synthetic+'.example',denied)&&
    !literalRisk('org.zhiban.teacher',denied),'reverse domain')
  for(const sample of [fake,'postgres'+'://'+randomBytes(8).toString('hex'),
    'BEGIN'.padStart(10,'-')+' PRIVATE KEY'+'-'.repeat(5),
    'DT_MYSQL_PASSWORD'+'='+randomBytes(12).toString('hex'),
    'https:'+'//'+'internal-'+randomBytes(6).toString('hex')+'.corp']){
    check(issues(sample).length,'detector')
  }
  execute('git',['clone','--no-hardlinks','--local','--quiet',process.cwd(),repo],{cwd:folder})
  execute('git',['clone','--bare','--no-hardlinks','--local','--quiet',repo,target],{cwd:folder})
  git('remote','remove','origin')
  git('config','core.autocrlf','false')
  const before=git('rev-parse','HEAD')
  execute(process.execPath,['--input-type=module','-e',
    "import {compatibility} from './tools/release/compatibility.mjs';compatibility(process.argv[1])",folder])
  const custom='prior hooks'
  fs.mkdirSync(file(custom))
  const oldPush='#!/bin/sh\ncat > .git/prior-input\n'
  const oldCommit='#!/bin/sh\necho ran > .git/prior-commit\n'
  for(const [hook,script] of [['pre-push',oldPush],['pre-commit',oldCommit]]){
    fs.writeFileSync(file(custom+'/'+hook),script,{mode:0o755})
  }
  git('config','core.hooksPath',custom)
  const config=read('.git/config')
  fs.writeFileSync(file('.git/config.lock'),'held',{flag:'wx'})
  block('install')
  check(read('.git/config')===config,'failed install changed config')
  fs.unlinkSync(file('.git/config.lock'))
  // A disabled hooks path is a deliberate user choice.
  git('config','core.hooksPath','/dev/null')
  const disabled=read('.git/config')
  block('install')
  check(disabled===read('.git/config'),'disabled')
  git('config','core.hooksPath',custom)
  const originalConfig=read('.git/config')
  run('install-legacy')
  git('hook','run','pre-commit')
  run('uninstall')
  check(originalConfig===read('.git/config'),'legacy rollback')
  run('install')
  run('uninstall')
  check(originalConfig===read('.git/config'),'rollback')
  run('install')
  check(git('config','--get','filter.teacher-mask.required')==='true','required')
  boundaries({file,git,execute,run,block,check,target,folder,before})
  const template='teacher/deployment.example.json'
  const sourceTemplate=read(template)
  const model=JSON.parse(sourceTemplate)
  const source=Object.fromEntries(Object.keys(model).reverse().map(k=>[k,fake]))
  const privateText=JSON.stringify(source)
  write(template,privateText)
  const originalBlob=git('rev-parse',':'+template)
  write(custom+'/pre-commit','#!/bin/sh\nexit 1\n')
  execute('git',['hook','run','pre-commit'],{fail:true})
  if(process.platform!=='win32'){
    fs.chmodSync(file(custom+'/pre-commit'),0o600)
    git('hook','run','pre-commit')
    fs.chmodSync(file(custom+'/pre-commit'),0o755)
  }
  write(custom+'/pre-commit',oldCommit)
  for(const missing of ['missing-teacher-clean-filter','exit 1']){
    execute('git',['-c','filter.teacher-mask.clean='+missing,'add','--',template],{fail:'filter'})
    check(git('rev-parse',':'+template)===originalBlob,'required failure')
  }
  for(const malformed of [privateText.replace('{','{"UNKNOWN":"1",'),
    privateText.replace('{','{"TEACHER_REGISTER":"1",'),JSON.stringify({TEACHER_REGISTER:false}),
    JSON.stringify({...source,TEACHER_REGISTER:42}),'{']){
    write(template,malformed)
    execute('git',['add','--',template],{fail:true})
    check(git('rev-parse',':'+template)===originalBlob&&read(template)===malformed,'malformed')
  }
  write(template,privateText)
  git('add','--',template)
  const masked=git('show',':'+template)
  check(masked!==sourceTemplate.trim()&&read(template)===privateText&&!masked.includes(fake)&&
    Object.keys(JSON.parse(masked)).length===28&&Object.values(JSON.parse(masked)).every(v=>v==='INVALID_REPLACE_OR_REMOVE'),'clean')
  const unsaved=JSON.stringify({...source,DT_SOLO_KEY:randomBytes(32).toString('hex')},null,4)
  write(template,unsaved)
  const partial='notes.md'
  write(partial,'staged text\n')
  git('add',partial)
  write(partial,'unstaged text\n')
  git('commit','-qm','managed fixture')
  const managed=git('rev-parse','HEAD')
  git('push','--quiet',target,'HEAD:refs/heads/masked')
  const remoteShow=name=>git('--git-dir='+target,'show','refs/heads/masked:'+name)
  check(read(template)===unsaved&&git('show','HEAD:'+template)===masked&&remoteShow(template)===masked&&
    read(partial)==='unstaged text\n'&&remoteShow(partial)==='staged text','partial commit')
  const outs=['one','two'].map(v=>join(folder,v))
  for(const dest of outs){
    fs.mkdirSync(dest)
    run('export',dest)
    const data=fs.readFileSync(join(dest,'ai-teacher-'+managed+'.tar'))
    check(data.includes(masked)&&!data.includes(fake)&&!data.includes(JSON.parse(unsaved).DT_SOLO_KEY)&&read(template)===unsaved,'managed export')
  }
  const files=['deeptutor/services/session/compaction.py','.env.example','.gitattributes']
  for(const path of files)write(path,read(path)+'\n# harmless review note\n')
  write('ui.mjs','export const ui = { key: "theme-preference", login: "/#login", account: "/account" }\n')
  write('links.md','https://nextjs.org/docs\nhttps://fastapi.tiangolo.com/tutorial/\n')
  git('add',...files,'ui.mjs','links.md')
  git('commit','-qm','valid source edits')
  git('push','--quiet',target,'HEAD:refs/heads/edits')
  run('check')
  if(process.platform==='win32')execute(process.execPath,[cli,'stage'],{cwd:repo[0].toLowerCase()+repo.slice(1)})
  const safeTip=git('rev-parse','HEAD')
  const generated=randomBytes(18).toString('hex')
  const privateHeader='-'.repeat(5)+'BEGIN OPENSSH PRIVATE KEY'+'-'.repeat(5)
  const cases=[
    ...['postgresql+psycopg2','mysql+mysqlconnector','mssql+pyodbc','oracle+oracledb','redis+ssl']
      .map(d=>d+':'+'//u:'+generated+'@192.0.2.1/db'),
    ['Driver','={demo};','Server','=host;','UID','=fixture;','PWD','=',generated].join(''),
    ['Data Source','=host;','Initial Catalog','=sample;','User ID','=name;','Password','=',generated].join(''),
    ...['|','>','|-','|+','>-','>+','|2-','>+2'].map((v,i)=>'service:\n  '+(['password','api_token'][i%2])+': '+v+' # value\n\n    '+generated),
    'DB_PASS'+'='+generated,'ark_token_val'+'='+generated,
    Buffer.from(privateHeader).toString('base64'),Buffer.from(privateHeader).toString('base64url')
  ]
  // Every sample is committed with the commit hook deliberately bypassed
  // in this disposable clone. Each push must still fail before any ref lands.
  for(const [i,sample] of [...cases,'ordinary'].entries()){
    const path=i===cases.length?'local.env.backup':'leak.yaml'
    write(path,sample+'\n')
    git('add','-f',path)
    execute('git',['commit','-qm','reject'],{fail:true})
    git('commit','--no-verify','-qm','unsafe sample')
    block('check')
    execute('git',['push','--quiet',target,'HEAD:refs/heads/refused'],{fail:true})
    git('switch','--detach','-q',safeTip)
  }
  check(!git('--git-dir='+target,'for-each-ref','refs/heads/refused'),'remote leak')
  write(partial,'staged text\n')
  write(template,masked+'\n')
  // Refresh the two restored fixture stat entries on Windows before switching.
  git('add','--',partial,template)
  check(git('write-tree')===git('rev-parse','HEAD^{tree}'),'fixture restoration')
  git('switch','--detach','-q',before)

  const installed=read('.git/config')
  run('install')
  check(installed===read('.git/config')&&read(custom+'/pre-push')===oldPush&&
    read(custom+'/pre-commit')===oldCommit,'hooks')
  write(safe,fake)
  git('add',safe)
  write(safe,'clean\n')
  execute('git',['commit','-qm','fixture'],{fail:true})
  check(git('show',':'+safe)===fake&&read(safe)==='clean\n'&&fs.existsSync(file('.git/prior-commit')),'staged-object')
  git('add',safe)
  git('commit','-qm','clean fixture')
  const good=git('rev-parse','HEAD')
  git('tag','-a','safe-tag','-m','approved fixture')
  git('push','--quiet',target,'HEAD:refs/heads/accepted','refs/tags/safe-tag:refs/tags/safe-tag')
  check(read('.git/prior-input').trim().split('\n').length===2,'stdin')
  git('mv',safe,'session.sqlite')
  block('stage')
  git('mv','session.sqlite',safe)
  write(safe,fake)
  git('add',safe)
  git('commit','--no-verify','-qm','unsafe fixture')
  const bad=git('rev-parse','HEAD')
  git('rm','--quiet',safe)
  git('commit','--no-verify','-qm','removed fixture')
  const tip=git('rev-parse','HEAD')
  git('tag','-a','hidden-history','-m','fixture',tip)
  git('tag','-a','unsafe-annotation','-m',fake,good)
  for(const refs of [
    ['HEAD:refs/heads/new-branch'],['refs/tags/hidden-history'],
    ['refs/tags/unsafe-annotation'],[good+':refs/heads/another',bad+':refs/heads/blocked'],
    ['HEAD:refs/heads/accepted']]){
    execute('git',['push','--quiet',target,...refs],{fail:true})
  }
  check(git('--git-dir='+target,'rev-parse','refs/heads/accepted')===good,'target changed')
  block('check')
  block('export',folder)
  git('switch','--detach','--quiet',before)
  write('ignored.txt',fake)
  write(safe,'not part of the exported commit')
  git('add',safe)
  const index=fs.readFileSync(file('.git/index'))
  const preserve=()=>check(index.equals(fs.readFileSync(file('.git/index')))&&read('ignored.txt')===fake&&
    read(safe)==='not part of the exported commit'&&read('.git/config')===installed,'state')
  const archive=join(folder,'ai-teacher-'+before+'.tar')
  fs.writeFileSync(archive,'previous',{flag:'wx'})
  block('export',folder)
  check(fs.readFileSync(archive,'utf8')==='previous','overwrite')
  fs.unlinkSync(archive)
  const child=spawn(process.execPath,[cli,'export',folder],{cwd:repo,env:settings,stdio:'ignore',windowsHide:true})
  const finish=once(child,'exit')
  await new Promise(r=>setTimeout(r,150))
  child.kill()
  await finish
  preserve()
  check(!fs.existsSync(archive),'interrupt')
  const profile=join(folder,'deployment.json')
  const names=Object.keys(JSON.parse(read('teacher/deployment.example.json')))
  const payload=Object.fromEntries(names.map(n=>[n,randomBytes(32).toString('hex')]))
  Object.assign(payload,{TEACHER_REGISTER:'0',TEACHER_ORIGIN:'https://study.invalid',
    TEACHER_PAYMENT_URL:'https://pay.invalid/create',TEACHER_PAYMENT_HOST:'pay.invalid',
    TEACHER_OPERATOR:'Fixture',TEACHER_CONTACT:'help@study.invalid',DT_SOLO_KEY:fake})
  fs.writeFileSync(profile,JSON.stringify(payload),{mode:0o600})
  settings.TEACHER_HOME=folder
  const assertUnchanged=()=>{
    const loaded=JSON.parse(fs.readFileSync(profile,'utf8'))
    check(loaded.DT_SOLO_KEY===fake&&JSON.stringify(loaded)===JSON.stringify(payload),'profile changed')
    preserve()
  }
  // Parse fresh, synthetic deployment data with the application module in a
  // blank child. No credentials, HTTP requests or production verifier are used.
  const code=[
    "import fs from 'node:fs'",
    "import {deployment} from './teacher/backend/saas/live/deployment.mjs'",
    "const v=JSON.parse(fs.readFileSync(process.argv[1],'utf8'))",
    "const s=deployment(v)",
    "if(s.origin!==v.TEACHER_ORIGIN||s.payment!==v.TEACHER_PAYMENT_URL||s.email!==v.TEACHER_CONTACT)process.exit(2)",
    "const deniedPort=v.TEACHER_ORIGIN+':8443'",
    "for(const override of [{TEACHER_PAYMENT_HOST:'different.invalid'},{TEACHER_PAYMENT_URL:v.TEACHER_PAYMENT_URL.replace('https:','http:')},{TEACHER_ORIGIN:deniedPort},{TEACHER_PUBLIC:'1'}]){",
    "let blocked=false;try{deployment({...v,...override})}catch{blocked=true};if(!blocked)process.exit(3)}"
  ].join('\n')
  const load=()=>execute(process.execPath,['--input-type=module','-e',code,profile])
  load()
  assertUnchanged()
  run('export',folder,'--profile',profile)
  const first=fs.statSync(archive)
  assertUnchanged()
  const copy=join(folder,'second')
  fs.mkdirSync(copy)
  run('export',copy)
  const archive2=join(copy,'ai-teacher-'+before+'.tar')
  for(const item of [archive,archive2]){
    const tar=fs.readFileSync(item)
    check(!tar.includes(fake)&&tar.includes(read('teacher/deployment.example.json')),'mask')
    for(const n of names)if(payload[n].length>=48)check(!tar.includes(payload[n]),'masked field')
  }
  check(fs.readFileSync(archive).equals(fs.readFileSync(archive2)),'two clean outputs')
  run('export',folder)
  const second=fs.statSync(archive)
  check(first.ino===second.ino&&first.size===second.size,'repeatability')
  assertUnchanged()
  load()
  const unknown=join(folder,'unknown.json')
  fs.writeFileSync(unknown,JSON.stringify({unknown:fake}),{mode:0o600})
  block('export',folder,'--profile',unknown)
  check(fs.readFileSync(archive).equals(fs.readFileSync(archive2)),'unchanged success')
  preserve()
  console.log('Local guard regression passed',assertions)
} catch (e) {
  console.error('Local regression failed',assertions,/^[a-z -]+\d*$/i.test(e.message)?e.message:'operation')
  process.exitCode=1
} finally {
  if(fs.realpathSync(folder)===folder&&relative(base,folder).startsWith('guard-'))
    fs.rmSync(folder,{recursive:true,force:false,maxRetries:5})
}
