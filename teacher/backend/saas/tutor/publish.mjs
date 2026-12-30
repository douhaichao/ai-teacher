import {individualFor} from '../study/profile.mjs'
import {groupKey} from '../study/individual.mjs'
import {studySignals,pointKey} from '../study/personalized.mjs'
import {pairAllowed} from '../study/pool.mjs'
import {scoped} from '../db.mjs'
import {check} from '../validation.mjs'
import {assignTarget} from '../reports.mjs'
import {plan} from './plan.mjs'
import {proofOf} from './verify.mjs'
import {policy} from './policy.mjs'
import {evidence} from './evidence.mjs'

// The parent report, its older confirmation route and both student devices share this operation.
// context() has locked this space. Never accept actor, course, student list or grant from a client.
export async function prepare(q,c,member,config){
  const p=await policy(q,c,member,config)
  const data=await evidence(q,c,member)
  const personal=await scoped(q,{...c,students:[member]},()=>individualFor(q,c,member))
  const current=plan(c,member,data,p)
  if(personal){
    const next=current.view.next
    const t=next&&data.tasks.find(v=>v.id===next.id)
    const g=t&&personal.groups.get(groupKey(member.grade,t.course.subject,t.course.questions[next.index]))
    if(personal.quiet||personal.exam||g?.stopped||g?.mastered||g?.next>c.now&&next&&current.view.reason==='correct'){
      current.pair=null
      delete current.view.next
      current.view.reason=personal.quiet?'skipped':g?.stopped?'stopped':'wait'
    }
    if(g?.mastered)delete current.view.due
  }
  if(current.pair&&c.study?.personalized&&c.study.newRounds){
    const signals=await scoped(q,{...c,students:[member]},()=>studySignals(q,c,member,data.tasks.map(t=>({...t,grade_snapshot:t.grade}))))
    const x=current.from.course.questions[data.summary.source.index]
    const signal=signals.get(pointKey(member.grade,'数学',x))
    if(!signal?.strong||signal.held){
      current.pair=null
      current.view.reason=signal?.stopped?'stopped':'wait'
    }
  }
  if(current.pair&&c.study?.personalized&&!await scoped(q,{...c,students:[member]},()=>pairAllowed(q,c,member,current.pair))){
    current.pair=null
    current.view.reason='no_verified_pair'
  }
  const {pair,from,ref,view}=current
  async function publish(token){
    check(c.owner||view.automatic)
    check(!p.paused&&p.mode!=='off'&&p.covered&&p.materials&&!p.daily?.skipped,409,'本次辅导已暂停')
    const known=data.tasks.find(t=>t.id===p.daily?.task&&t.course.recommendToken===token&&t.grade===member.grade)
    if(known)return {id:known.id,replayed:true}
    check(token===view.version&&pair&&!current.sent,409,'计划已更新，请刷新后再试')
    const used=await scoped(q,{...c,students:[member]},()=>q.one('SELECT task FROM tutor.daily WHERE space=$1 AND student=$2 AND source=$3',c.space,member.actor,ref))
    check(!used,409,'这道题已经安排过专项练习')
    const principal=await q.one("SELECT actor FROM members WHERE space=$1 AND role='owner' AND revoked IS NULL",c.space)
    check(principal)
    const service={...c,owner:true,actor:principal.actor,students:[member]}
    const result=await assignTarget(q,service,member,{ref,pair,task:from.course,token,mode:c.owner?'parent':'auto',proof:proofOf(pair)})
    await scoped(q,service,()=>q.run(`INSERT INTO tutor.daily(space,student,local_day,task,source,updated)
      VALUES($1,$2,$3,$4,$5,$6)`,c.space,member.actor,p.today,result.id,ref,c.now))
    return result
  }
  async function skip(token){
    check(view.version===token,409,'计划已更新，请刷新后再试')
    await scoped(q,{...c,students:[member]},()=>q.run(`INSERT INTO tutor.daily(space,student,local_day,skipped,updated)
      VALUES($1,$2,$3,true,$4) ON CONFLICT(space,student,local_day) DO UPDATE SET skipped=true,updated=excluded.updated`,c.space,member.actor,p.today,c.now))
    return {skipped:true}
  }
  return {...current,publish,skip}
}
