// Windows, Node 24 with bundled npm. Start in an audited full clone.
// Supply an empty, private parent for disposable outputs. No existing install is reused.
import fs from 'node:fs'
import {dirname,join,resolve,relative,isAbsolute,sep} from 'node:path'
import {createRequire} from 'node:module'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {entries,git,need} from './policy.mjs'

function rehearse(){
  need(process.platform==='win32'&&process.argv.length===3)
  const root=fs.realpathSync(process.argv[2])
  const rel=relative(fs.realpathSync('.'),root)
  need((isAbsolute(rel)||rel.startsWith('..'+sep))&&!fs.readdirSync(root).length,'workspace')
  const dir=name=>{const path=join(root,name);fs.mkdirSync(path);return path}
  const home=dir('h'),tmp=dir('t'),a=dir('a'),b=dir('b'),fresh=dir('f')
  const node=process.execPath,npm=join(dirname(node),'node_modules/npm')
  const env={HOME:home,USERPROFILE:home,LOCALAPPDATA:home,APPDATA:home,TEMP:tmp,TMP:tmp,TMPDIR:tmp,
    TEACHER_HOME:home,TEACHER_MYSQL_LAB_HOME:dir('empty'),GIT_ALLOW_PROTOCOL:'file',
    GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'NUL',GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1',
    PYTHONNOUSERSITE:'1',PYTHONUTF8:'1',PIP_CONFIG_FILE:'NUL',PIP_DISABLE_PIP_VERSION_CHECK:'1',
    NEXT_TELEMETRY_DISABLED:'1',DO_NOT_TRACK:'1',NODE_DISABLE_COMPILE_CACHE:'1',
    HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',npm_config_audit:'false',npm_config_fund:'false',
    npm_config_logs_max:'0',npm_config_userconfig:join(home,'user.npmrc'),npm_config_globalconfig:join(home,'global.npmrc')}
  for(const k of ['SystemRoot','windir','PATH','PATHEXT','COMSPEC','ProgramFiles','ProgramData',
    'PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS'])if(process.env[k])env[k]=process.env[k]
  function run(label,exe,args,cwd=fresh,extra={}){
    const r=spawnSync(exe,args,{cwd,env:{...env,...extra},stdio:'pipe',encoding:'utf8',windowsHide:true,maxBuffer:50e6})
    need(r.status===0,label)
    console.log('Passed',label,...(r.stdout.match(/\b(?:pass|fail|tests|skipped) \d+/g)||[]).slice(-4))
  }
  for(const args of [['stage'],['check'],['export',a],['export',b]])
    run(args[0],node,['tools/release/release.mjs',...args],process.cwd())
  const id=git('rev-parse','HEAD')
  const archive=d=>join(d,'ai-teacher-'+id+'.tar')
  const hash=d=>createHash('sha256').update(fs.readFileSync(archive(d))).digest('hex')
  const digest=hash(a)
  need(digest===hash(b),'archives')
  console.log('Source',id,digest)
  const tar=createRequire(import.meta.url)(join(npm,'node_modules/tar'))
  tar.x({file:archive(a),cwd:fresh,strict:true,sync:true})
  const tree=entries(id)
  function verifyFiles(){
    for(const [path,{id}]of tree){
      const data=fs.readFileSync(join(fresh,path))
      need(createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex')===id,'tree')
    }
    console.log('Verified files',tree.size)
  }
  verifyFiles()
  const cache=process.env.REHEARSAL_CACHE
  const deps=cache?{PIP_CACHE_DIR:join(cache,'pip_cache_dir'),npm_config_cache:join(cache,'npm_config_cache'),npm_config_prefer_offline:'true'}:{}
  if(process.env.REHEARSAL_OFFLINE==='1'){
    need(cache&&isAbsolute(cache)&&!process.env.REHEARSAL_PROXY,'cache')
    Object.assign(deps,{PIP_NO_INDEX:'1',PIP_FIND_LINKS:join(cache,'wheels'),npm_config_offline:'true'})
  }
  const proxy=process.env.REHEARSAL_PROXY
  if(proxy){
    need(/^http:\/\/127\.0\.0\.1:\d+$/.test(proxy),'proxy')
    deps.HTTP_PROXY=deps.HTTPS_PROXY=proxy
  }
  run('venv','python',['-I','-m','venv','.venv'])
  const py=resolve(fresh,'.venv/Scripts/python.exe')
  run('modules',py,['-m','pip','install','-r','requirements/modules/server.txt','-r',
    'requirements/modules/providers.txt','-r','requirements/modules/calendar.txt'],fresh,deps)
  run('package',py,['-m','pip','install','-e','.','--no-deps'],fresh,deps)
  const install=join(npm,'bin/npm-cli.js')
  for(const path of ['teacher/backend/saas','web'])
    run('dependencies',node,[install,'--prefix',path,'ci','--ignore-scripts'],fresh,deps)
  const local={NODE_OPTIONS:'--import='+pathToFileURL(join(fresh,'tools/release/local-only.mjs')).href}
  run('web',node,[install,'--prefix','web','run','build'],fresh,local)
  run('deployment',node,['tools/release/runtime.mjs',tmp],fresh,local)
  run('teacher',node,[install,'--prefix','teacher/backend/saas','run','test:teacher'],fresh,local)
  run('startup',node,['tools/release/smoke.mjs',tmp],fresh,local)
  verifyFiles()
}
try{rehearse()}catch(e){
  console.error('Rehearsal failed',e.name==='Error'&&/^(?:workspace|tree|stage|check|export|archives|proxy|cache|venv|modules|package|dependencies|web|deployment|teacher|startup)$/.test(e.message)?e.message:'operation')
  process.exitCode=1
}
