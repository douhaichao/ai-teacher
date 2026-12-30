import {inspectSlot} from './worker.mjs'
import {randomUUID} from 'node:crypto'
import {fingerprint} from '../cloud/rights.mjs'
import {check,uuid} from '../validation.mjs'
import {validateCandidate,validateGroup} from '../quality/run.mjs'
import {conflict} from '../quality/overlap.mjs'
import {mathDraft} from './math.mjs'
import {context,planFor} from './contracts.mjs'
import {prepare,generate} from './provider.mjs'
import {policy,reserve,reconcile,upperBound,ledger} from './budget.mjs'

const json=JSON.stringify
const mark=(q,id,slot,now,code)=>q.run('INSERT INTO editorial.job_event(batch,slot,at,code) VALUES ($1,$2,$3,$4)',id,slot,now,code)
const load=(q,id,domain)=>q.one('SELECT * FROM editorial.batch WHERE id=$1 AND domain=$2 FOR UPDATE',id,domain)
const needFor=(q,domain,key)=>q.one('SELECT payload FROM editorial.need WHERE domain=$1 AND key=$2',domain,key)

// An already-reviewed compatible slot requires a rights check before any generation.
// This does not grant reuse. Family-specific eligibility remains with G and the publisher.
async function reviewed(q,domain,plan){
  return !!await q.one(`SELECT 1 FROM editorial.position p JOIN editorial.item i
    ON i.domain=p.domain AND i.digest=p.item
    WHERE p.domain=$1 AND p.stage='reviewed' AND i.topic=$2 AND i.topic_rev=$3 AND p.purpose=$4
      AND i.body->>'form'=$5 AND i.body->>'difficulty'=$6
      AND NOT EXISTS(SELECT 1 FROM editorial.snapshot s WHERE s.domain=p.domain AND s.origin=p.origin AND s.generation>p.generation)
    LIMIT 1`,domain,plan.topic,plan.topicRev,plan.role,plan.form,String(plan.difficulty))
}
async function required(q,b,j){
  const n=(await needFor(q,b.domain,j.need))?.payload
  return !!n&&n.count>=j.ordinal&&fingerprint(planFor(n,j.ordinal))===fingerprint(j.plan)&&
    !await reviewed(q,b.domain,j.plan)
}

async function preview(q,config,keys,now){
  const {domain,provider}=config
  check(Array.isArray(keys)&&keys.length>0&&keys.length<=6&&new Set(keys).size===keys.length&&
    keys.every(k=>typeof k==='string'&&/^[0-9a-f]{64}$/.test(k)),422,'请核对需求编号')
  const jobs=[],skipped=[],used=new Set()
  let topic
  for(const key of [...keys].sort()){
    const need=(await needFor(q,domain,key))?.payload
    check(need&&need.key===key&&need.domain===domain,409,'需求已失效')
    topic??=need.topic
    check(topic===need.topic,422,'一个批次只处理同一小点')
    const pending=await q.all(`SELECT ordinal,state FROM editorial.job WHERE need=$1
      AND state IN ('queued','leased','sent','pending','checked')`,key)
    if(pending.some(r=>r.state!=='checked')){
      skipped.push({key,reason:'batch_active',count:need.count});continue
    }
    for(let ordinal=1;ordinal<=need.count;ordinal++){
      const plan=planFor(need,ordinal)
      if(!plan){
        skipped.push({key,reason:'no_distinct_form',count:need.count-ordinal+1});break
      }
      if(pending.some(r=>r.ordinal===ordinal)){
        skipped.push({key,reason:'candidate_exists',count:1});continue
      }
      if(await reviewed(q,domain,plan)){
        skipped.push({key,reason:'check_reuse_rights',count:1});continue
      }
      // The same editorial brief may be requested by a second scan in a different window.
      // Never buy it twice while a compatible draft is being produced or awaiting review.
      const duplicate=await q.one(`SELECT 1 FROM editorial.job j JOIN editorial.batch b ON b.id=j.batch
        WHERE b.domain=$1 AND b.spec->>'topic'=$2 AND j.plan->>'form'=$3 AND j.plan->>'role'=$4
        AND j.plan->>'difficulty'=$5 AND j.plan->>'topicRev'=$6 AND j.plan->>'type'=$7
        AND j.state IN ('queued','leased','sent','pending','checked') LIMIT 1`,domain,topic,plan.form,
        plan.role,String(plan.difficulty),String(plan.topicRev),plan.type)
      if(duplicate){skipped.push({key,reason:'brief_in_progress',count:1});continue}
      if(used.has(plan.role)){
        skipped.push({key,reason:'role_overlap',count:1});continue
      }
      used.add(plan.role)
      jobs.push({need:key,ordinal,plan})
    }
  }
  const calls=jobs.filter(j=>j.plan.type!=='template').length
  const mode=calls?provider?.mode:'template'
  check(!calls||['fixture','ark'].includes(mode),403,'模型编题未开启')
  const rate=calls?await policy(q,mode,now):null
  check(!calls||rate,409,'编题费率缺失、过期或已冻结')
  const ceiling=calls?calls*upperBound(rate.price):0
  check(Number.isSafeInteger(ceiling),422)
  const spec={domain,keys:[...keys].sort(),topic,mode,rate,ceiling,version:1}
  for(const {plan} of jobs)if(plan.type!=='template')prepare(plan,spec,provider)
  return {spec,jobs,skipped,token:fingerprint([spec,jobs,skipped])}
}

async function stop(q,b,now,reason){
  if(b.cancelled!==null)return
  await q.run('UPDATE editorial.batch SET cancelled=$2,stop_reason=$3 WHERE id=$1',b.id,now,reason)
  await q.run(`UPDATE editorial.job SET state=CASE WHEN state='sent' THEN 'pending'
    ELSE 'cancelled' END WHERE batch=$1 AND state IN ('queued','leased','sent')`,b.id)
  await mark(q,b.id,null,now,reason)
}
async function recover(q,id,now){
  const expired=await q.all(`UPDATE editorial.job SET state=CASE WHEN state='sent' THEN 'pending' ELSE 'queued' END,
    lease=NULL,expires=NULL WHERE batch=$1 AND state IN ('leased','sent') AND expires<=$2 RETURNING slot,state`,id,now)
  for(const j of expired)await mark(q,id,j.slot,now,j.state==='pending'?'unknown_charge':'lease_expired')
}

async function acceptable(q,b,j,draft){
  const c=context(j.plan)
  const r=validateCandidate(c,draft.item)
  const reasons=r.findings.map(f=>f.code)
  if(r.state==='passed'){
    const known=await q.all(`SELECT i.body,m.body AS passage FROM editorial.item i
      LEFT JOIN editorial.material m ON m.domain=i.domain AND m.digest=i.material
      WHERE i.domain=$1 AND i.grade=$2 AND i.subject=$3`,b.domain,c.grade,c.subject)
    const prior=await q.all(`SELECT c.body->'item' AS body,j.plan->>'role' AS role,c.batch
      FROM editorial.candidate c JOIN editorial.job j USING(batch,slot)
      JOIN editorial.batch b ON b.id=c.batch WHERE b.domain=$1 AND b.spec->>'topic'=$2
      AND j.state='checked' AND c.checks->>'state'='checked' AND c.body IS NOT NULL`,b.domain,c.topic)
    for(const row of [...known,...prior]){
      if(!row.body.prompt)continue
      const collision=conflict(draft.item,{...row.body,passage:row.passage??row.body.passage})
      if(collision){reasons.push(collision);break}
    }
    const family=prior.filter(v=>v.batch===b.id).map(v=>v.body)
    if(family.length===5){
      const checkSet=validateGroup({...c,items:[...family,draft.item]})
      if(checkSet.state!=='passed')reasons.push(...checkSet.findings.map(v=>v.code))
    }
  }
  return {proof:r.proof??null,findings:r.findings,evidence:r.evidence??null,versions:r.versions,codes:[...new Set(reasons)],state:reasons.length?'isolated':'checked'}
}

// authorize is an operator-owned capability resolver. No session, key or provider can be
// supplied by a batch request. Re-resolve permissions while claiming, sending and receiving.
export function authoringDesk(db,config){
  const {domain,authorize,now=Date.now,leaseMs=60000,provider,actor=null}=config
  check(typeof domain==='string'&&/^[A-Za-z0-9_.-]{1,64}$/.test(domain)&&typeof authorize==='function'&&
    Number.isSafeInteger(leaseMs)&&leaseMs>0,422)
  const can=action=>authorize(domain,action)===true
  const guard=action=>check(can(action),403,'无此内容域权限')
  const valid=async(q,b,at)=>{
    if(!b||b.cancelled!==null||!can('author'))return false
    if(b.spec.mode==='template')return true
    const current=await policy(q,b.spec.mode,at)
    return provider?.mode===b.spec.mode&&provider.model===b.spec.rate.price.model&&
      !!current&&fingerprint(current)===fingerprint(b.spec.rate)
  }
  const previewBatch=keys=>db.tx(q=>{
    guard('author')
    return preview(q,{domain,provider},keys,now())
  })
  const confirm=({keys,token,request,ceiling})=>db.tx(async q=>{
    guard('author');uuid(request)
    const prior=await q.one('SELECT * FROM editorial.batch WHERE domain=$1 AND request=$2',domain,request)
    if(prior){
      check(prior.editor===actor&&prior.preview===token&&prior.spec.ceiling===ceiling&&Array.isArray(keys)&&
        fingerprint([...keys].sort())===fingerprint(prior.spec.keys),409,'重复请求的内容不同')
      return {id:prior.id,replayed:true}
    }
    const at=now(),p=await preview(q,{domain,provider},keys,at)
    check(p.jobs.length&&p.token===token&&p.spec.ceiling===ceiling,409,'需求、费率或预留上限已改变')
    const id=randomUUID()
    await q.run('INSERT INTO editorial.batch(id,domain,request,preview,spec,created,editor,skipped) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      id,domain,request,token,json(p.spec),at,actor,json(p.skipped))
    for(const [i,j] of p.jobs.entries()){
      await q.run(`INSERT INTO editorial.job(batch,slot,need,ordinal,plan,state) VALUES($1,$2,$3,$4,$5,'queued')`,
        id,i+1,j.need,j.ordinal,json(j.plan))
    }
    await mark(q,id,null,at,'confirmed')
    return {id,replayed:false}
  })
  const cancel=id=>db.tx(async q=>{
    guard('author')
    const b=await load(q,uuid(id),domain)
    check(b,404)
    check(!await q.one('SELECT 1 FROM editorial.queue WHERE batch=$1',id),409,'送审后不能取消')
    await stop(q,b,now(),'cancelled')
    return {id,status:'cancelled'}
  })
  const claim=id=>db.tx(async q=>{
    guard('author')
    const at=now(),b=await load(q,uuid(id),domain)
    check(b,404)
    if(!await valid(q,b,at)){await stop(q,b,at,'policy_changed');return null}
    await recover(q,id,at)
    const rows=await q.all('SELECT * FROM editorial.job WHERE batch=$1 ORDER BY slot',id)
    if(rows.some(j=>['leased','sent','pending'].includes(j.state)))return null
    for(const j of rows.filter(j=>j.state==='queued')){
      if(!await required(q,b,j)){
        await q.run("UPDATE editorial.job SET state='cancelled' WHERE batch=$1 AND slot=$2",id,j.slot)
        await mark(q,id,j.slot,at,'filled_or_revoked');continue
      }
      const lease=randomUUID()
      await q.run("UPDATE editorial.job SET state='leased',lease=$3,expires=$4 WHERE batch=$1 AND slot=$2",
        id,j.slot,lease,at+leaseMs)
      await mark(q,id,j.slot,at,'claimed')
      return {id,slot:j.slot,lease}
    }
    return null
  })

  const begin=job=>db.tx(async q=>{
    const {id,slot,lease}=job,at=now(),b=await load(q,uuid(id),domain)
    check(b,404)
    const j=await q.one('SELECT * FROM editorial.job WHERE batch=$1 AND slot=$2 FOR UPDATE',id,slot)
    check(j?.state==='leased'&&j.lease===lease&&j.expires>at,409,'执行租约已失效')
    if(!await valid(q,b,at)){await stop(q,b,at,'policy_changed');return null}
    if(!await required(q,b,j)){
      await q.run("UPDATE editorial.job SET state='cancelled' WHERE batch=$1 AND slot=$2",id,slot)
      await mark(q,id,slot,at,'filled_or_revoked');return null
    }
    if(j.plan.type==='template')return {plan:j.plan}
    const payload=prepare(j.plan,b.spec,provider)
    let request
    try{request=await reserve(q,b,slot,at)}catch(e){
      if(e.status!==429)throw e
      await q.run("UPDATE editorial.job SET state='queued',lease=NULL,expires=NULL WHERE batch=$1 AND slot=$2",id,slot)
      await mark(q,id,slot,at,'budget_blocked')
      return {blocked:true}
    }
    await q.run("UPDATE editorial.job SET state='sent' WHERE batch=$1 AND slot=$2",id,slot)
    await mark(q,id,slot,at,'send_reserved')
    return {plan:j.plan,payload,request}
  })

  const execute=async job=>{
    const task=await begin(job)
    if(!task||task.blocked)return {state:task?'budget_blocked':'cancelled'}
    const answer=task.request?await generate(provider,task.payload,task.plan):{draft:mathDraft(task.plan)}
    return db.tx(async q=>{
      const {id,slot,lease}=job,at=now(),b=await load(q,id,domain)
      const j=await q.one('SELECT * FROM editorial.job WHERE batch=$1 AND slot=$2 FOR UPDATE',id,slot)
      const bill=task.request?await reconcile(q,task.request,answer.bill,at):null
      const unresolved=['pending','conflict'].includes(bill?.state)
      const late=j.lease!==lease||j.expires<=at||j.state!==(task.request?'sent':'leased')
      if(late&&!task.request)return {state:'stale'}
      const authorized=!late&&await valid(q,b,at)&&await required(q,b,j)
      const validBill=!bill||bill.state==='settled'
      const error=unresolved?'unknown_charge':!validBill?bill.state:!authorized?'late_or_revoked':answer.error
      const draft=error?null:answer.draft
      const audit=await inspectSlot(q,b,j,at,draft,error,unresolved,acceptable)
      const state=audit.state
      await q.run('UPDATE editorial.job SET state=$3,lease=NULL,expires=NULL WHERE batch=$1 AND slot=$2',id,slot,state)
      await mark(q,id,slot,at,error??state)
      if(audit.breaker)await stop(q,b,at,audit.breaker)
      return {state,codes:audit.codes,request:task.request}
    })
  }
  const drafts=id=>db.tx(async q=>{
    guard('author')
    const b=await load(q,uuid(id),domain)
    check(b,404)
    return q.all(`SELECT j.slot,j.plan,c.revision,c.digest,c.body,c.checks
      FROM editorial.candidate c JOIN editorial.job j USING(batch,slot)
      WHERE c.batch=$1 AND j.state='checked' AND c.checks->>'state'='checked' AND c.body IS NOT NULL ORDER BY j.slot`,id)
  })
  const status=id=>db.tx(async q=>{
    guard('author')
    const b=await load(q,uuid(id),domain)
    check(b,404)
    const slots=await q.all(`SELECT j.slot,j.state,j.plan,c.digest,c.checks,a.request
      FROM editorial.job j LEFT JOIN LATERAL (SELECT digest,checks FROM editorial.candidate c
        WHERE c.batch=j.batch AND c.slot=j.slot ORDER BY revision DESC LIMIT 1) c ON true
      LEFT JOIN editorial.attempt a USING(batch,slot) WHERE j.batch=$1 ORDER BY j.slot`,id)
    return {id,mode:b.spec.mode,stop:b.stop_reason,slots,ceiling:b.spec.ceiling,
      costs:await ledger(q,b.spec.mode,now(),id),canPublish:false}
  })
  const run=async id=>{
    for(let n=0;n<6;n++){
      const job=await claim(id)
      if(!job)break
      const r=await execute(job)
      if(['pending','budget_blocked','stale'].includes(r.state))break
    }
    return status(id)
  }
  return {preview:previewBatch,confirm,claim,execute,run,cancel,status,drafts}
}
