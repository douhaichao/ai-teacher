import {resolveRound} from '../study/rounds.mjs'
import {canUseLesson,currentSource} from '../study/release.mjs'
import {day,hash,scoped} from '../db.mjs'
import {groupAttempts,needsPractice} from '../attempts.mjs'
import {reviewRounds} from '../reports.mjs'
import {hashOK,fingerprint} from '../cloud/rights.mjs'

import {skillKey,target} from './target.mjs'
export {skillKey,target}
const norm=text=>hash(text.normalize('NFKC').replace(/\s+/gu,'').replace(/−/g,'-'))
const recent=(at,now)=>at!=null&&at<=now&&at>=now-30*day
const later=(a,b)=>a.at-b.at||a.seq-b.seq
const lastDecision=(events,attempt)=>{
  if(!attempt)return null
  const e=events.findLast(x=>x.at===attempt.markedAt)
  return {at:attempt.markedAt,seq:e?.seq??attempt.seq}
}

// Resolve provenance from the frozen assignment, never the title supplied by a client.
function eligible(course,x,i,grade,goal){
  if(!goal||course.subject!=='数学'||!hashOK(course.revision)||!hashOK(course.catalogVersion))return false
  if(!new RegExp('^g'+grade+'-math-[0-9]+$').test(course.pack)||x.rule.kind!=='number')return false
  const identity=course.targetRef?[course.targetRef,x.prompt]:[course.pack,course.revision,course.originIndex??i]
  return x.skillId===goal.key&&x.skillId===skillKey(grade,x.skill)&&x.questionId===hash(JSON.stringify(identity))
}

function question(row,x,index,events,hasRepeat,now,strict){
  const p=row.progress[index]??{}
  const primary=events.filter(e=>!e.repeat),again=events.filter(e=>e.repeat)
  const orig=groupAttempts(primary),repeats=groupAttempts(again)
  const first=orig[0],last=orig.at(-1)
  const trouble=needsPractice(orig)
  const rounds=reviewRounds({trouble,due:p.due,awaitingNew:p.awaitingNew},hasRepeat,last,repeats,now)
  const independent=a=>a?.action==='submit'&&!a.assisted
  const seen=rounds.filter(r=>r.joined&&(!strict||r.attempt?.round&&p.correction)&&independent(r.attempt)&&['correct','incorrect'].includes(r.attempt.result))
  const checked=seen.at(-1)?.attempt
  const submitted=rounds.filter(r=>r.joined)
  const pending=last?.result==='needs_review'||repeats.at(-1)?.result==='needs_review'
  const firstWrong=independent(first)&&first.result==='incorrect'?{at:first.at,seq:first.seq}:null
  const fixed=!!firstWrong&&last?.result==='correct'
  const due=!p.awaitingNew&&trouble&&last?.result==='correct'&&hasRepeat?p.due??last.markedAt+7*day:null
  const pass=checked?.result==='correct'&&p.verified&&!pending?lastDecision(again,checked):null
  const failed=checked?.result==='incorrect'?lastDecision(again,checked):null
  const missing=trouble&&last?.result==='correct'&&(!hasRepeat||!!p.awaitingNew)
  let action=null
  if(pending)action='review'
  else if(last&&last.result!=='correct')action='correct'
  else if(missing)action='missing'
  else if(due!=null&&!pass)action=due<=now?'due':submitted.length?'retry':'wait'
  const latest=events.at(-1)
  return {id:row.id,index,questionId:x.questionId,mark:norm(x.prompt),created:row.created,
    firstWrong,fixed,pass,failed,pending,missing,action,due:pass?null:due,
    helped:orig.some(e=>e.assisted||e.action==='help'),lastAt:latest?.at,seq:latest?.seq??0,
    attempts:[...orig,...repeats].filter(independent).map(x=>({seq:x.seq,at:x.at,result:x.result})),
    roundCount:rounds.length,submitted:submitted.length,assisted:submitted.filter(r=>r.attempt.assisted).length,
    firstRound:rounds.length?outcome(rounds[0]):null,latestRound:rounds.length?outcome(rounds.at(-1)):null}
}
function outcome({attempt,joined}){
  if(attempt?.result==='needs_review')return 'pending'
  if(!joined)return 'absent'
  if(attempt.assisted)return 'assisted'
  return attempt.result==='correct'?'passed':'failed'
}

// A successful retest closes prior learning signals. Explicit obligations on other tasks survive.
export function summarize(items,now){
  const passed=items.map(x=>x.pass).filter(Boolean).sort(later).at(-1)
  const open=e=>recent(e?.at,now)&&(!passed||later(e,passed)>0)
  const originals=new Set(),marks=new Set(),errors=[]
  for(const x of items.toSorted((a,b)=>b.seq-a.seq)){
    if(x.pending||!open(x.firstWrong)||originals.has(x.questionId)||marks.has(x.mark))continue
    originals.add(x.questionId);marks.add(x.mark);errors.push(x)
  }
  const failures=items.filter(x=>!x.pending&&open(x.failed))
  const unresolved=items.filter(x=>x.pending)
  const due=items.filter(x=>x.action==='due')
  const retry=items.filter(x=>x.action==='retry')
  const status=unresolved.length?'review':due.length?'due':errors.length>=2||failures.length?'strengthen':
    retry.length?'retry':errors.some(x=>!x.fixed)?'confirm':items.some(x=>x.action==='missing')?'missing':
    items.some(x=>x.action==='wait'||x.action==='correct')?'wait':passed?'verified':'empty'
  const origins=[...new Set([...failures,...errors])].slice(0,3).map(x=>({id:x.id,index:x.index,fixed:x.fixed,retest:!!x.failed}))
  return {status,origins,wrong:errors.length,corrected:errors.filter(x=>x.fixed).length,
    helped:items.filter(x=>x.helped&&recent(x.lastAt,now)).length,pending:unresolved.length,
    due:due.length,failed:failures.length,verifiedAt:passed?.at??null,
    source:failures.toSorted((a,b)=>later(b.failed,a.failed))[0]??errors[0]??null}
}

// Rebuild on demand in the caller's authorized transaction. No cached answers or second copy of history.
export async function evidence(q,c,member){
  const student=member.actor,goal=target(member.grade)
  const {rows,extra,trail}=await scoped(q,{...c,students:[member]},async()=>{
    const args=[c.space,student,c.now]
    const rows=await q.all(`SELECT id,student,created,completed,grade_snapshot AS grade,progress,assigned_content(id) AS course
      FROM assignments WHERE space=$1 AND student=$2 AND created<=$3 ORDER BY created,id`,...args)
    const extra=await q.all('SELECT task,question,entry->>\'prompt\' AS prompt FROM variants WHERE space=$1 AND student=$2 AND created<=$3 ORDER BY task,question',...args)
    const trail=await q.all(`SELECT task,question,id AS event,seq,created AS at,entry->>'action' AS action,
      entry->>'result' AS result,entry->>'round' AS round,entry->'repeat' AS repeat,entry->'assisted' AS assisted
      FROM evidence WHERE space=$1 AND student=$2 AND created<=$3 ORDER BY seq`,...args)
    return {rows,extra,trail}
  })
  const retired=new Set(rows.map(r=>r.course?.replaces).filter(Boolean))
  const tasks=rows.filter(r=>r.course&&canUseLesson(c,r.course)&&!r.progress.tutorWithdrawn&&!retired.has(r.id)&&c.catalog.canRead(r.course))
  const variants=new Map(extra.map(r=>[r.task+'/'+r.question,r.prompt]))
  for(const row of tasks)row.course.questions.forEach((x,i)=>{
    const reserved=variants.get(row.id+'/'+i)
    if(reserved&&!x.alt)x.alt={prompt:reserved}
  })
  if(c.study)await scoped(q,{...c,students:[member]},async()=>{
    for(const row of tasks)for(const i of row.course.questions.keys())await resolveRound(q,c,row,i)
  })
  const histories=new Map()
  for(const e of trail){
    const key=e.task+'/'+e.question
    if(!histories.has(key))histories.set(key,[])
    histories.get(key).push(e)
  }
  const items=[]
  for(const row of tasks){
    if(row.grade!==member.grade||c.study?.personalized&&(row.course.practiceOnly||!currentSource(c,row.course)||row.created<(c.study.since?.get(student)??0)))continue
    row.course.questions.forEach((x,i)=>{
      if(!eligible(row.course,x,i,row.grade,goal))return
      const key=row.id+'/'+i
      const item=question(row,x,i,histories.get(key)??[],!!x.alt||!!row.progress[i]?.lastReview||variants.has(key),c.now,c.study?.personalized&&c.study.newRounds)
      items.push(item)
    })
  }
  const summary=summarize(items,c.now)
  const watermark=trail.at(-1)?.seq??0
  const version=fingerprint([c.space,student,member.grade,c.catalog.tutorScope?.(member.grade)??c.catalog.scope,watermark,
    tasks.map(t=>[t.id,t.course.revision,t.completed]),extra,items.map(x=>[x.id,x.index,x.action]),summary.status,summary.wrong,summary.failed])
  return {goal,items,tasks,summary,watermark,version}
}

export function publicEvidence({goal,items,summary,version},now){
  const {source,...counts}=summary
  return {version,goal,summary:counts,
    references:items.filter(x=>x.action||recent(x.lastAt,now)).map(x=>({
      id:x.id,index:x.index,action:x.action,wrong:!!x.firstWrong,fixed:x.fixed,
      helped:x.helped,due:x.due,rounds:x.roundCount,submitted:x.submitted,assisted:x.assisted,
      firstRound:x.firstRound,latestRound:x.latestRound
    }))}
}
