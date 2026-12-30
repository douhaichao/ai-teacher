import {join} from 'node:path'
import {existsSync} from 'node:fs'
import {openEditorial} from '../../backend/saas/authoring/store.mjs'
import {authoringDesk} from '../../backend/saas/authoring/jobs.mjs'
import {context,goals} from '../../backend/saas/authoring/contracts.mjs'
import {database} from '../../backend/saas/db.mjs'
import {editionReceiver} from '../../backend/saas/study/edition-events.mjs'
import {check} from '../../backend/saas/validation.mjs'
import {head,publishPreview,publish,incident,restore,dispatch} from '../../backend/saas/quality/publish.mjs'
import {takeReturn,detail,enqueue,revise,guard,blindAnswer,decide,batchFor} from '../../backend/saas/quality/review.mjs'

// Only the isolated S4 backend can supply these dependencies. No provider, path or role in requests.
export async function openContent(file,config,options){
  const init=options??config()?.editorial
  if(init?.isolated!==true||!init.enabled)return null
  const {domain,audiences}=init
  const valid=s=>typeof s==='string'&&/^[A-Za-z0-9_.-]{1,64}$/.test(s)
  check(valid(domain)&&Array.isArray(audiences)&&audiences.length&&audiences.every(valid),422)
  const intake=!options&&domain.startsWith('intake-')&&process.env.DT_PRIVATE_REVIEW_DIR
  if(intake)check(existsSync(join(intake,'editorial','PG_VERSION')),422)
  const db=options?.db??await openEditorial(intake?join(intake,'editorial'):file+'.editorial')
  let local
  try{
    const receiver=options?.receiver??await editionReceiver(local=await database(file+'.recipient'))
    const provider=options?.provider
    check(!provider||provider.mode==='fixture',403)
    const desk=contentService(db,{isolated:true,domain,audiences,provider,receiver})
    const available=()=>options||JSON.stringify(config()?.editorial)===JSON.stringify(init)
    return {domain,available,handle:desk,async close(){await local?.close();if(!options?.db)await db.close()}}
  }catch(e){await local?.close();if(!options?.db)await db.close();throw e}
}

export function unitCost(settled,netNew,pending){
  return pending||!netNew?null:settled/netNew
}

async function list(db,ctx){
  const author=ctx.can('author'),budget=ctx.can('budget'),review=ctx.can('review'),publisher=ctx.can('publish')
  const {domain}=ctx
  return db.tx(async q=>{
    const {generation,listing}=await head(q,domain)
    const synced=!await q.one('SELECT 1 FROM editorial.outbox WHERE domain=$1 AND applied IS NULL LIMIT 1',domain)
    const needs=author?await q.all('SELECT key,payload FROM editorial.need WHERE domain=$1 ORDER BY key',domain):[]
    const groups={}
    for(const {key,payload:n} of needs){
      if(!Object.hasOwn(goals,n.topic))continue
      const keyFor=[n.topic,n.window,n.difficulty,n.revision].join('/')
      const group=groups[keyFor]??={keys:[],label:goals[n.topic],...contextFor(n.topic),window:n.window,level:n.difficulty,slots:[]}
      group.keys.push(key)
      group.slots.push({purpose:n.purpose,count:n.count})
    }
    const rows=await q.all(`SELECT b.id,b.created,b.editor,b.spec,b.cancelled,b.stop_reason,b.skipped,
      (SELECT first.editor FROM editorial.run first WHERE first.batch=b.id AND first.revision=1) AS first_editor,
      x.stage,x.proof,x.note,x.reviewer,r.revision,r.report->'findings' AS findings,
      (SELECT jsonb_agg(jsonb_build_object('slot',j.slot,'state',j.state,'role',j.plan->>'role',
          'codes',c.checks->'codes','revision',c.revision,'code',c.checks->>'action') ORDER BY j.slot)
        FROM editorial.job j LEFT JOIN LATERAL (SELECT checks,revision FROM editorial.candidate
          WHERE batch=j.batch AND slot=j.slot ORDER BY revision DESC LIMIT 1) c ON true WHERE j.batch=b.id) AS slots
      FROM editorial.batch b LEFT JOIN editorial.queue x ON b.id=x.batch LEFT JOIN editorial.run r ON x.proof=r.proof
      WHERE b.domain=$1 AND b.editor IS NOT NULL ORDER BY b.created DESC,b.id`,domain)
    const attempts=budget||author?await q.all(`SELECT a.batch,a.slot,a.request,a.attempt,a.reserved,a.cost,a.usage FROM editorial.attempt a
      INNER JOIN editorial.batch b ON b.id=a.batch WHERE b.domain=$1 ORDER BY a.slot`,domain):[]
    const batches=[]
    for(const row of rows){
      const own=row.editor===ctx.actor&&author
      const entry=listing.find(x=>x.proof===row.proof)
      const valid=entry&&entry.grant.from<=ctx.now()&&entry.grant.until>ctx.now()&&ctx.audiences.includes(entry.grant.audience)
      const vote=review&&ctx.actor!==row.editor&&row.stage==='review'
      const release=row.spec.mode!=='private'&&publisher&&ctx.actor!==row.editor&&ctx.actor!==row.reviewer&&row.stage==='approved'
      const manage=(review||publisher)&&['active','frozen','withdrawn'].includes(row.stage)
      const privateBatch=row.spec.mode==='private'
      const take=privateBatch&&author&&row.stage==='returned'&&row.reviewer!==ctx.actor&&row.first_editor===row.editor
      const reviewed=privateBatch&&review&&row.reviewer===ctx.actor&&['returned','approved'].includes(row.stage)
      if(!own&&!budget&&!vote&&!release&&!manage&&!take&&!reviewed)continue
      const {topic,mode,ceiling}=row.spec
      const x={id:row.id,created:row.created,...contextFor(topic),label:goals[topic]??row.spec.label??topic,mode,take,reviewed,
        stage:row.stage??(row.cancelled!=null?'cancelled':row.slots.some(j=>j.state==='pending')?'pending':
          row.slots.some(j=>j.state==='isolated')?'blocked':'queued'),count:row.slots.length,
        checked:row.slots.filter(j=>j.state==='checked').length,own,vote,release,manage}
      if(row.stage==='active'&&(!valid||!synced))x.stage=!synced?'syncing':'inactive'
      if(own||vote||release||manage||take)Object.assign(x,{proof:row.proof,revision:row.revision})
      if(own)Object.assign(x,{note:row.note,slots:row.slots,findings:row.findings,stop:row.stop_reason})
      if(budget||own){
        const bills=attempts.filter(a=>a.batch===x.id)
        const pending=bills.filter(x=>x.cost==null).reduce((v,x)=>v+Number(x.reserved),0)
        const settled=bills.reduce((v,x)=>v+Number(x.cost),0)
        const netNew=x.stage==='active'?x.count:0
        x.cost={ceiling,pending,settled,netNew,perNew:unitCost(settled,netNew,pending),
          reused:row.skipped.filter(s=>s.reason==='check_reuse_rights').length,
          attempts:bills.map(({slot,request,attempt,cost,reserved,usage})=>({slot,request,attempt,cost,reserved,usage}))}
      }
      batches.push(x)
    }
    const events=publisher||review?await q.all(`SELECT event,generation,proof,action,at,applied,impact,details->>'reason' AS note,
      details->>'positions' AS positions FROM editorial.outbox WHERE domain=$1 ORDER BY generation DESC LIMIT 100`,domain):[]
    return {generation,batches,needs:Object.values(groups),events,audiences:publisher?ctx.audiences:[],
      permissions:{author,review,publisher,budget},isolated:true}
  })
}
function contextFor(topic){
  const {grade,subject}=context({topic})
  return {topic,grade,subject}
}
const fields={takeReturn:['batch','proof','request'],list:[],preview:['keys'],confirm:['keys','token','request','ceiling'],run:['batch'],cancel:['batch'],
  detail:['batch','proof'],blind:['batch','proof','request','answers'],decide:['batch','proof','request','approve','note','checks'],
  revise:['batch','proof','request','slot','explanation','hint','note'],publishPreview:['batch','proof','grant'],
  publish:['batch','proof','grant','request','generation','token'],freeze:['batch','proof','request','generation','note','hide'],
  withdraw:['batch','proof','request','generation','note','hide'],restore:['generation','note','request'],sync:[]}
export function contentService(db,base){
  return async (session,b)=>{
    const ctx={...base,...session}
    guard(ctx,'author','review','publish','budget')
    check(b&&typeof b.action==='string'&&Object.hasOwn(fields,b.action)&&
      Object.keys(b).every(k=>k==='action'||fields[b.action].includes(k)),422)
    const {action}=b
    const desk=authoringDesk(db,{...ctx,authorize:(d,a)=>d===ctx.domain&&ctx.can(a)})
    if(action==='list')return list(db,ctx)
    if(action==='preview'){
      const {spec,jobs,skipped,token}=await desk.preview(b.keys)
      return {mode:spec.mode,ceiling:spec.ceiling,revision:spec.rate?.revision??null,topic:spec.topic,
        count:jobs.length,skipped,roles:jobs.map(j=>j.plan.role),token}
    }
    if(action==='confirm')return desk.confirm(b)
    if(action==='run'||action==='cancel'){
      guard(ctx,'author')
      await db.tx(async q=>check((await batchFor(q,ctx,b.batch)).editor===ctx.actor,403))
      if(action==='cancel')return desk.cancel(b.batch)
      await desk.run(b.batch)
      return enqueue(db,ctx,b.batch)
    }
    if(action==='takeReturn')return takeReturn(db,ctx,b)
    if(action==='detail')return detail(db,ctx,b)
    if(action==='revise')return revise(db,ctx,b)
    if(action==='blind')return blindAnswer(db,ctx,b)
    if(action==='decide')return decide(db,ctx,b)
    if(action==='publishPreview')return publishPreview(db,ctx,b)
    const result=action==='publish'?await publish(db,ctx,b):action==='restore'?await restore(db,ctx,b):
      action==='sync'?guard(ctx,'publish'):await incident(db,ctx,b)
    try{await dispatch(db,ctx,ctx.receiver.apply)}
    catch{return {...result,applied:false}}
    return {...result,applied:true}
  }
}
