// Back-office composition only. The source loaders read a detached export or a
// restricted legacy revision, never a filename, URI or grant supplied by an HTTP client.
import {randomBytes,createHmac} from 'node:crypto'
import {hash} from '../migration/batch.mjs'
import {sha,partition} from './oss.mjs'
import {scope} from './access.mjs'
import {key,requireThat} from './mysql.mjs'

const types=new Set(['original','excerpt','work','pack','embedded','attachment','lesson_audio'])
const label=(source,version)=>hash([source,version])
export function planArchive(entries){
  requireThat(Array.isArray(entries)&&entries.length>0,'EmptyArchive',422)
  const seen=new Map(),latest=new Map()
  for(const e of entries){
    const source=key(e.source),version=key(e.version)
    requireThat(!seen.has(label(source,version))&&(e.previous??null)===(latest.get(source)??null),'VersionChain',409)
    requireThat(types.has(e.purpose)&&e.approved===true&&Number.isSafeInteger(e.bytes)&&e.bytes>0&&
      e.bytes<=180*1024*1024&&/^[a-f0-9]{64}$/.test(e.sha256)&&typeof e.name==='string'&&
      Object.keys(e).every(k=>['source','version','previous','purpose','approved','bytes','sha256','name','page','recipients','generated'].includes(k)),
      'SourceNotApproved',422)
    if(e.purpose==='lesson_audio')requireThat(e.generated===true,'NoMicrophone',422)
    if(e.purpose==='excerpt')requireThat(Number.isSafeInteger(e.page)&&e.page>=1,'MissingPage',422)
    const recipients=e.recipients??[]
    requireThat(Array.isArray(recipients)&&new Set(recipients.map(key)).size===recipients.length&&
      (!recipients.length||['lesson_audio','excerpt','work'].includes(e.purpose)),'InvalidRecipients',422)
    seen.set(label(source,version),e)
    latest.set(source,version)
  }
  return {versions:seen.size,sources:latest.size,bytes:entries.reduce((n,e)=>n+e.bytes,0),snapshot:hash(entries)}
}
export async function restoreArchive(files,session,entries,{action,snapshot,load}={}){
  const list=structuredClone(entries)
  const plan=planArchive(list)
  if(action===undefined||action==='plan')return plan
  requireThat(action==='restore'&&snapshot===plan.snapshot&&typeof load==='function','ConfirmArchive',409)
  const restored=new Map()
  for(const [index,e] of list.entries()){
    try{
      const {source,version,purpose,name,page=null,bytes,sha256}=e
      const content=await load({source,version,purpose})
      requireThat(Buffer.isBuffer(content)&&content.length===bytes&&sha(content)===sha256,'DamagedSource')
      const prior=e.previous?restored.get(label(source,e.previous)):null
      const r=await files.upload(session,{source,version,name,purpose,page,sha256,bytes,prior},content)
      const old=await files.locate(session,{source,version,page})
      const saved=await files.download(session,old)
      requireThat(old.revision===r.revision&&saved.bytes.equals(content),'Verification')
      for(const actor of e.recipients??[])await files.share(session,old,actor)
      restored.set(label(source,version),r.revision)
    }catch{
      // Replaying this snapshot rechecks earlier revisions but never clears a revocation.
      return {complete:false,verified:restored.size,blockedAt:index,retainSource:true}
    }
  }
  return {complete:true,verified:restored.size,retainSource:true}
}

// Compare the operator's in-scope object inventory with current and replaced parts.
// No bytes, complete keys, filenames, user identities or delete capabilities are returned.
export async function reconcile(db,session,inventory){
  requireThat(Array.isArray(inventory),'MissingInventory')
  return db.read(async q=>{
    const c=await scope(q,db,session,'owner')
    const base='deeptutor/'+db.environment+'/attachments/'+partition(db.environment,c.space)+'/'
    const actual=new Set()
    for(const path of inventory){
      requireThat(typeof path==='string'&&path.startsWith(base)&&/^[a-f0-9]{64}$/.test(path.slice(base.length)))
      actual.add(path.slice(base.length))
    }
    const parts=await q.all('SELECT storage_id,version_tag FROM file_part WHERE space_id=?',c.space)
    const repairs=await q.all('SELECT old_id,replacement FROM file_repair WHERE space_id=?',c.space)
    const known=new Set(repairs.flatMap(r=>[r.old_id,r.replacement]))
    const secret=randomBytes(32),differences=[]
    function hold(kind,id){
      differences.push({kind,token:createHmac('sha256',secret).update(id).digest('hex').slice(0,24)})
    }
    for(const p of parts){
      known.add(p.storage_id)
      if(!p.version_tag)hold('unconfirmed',p.storage_id)
      else if(!actual.has(p.storage_id))hold('missing',p.storage_id)
    }
    for(const id of actual)if(!known.has(id))hold('orphan',id)
    return {differences,retained:actual.size,requiresReview:differences.length>0}
  })
}
