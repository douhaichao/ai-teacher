import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {config,connection,storage,valid,diagnostic} from './settings.mjs'
import {digest,stats,sha} from './catalogue.mjs'
import {retrieve} from './objects.mjs'
import {readRelease} from './mysql.mjs'
import {localPapers} from '../../practice/papers.mjs'
import {textbooks} from '../../textbooks.mjs'
function unavailable(){throw Object.assign(Error('资料暂时不可用，请稍后重试'),{status:503})}
export function serveLibrary(bundle,mode,source,localRoot){
  const materials=new Map(bundle.materials.map(m=>[m.meta.id,m]))
  const list=type=>bundle.materials.filter(x=>x.type===type).map(x=>x.meta)
  const status={catalogue:mode,files:source?'private-oss':'local',...stats(bundle)}
  async function load(type,id,part){
    const item=materials.get(id)
    const pdf=part==='pdf'
    if(!item||item.type!==type||!(pdf||(part==='md'&&type==='book'&&item.text)))throw Object.assign(Error('未找到资料'),{status:404})
    const asset=pdf?item.pdf:item.text
    if(source){
      try{return await source(asset)}catch(e){console.warn('资料读取转到本地副本',diagnostic(e))}
    }
    try{
      const bytes=await (type==='book'?textbooks(localRoot,id,part):localPapers(localRoot).read(id))
      valid(sha(bytes)===asset.sha256,'BadFallback')
      return bytes
    }catch{unavailable()}
  }
  return {status,packs:new Map(bundle.packs.map(p=>[p.pack,p])),
    books:(id,part)=>id?load('book',id,part):list('book'),
    papers:{list:()=>list('paper'),read:id=>load('paper',id,'pdf')}}
}
export async function startLibrary(env){
  const dir=env.DT_LIBRARY_HOME
  if(!dir)return null
  try{
    const {version,mode}=JSON.parse(await readFile(join(dir,'active.json'),'utf8'))
    if(mode==='local')return null
    valid(['oss','mysql'].includes(mode)&&/^[0-9a-f]{64}$/.test(version),'InvalidPointer')
    const cfg=config(env)
    let bundle,client
    if(mode==='mysql'){
      let db
      try{
        db=await connection(cfg)
        bundle=await readRelease(db,version)
      }catch(e){console.warn('资料索引使用校验副本',diagnostic(e))}
      finally{if(db)await db.end().catch(()=>{})}
    }
    const fromMySQL=!!bundle
    if(!bundle){
      bundle=JSON.parse(await readFile(join(dir,version+'.json'),'utf8'))
      valid(digest(bundle)===version,'CorruptCatalogue')
    }
    client=storage(cfg)
    return serveLibrary(bundle,fromMySQL?'mysql':'verified-cache',file=>retrieve(client,file),env.FAMILY_PAPERS)
  }catch(e){console.warn('云资料库不可用，使用原有本地资料',diagnostic(e));return null}
}
