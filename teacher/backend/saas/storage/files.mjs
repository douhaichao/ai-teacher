import {randomBytes} from 'node:crypto'
import {hash} from '../migration/batch.mjs'
import {requireThat,key,StoreError} from './mysql.mjs'
import {scope,member} from './access.mjs'
import {sha} from './oss.mjs'

const types={original:'application/pdf',embedded:'application/pdf',pack:'application/json',
  excerpt:'image/png',lesson_audio:'audio/wav',work:'image/png',attachment:'text/plain'}
const shareable=new Set(['excerpt','lesson_audio','work'])
const id=()=>randomBytes(32).toString('hex')
const where=' WHERE space_id=? AND file_id=? AND revision=?'
const ref=(c,r)=>[c.space,key(r.file),key(r.revision)]
const item=(row)=>({file:row.file_id,revision:row.revision})
const tag=p=>p.version_tag?.toString('utf8')
const check=(b,m)=>requireThat(Buffer.isBuffer(b)&&b.length===Number(m.byte_size)&&sha(b)===m.sha256,'ObjectCorrupt',503)

function spec(x,b){
  requireThat(x&&Object.keys(x).every(k=>['source','version','name','purpose','page','sha256','bytes','prior'].includes(k))&&
    Object.hasOwn(types,x.purpose)&&typeof x.name==='string'&&x.name.length>0&&x.name.length<=240&&
    !/[\\/\x00-\x1f]/.test(x.name)&&!/(\.env|\.pem|\.key|\.pfx|\.onnx|\.safetensors|credentials|password|recording)/i.test(x.name)&&
    (x.purpose==='excerpt'?Number.isInteger(x.page)&&x.page>=1&&x.page<=100000:x.page==null)&&
    Buffer.isBuffer(b)&&b.length>0&&b.length<=180*1024*1024&&b.length===x.bytes&&sha(b)===x.sha256,'InvalidFile',422)
  const media=types[x.purpose]
  const signature={'application/pdf':'255044462d','image/png':'89504e470d0a1a0a','audio/wav':'52494646'}[media]
  if(signature)requireThat(b.subarray(0,8).toString('hex').startsWith(signature),'InvalidMedia',422)
  if(media==='audio/wav')requireThat(b.subarray(8,12).toString()==='WAVE','InvalidMedia',422)
  return {source:key(x.source),version:key(x.version),purpose:x.purpose,name:x.name,media,
    page:x.page??null,prior:x.prior==null?null:key(x.prior),size:x.bytes,digest:x.sha256}
}
// The resolver is private, supplied by a trusted content/seat adapter. In particular,
// an excerpt must be an approved pre-rendered crop, never a raw PDF or client-supplied page.
export function fileService(db,objects,{authorize,partSize=1024*1024}={}){
  requireThat(db.role==='service'&&objects.environment===db.environment&&typeof authorize==='function'
    &&Number.isInteger(partSize)&&partSize>=65536&&partSize<=8*1024*1024,'InvalidStorage')
  async function policy(q,c,m,action){
    const decision=await authorize({environment:db.environment,space:c.space,actor:c.actor,owner:c.owner,
      source:m.source_id,version:m.source_version,purpose:m.purpose,digest:m.sha256,page:m.page_no,action,now:q.now})
    requireThat(decision===true)
  }
  async function get(q,c,r,action='manage'){
    const p=ref(c,r)
    const row=await q.one('SELECT * FROM file_object JOIN file_manifest USING(space_id,file_id,revision)'+where+
      (q.write?' FOR UPDATE OF file_object':''),...p)
    requireThat(row)
    if(action==='read'){
      requireThat(row.state==='ready')
      const grant=await q.one(`SELECT g.member_rev FROM file_ref f JOIN file_grant g USING(space_id,file_id,revision,actor_id)`+
        where+' AND actor_id=? AND revoked_ms IS NULL'+q.lock,...p,c.actor)
      requireThat(grant&&grant.member_rev===c.revision&&(c.owner||shareable.has(row.purpose)))
      requireThat(row.page_no===null?r.page==null:row.page_no===r.page)
    }else requireThat(c.owner&&row.creator===c.actor)
    await policy(q,c,row,action)
    return row
  }
  async function grant(q,c,r,actor){
    const p=ref(c,r)
    const u=await member(q,c.space,actor)
    const previous=await q.one('SELECT revoked_ms,member_rev FROM file_ref JOIN file_grant USING(space_id,file_id,revision,actor_id)'+where+' AND actor_id=? FOR UPDATE OF file_ref',...p,actor)
    if(previous){
      requireThat(previous.revoked_ms===null&&previous.member_rev===u.member_rev)
      return false
    }
    await q.run('INSERT INTO file_ref(space_id,file_id,revision,actor_id,revoked_ms) VALUES(?,?,?,?,NULL)',...p,actor)
    await q.run('INSERT INTO file_grant VALUES(?,?,?,?,?)',...p,actor,u.member_rev)
    return true
  }
  async function event(q,c,r,action){
    await q.run('INSERT INTO file_event(space_id,file_id,revision,action,actor_id,at_ms) VALUES(?,?,?,?,?,?)',...ref(c,r),action,c.actor,q.now)
  }
  async function register(a,m,bytes){
    return db.write(async q=>{
      const c=await scope(q,db,a,'owner')
      const file=hash([db.environment,c.space,m.source]),revision=hash([file,m.version])
      const r={file,revision},p=ref(c,r)
      const existing=await q.one('SELECT fingerprint FROM file_manifest'+where+q.lock,...p)
      if(existing){
        requireThat(existing.fingerprint===hash(m),'FileConflict',409)
        const row=await get(q,c,r)
        requireThat(row.state!=='quarantine','ReviewRequired',409)
        return r
      }
      await policy(q,c,{source_id:m.source,source_version:m.version,purpose:m.purpose,sha256:m.digest,page_no:m.page},'register')
      const current=await q.one('SELECT revision FROM file_head WHERE space_id=? AND file_id=? FOR UPDATE',c.space,file)
      requireThat((current?.revision??null)===m.prior,'StaleFile',409)
      await q.run("INSERT INTO file_object VALUES (?,?,?,?,?,'pending')",...p,m.size,m.digest)
      await q.run('INSERT INTO file_manifest VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',...p,c.actor,m.purpose,m.media,m.source,m.version,m.name,m.page,m.prior,hash(m),partSize)
      for(let start=0,i=0;start<bytes.length;start+=partSize,i++){
        const b=bytes.subarray(start,start+partSize)
        await q.run('INSERT INTO file_part VALUES (?,?,?,?,?,NULL,?,?)',...p,i,id(),b.length,sha(b))
      }
      await event(q,c,r,'registered')
      return r
    })
  }
  async function loaded(a,r,action){
    return db.read(async q=>{
      const c=await scope(q,db,a)
      const row=await get(q,c,r,action)
      const parts=await q.all('SELECT * FROM file_part'+where+' ORDER BY part_no',...ref(c,r))
      requireThat(parts.length===Math.ceil(Number(row.byte_size)/row.part_size)&&parts.every((p,i)=>p.part_no===i),'BrokenManifest',503)
      return {c,row,parts}
    })
  }
  async function readAll({c,row,parts}){
    const list=[]
    for(const p of parts){
      const b=await objects.read(c.space,p.storage_id,tag(p),p.byte_size,p.sha256)
      check(b,p)
      list.push(b)
    }
    const bytes=Buffer.concat(list)
    check(bytes,row)
    return bytes
  }
  async function incident(a,r,e){
    const damaged=['ObjectCorrupt','ObjectMissing','ObjectPermission','BrokenManifest'].includes(e.code)
    try{
      await db.write(async q=>{
        const c=await scope(q,db,a,'owner')
        await get(q,c,r)
        const p=ref(c,r)
        const kind=damaged?'integrity':'reconcile'
        if(!await q.one('SELECT kind FROM file_incident'+where+' AND kind=? FOR SHARE',...p,kind))
          await q.run('INSERT INTO file_incident VALUES(?,?,?,?,?)',...p,kind,q.now)
        if(damaged)await q.run("UPDATE file_object SET state='quarantine'"+where,...p)
      })
    }catch{} // The pre-registered intent remains discoverable even with the DB offline.
    throw e instanceof StoreError?e:new StoreError('TransferFailed')
  }
  async function change(a,r,from,to){
    await db.write(async q=>{
      const c=await scope(q,db,a,'owner')
      const row=await get(q,c,r)
      if(row.state!==from)return
      const p=ref(c,r)
      const missing=await q.one('SELECT part_no FROM file_part'+where+' AND version_tag IS NULL LIMIT 1',...p)
      requireThat(!missing,'UploadIncomplete',409)
      if(to==='ready'){
        const head=await q.one('SELECT revision FROM file_head WHERE space_id=? AND file_id=? FOR UPDATE',c.space,r.file)
        requireThat((head?.revision??null)===row.prior_revision,'StaleFile',409)
        await grant(q,c,r,c.actor)
        if(head)await q.run('UPDATE file_head SET revision=? WHERE space_id=? AND file_id=?',r.revision,c.space,r.file)
        else await q.run('INSERT INTO file_head VALUES(?,?,?)',...p)
      }
      await q.run('UPDATE file_object SET state=?'+where,to,...p)
      await event(q,c,r,to)
    })
  }
  async function upload(a,input,bytes){
    const m=spec(input,bytes)
    const r=await register(a,m,bytes)
    try{
      const {row,parts,c}=await loaded(a,r,'manage')
      for(const p of parts){
        if(tag(p))continue
        const start=p.part_no*row.part_size,b=bytes.subarray(start,start+p.byte_size)
        check(b,p)
        const version=await objects.put(c.space,p.storage_id,b)
        await db.write(async q=>{
          const actor=await scope(q,db,a,'owner')
          const current=await get(q,actor,r)
          requireThat(current.state==='pending','UploadConflict',409)
          const updated=await q.run('UPDATE file_part SET version_tag=?'+where+' AND storage_id=? AND version_tag IS NULL',
            version,...ref(actor,r),p.storage_id)
          if(!updated.affectedRows)requireThat(tag(await q.one('SELECT version_tag FROM file_part'+where+' AND storage_id=?',...ref(actor,r),p.storage_id))===version)
        })
      }
      await change(a,r,'pending','uploaded')
      await readAll(await loaded(a,r,'manage'))
      await change(a,r,'uploaded','verified')
      await change(a,r,'verified','ready')
      requireThat((await loaded(a,r,'manage')).row.state==='ready','ReviewRequired',409)
      return r
    }catch(e){return incident(a,r,e)}
  }
  async function share(a,r,student){
    return db.write(async q=>{
      const c=await scope(q,db,a,'owner',key(student))
      const row=await get(q,c,r,'share')
      requireThat(row.state==='ready'&&shareable.has(row.purpose)&&
        (row.page_no===null?r.page==null:r.page===row.page_no))
      await policy(q,{...c,actor:student,owner:false},row,'read')
      if(await grant(q,c,r,student))await event(q,c,r,'grant')
    })
  }
  async function revoke(a,r,student){
    return db.write(async q=>{
      const c=await scope(q,db,a,'owner')
      const p=ref(c,r)
      // Revocation must remain possible after a seat, publication or license expires.
      const row=await q.one('SELECT creator FROM file_manifest'+where+q.lock,...p)
      requireThat(row?.creator===c.actor&&student!==c.actor)
      const update=await q.run('UPDATE file_ref SET revoked_ms=?'+where+' AND actor_id=? AND revoked_ms IS NULL',q.now,...p,key(student))
      if(update.affectedRows)await event(q,c,r,'revoke')
    })
  }
  async function download(a,reference){
    const r=structuredClone(reference)
    const view=await loaded(a,r,'read')
    let data
    try{data=await readAll(view)}
    catch(e){if(view.c.owner)return incident(a,r,e);throw new StoreError('NotAvailable',404)}
    // Re-authorize after external I/O. No signed URL or user-based byte cache.
    const after=await loaded(a,r,'read')
    requireThat(after.c.actor===view.c.actor&&after.c.space===view.c.space&&after.row.fingerprint===view.row.fingerprint)
    return {bytes:data,media:view.row.media,cacheControl:'private, no-store'}
  }
  async function review(a){
    return db.read(async q=>{
      const c=await scope(q,db,a,'owner')
      const rows=await q.all(`SELECT o.file_id,o.revision,o.state,
        (SELECT COUNT(*) FROM file_ref f WHERE f.space_id=o.space_id AND f.file_id=o.file_id AND f.revision=o.revision
           AND f.revoked_ms IS NULL) AS refs,
        (SELECT COUNT(*) FROM file_incident i WHERE i.space_id=o.space_id AND i.file_id=o.file_id AND i.revision=o.revision) AS issues
        FROM file_object o JOIN file_manifest m USING(space_id,file_id,revision)
        WHERE o.space_id=? AND m.creator=? ORDER BY o.file_id,o.revision`,c.space,c.actor)
      return rows.filter(r=>r.state!=='ready'||!Number(r.refs)||Number(r.issues))
        .map(r=>({...item(r),state:r.state,unlinked:!Number(r.refs),issues:Number(r.issues)}))
    })
  }
  // A repair changes the physical version pointer only. It cannot grant access,
  // change a historical digest, or make an old edition the latest edition.
  async function repair(a,r,source){
    const view=await loaded(a,r,'manage')
    check(source,view.row)
    const {row,parts,c}=view
    requireThat(['ready','quarantine'].includes(row.state),'Incomplete',409)
    for(const p of parts){
      const bytes=source.subarray(p.part_no*row.part_size,p.part_no*row.part_size+p.byte_size)
      check(bytes,p)
      if(tag(p)){
        try{check(await objects.read(c.space,p.storage_id,tag(p),p.byte_size,p.sha256),p);continue}
        catch(e){if(!['ObjectMissing','ObjectCorrupt','ObjectPermission'].includes(e.code))throw e}
      }
      const next=await db.write(async q=>{
        const actor=await scope(q,db,a,'owner')
        await get(q,actor,r,'repair')
        const bind=[...ref(actor,r),p.part_no,p.storage_id]
        await q.run('INSERT INTO file_repair VALUES(?,?,?,?,?,?,?,NULL) ON DUPLICATE KEY UPDATE old_id=old_id',...bind,p.version_tag,id())
        return (await q.one('SELECT replacement FROM file_repair'+where+' AND part_no=? AND old_id=?',...bind)).replacement
      })
      const version=await objects.put(c.space,next,bytes)
      await db.write(async q=>{
        const actor=await scope(q,db,a,'owner')
        await get(q,actor,r,'repair')
        const bind=[...ref(actor,r),p.part_no,p.storage_id]
        const changed=await q.run('UPDATE file_part SET storage_id=?,version_tag=?'+where+' AND part_no=? AND storage_id=?',next,version,...bind)
        requireThat(changed.affectedRows===1,'RepairConflict',409)
        await q.run('UPDATE file_repair SET restored=?'+where+' AND part_no=? AND old_id=?',q.now,...bind)
        await event(q,actor,r,'repair')
      })
    }
    await readAll(await loaded(a,r,'manage'))
    await db.write(async q=>{
      const actor=await scope(q,db,a,'owner')
      await get(q,actor,r,'repair')
      const bind=ref(actor,r)
      const published=await q.one("SELECT seq FROM file_event"+where+" AND action='ready' LIMIT 1",...bind)
      await q.run('UPDATE file_object SET state=?'+where,published?'ready':'uploaded',...bind)
      await event(q,actor,r,'restored')
    })
    await change(a,r,'uploaded','verified')
    await change(a,r,'verified','ready')
    return item(row)
  }
  // Resolve historical source references only after checking that exact grant.
  async function locate(a,{source,version,page=null}){
    return db.read(async q=>{
      const c=await scope(q,db,a)
      const row=await q.one('SELECT file_id,revision FROM file_manifest WHERE space_id=? AND source_id=? AND source_version=?',
        c.space,key(source),key(version))
      requireThat(row)
      const r={...item(row),page}
      await get(q,c,r,'read')
      return r
    })
  }
  return Object.freeze({upload,download,share,revoke,repair,review,locate})
}
