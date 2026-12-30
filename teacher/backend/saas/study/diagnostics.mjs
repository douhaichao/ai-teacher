import {hash,id} from '../db.mjs'
import {check,uuid} from '../validation.mjs'
import {fields} from '../tutor/policy.mjs'
import {parentsOf} from './dependencies.mjs'
import {chapterFor} from './curriculum.mjs'
import {groupKey} from './individual.mjs'

const kinds={
  condition:['题意与条件','先圈出条件，再用自己的话说一遍问题。'],
  rule:['概念与规则','先回想规则，再找一个符合规则的例子。'],
  steps:['步骤检查','一次只做一步，把中间结果放回原题检查。'],
  unsure:['原因待确认','先用一道不同的题核对思路。']
}
export function checkPermission(policy,t){
  const x=policy.checks?.[t.id]
  return x&&x.grant===policy.grants?.[t.id]&&x.signature===t.checks?.signature?x:null
}
export function saveChecks(t,old,grant,item,inspected){
  const prev=checkPermission(old,t)
  if(item.checks===false)return null
  if(prev&&prev.grant===grant)return prev
  if(item.checks===undefined)return null
  check(inspected&&t.checks&&item.checks===true,409,'请审看这版短检查后再确认')
  return {grant,signature:t.checks.signature,permission:id()}
}
export function inspectChecks(t,bank){
  if(!t.checks)return null
  const {focus,probe,repair}=t.checks
  return {focus,parents:parentsOf(t,bank),questions:[probe,repair]}
}

export const records=(q,c,m)=>q.all('SELECT * FROM study.skill_checks WHERE space=$1 AND student=$2 AND grade=$3 ORDER BY created,phase',c.space,m.actor,m.grade)
function sourceOf(g){
  if(!g||g.mastered||g.practice?.success||g.points.some(x=>x.current&&x.pending))return null
  const first=g.events.filter(e=>e.point.current&&e.point.first?.event===e.event).at(-1)
  return first?.first&&!first.correct&&!first.point.reviewed?first:null
}
function assess(t,g,permission,rows){
  const source=sourceOf(g)
  if(!source||!permission)return null
  const history=rows.filter(x=>x.permission===permission.permission&&x.topic===t.id)
  const own=history.filter(r=>r.source===source.event)
  const probe=own.find(x=>x.phase==='probe'),repair=own.find(x=>x.phase==='repair')
  const phase=!history.length?'probe':probe&&!repair?'repair':null
  return {source,probe,repair,phase}
}
export function diagnose(t,g,policy,rows,bank){
  if(!t.checks)return null
  const permission=checkPermission(policy,t)
  const result={focus:t.checks.focus,parents:parentsOf(t,bank),enabled:!!permission}
  const current=assess(t,g,permission,rows)
  if(!current)return result
  const {source,probe,repair,phase}=current
  const reported=probe?.confidence??'unsure'
  const cue=source.point.first.cue
  const signal=reported!=='unsure'?reported:cue?.signal??'unsure'
  const [self,advice]=kinds[signal]
  const gap=!!(repair?!repair.correct:probe&&!probe.correct)
  const title=gap?'先巩固「'+result.focus+'」':!probe?'这道题卡在哪里？':repair?'基础练习已通过':probe.correct?'基础检查已通过':'继续核对'
  const detail=!probe?(phase?'一次首答有误，先做短检查。':'这次有新错题，先换一道同类题核对。'):
    (probe.correct?'短检查答对':'短检查答错')+(repair?repair.correct?'，换题练习答对':'，换题练习仍有误':'')+'。'
  const guide=gap?'先练「'+result.focus+'」，再回到原知识点。':cue&&signal===cue.signal?cue.tip:probe?advice:''
  return {...result,title,detail,phase,task:source.point.id,gap,guide,clue:cue?.tip,signal:probe||cue?signal:null,
    report:probe&&reported!=='unsure'?'孩子反馈 · '+self:null,short:probe?.correct??null,drill:repair?.correct??null}
}
export function tailor(strategy,d){
  if(!d?.signal)return strategy
  const hint=d.guide+' '+strategy.hint
  if(d.gap)return {...strategy,method:'foundation',target:1,advice:d.guide,hint}
  if(d.signal==='unsure'&&d.drill!==true)return strategy
  const target=d.drill===true&&d.short===true&&d.signal!=='rule'?2:1
  return {...strategy,method:d.signal==='unsure'?'retry':d.signal,target,advice:d.guide,hint}
}

// A prerequisite is never an entitlement. Only reorder unseen, already authorized
// work. A due independent verification stays ahead of foundation practice.
export function routeWeakness(topics,bank,mode){
  const active=topics.filter(x=>x.allowed&&!x.blocked&&x.remaining)
  const byId=new Map(active.map(x=>[x.id,x]))
  for(const x of topics){
    const d=x.diagnosis
    if(!d?.gap||x.blocked||!x.allowed)continue
    const choices=bank.topics.get(x.id).checks.parents.map(k=>byId.get(k))
      .filter(p=>p&&p.count===0&&(!mode.startsWith('unit-')||p.unitKey===mode&&x.unitKey===mode))
      .sort((a,b)=>b.errors-a.errors||a.id.localeCompare(b.id))
    const prior=choices[0]
    if(!prior)continue
    d.route=prior.id
    d.via=prior.skill
    if(!['mix','weak'].includes(mode)&&!mode.startsWith('unit-'))continue
    prior.priority=0.5
    prior.foundation=true
    prior.why='先练「'+prior.skill+'」，再回到「'+x.skill+'」'
    x.deferTo=prior.id
  }
}
const digest=v=>hash(JSON.stringify(v))
const note=(t,r)=>({phase:r.phase,correct:r.correct,explain:t.checks[r.phase].explain})
export async function quickCheck(q,c,m,scope,bank,action,b,plan){
  check(!c.owner&&!c.study.control.silent&&c.study.papersOn,403)
  fields(b,action==='gradeCheck'?['topic','task']:['topic','task','phase','choice','signal','version','request'])
  const t=bank.topics.get(b.topic)
  check(t?.checks&&t.grade===m.grade&&scope.policy.approved[t.id]===t.revision,409,'请刷新已学范围')
  check(!scope.policy.chapters?.[t.id]||chapterFor(scope.policy,t,scope.lessons),409,'课时已更新')
  const permission=checkPermission(scope.policy,t)
  check(!plan.exam&&!plan.quiet,409,'今天暂停额外练习')
  const g=plan.groups.get(groupKey(t.grade,t.subject,{strand:t.id,strandVersion:t.revision}))
  const rows=await records(q,c,m)
  let current=assess(t,g,permission,rows)
  check(current&&current.source.point.id===b.task,409,'错题已更新或暂时不需要短检查')
  const origin=current.source.event
  const version=stage=>digest([scope.version,permission.permission,origin,stage])
  if(action==='gradeRespond'){
    const {phase,choice,signal}=b,request=uuid(b.request)
    check(['probe','repair'].includes(phase)&&[0,1,2].includes(choice)&&
      (phase==='probe'?Object.hasOwn(kinds,signal)&&typeof signal==='string':signal==='unsure'),422,'请选一个答案')
    check(b.version===version(phase),409,'范围已更新，请重新打开')
    const fingerprint=digest([b.version,phase,choice,signal])
    const previous=rows.find(r=>r.request===request)
    if(previous)check(previous.fingerprint===fingerprint,409,'请勿重复提交')
    else{
      check(current.phase===phase,409,'该检查已经完成')
      const record={source:origin,topic:t.id,permission:permission.permission,phase,correct:choice===t.checks[phase].key,confidence:signal}
      await q.run(`INSERT INTO study.skill_checks(space,student,grade,topic,permission,source,phase,request,fingerprint,confidence,correct,created)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,c.space,m.actor,m.grade,t.id,record.permission,origin,phase,request,fingerprint,signal,record.correct,c.now)
      rows.push(record)
      current=assess(t,g,permission,rows)
    }
  }
  const {phase,probe,repair}=current
  const x=phase?t.checks[phase]:null
  const d=diagnose(t,g,scope.policy,rows,bank)
  return {focus:d.focus,phase,version:phase?version(phase):null,
    feedback:[probe,repair].filter(Boolean).map(r=>note(t,r)),guide:d.guide||d.detail,
    question:x?{prompt:x.prompt,options:x.options}:null}
}
