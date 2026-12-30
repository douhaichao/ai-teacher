import {check,uuid} from '../validation.mjs'
import {fingerprint,hashOK} from '../cloud/rights.mjs'
import {assess,makeRule} from '../../practice/grading.mjs'
import {studentProjection} from './overlap.mjs'
import {examine,seal} from './evidence.mjs'

const json=JSON.stringify
export function plain(value,limit=300){
  check(typeof value==='string'&&value.trim()&&value.length<=limit&&!/[<>\x00-\x1f]|https?:|javascript:|data:/i.test(value),422)
  return value.trim()
}
export function guard(ctx,...roles){
  uuid(ctx.actor)
  check(roles.some(role=>ctx.can(role)===true),403)
}
export async function command(db,ctx,op,input,roles,fn){
  guard(ctx,...roles)
  const {domain,actor}=ctx,request=uuid(input.request),digest=fingerprint([op,actor,input])
  return db.tx(async q=>{
    guard(ctx,...roles)
    const seen=await q.one('SELECT * FROM editorial.command WHERE domain=$1 AND request=$2',domain,request)
    if(seen){
      check(seen.input_hash===digest,409)
      return seen.output
    }
    const output=await fn(q)
    guard(ctx,...roles)
    await q.run('INSERT INTO editorial.command VALUES ($1,$2,$3,$4,$5,$6,$7)',
      domain,request,actor,op,ctx.now(),digest,json(output))
    return output
  })
}
export async function batchFor(q,ctx,id){
  const b=await q.one('SELECT * FROM editorial.batch WHERE domain=$1 AND id=$2 FOR UPDATE',ctx.domain,uuid(id))
  check(b&&b.editor,404)
  return b
}
export async function current(q,ctx,input,stages){
  const b=await batchFor(q,ctx,input.batch)
  const r=await q.one(`SELECT r.*,x.stage,x.reviewer,x.note FROM editorial.queue x JOIN editorial.run r
    ON r.proof=x.proof WHERE x.batch=$1 FOR UPDATE`,b.id)
  check(r&&hashOK(input.proof)&&r.proof===input.proof&&stages.includes(r.stage),409)
  return {b,r}
}
export async function verify(q,ctx,b,r){
  const report=await examine(q,ctx,b,r.drafts)
  const content=fingerprint(r.drafts)
  const {durationMs,digest,...captured}=r.report
  check(report.passed&&report.digest===digest&&fingerprint(captured)===digest&&content===r.content_hash&&
    seal(b.id,r.revision,r.parent,r.editor,content,report)===r.proof,409,'验题凭据已过期')
  return report
}

async function append(q,ctx,b,drafts,reason,prev=null){
  const revision=(prev?.revision??0)+1,parent=prev?.proof??null
  const report=await examine(q,ctx,b,drafts)
  const content=fingerprint(drafts)
  const proof=seal(b.id,revision,parent,ctx.actor,content,report)
  const stage=report.passed?'review':'blocked'
  await q.run(`INSERT INTO editorial.run VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    proof,b.id,revision,parent,content,ctx.actor,ctx.now(),json(drafts),json(report),reason)
  for(const e of report.edges)await q.run('INSERT INTO editorial.edge VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',proof,e.dependency,e.kind)
  await q.run(`INSERT INTO editorial.queue(batch,proof,stage) VALUES ($1,$2,$3)
    ON CONFLICT(batch) DO UPDATE SET proof=excluded.proof,stage=excluded.stage,reviewer=NULL,note=NULL`,b.id,proof,stage)
  return {batch:b.id,proof,revision,stage}
}

// Idempotent automatic hand-off. A cancelled, partial or unreconciled batch cannot enter review.
export function enqueue(db,ctx,id){
  return db.tx(async q=>{
    guard(ctx,'author')
    const b=await batchFor(q,ctx,id)
    check(b.editor===ctx.actor,403)
    const old=await q.one('SELECT batch,proof,stage FROM editorial.queue WHERE batch=$1',id)
    if(old)return old
    const rows=await q.all(`SELECT DISTINCT ON(j.slot) j.slot,j.state,c.body FROM editorial.job j LEFT JOIN editorial.candidate c
      USING(batch,slot) WHERE j.batch=$1 ORDER BY j.slot,c.revision DESC`,id)
    if(b.cancelled!=null||!rows.length||rows.some(x=>!x.body||!['checked','isolated'].includes(x.state)))
      return {batch:id,stage:'incomplete'}
    const out=await append(q,ctx,b,rows.map(x=>x.body),'initial')
    guard(ctx,'author')
    return out
  })
}

// Imported drafts have a non-interactive owner. Bind a human editor once, after a return.
// A new proof is required before another blind review. Never transfer approved or active work.
export function takeReturn(db,ctx,input){
  return command(db,ctx,'takeReturn',input,['author'],async q=>{
    const {b,r}=await current(q,ctx,input,['returned'])
    check(b.spec.mode==='private'&&r.reviewer!==ctx.actor&&ctx.isolated===true&&(await q.one('SELECT editor FROM editorial.run WHERE batch=$1 AND revision=1',b.id))?.editor===b.editor,403)
    await q.run('UPDATE editorial.batch SET editor=$1 WHERE id=$2',ctx.actor,b.id)
    return {batch:b.id,stage:'returned'}
  })
}
export function revise(db,ctx,input){
  return command(db,ctx,'revise',input,['author'],async q=>{
    const {r,b}=await current(q,ctx,input,['review','returned','approved','blocked'])
    check(b.editor===ctx.actor,403)
    const drafts=structuredClone(r.drafts)
    if(input.slot!==undefined){
      const d=drafts[input.slot-1]
      check(Number.isInteger(input.slot)&&d,422)
      d.item.reason=plain(input.explanation,900)
      d.teaching.action=d.item.hint=plain(input.hint,240)
    }else check(input.explanation===undefined&&input.hint===undefined,422)
    const result=await append(q,ctx,b,drafts,plain(input.note),r)
    check(r.stage!=='returned'||fingerprint(drafts)!==r.content_hash,409)
    return result
  })
}
const blindFor=(q,proof,actor)=>q.one('SELECT * FROM editorial.blind WHERE proof=$1 AND actor=$2',proof,actor)
export async function detail(db,ctx,input){
  return db.tx(async q=>{
    const {b,r}=await current(q,ctx,input,['review','approved','returned','blocked','active','frozen','withdrawn'])
    const editor=b.editor===ctx.actor
    const reviewer=!editor&&ctx.can('review')
    const signed=['approved','active','frozen','withdrawn'].includes(r.stage)
    check(editor&&ctx.can('author')||reviewer&&r.stage!=='blocked'||signed&&ctx.can('publish'),403)
    const blind=reviewer&&await blindFor(q,r.proof,ctx.actor)
    const base={stage:r.stage,topic:b.spec.topic,revision:r.revision,batch:b.id,proof:r.proof}
    if(!editor&&!blind){
      check(reviewer&&r.stage==='review',403)
      return {...base,blind:true,items:r.drafts.map(x=>studentProjection(x.item))}
    }
    const history=await q.all(`SELECT r.revision,r.reason,r.created,r.proof,d.accepted,d.note FROM editorial.run r
      LEFT JOIN editorial.decision d USING(proof) WHERE r.batch=$1 ORDER BY r.revision DESC`,b.id)
    const previous=r.parent&&(await q.one('SELECT drafts FROM editorial.run WHERE proof=$1',r.parent))?.drafts
    return {...base,blind:false,editor,note:r.note,history,previous,items:r.drafts,report:r.report,answers:blind?.answers??null}
  })
}
export function blindAnswer(db,ctx,input){
  return command(db,ctx,'blind',input,['review'],async q=>{
    const {b,r}=await current(q,ctx,input,['review'])
    check(ctx.actor!==b.editor&&ctx.actor!==r.editor,403)
    await verify(q,ctx,b,r)
    check(!await blindFor(q,r.proof,ctx.actor),409)
    check(Array.isArray(input.answers)&&input.answers.length===r.drafts.length,422)
    const answers=input.answers.map((a,i)=>{
      const value=plain(a,80)
      const item=r.drafts[i].item
      if(item.kind==='choice')check('ABCD'.slice(0,item.options.length).includes(value),422)
      return value
    })
    await q.run('INSERT INTO editorial.blind VALUES($1,$2,$3,$4)',r.proof,ctx.actor,ctx.now(),json(answers))
    return {batch:b.id,proof:r.proof,recorded:true}
  })
}
export const criteria=['age','evidence','difficulty','time','explanation','leak','distractors']
export function decide(db,ctx,input){
  return command(db,ctx,'decide',input,['review'],async q=>{
    const {b,r}=await current(q,ctx,input,['review'])
    check(ctx.actor!==b.editor&&ctx.actor!==r.editor,403)
    const blind=await blindFor(q,r.proof,ctx.actor)
    check(blind,409)
    const approved=input.approve
    check(typeof approved==='boolean'&&Array.isArray(input.checks)&&input.checks.length<=criteria.length&&
      input.checks.every(k=>criteria.includes(k)),422)
    if(approved){
      await verify(q,ctx,b,r)
      check(criteria.every(k=>input.checks.includes(k)),422)
      check(r.drafts.every(({item:x},i)=>x.kind==='number'?
        assess(blind.answers[i],makeRule({kind:'number',answer:x.answer})).result==='correct':
        blind.answers[i]===x.answer),409,'独立答案不一致，请退回')
    }
    const note=plain(input.note),stage=approved?'approved':'returned'
    await q.run('INSERT INTO editorial.decision VALUES($1,$2,$3,$4,$5,$6)',r.proof,ctx.actor,ctx.now(),approved,json(input.checks),note)
    await q.run('UPDATE editorial.queue SET stage=$2,reviewer=$3,note=$4 WHERE batch=$1',b.id,stage,ctx.actor,note)
    return {batch:b.id,proof:r.proof,stage}
  })
}
