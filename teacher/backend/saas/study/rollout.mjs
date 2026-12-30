import {ark,rate} from '../advisor.mjs'
import {readFileSync} from 'node:fs'
import {hash,id} from '../db.mjs'
import {check} from '../validation.mjs'

const ids=raw=>new Set(String(raw??'').split(',').map(s=>s.trim()).filter(s=>/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(s)))
// Operator-managed, separate from the family permission. No key material reaches a response.
export function coachOptions(env=process.env){
  const spaces=ids(env.DT_COACH_SPACES)
  const model=spaces.size&&env.DT_COACH_RATE===rate.version&&env.DT_COACH_KEY?.trim()?
    {enabled:true,verifiedRates:true,spaces,send:ark(env.DT_COACH_KEY)}:null
  return {model,blockedCards:new Set((env.DT_COACH_BLOCK_CARDS??'').split(',').filter(Boolean))}
}
export const cardOn=(c,code)=>!c.study?.blockedCards?.has(code)&&(!c.study?.allowedCodes||c.study.allowedCodes.has(code))
export function publicPilot(env=process.env,now=Date.now()){
  // Fail closed. A file path alone cannot authorize account access or a paid call.
  if(env.DT_S6_PILOT!=='on'||!env.DT_S6_SIGNOFF)return null
  try{
    const bytes=readFileSync(env.DT_S6_SIGNOFF)
    if(bytes.length>16384||hash(bytes)!==env.DT_S6_DIGEST)return null
    const v=JSON.parse(bytes.toString('utf8'))
    if(!Number.isSafeInteger(v.from)||!Number.isSafeInteger(v.until)||now<v.from||now>=v.until||
      !['math','subjects','expanded'].includes(v.phase)||!Array.isArray(v.spaces)||!v.spaces.length||
      !['content','review','privacy','devices','rollback','budget'].every(k=>typeof v[k]==='string'&&v[k].trim().length>2))return null
    const spaces=ids(v.spaces.join(','))
    if(spaces.size!==v.spaces.length||!v.spaces.every(x=>spaces.has(x)))return null
    const options=coachOptions(env)
    if(v.model!==true||!['trial','finance','approval'].every(k=>typeof v[k]==='string'&&v[k].trim().length>2))options.model=null
    if(v.phase==='expanded'&&!(typeof v.expansion==='string'&&v.expansion.trim().length>2))return null
    return {...options,spaces,periodic:v.phase==='expanded'&&v.periodicApproved===true,release:env.FAMILY_LESSON_RELEASE,personalized:true,phase:v.phase,validUntil:v.until,publicApproved:true,
      allowedCodes:new Set([4,7].flatMap(g=>(v.phase==='math'?['M']:['M','C','E']).map(s=>'G'+g+'-'+s+'1')))}
  }catch{return null}
}

export const protocol='daily-2'
const initial={stage:'live',protocol,spaces:null,cloud:true}
const stages=['off','shadow','coach','live']
const scopeId=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
export async function rollout(q){
  const row=await q.one('SELECT revision,config,updated FROM study.tutor_policy WHERE singleton')
  if(!row)return {revision:null,config:initial,updated:null}
  const x=row.config
  if(x?.protocol!==protocol||!stages.includes(x.stage)||typeof x.cloud!=='boolean'||
    x.spaces!==null&&(!Array.isArray(x.spaces)||!x.spaces.length||!x.spaces.every(v=>scopeId.test(v))))
    return {...row,config:{...initial,stage:'off',cloud:false,issue:'version'}}
  return row
}
async function persist(q,previous,config,at,operator,reason,entry){
  const revision=id()
  await q.run(`INSERT INTO study.tutor_policy VALUES(true,$1,$2,$3)
    ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision,config=excluded.config,updated=excluded.updated`,
    revision,JSON.stringify(config),at)
  await q.run('INSERT INTO study.tutor_changes VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
    revision,previous,at,operator,config.stage,reason,entry,protocol)
}
export async function releaseControl(q,actor,now,b){
  const row=await rollout(q)
  const {config}=row
  if(b.action==='update'){
    check(actor&&b.confirmed===true&&Object.keys(b).every(k=>['action','revision','confirmed','stage','cloud','scope','spaces'].includes(k)),403)
    check(b.revision===row.revision,409,'发布配置已更新')
    check(stages.includes(b.stage)&&typeof b.cloud==='boolean'&&['all','keep','list'].includes(b.scope),422)
    check(b.scope==='list'||b.spaces===undefined,422)
    const spaces=b.scope==='keep'?config.spaces:b.scope==='all'?null:b.spaces
    if(b.scope==='list')check(Array.isArray(spaces)&&spaces.length&&spaces.length<=100&&
      spaces.every(v=>typeof v==='string'&&scopeId.test(v))&&new Set(spaces).size===spaces.length,422)
    // Recovery never jumps straight from a safety stop back to live.
    check(b.stage==='off'||stages.indexOf(b.stage)<=stages.indexOf(config.stage)+1,409,'请逐级验证再开启')
    if(b.stage==='live'&&config.stage==='live'&&config.spaces!==null)
      check(spaces&&spaces.every(s=>config.spaces.includes(s)),409,'扩大范围前先切回辅导')
    await persist(q,row.revision,{stage:b.stage,protocol,cloud:b.cloud,spaces},now,actor,'operator','bos')
    return releaseControl(q,actor,now,{action:'status'})
  }
  check(b.action==='status'&&Object.keys(b).length===1,422)
  const history=await q.all('SELECT revision,at,stage,reason,entry,protocol FROM study.tutor_changes ORDER BY at DESC,ctid DESC LIMIT 8')
  return {revision:row.revision,stage:config.stage,protocol,cloud:config.cloud,limited:config.spaces!==null,
    updated:row.updated,issue:config.issue??null,history}
}
export async function applyRollout(q,c){
  if(!c.study?.individual)return
  const {config,revision}=await rollout(q)
  const listed=config.spaces===null||config.spaces.includes(c.space)
  const stage=!listed||c.study.guardOnly?'off':config.stage
  const silent=stage==='off'||stage==='shadow'
  c.study.control={stage,revision,protocol,silent,cloud:!silent&&config.cloud,live:stage==='live'}
  if(silent||!config.cloud)c.study.allowModel=false
}
// Advisory only. This decision cannot enable a feature, grant a right or
// substitute a simulated device for a physical sign-off.
export function observationDecision({live,phases,elapsed,pairs,incident=false}){
  const stay=(status,reason)=>({status,reason,expand:false})
  if(incident||phases.some(p=>p?.budget.overrun))
    return stay('rollback','有安全或超预留异常，暂停相关能力并核对原账。')
  if(!live)return stay('local','辅导已暂停，保留原作业和观察记录。')
  if(elapsed<7)return stay('baseline','先记录七个完整自然日的原使用情况。')
  if(elapsed<21)return stay('observing','继续记录，观察期至少十四天。')
  const [a,b]=phases
  if(!a||!b||!pairs.length||phases.some(p=>p.days<3||!p.graded.judged||!p.method.days||!p.activeMs)||
    pairs.some(p=>p.before.transfer<3||p.after.transfer<3||!p.before.judged||!p.after.judged))
    return stay('extend','可比样本、到期判定、练习时间或家长记录不足，延长观察。')
  if(phases.some(p=>p.budget.waiting))return stay('local','费用还有待核对的记录。')
  if(pairs.some(({before:x,after:y})=>y.transferred*x.transfer<x.transferred*y.transfer||y.pass*x.judged<x.pass*y.judged)||
    b.minutes*a.days>a.minutes*b.days||b.method.yes*a.method.days<a.method.yes*b.method.days)
    return stay('review','表现或陪同负担出现变化，请先复查错因、难度和课时。')
  return stay('continue','可继续本机观察。请人工核对难度、课时与真机记录，暂不扩大发布。')
}
export class SafetyStop extends Error{
  constructor(reason,entry){
    super('自动辅导已保护性停发，原作业可以继续。')
    this.status=409
    this.reason=reason
    this.entry=entry
  }
}
// Run after the failed business transaction rolls back, never under pilot_work.
export async function isolate(q,fault,now){
  const row=await rollout(q)
  const config={...row.config,stage:'off',cloud:false,issue:fault.reason}
  await persist(q,row.revision,config,now,null,fault.reason,fault.entry)
}
export function checkDispatch({issued,authorized,subject,mastered,current,entry,objective=false}){
  if(!issued)return
  if(subject!=='数学'&&!(objective&&entry==='daily'))throw new SafetyStop('reading',entry)
  if(!authorized)throw new SafetyStop('rights',entry)
  if(!current)throw new SafetyStop('stale',entry)
  if(mastered)throw new SafetyStop('repeat',entry)
}
