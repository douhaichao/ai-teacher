// Internal infrastructure. Do not pass a pool, a query handle, or unfiltered SQL errors to controllers.
import {setTimeout as pause} from 'node:timers/promises'
import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import mysql from 'mysql2/promise'
import {canonical,hash} from '../migration/batch.mjs'
import {rolePlan} from './schema.mjs'

export class StoreError extends Error{
  constructor(code,status=503){super(code);this.code=code;this.status=status}
}
export function requireThat(ok,code='NotAvailable',status=404){
  if(!ok)throw new StoreError(code,status)
}
export function integer(x){
  requireThat(typeof x==='string'&&/^(0|-?[1-9][0-9]*)$/.test(x)||Number.isSafeInteger(x),'IntegerPrecision',422)
  const v=BigInt(x)
  requireThat(v>=-(1n<<63n)&&v<(1n<<63n),'IntegerRange',422)
  return v.toString()
}
export const key=x=>{
  requireThat(typeof x==='string'&&/^[A-Za-z0-9._-]{1,64}$/.test(x),'InvalidId',422)
  return x
}
// No environment autodetection and no fallback to a different database or to cleartext.
export function rdsPool({environment,database,host,user,password,port=3306,ca}){
  requireThat(['local','live'].includes(environment)&&database==='dt_c1_'+environment&&
    typeof host==='string'&&/^[a-z0-9-]+\.mysql\.rds\.aliyuncs\.com$/.test(host)&&
    user&&user!=='root'&&password&&Number.isInteger(port)&&port>0&&port<65536,'InvalidTarget')
  return mysql.createPool({host,port,user,password,database,ssl:{minVersion:'TLSv1.2',verifyIdentity:true,
    rejectUnauthorized:true,...(ca?{ca:readFileSync(ca)}:{})},connectTimeout:5000,
    supportBigNumbers:true,bigNumberStrings:true,decimalNumbers:false,dateStrings:true,
    timezone:'Z',multipleStatements:false,flags:'-LOCAL_FILES',charset:'utf8mb4',
    connectionLimit:8,queueLimit:32,waitForConnections:true})
}
async function checkout(pool,ms){
  let timer,stale=false
  try{
    return await Promise.race([
      pool.getConnection().then(c=>{if(stale){c.release();throw new StoreError('Busy')}return c}),
      new Promise((_,reject)=>{timer=setTimeout(()=>{stale=true;reject(new StoreError('Busy'))},ms)})
    ])
  }finally{clearTimeout(timer)}
}
function mapped(e){
  if(e instanceof StoreError)return e
  if(e?.errno===1062)return new StoreError('Conflict',409)
  if([1452,3819,1264,1406].includes(e?.errno))return new StoreError('InvalidRecord',422)
  if([1205,1213].includes(e?.errno))return new StoreError('Busy')
  return new StoreError('StorageUnavailable')
}
export function transactions(pool,{environment,database,role='service',generation,clock=Date.now,timeout=5000}){
  const expected=rolePlan(database).find(r=>r.scope===role)
  const lab=/^dt_lab_/.test(database)
  requireThat(expected&&['local','live'].includes(environment)&&database.endsWith('_'+environment)
    &&Number.isInteger(timeout)&&timeout>=100&&timeout<=30000,'InvalidTarget')
  // In a lab C1 starts with source. The actual service can only write after a C1 handoff to target.
  const writer=lab?'source':'target'
  async function unit(fn,write,retry){
    for(let attempt=0;;attempt++){
      let c,timed,phase='start',expired=false,timer,broken=false,open=true
      try{
        c=await checkout(pool,timeout)
        const deadline=new Promise((_,reject)=>{
          timer=setTimeout(()=>{expired=true;reject(new StoreError('TimedOut'));c.destroy()},timeout)
        })
        timed=p=>Promise.race([p,deadline])
        const run=async(sql,...args)=>{
          requireThat(open&&!expired,'ClosedTransaction')
          return (await timed(c.execute(sql,args)))[0]
        }
        const one=async(...args)=>(await run(...args))[0]
        const facts=await one('SELECT DATABASE() AS db,CURRENT_ROLE() AS roles')
        requireThat(facts.db===database&&facts.roles.replaceAll(String.fromCharCode(96),'')===expected.name+'@%','InvalidRole')
        if(!lab)requireThat(['TLSv1.2','TLSv1.3'].includes((await one("SHOW SESSION STATUS LIKE 'Ssl_version'"))?.Value),'TLSRequired')
        await timed(c.query("SET SESSION time_zone='+00:00',innodb_lock_wait_timeout=2"))
        await timed(c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ'))
        await timed(c.query(write?'START TRANSACTION':'START TRANSACTION READ ONLY'))
        phase='work'
        if(write){
          const fence=await one('SELECT generation,writer FROM writer_epoch WHERE id=1 FOR SHARE')
          requireThat(Number.isSafeInteger(generation)&&String(fence?.generation)===String(generation)&&fence.writer===writer,'StaleWriter',409)
        }
        const result=await timed(fn({run,all:run,one,now:clock(),write,lock:write?' FOR SHARE':''}))
        open=false
        requireThat(!expired,'TimedOut')
        phase='commit'
        await timed(c.commit())
        return result
      }catch(e){
        open=false
        if(phase==='commit'||expired||e?.fatal)broken=true
        if(c&&phase==='work'&&!broken)try{await timed(c.rollback())}catch{broken=true}
        if(phase==='commit'&&write)throw new StoreError('CommitUnknown')
        if(expired)throw new StoreError('TimedOut')
        if(phase!=='work'||broken||!retry||attempt>=2||![1205,1213].includes(e?.errno))throw mapped(e)
      }finally{
        clearTimeout(timer)
        if(c&&!expired){if(broken)c.destroy();else c.release()}
      }
      await pause(15*(attempt+1)+Math.floor(Math.random()*16))
    }
  }
  const read=fn=>unit(fn,false,true)
  const write=fn=>unit(fn,true,false)
  // Only replay DB-only commands. Responses are looked up AFTER fresh access checks.
  async function command(authorize,request,body,apply){
    key(request)
    const bodyHash=hash(body)
    const perform=async(q,lookup)=>{
      const c=await authorize(q)
      const id=hash([environment,c.space,c.actor,request])
      if(!lookup)await q.run(`INSERT INTO command_receipt(command_id,body_hash,space_id,actor_id)
        VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE command_id=command_id`,id,bodyHash,c.space,c.actor)
      const saved=await q.one('SELECT result,body_hash FROM command_receipt WHERE command_id=?'+(lookup?'':' FOR UPDATE'),id)
      requireThat(saved,'CommitUnknown',503)
      requireThat(saved.body_hash===bodyHash,'RequestReused',409)
      if(saved.result!==null)return saved.result
      requireThat(!lookup,'CommitUnknown',503)
      const enqueue=async(kind,payload)=>{
        requireThat(/^[a-z_]{1,32}$/.test(kind),'InvalidEffect',422)
        await q.run("INSERT INTO effect_queue(effect_id,command_id,kind,payload,state) VALUES(?,?,?,?,'queued')",
          hash([id,kind]),id,kind,canonical(payload))
      }
      const result=await apply(q,c,enqueue)
      requireThat(result&&typeof result==='object','MissingResult')
      await q.run('UPDATE command_receipt SET result=? WHERE command_id=?',canonical(result),id)
      return result
    }
    try{return await unit(q=>perform(q,false),true,true)}
    catch(e){
      if(e.code!=='CommitUnknown')throw e
      try{return await read(q=>perform(q,true))}catch{throw new StoreError('CommitUnknown')}
    }
  }
  return Object.freeze({read,write,command,environment,role,close:()=>pool.end()})
}

// Delivery is outside business transactions. A lost acknowledgement needs reconciliation,
// never blind dispatch to a provider that may already have acted.
export async function dispatch(db,send){
  requireThat(db.role==='worker'&&typeof send==='function')
  const lease=randomUUID()
  const job=await db.write(async q=>{
    await q.run("UPDATE effect_queue SET state='review' WHERE state='sending' AND lease_until<=?",q.now)
    const row=await q.one("SELECT effect_id,kind,payload FROM effect_queue WHERE state='queued' ORDER BY effect_id LIMIT 1 FOR UPDATE SKIP LOCKED")
    if(row)await q.run("UPDATE effect_queue SET state='sending',lease_id=?,lease_until=? WHERE effect_id=?",lease,q.now+90000,row.effect_id)
    return row
  })
  if(!job)return 'idle'
  let state='done'
  try{requireThat(await send({idempotencyKey:job.effect_id,kind:job.kind,payload:job.payload})===true)}
  catch{state='review'}
  await db.write(async q=>{
    const changed=await q.run("UPDATE effect_queue SET state=? WHERE effect_id=? AND state='sending' AND lease_id=?",state,job.effect_id,lease)
    requireThat(changed.affectedRows===1,'DispatchUncertain')
  })
  return state
}
