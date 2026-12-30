import {mkdir,writeFile,rename,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {config,connection,storage,valid,diagnostic} from './settings.mjs'
import {allowPrivateBucket,confirm,retrieve,storeOnce} from './objects.mjs'
import {build,digest,stats,canonical,objectKey} from './catalogue.mjs'
import {publish,readRelease} from './mysql.mjs'
const report=x=>console.log(JSON.stringify(x))
async function safeCache(dir,version,bundle){
  await mkdir(dir,{recursive:true,mode:0o700})
  const dest=join(dir,version+'.json')
  try{await writeFile(dest,JSON.stringify(bundle),{mode:0o600,flag:'wx'})}
  catch(e){if(e.code!=='EEXIST')throw e}
  valid(digest(JSON.parse(await readFile(dest,'utf8')))===version,'WrongLocalSnapshot')
}
async function switchTo(dir,version,mode){
  const tmp=join(dir,randomUUID()+'.tmp')
  await writeFile(tmp,JSON.stringify({version,mode}),{mode:0o600,flag:'wx'})
  await rename(tmp,join(dir,'active.json'))
}
async function main(){
  const [mode,version]=process.argv.slice(2)
  const {DT_LIBRARY_HOME:dir,FAMILY_PAPERS:home}=process.env
  valid(dir&&/^[a-f0-9]{64}$/.test(version)&&['oss','mysql','check','prepare'].includes(mode),'Usage')
  const cfg=config(),oss=storage(cfg)
  let bundle,assets
  if(process.argv.includes('--from-oss')){
    await allowPrivateBucket(oss,cfg.oss.bucket)
    const entry={sha256:version,ext:'json'}
    const info=await oss.head(objectKey(entry))
    entry.size=Number(info.res.headers['content-length'])
    valid(entry.size<=16*1024*1024,'SnapshotTooLarge')
    await confirm(oss,entry)
    bundle=JSON.parse((await retrieve(oss,entry)).toString())
    assets=new Map(bundle.materials.flatMap(m=>[m.pdf,m.text].filter(Boolean).map(file=>[objectKey(file),{file}])))
  }else{
    valid(home,'MissingPrivateLibrary')
    ;({bundle,assets}=await build(home))
  }
  valid(digest(bundle)===version,'VersionMismatch')
  await safeCache(dir,version,bundle)
  report({version,...stats(bundle)})
  if(mode==='prepare')return
  await allowPrivateBucket(oss,cfg.oss.bucket)
  const queue=[...assets.values()]
  await Promise.all(Array.from({length:5},async()=>{while(queue.length)await confirm(oss,queue.pop().file)}))
  if(!process.argv.includes('--from-oss')&&mode!=='check'){
    const src=Buffer.from(JSON.stringify(canonical(bundle)))
    const file={sha256:version,size:src.length,ext:'json'}
    await storeOnce(oss,{src,file})
    await retrieve(oss,file)
  }
  report({privateObjects:assets.size})
  if(mode==='mysql'||mode==='check'){
    const db=await connection(cfg)
    try{
      if(mode==='mysql')report(await publish(db,bundle,version))
      const copy=await readRelease(db,version)
      valid(digest(copy)===version,'ReadbackMismatch')
    }finally{await db.end()}
  }
  if(mode!=='check')await switchTo(dir,version,mode)
  report({mode,verified:true})
}
main().catch(e=>{report({error:diagnostic(e),status:Number(e.status)||0,errno:Number(e.errno)||0});process.exitCode=1})
