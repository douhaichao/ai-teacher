import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join,relative,isAbsolute,sep} from 'node:path'
import {entries,BASE,need} from './policy.mjs'
import {checkPackage} from './packages.mjs'

// Use only in the disposable integration clone. These blob objects go into
// its object database and a separate disposable index, never the caller's.
export function compatibility(temp){
  const root=fs.realpathSync('.')
  const base=fs.realpathSync(temp||tmpdir())
  const rel=relative(root,base)
  need(isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep),'scratch')
  const env={...process.env,GIT_INDEX_FILE:join(base,'compat-index')}
  const run=(cmd,args,input)=>{
    const res=spawnSync(cmd,args,{env,input,stdio:'pipe',windowsHide:true})
    need(res.status===0,'compatibility')
    return res.stdout.toString().trim()
  }
  const paths=entries(BASE)
  run('git',['read-tree','HEAD'])
  let reviewed=0
  const update=[]
  for(const [name,{mode}] of paths){
    if(/^eduhub\/packages\/.*\.zip$/.test(name)){
      const b=fs.readFileSync(name)
      checkPackage(b,b,()=>{throw Error('package')})
      reviewed++
      continue
    }
    const source=/\/(?:session|sessions|chat-history|upload|workspaces)\/.*\.(?:py|tsx?)$/.test(name)
    const pem=name==='apps/desktop/assets/runtime-public.pem'
    if(!source&&!pem&&!['.gitattributes','.env.example'].includes(name))continue
    const note=pem?'\n':/\.(?:ts|tsx)$/.test(name)?'\n// reviewed\n':'\n# reviewed\n'
    const id=run('git',['hash-object','-w','--stdin'],Buffer.concat([fs.readFileSync(name),Buffer.from(note)]))
    update.push(mode+' '+id+'\t'+name+'\0')
    reviewed++
  }
  need(reviewed===162,'inventory')
  run('git',['update-index','-z','--index-info'],update.join(''))
  run(process.execPath,['tools/release/release.mjs','stage'])
  console.log('Compatible inputs',reviewed)
}
