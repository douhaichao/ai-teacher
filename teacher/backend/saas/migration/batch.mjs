import {createHash,randomBytes,createHmac} from 'node:crypto'
import {demand,environment} from './schema.mjs'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'

export function canonical(v){
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']'
  if(v&&typeof v==='object'){
    demand(Object.getPrototypeOf(v)===Object.prototype,'BadObject')
    return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}'
  }
  demand(v===null||typeof v==='boolean'||typeof v==='string'||Number.isSafeInteger(v),'LossyValue')
  return JSON.stringify(v)
}
export const hash=v=>createHash('sha256').update(canonical(v)).digest('hex')
const identifier=v=>typeof v==='string'&&/^[A-Za-z0-9_.-]{1,64}$/.test(v)
const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
export const domains={
  portal:['account','space','member','order','receipt','entitlement','assignment','evidence','bean','usage','observation','work','thread','turn','document','file','grant'],
  native:['account','thread','turn','document','file','grant','memory','bookmark'],
  legacy:['account','assignment','attempt','bean','island','shelf','grant','file'],
  library:['pack','item','release','file','grant'],editorial:['draft','approval','source','file'],ops:['quota','audit']
}
const blocked=/password|passwd|token|api.?key|access.?key|credential|secret|private.?key|authorization|recording|microphone|cookie/i
function clean(v){
  if(v&&typeof v==='object')for(const [k,x] of Object.entries(v)){
    demand(!blocked.test(k)&&!['__proto__','constructor','prototype'].includes(k),'SensitiveField')
    clean(x)
  }
}
function validate(doc){
  environment(doc.environment)
  demand(typeof doc.source==='string'&&Object.hasOwn(domains,doc.source)&&identifier(doc.version)&&Array.isArray(doc.records),'Source')
  demand(Object.keys(doc).every(x=>['environment','source','version','records'].includes(x)),'UnknownField')
  clean(doc)
  const identities=new Set()
  for(const r of doc.records){
    demand(Object.keys(r).every(x=>['entity','key','scope','actor','data','refs','access','file'].includes(x)),'UnknownField')
    demand(domains[doc.source].includes(r.entity)&&identifier(r.key)&&identifier(r.scope)&&
      (r.actor==null||identifier(r.actor))&&r.data&&typeof r.data==='object'&&!Array.isArray(r.data),'Unmapped')
    demand(r.file===undefined||digest(r.file.sha256)&&Number.isSafeInteger(r.file.bytes)&&r.file.bytes>=0&&identifier(r.file.version),'FileEvidence')
    demand(r.entity!=='file'||r.file,'FileEvidence')
    demand(r.access===undefined||Array.isArray(r.access)&&r.access.every(identifier),'Grant')
    const key=hash([r.scope,r.entity,r.key])
    demand(!identities.has(key),'DuplicateKey')
    identities.add(key)
  }
  for(const r of doc.records){
    demand(r.refs===undefined||Array.isArray(r.refs),'References')
    for(const ref of r.refs??[])demand(identities.has(hash([r.scope,ref.entity,ref.key])),'Orphan')
    if(r.actor!=null)demand(identities.has(hash([r.scope,'account',r.actor])),'UnmappedIdentity')
    for(const user of r.access??[])demand(identities.has(hash([r.scope,'account',user])),'OrphanGrant')
  }
}
// Tokens have no meaning outside this run. Source identifiers stay in the restricted export.
export function review(doc){
  const secret=randomBytes(32),findings=[]
  const actors=new Set(),claims=new Map()
  const note=(position,code)=>findings.push({code,token:createHmac('sha256',secret).update(String(position)).digest('hex').slice(0,24)})
  for(const [i,r] of doc.records.entries()){
    if(r.entity!=='account')continue
    const key=hash([r.scope,r.key])
    if(actors.has(key))note(i,'DuplicateIdentity')
    actors.add(key)
    if(r.data?.native_id!=null){
      const binding=hash(r.data.native_id)
      if(!identifier(r.data.native_id)||claims.has(binding)&&claims.get(binding)!==key)note(i,'AmbiguousBinding')
      claims.set(binding,key)
    }
  }
  for(const [i,r] of doc.records.entries()){
    if(r.actor!=null&&!actors.has(hash([r.scope,r.actor])))note(i,'UnmappedIdentity')
    for(const a of r.access??[])if(!actors.has(hash([r.scope,a])))note(i,'OrphanGrant')
  }
  return findings
}
export function plan(doc){
  validate(doc)
  demand(!review(doc).length,'IdentityReview')
  const {environment:origin,source,version}=doc
  const entries=doc.records.map(r=>{
    const key=hash([r.scope,r.key])
    return {key,target:hash([origin,source,r.entity,key]),fingerprint:hash(r),record:r}
  }).sort((a,b)=>a.target<b.target?-1:a.target>b.target?1:0)
  const snapshot=hash([origin,source,version,entries.map(v=>[v.target,v.fingerprint])])
  return {summary:{origin,source,version,total:entries.length,snapshot},entries}
}
export async function transaction(db,fn){
  await db.beginTransaction()
  try{
    const r=await fn()
    await db.commit()
    return r
  }catch(e){await db.rollback().catch(()=>{});throw e}
}
export function labTable(db,table){
  demand(/^dt_lab_[0-9a-f]{12}_(migration|local|live|ops|editorial|catalog)$/.test(db),'LabOnly')
  demand(/^[a-z_]+$/.test(table),'Table')
  return db+'.'+table
}
// Staging writes only. The service DB never receives an insert from this importer.
export async function stage(db,database,doc,options){
  const {summary:s,entries}=plan(structuredClone(doc))
  if(options?.action===undefined||options.action==='plan')return s
  const {batch,action,snapshot,origin,chunk=100,afterPage}=options
  demand(['stage','resume'].includes(action)&&identifier(batch)&&s.snapshot===snapshot&&origin===s.origin&&
    Number.isInteger(chunk)&&chunk>=1&&chunk<=500,'Confirmation')
  demand(database.endsWith('_migration'),'NotStaging')
  const t=n=>labTable(database,n)
  const run=t('migration_run'),mapping=t('source_map'),row=t('import_row')
  let pos=0
  try{
    while(true){
      const result=await transaction(db,async()=>{
        const [[prior]]=await db.execute('SELECT * FROM '+run+' WHERE batch_id=? FOR UPDATE',[batch])
        if(!prior){
          demand(action==='stage','UnknownBatch')
          await db.execute('INSERT INTO '+run+' (batch_id,origin,source_id,source_version,snapshot_id,total,state) VALUES(?,?,?,?,?,?,?)',
            [batch,s.origin,s.source,s.version,s.snapshot,s.total,'loading'])
        }else{
          demand(prior.snapshot_id===snapshot&&prior.origin===origin&&prior.source_id===s.source&&
            prior.source_version===s.version&&Number(prior.total)===s.total,'SnapshotChanged')
          if(prior.state==='blocked')demand(action==='resume','NeedsReview')
        }
        pos=Number(prior?.checkpoint??0)
        const [[{n}]]=await db.execute('SELECT COUNT(*) AS n FROM '+row+' WHERE batch_id=?',[batch])
        demand(Number(n)===pos,'BadCheckpoint')
        if(prior?.state==='staged')return {state:'staged',checkpoint:pos}
        const stop=Math.min(pos+chunk,s.total)
        for(let i=pos;i<stop;i++){
          const v=entries[i]
          const keys=[s.origin,s.source,v.record.entity,v.key]
          const [[m]]=await db.execute('SELECT target_id FROM '+mapping+
            ' WHERE origin=? AND source_id=? AND entity=? AND source_key=? FOR UPDATE',keys)
          if(m)demand(m.target_id===v.target,'MappingConflict')
          else await db.execute('INSERT INTO '+mapping+' VALUES (?,?,?,?,?)',[...keys,v.target])
          await db.execute('INSERT INTO '+row+' VALUES(?,?,?,?,?)',[batch,i,v.target,v.fingerprint,canonical(v.record)])
        }
        const state=stop===s.total?'staged':'loading'
        await db.execute('UPDATE '+run+' SET checkpoint=?,state=? WHERE batch_id=?',[stop,state,batch])
        return {state,checkpoint:stop}
      })
      if(result.state==='staged'){
        const confirmed=await readStage(db,database,batch)
        demand(plan(confirmed).summary.snapshot===snapshot,'CorruptStage')
        return result
      }
      pos=result.checkpoint
      if(afterPage)await afterPage(result)
    }
  }catch(e){
    if(!['SnapshotChanged','UnknownBatch','NeedsReview'].includes(e.code)){
      await transaction(db,async()=>{
        const [r]=await db.execute("UPDATE "+run+" SET state='blocked' WHERE batch_id=? AND snapshot_id=? AND state='loading' AND checkpoint=?",[batch,snapshot,pos])
        if(r.affectedRows)await db.execute('INSERT INTO '+t('import_issue')+
          ' VALUES(?,?,?) ON DUPLICATE KEY UPDATE pos=pos',[batch,pos,'ReplayRequired'])
      }).catch(()=>{})
    }
    throw e
  }
}
export async function readStage(db,database,batch){
  const t=n=>labTable(database,n)
  const [[run]]=await db.execute('SELECT * FROM '+t('migration_run')+' WHERE batch_id=?',[batch])
  demand(run?.state==='staged','Incomplete')
  const [rows]=await db.execute('SELECT r.pos,r.target_id,r.body,r.row_hash,m.origin,m.source_id,m.source_key,m.entity FROM '+
    t('import_row')+' r LEFT JOIN '+t('source_map')+' m ON m.target_id=r.target_id WHERE r.batch_id=? ORDER BY r.pos',[batch])
  demand(rows.length===Number(run.total)&&rows.every((x,i)=>Number(x.pos)===i&&x.row_hash===hash(x.body)&&
    x.origin===run.origin&&x.source_id===run.source_id&&x.entity===x.body.entity&&x.source_key===hash([x.body.scope,x.body.key])&&
    x.target_id===hash([x.origin,x.source_id,x.entity,x.source_key])),'CorruptStage')
  const doc={environment:run.origin,source:run.source_id,version:run.source_version,records:rows.map(r=>r.body)}
  demand(plan(doc).summary.snapshot===run.snapshot_id,'CorruptStage')
  return doc
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    demand(process.argv.length===3,'ReadOnlyPlan')
    const doc=JSON.parse(await readFile(process.argv[2],'utf8'))
    const holds=review(doc)
    if(holds.length)console.log(JSON.stringify({action:'blocked',count:holds.length,holds:holds.slice(0,100)}))
    const {summary}=plan(doc)
    console.log(JSON.stringify({...summary,version:hash(summary.version),action:'plan'}))
  }catch{console.error('Plan refused. Inspect normalized fields, scope and references locally.');process.exitCode=2}
}
