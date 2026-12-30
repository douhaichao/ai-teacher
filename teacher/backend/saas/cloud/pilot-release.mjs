// Run on the private publishing machine only. No cloud credentials in the learning service.
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {readBank} from '../bank.mjs'
import {storage,config,diagnostic,connection} from './settings.mjs'
import {objectKey,digest,stats} from './catalogue.mjs'
import {allowPrivateBucket,confirm,retrieve} from './objects.mjs'
import {readRelease} from './mysql.mjs'
import {buildPilot,inventory,validatePolicy,hashOK,requireValid,fingerprint} from './rights.mjs'

const read=async path=>JSON.parse((await readFile(path,'utf8')).replace(/^\uFEFF/,''))
const save=(path,obj)=>writeFile(path,JSON.stringify(obj,null,2)+'\n',{mode:0o600,flag:'wx'})
async function source(version,mode,home){
  if(mode==='verified-cache')return read(join(home,version+'.json'))
  const cfg=config()
  if(mode==='mysql'){
    const db=await connection(cfg)
    try{return await readRelease(db,version)}finally{await db.end()}
  }
  requireValid(mode==='oss')
  const client=storage(cfg),file={sha256:version,ext:'json'}
  await allowPrivateBucket(client,cfg.oss.bucket)
  file.size=Number((await client.head(objectKey(file))).res.headers['content-length'])
  requireValid(file.size>0&&file.size<=16*1024*1024)
  await confirm(client,file)
  return JSON.parse((await retrieve(client,file)).toString('utf8'))
}
async function run(){
  const [operation,mode,out,approval]=process.argv.slice(2)
  const {DT_LIBRARY_HOME:home,FAMILY_PAPERS:papers}=process.env
  requireValid(home&&papers&&out&&['inspect','build'].includes(operation))
  const {version}=await read(join(home,'active.json'))
  requireValid(hashOK(version))
  const bundle=await source(version,mode,home)
  requireValid(digest(bundle)===version&&bundle.format===1)
  const rows=inventory(bundle.packs)
  requireValid(fingerprint(rows)===fingerprint(inventory([...readBank(papers).values()])))
  await mkdir(out,{recursive:true,mode:0o700})
  if(operation==='inspect'){
    await save(join(out,'inventory.json'),{source:version,rows})
    console.log(JSON.stringify({mode,...stats(bundle),pending:rows.length}))
    return
  }
  const review=await read(approval)
  requireValid(review.source===version)
  const release=buildPilot(bundle.packs,review.grants)
  const policy=validatePolicy({format:1,version:release.version,enabled:review.enabled,generation:review.generation,grants:review.grants})
  await save(join(out,release.version+'.json'),release.bundle)
  await save(join(out,'policy.json'),policy)
  console.log(JSON.stringify({mode,version:release.version,...stats({...release.bundle,materials:[]})}))
}
run().catch(err=>{console.error('发布未完成',diagnostic(err));process.exitCode=1})
