import {id,hash} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'
import {protectedWork} from '../study/exam-guard.mjs'
import {check} from '../validation.mjs'
import {policy,stock,todayPlan,pair} from './paper-plan.mjs'
import {ask,charge} from './paper-ai.mjs'
import {latestMistake} from './transfer.mjs'
import {authorJob,judgeJob,sourceOf,screen,verify,decodeVariants} from './variant-check.mjs'

// Derive every field from server-side evidence, never from the plan request.
// Do not spend on other work while a review, an assignment or an exam is active.
async function pending(q,c,onlyCode){
  if(!c.period||c.demo||c.owner||await protectedWork(q,c))return null
  const access=await policy(q,c)
  const scans=access.scan&&(c.solo||access.cloud)
  if(!scans&&!access.quiz)return null
  const plan=await todayPlan(q,c)
  if(!plan.needsVariants||onlyCode&&plan.status!=='ready')return null
  const {recall,list,verified}=await stock(q,c)
  const targets=[]
  let slots=3
  for(const t of recall.tracks){
    if(onlyCode&&t.code!==onlyCode)continue
    if(t.phase!=='retest'&&(targets[0]?.mode==='retest'||recall.pack[0]?.target.mode==='retest'))break
    if(!t.gap){
      if(recall.pack.some(p=>p.target.code===t.code)){
        slots--
        if(!slots||t.phase==='retest'&&!c.solo)break
      }
      continue
    }
    const missed=latestMistake(recall.rows,t.code)
    if(missed?.quiz||missed?.part==='dialogue'? !c.solo&&!access.quiz:!scans)continue
    const source=sourceOf(missed)
    if(!source)continue
    const mode=t.phase==='retest'?'retest':'practice'
    const previous=verified.filter(v=>v.point===t.code&&v.origin===source.origin)
      .slice(-2).map(x=>x.prompt.split('\n')[0].slice(0,160))
    targets.push({...source,mode,id:targets.length+1,previous,day:plan.today})
    slots--
    if(!slots||mode==='retest'&&!c.solo)break
  }
  if(!targets.length)return null
  const prior=list.flatMap(x=>x.snapshot.items.map(t=>t.prompt)).concat(
    recall.rows.filter(x=>x.part==='scan'||x.part==='dialogue').map(x=>x.prompt),verified.map(t=>t.prompt))
  const version=hash(JSON.stringify([c.space,c.actor,c.grade,c.period.ordered,plan.today,access.scanRevision,
    targets.map(x=>[x.origin,x.mode,recall.states.get(x.code)?.anchor])]))
  return {targets,prior,version}
}

// The network is deliberately outside any database transaction. Validate the
// source, school day, enrollment, session and permission before each step.
export async function prepareVariants({db,tx,readQuota,send,reserve,onlyCode}){
  const quota=reserve?null:await readQuota()
  if(!reserve&&!quota)return 'unavailable'
  const reserveCall=(q,c,rule,body,request)=>reserve?
    reserve(q,c,body,request,Buffer.byteLength(JSON.stringify(body))):
    charge(q,c,rule,body,request)
  let run
  try{
    run=await tx(async(q,c,lock)=>{
      if(lock)return {status:'paused'}
      const today=localDay(c.now)
      const old=await q.one('SELECT state,created,grade FROM family_variant_runs WHERE space=$1 AND student=$2 AND today=$3',...pair(c),today)
      if(old){
        if(['writing','checking'].includes(old.state))return {status:c.now-old.created<150000?'busy':'interrupted'}
        return {status:old.grade===c.grade&&old.state!=='ready'?old.state:'limit'}
      }
      const need=await pending(q,c,onlyCode)
      if(!need)return {status:'paused'}
      const request=id()
      await q.run(`INSERT INTO family_variant_runs(space,student,today,grade,request,state,created,proposed)
        VALUES($1,$2,$3,$4,$5,'writing',$6,$7)`,...pair(c),today,c.grade,request,c.now,need.targets.length)
      const job=await reserveCall(q,c,quota,authorJob(c.grade,need.targets),request)
      return {...need,request,job,grade:c.grade}
    })
    if(run.status)return run.status
    const finish=async(items,from)=>tx(async(q,c)=>{
      const current=await pending(q,c,onlyCode)
      check(current?.version===run.version,409)
      if(reserve)check((await q.one('SELECT enabled FROM solo_policy WHERE singleton')).enabled,403)
      const state=items.length?'ready':'rejected'
      const saved=await q.run(`UPDATE family_variant_runs SET state=$4,valid=$5 WHERE space=$1 AND student=$2
        AND request=$3 AND state=$6`,...pair(c),run.request,state,JSON.stringify(items),from)
      check(saved.affectedRows===1,409)
      await q.audit(c,'agent.variants.'+state,run.request)
      return state
    })
    const draft=await ask(db,send,run.job,decodeVariants)
    check(draft,502)
    const rows=screen(run.targets,draft,run.prior)
    if(!rows.length)return await finish([],'writing')
    const nextRule=reserve?null:await readQuota()
    check(reserve||nextRule,503)
    const job=await tx(async(q,c)=>{
      const current=await pending(q,c,onlyCode)
      check(current?.version===run.version,409)
      const claim=await q.run(`UPDATE family_variant_runs SET state='checking'
        WHERE space=$1 AND student=$2 AND request=$3 AND state='writing'`,...pair(c),run.request)
      check(claim.affectedRows===1,409)
      return reserveCall(q,c,nextRule,judgeJob(c.grade,rows),run.request)
    })
    const answers=await ask(db,send,job,decodeVariants)
    check(answers,502)
    return await finish(verify(run.grade,rows,answers),'checking')
  }catch(e){
    if(run?.request)await db.tx(q=>q.run(`UPDATE family_variant_runs SET state='interrupted'
      WHERE request=$1 AND state IN ('writing','checking')`,run.request))
    if(!e.status)throw e
    if(e.status===429)return 'budget'
    if(e.status===403||e.status===409||e.status===423)return 'paused'
    return 'interrupted'
  }
}
