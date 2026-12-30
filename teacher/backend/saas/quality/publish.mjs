import {roles} from '../study/release.mjs'
import {randomUUID} from 'node:crypto'
import {fingerprint} from '../cloud/rights.mjs'
import {check} from '../validation.mjs'
import {studentProjection} from './overlap.mjs'
import {guard,current,command,plain,verify} from './review.mjs'

const json=JSON.stringify
const manifestHash=(domain,generation,listing)=>fingerprint([domain,generation,listing])
export async function head(q,domain){
  const pointer=await q.one('SELECT * FROM editorial.pointer WHERE domain=$1 FOR UPDATE',domain)
  if(!pointer)return {generation:0,listing:[],digest:''}
  const r=await q.one('SELECT * FROM editorial.manifest WHERE domain=$1 AND generation=$2',domain,pointer.generation)
  check(r&&r.digest===pointer.digest&&r.digest===manifestHash(domain,r.generation,r.listing),409)
  return r
}
async function readPart(q,domain,item){
  const p=await q.one('SELECT * FROM editorial.fragment WHERE domain=$1 AND proof=$2',domain,item.proof)
  check(p&&p.digest===item.digest&&p.digest===fingerprint(p.payload)&&p.payload.proof===p.proof&&
    Buffer.byteLength(json(p.payload))<=4194304,409)
  return p.payload
}
async function approval(q,ctx,input){
  guard(ctx,'publish')
  const {b,r}=await current(q,ctx,input,['approved'])
  check(b.editor!==ctx.actor&&r.editor!==ctx.actor&&r.reviewer!==ctx.actor,403)
  const vote=await q.one('SELECT * FROM editorial.decision WHERE proof=$1',r.proof)
  check(vote?.accepted&&vote.actor===r.reviewer&&r.reviewer!==b.editor,409)
  await verify(q,ctx,b,r)
  check(ctx.isolated===true&&['template','fixture'].includes(b.spec.mode),403)
  const {audience,purpose,from,until,evidence,history}=input.grant??{}
  check(Object.keys(input.grant??{}).sort().join(',')==='audience,evidence,from,history,purpose,until'&&
    ctx.audiences.includes(audience)&&['practice','exam'].includes(purpose)&&
    Number.isSafeInteger(from)&&from>=0&&Number.isSafeInteger(until)&&until>from&&until>ctx.now()&&
    typeof history==='boolean'&&typeof evidence==='string'&&/^[a-zA-Z0-9._-]{3,80}$/.test(evidence),422)
  const prior=await head(q,ctx.domain)
  const fragment={proof:r.proof,content:r.content_hash,topic:b.spec.topic,isolated:true,
    items:roles.map(role=>({role,...studentProjection(r.drafts.find(d=>d.item.role===role).item)}))}
  const next={batch:b.id,proof:r.proof,topic:b.spec.topic,digest:fingerprint(fragment),grant:input.grant}
  const token=fingerprint([ctx.actor,ctx.domain,prior.generation,prior.digest,next])
  return {prior,next,fragment,token}
}
export function publishPreview(db,ctx,input){
  return db.tx(async q=>{
    const {prior,next,token,fragment}=await approval(q,ctx,input)
    return {generation:prior.generation,token,grant:next.grant,count:fragment.items.length,topic:next.topic}
  })
}
async function switchTo(q,ctx,prior,listing,proof,action,details){
  const {domain,actor}=ctx,generation=prior.generation+1
  const digest=manifestHash(domain,generation,listing),at=ctx.now(),event=randomUUID()
  if(action==='publish'||action==='restore')for(const item of listing){
    check(!await q.one('SELECT 1 FROM editorial.denied WHERE domain=$1 AND proof=$2',domain,item.proof),409)
    await readPart(q,domain,item)
  }
  await q.run('INSERT INTO editorial.manifest VALUES ($1,$2,$3,$4,$5)',domain,generation,digest,json(listing),at)
  // Hook for the isolated crash-recovery test only. HTTP requests never supply hooks.
  ctx.beforeSwitch?.()
  const moved=await q.one(`INSERT INTO editorial.pointer VALUES ($1,$2,$3)
    ON CONFLICT(domain) DO UPDATE SET generation=excluded.generation,digest=excluded.digest
    WHERE editorial.pointer.generation=$4 AND editorial.pointer.digest=$5 RETURNING generation`,
    domain,generation,digest,prior.generation,prior.digest)
  check(moved,409)
  await q.run(`INSERT INTO editorial.outbox(event,domain,generation,proof,action,at,details)
    VALUES ($1,$2,$3,$4,$5,$6,$7)`,event,domain,generation,proof,action,at,json({...details,actor,digest}))
  return {proof,generation,event,action,count:listing.length}
}
export function publish(db,ctx,input){
  return command(db,ctx,'publish',input,['publish'],async q=>{
    const {prior,next,fragment,token}=await approval(q,ctx,input)
    check(input.generation===prior.generation&&input.token===token,409)
    await q.run('INSERT INTO editorial.fragment VALUES($1,$2,$3,$4)',ctx.domain,next.proof,next.digest,json(fragment))
    await q.run("UPDATE editorial.queue SET stage='active' WHERE proof=$1",next.proof)
    return switchTo(q,ctx,prior,[...prior.listing,next],next.proof,'publish',{batch:next.batch})
  })
}
export function incident(db,ctx,input){
  const freeze=input.action==='freeze'
  check(freeze||input.action==='withdraw',422)
  return command(db,ctx,input.action,input,freeze?['review','publish']:['publish'],async q=>{
    const {b,r}=await current(q,ctx,input,freeze?['active']:['active','frozen'])
    const prior=await head(q,ctx.domain)
    check(input.generation===prior.generation,409)
    const reason=plain(input.note)
    check(typeof input.hide==='boolean',422)
    const hidden=freeze||input.hide
    await q.run(`INSERT INTO editorial.denied VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(domain,proof) DO UPDATE SET hidden=editorial.denied.hidden OR excluded.hidden,
      reason=excluded.reason,at=excluded.at`,ctx.domain,r.proof,ctx.now(),hidden,reason)
    await q.run('UPDATE editorial.queue SET stage=$2 WHERE proof=$1',r.proof,freeze?'frozen':'withdrawn')
    return switchTo(q,ctx,prior,prior.listing.filter(x=>x.proof!==r.proof),r.proof,input.action,
      {batch:b.id,reason,hidden,dependencies:r.report.edges.length,positions:r.drafts.length})
  })
}
// Rebuild a damaged consumer at a higher generation from the last approved, still permitted set.
// Restoration is never an undo of a withdrawal.
export function restore(db,ctx,input){
  return command(db,ctx,'restore',input,['publish'],async q=>{
    const prior=await head(q,ctx.domain)
    check(prior.generation>0&&input.generation===prior.generation,409)
    const listing=[]
    for(const x of prior.listing){
      if(x.grant.until<=ctx.now()||!ctx.audiences.includes(x.grant.audience))continue
      const {b,r}=await current(q,ctx,x,['active'])
      await verify(q,ctx,b,r)
      listing.push(x)
    }
    return switchTo(q,ctx,prior,listing,null,'restore',{reason:plain(input.note)})
  })
}

export function dispatch(db,ctx,receiver){
  // Deliver only after the content transaction commits. Replayed events reuse the family receipt.
  return (async()=>{
    for(;;){
      const e=await db.tx(q=>q.one(`SELECT event,generation,action,proof,domain,details->>'digest' AS digest
        FROM editorial.outbox WHERE domain=$1 AND applied IS NULL ORDER BY generation LIMIT 1`,ctx.domain))
      if(!e)return
      const impact=await receiver(e)
      check(['affected','weak','due','completed'].every(k=>Number.isSafeInteger(impact[k])&&impact[k]>=0),409)
      const {affected,weak,due,completed}=impact
      await db.tx(q=>q.run('UPDATE editorial.outbox SET applied=$2,impact=$3 WHERE event=$1 AND applied IS NULL',
        e.event,ctx.now(),json({affected,weak,due,completed})))
    }
  })()
}

// This is a server-to-server read boundary for an isolated recipient, never a student API.
// Only a real, separately reviewed active fragment with an exact scoped grant can
// satisfy a page ticket. Never turn a private draft or an answer key into a release.
export function pageResolver(db,ctx,audience){
  return async ticket=>{
    check(ctx.isolated===true&&ctx.audiences.includes(audience)&&/^[0-9a-f]{64}$/.test(ticket),403)
    const latest=await db.tx(q=>head(q,ctx.domain))
    const matches=latest.listing.filter(v=>v.grant.evidence==='m4-'+ticket&&v.grant.audience===audience&&
      v.grant.purpose==='practice'&&v.grant.history===true)
    check(matches.length===1,403,'此题尚未签收或授权已撤回')
    const {proof,grant,topic}=matches[0]
    const access=reader(db,ctx,async()=>({proof,entitled:true,slot:1,audience,purpose:'practice',
      generation:latest.generation,digest:latest.digest}))
    const item=await access()
    return {prompt:item.prompt,proof,topic,evidence:grant.evidence,history:grant.history}
  }
}
// The caller resolves eligibility, assigned slot and historical exposure from a trusted subject.
export function reader(db,ctx,resolve){
  return async (assignment)=>db.tx(async q=>{
    const allowed=await resolve(assignment)
    check(allowed?.entitled===true&&ctx.isolated===true,403)
    const {proof,slot,audience,purpose,history,seen,generation,digest}=allowed
    const latest=await head(q,ctx.domain)
    check(latest.generation===generation&&latest.digest===digest&&generation>0,409)
    const deny=await q.one('SELECT * FROM editorial.denied WHERE domain=$1 AND proof=$2',ctx.domain,proof)
    check(!deny||history&&seen&&deny.hidden===false,403)
    let item=latest.listing.find(x=>x.proof===proof)
    if(deny){
      const old=await q.one(`SELECT * FROM editorial.manifest WHERE domain=$1 AND generation=$2`,
        ctx.domain,allowed.originalGeneration)
      check(old&&manifestHash(ctx.domain,old.generation,old.listing)===old.digest,403)
      item=old.listing.find(x=>x.proof===proof)
    }
    check(item&&ctx.audiences.includes(audience)&&item.grant.audience===audience&&item.grant.purpose===purpose&&
      item.grant.from<=ctx.now()&&item.grant.until>ctx.now()&&(!history||seen&&item.grant.history),403)
    const {b,r}=await current(q,ctx,item,deny?['withdrawn']:['active'])
    await verify(q,ctx,b,r)
    const part=await readPart(q,ctx.domain,item)
    check(part.isolated&&Number.isInteger(slot)&&slot>=1&&slot<=part.items.length,403)
    const x=part.items[slot-1]
    check(!x.role.startsWith('review')||allowed.reviewAuthorized===true&&
      (part.topic[3]==='M'||allowed.adultAssigned===true),403)
    return studentProjection(x)
  })
}
