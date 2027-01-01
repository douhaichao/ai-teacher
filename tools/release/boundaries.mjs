import fs from 'node:fs'
import {randomBytes} from 'node:crypto'
import {join} from 'node:path'
import {issues} from './policy.mjs'

// Called only in verify.mjs's disposable checkout and bare repository.
export function boundaries({file,git,execute,run,block,check,target,folder,before}){
  const random=()=>randomBytes(18).toString('hex')
  const fields=['private_key','private_key','passphrase','passphrase','key_passphrase',
    'vault_key','signing_key','encryption_key','master_key','access_key','ssh_key','auth_key']
  const blocks=fields.map((k,i)=>(i>=9?'cloud':'crypto')+':\n  '+k+': '+
    (i===1?'|-':i===3?'>-':'|')+'\n    FAKE_'+k.toUpperCase()+'_'+random())
  const variants=['vaultKey','SIGN-KEY','Hmac_Key','jwtKey','AUTH-KEY','apiV3Key','keyPassPhrase',
    'client-secret','sshKey','serverPrivateKey','app_key','merchant_key','mch-key','paymentKey',
    'encrypt_key','dbPass','connectionString','databaseUrl','refreshToken','ark_token_val','dsn']
  const forms=['|','>','|-','|+','>-','>+','|2-','>+2','|-2','>2+','|2','>2']
  const nested=(key,form,value)=>'items:\n  - config:\n      "'+key+'": '+form+' # note\n\n        '+value
  const markers=['INVALID_REPLACE_OR_REMOVE','REPLACE_ME','<secret>']
  for(const [i,key] of [...new Set([...fields,...variants])].entries()){
    const value=random(),flag=markers[i%markers.length]
    for(const form of forms){
      check(issues(nested(key,form,value)).length,'block')
      check(issues(nested(key,form,flag+'\n        '+value)).length,'mixed')
      check(!issues(nested(key,form,flag)).length,'marker')
    }
    for(const quoted of [key,"'"+key+"'",'"'+key+'"']){
      check(issues(quoted+': '+value).length&&issues(quoted+': "'+value+'"').length,'scalar')
      check(!issues(quoted+': '+flag).length,'plain marker')
    }
  }
  blocks.push(nested('vaultKey','|2-','REPLACE_ME\n        '+random()),
    "items:\n  - 'api-V3-key': >+2 # example\n      "+random()+'\n      '+random(),
    nested('keyPassPhrase','>-2',random()),nested('connectionString','|+',random()),
    nested('HMAC-KEY','>2+',random()),'crypto:\n  signingKey: '+random())

  const roots=['deeptutor/services/session','tests/services/session',
    'web/app/(shell)/(utility)/space/chat-history',
    'web/app/(shell)/(workspace)/learning/mastery/[pathId]/sessions',
    'web/app/(shell)/(workspace)/learning/reading/[workspaceId]/sessions',
    'web/app/api/knowledge-bases/[kbName]/upload','web/components/sessions','web/components/workspaces']
  const path='guard-example.yaml'
  const put=(name,data)=>fs.writeFileSync(file(name),data)
  const literal=(...args)=>git('--literal-pathspecs',...args)
  const bare=(...args)=>git('--git-dir='+target,...args)
  const files=roots.map((dir,i)=>dir+'/'+(i<2?'test_guard_math.py':i===5?'guard.test.ts':'GuardSample.tsx'))
  const safe=fields.map((key,i)=>'- '+key+': '+forms[i]+' # sample\n    '+markers[i%3]).join('\n')
  git('switch','--detach','-q',before)
  for(const [i,name] of files.entries())
    put(name,i<2?'def test_sum():\n    assert 1 + 1 == 2\n':'export const sum = (a: number, b: number) => a + b\n')
  put(path,safe+'\n')
  literal('add','--',...files,path)
  git('commit','-qm','Add source tests and placeholder examples')
  const good=git('rev-parse','HEAD')
  git('push','-q',target,'HEAD:refs/heads/source-review')
  run('check')
  for(const name of [...files,path])
    check(bare('show','refs/heads/source-review:'+name)===fs.readFileSync(file(name),'utf8').trimEnd(),'readback')
  const refs=bare('for-each-ref')
  const ref='refs/heads/refused-change'
  const reject=()=>execute('git',['commit','-qm','Refuse local sample'],{fail:'guard'})
  const outbound=(objects)=>{
    const head=git('rev-parse','HEAD')
    block('check')
    block('export',folder)
    check(!fs.existsSync(join(folder,'ai-teacher-'+head+'.tar')),'archive')
    execute('git',['push','-q',target,'HEAD:'+ref],{fail:'guard'})
    check(bare('for-each-ref')===refs,'refs')
    const ids=[...new Set([...objects,head])]
    const lines=execute('git',['--git-dir='+target,'cat-file','--batch-check'],{input:ids.join('\n')+'\n'})
    check(lines===ids.map(id=>id+' missing').join('\n'),'objects')
  }
  console.log('Eight source paths and safe YAML published to local bare repository and read back')
  for(const [i,value] of blocks.entries()){
    put(path,value+'\n')
    git('add','--',path)
    reject()
    git('commit','--no-verify','-qm','Simulate bypass in disposable repository')
    const objects=[git('rev-parse','HEAD:'+path),git('rev-parse','HEAD'),git('rev-parse','HEAD^{tree}')]
    outbound(objects)
    git('rm','-q','--',path)
    git('commit','-qm','Remove test input')
    outbound(objects)
    git('switch','--detach','-q',good)
    if((i+1)%6===0)console.log('Rejected direct and earlier revisions',i+1)
  }
  const failures=[]
  for(const [i,dir] of roots.entries()){
    const ext=i<2?'.py':i===5?'.ts':'.tsx'
    const secret=(i<2?'':'export const ')+'privateKey = "'+random()+'"\n'
    failures.push([dir+'/bad'+ext,secret],[dir+'/notes.json'+ext,random()],
      [dir+'/draft.'+['sqlite','db','json','csv','log','key','pem','jsonl'][i],random()],
      [dir+'/.env.local',random()])
  }
  failures.push(['web/components/sessions/sub/module.ts','export const one = 1\n'],
    ['tests/other/session/unrelated.py','pass\n'])
  for(const [i,[name,body]] of failures.entries()){
    fs.mkdirSync(file(name.slice(0,name.lastIndexOf('/'))),{recursive:true})
    put(name,body)
    literal('add','-f','--',name)
    reject()
    if(i<4){
      git('commit','--no-verify','-qm','Probe forbidden item')
      outbound([git('rev-parse','HEAD:'+name)])
      git('switch','--detach','-q',good)
    }else literal('restore','--staged','--worktree','--source=HEAD','--',name)
  }
  git('switch','--detach','-q',before)
  console.log('Source boundary refusals',failures.length)
}
