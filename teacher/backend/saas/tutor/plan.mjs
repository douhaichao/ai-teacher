import {readingCost} from '../study/time.mjs'
import {hash} from '../db.mjs'
import {fingerprint} from '../cloud/rights.mjs'
import {selectPair} from './verify.mjs'

const minute=60000
export const sourceRef=(actor,id,index)=>hash(JSON.stringify([actor,id,index]))
export function stopped(items,start){
  let wrong=0
  const attempts=items.flatMap(x=>x.attempts??[]).filter(x=>x.at>=start).sort((a,b)=>a.seq-b.seq)
  for(const x of attempts){
    if(x.result==='correct')wrong=0
    if(x.result==='incorrect'&&++wrong>=2)return true
  }
  return false
}
export function agenda(tasks,now){
  const all=[],frequency=new Map()
  const code=(x,t)=>x.skillId??hash(JSON.stringify([t.grade,t.course.subject,x.skill]))
  for(const t of tasks)for(const x of t.course.questions){
    if(t.created>=now-7*86400000)frequency.set(code(x,t),(frequency.get(code(x,t))??0)+1)
  }
  for(const t of tasks)t.course.questions.forEach((x,index)=>{
    const s=t.progress[index],base={id:t.id,index,created:t.created,skill:code(x,t),subject:t.course.subject,grade:t.grade}
    if(s?.result==='needs_review'||s?.retest?.result==='needs_review')all.push({...base,kind:'review',minutes:0,rank:3})
    else if(!s){
      const first=t.course.questions.findIndex((_,j)=>!t.progress[j])
      const readCost=index===first&&!t.course.questions.some((_,j)=>t.progress[j]?.answer)?readingCost(t.course.passage)/60:0
      all.push({...base,kind:'existing',minutes:2+readCost,rank:0})
    }
    else if(s.result==='incorrect')all.push({...base,kind:'correct',minutes:2,rank:2})
    else if(!x.reviewGate&&x.alt&&!s.awaitingNew&&!s.verified&&s.due&&s.due<=now)all.push({...base,kind:'due',due:s.due,minutes:2,rank:1})
  })
  return all.sort((a,b)=>a.rank-b.rank||(a.due??0)-(b.due??0)||(frequency.get(a.skill)??0)-(frequency.get(b.skill)??0)||a.skill.localeCompare(b.skill)||a.created-b.created||a.id.localeCompare(b.id)||a.index-b.index)
}
export function plan(c,member,data,p){
  const {tasks,goal,summary}=data
  const todo=agenda(tasks.filter(t=>t.grade===member.grade),c.now),first=todo[0]
  const reserved=todo.reduce((n,x)=>n+x.minutes,0)
  const left=Math.max(0,p.minutes*minute-(p.usedMs??0))
  const remaining=Math.max(0,left-reserved*minute)
  const old=tasks.find(t=>t.course.targetRef&&t.created>=p.start)
  const source=summary.source
  const ref=source&&sourceRef(member.actor,source.id,source.index)
  const from=source&&tasks.find(t=>t.id===source.id)
  const grant=from&&c.catalog.packs.get(from.course.pack)
  let reason=summary.status,next,pair
  if(!goal)reason='outside'
  else if(c.study?.control?.silent||p.paused||p.mode==='off')reason='paused'
  else if(p.daily?.skipped)reason='skipped'
  else if(stopped(data.items,p.start))reason='stopped'
  else if(first){
    if(first.minutes*minute>left)reason='time'
    else{reason=first.kind;next={id:first.id,index:first.index,minutes:first.minutes,grade:first.grade,subject:first.subject}}
  }
  else if(old||p.daily?.task)reason='done'
  else if(summary.status==='strengthen'&&source){
    if(!p.covered)reason='unconfirmed'
    else if(!grant||grant.grade!==member.grade||grant.revision!==from.course.revision)reason='unavailable'
    else if(p.issued?.has(ref)||tasks.some(t=>t.course.targetRef===ref)||from.course.targetRef)reason='wait'
    else if(remaining<5*minute)reason='time'
    else{
      if(p.materials)pair=selectPair(member.grade,tasks,source.failed?from.course.questions[source.index].alt?.prompt:null)
      reason=pair?'new':'no_verified_pair'
    }
  }
  const version=fingerprint([data.version,p.revision,p.gradeEpoch,p.today,p.paused,p.daily?.task,p.daily?.skipped,
    p.allowAuto,p.materials,reason,ref,pair,c.study?.control?.revision])
  const due=data.items.filter(x=>x.due>c.now).map(x=>x.due).sort((a,b)=>a-b)[0]
  const {source:unused,...counts}=summary
  return {pair,from,ref,sent:!!(old||p.daily?.task),view:{version,goal:goal?.name??null,grade:member.grade,reason,next,due,
    minutes:p.minutes,usedMs:p.usedMs,reserved,available:Math.floor(remaining/minute),
    automatic:(!c.study?.control||c.study.control.live)&&p.mode==='auto'&&p.allowAuto&&p.covered&&!p.paused,
    ...(c.owner?{counts,mode:p.mode,revision:p.revision,covered:p.covered,allowAuto:p.allowAuto,paused:p.paused,
      ...(source?{source:{id:source.id,index:source.index}}:{})}:{})}}
}
