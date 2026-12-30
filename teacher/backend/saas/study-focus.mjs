import {day,hash} from './db.mjs'
import {groupAttempts} from './attempts.mjs'
import {nextPair} from './practice-templates.mjs'

const asKey=(t,x)=>JSON.stringify([t.grade_snapshot,t.subject,x.skill.normalize('NFKC').trim()])
const startOfDay=t=>Math.floor((t+8*3600000)/day)*day-8*3600000
const source=(t,x,i)=>({id:t.id,index:i,subject:t.subject,grade:t.grade_snapshot,skill:x.skill,title:t.title})
const lastEvent=(x,now)=>x.history.filter(e=>e.at<=now).at(-1)
const rank={review:0,correct:1,due:2,retry:3,missing:4,wait:5}
const action=(x,p,now)=>{
  if(p.result==='needs_review'||p.retest?.result==='needs_review')return 'review'
  if(!p.trouble||p.verified||x.reviewGate)return null
  if(p.result!=='correct')return 'correct'
  if(x.gradedPractice)return null
  if(x.awaitingNew)return 'retry'
  if(!x.hasRepeat)return 'missing'
  if(p.due&&p.due<=now)return 'due'
  if(p.lastReview)return 'retry'
  return 'wait'
}
// Scope comes from the authorized snapshot. Never use an empty day as a wrong answer.
export function analyze(tasks,r,member,paused){
  const inRange=at=>at!=null&&at>=r.start&&at<=r.now
  const list=tasks.filter(t=>t.student===member.actor&&t.created<=r.now&&
    (!r.subject||r.subject===t.subject)&&(r.grade===null||r.grade===(t.grade_snapshot??0)))
  const days=Array.from({length:r.days},(_,i)=>({at:r.start+day*i,answers:0,reviews:0}))
  const tally=new Map(),queue=[],gains=[],pending=[],schedule=[]
  for(const t of list)t.questions.forEach((x,index)=>{
    const p=t.progress[index]??{},ev=lastEvent(x,r.now)
    const history=x.history.filter(e=>e.at<=r.now)
    const first=groupAttempts(history.filter(e=>!e.repeat))
    const again=groupAttempts(history.filter(e=>e.repeat))
    for(const a of [...first,...again]){
      if(a.action!=='submit'||!inRange(a.at))continue
      const bucket=days[(startOfDay(a.at)-r.start)/day]
      bucket.answers++
      if(a.repeat)bucket.reviews++
    }
    const item=source(t,x,index)
    const current=action(x,p,r.now)
    if(current==='review')pending.push({...item,at:ev?.at??t.created,reason:ev?.action==='help'?'等待提示':ev?.action==='appeal'?'申请复核':'等待判定'})
    // This is the current queue, even if the original submission predates the report.
    if(!x.gradedPractice&&!x.reviewGate&&ev&&t.subject==='数学'&&p.trouble&&p.result==='correct'&&!p.verified){
      const due=x.hasRepeat&&!x.awaitingNew&&Number.isFinite(p.due)?p.due:null
      const status=p.retest?.result==='needs_review'?'pending':due===null?'missing':due<=r.now?'ready':'upcoming'
      const retry=!!p.lastReview
      schedule.push({...item,due,status,correctedAt:first.at(-1)?.markedAt??null,retry,
        assisted:!!(p.retest?.assisted||retry&&p.lastReview.assisted)})
    }
    if(!ev)return
    const key=asKey(t,x)
    const stats=tally.get(key)??{mistakes:0,verifiedAt:-1,unfinished:false}
    const failed=first.some(e=>e.result==='incorrect'&&e.action==='submit')
    const assisted=first.some(e=>e.assisted)
    const pass=again.findLast(a=>a.action==='submit'&&!a.assisted&&a.result==='correct')
    if(p.verified&&pass){
      stats.verifiedAt=Math.max(stats.verifiedAt,pass.markedAt)
      if(inRange(pass.markedAt))gains.push({...item,at:pass.markedAt,kind:'verified'})
    }else if(p.result==='correct'&&inRange(first.at(-1)?.markedAt)){
      gains.push({...item,at:first.at(-1).markedAt,kind:failed||assisted?'corrected':'first'})
    }
    if(failed||assisted||p.lastReview?.result==='incorrect')stats.mistakes++
    tally.set(key,stats)
    if(!current||t.grade_snapshot!==member.grade) return
    if(!inRange(ev.at)&&!inRange(p.due)&&current!=='review'&&!(p.due<=r.now&&current==='due'))return
    queue.push({...item,key,at:ev.at,event:ev.event,action:current,due:x.hasRepeat&&!x.awaitingNew?p.due??null:null,
      first:first[0]?.action==='help'?'help':first[0]?.result,corrected:p.trouble&&p.result==='correct',
      tries:first.filter(a=>a.action==='submit').length,assisted:!!p.assisted,latest:p.lastReview?.result??null})
  })
  const previous=new Set()
  for(const t of tasks){
    if(t.student!==member.actor)continue
    for(const x of t.questions){
      previous.add(x.prompt)
      if(x.reserved)previous.add(x.reserved)
      if(t.targetRef&&!t.completed){
        const entry=tally.get(asKey(t,x))
        if(entry)entry.unfinished=true
      }
    }
  }
  const score={verified:0,corrected:1,first:2}
  gains.sort((a,b)=>score[a.kind]-score[b.kind]||b.at-a.at)
  pending.sort((a,b)=>a.at-b.at)
  const ordered=queue.filter(x=>x.action==='review'||x.at>tally.get(x.key).verifiedAt)
  ordered.sort((a,b)=>rank[a.action]-rank[b.action]||tally.get(b.key).mistakes-tally.get(a.key).mistakes||
    (a.due??0)-(b.due??0)||b.at-a.at||a.id.localeCompare(b.id)||a.index-b.index)
  const order={ready:0,pending:1,upcoming:2,missing:3}
  schedule.sort((a,b)=>order[a.status]-order[b.status]||a.due-b.due||a.id.localeCompare(b.id)||a.index-b.index)
  const result={paused,days,schedule,activeDays:days.filter(d=>d.answers>0).length,
    submissions:days.reduce((n,d)=>n+d.answers,0),gain:gains[0]??null,pending,focus:null}
  if(!ordered.length||paused)return result
  const {key,event,...focus}=ordered[0]
  const task=list.find(t=>t.id===focus.id)
  const stats=tally.get(key)
  focus.count=stats.mistakes
  focus.waiting=stats.unfinished
  result.focus=focus
  if(['due','review'].includes(focus.action)||focus.subject!=='数学'||stats.unfinished||!task.pack||task.targetRef)return result
  if(task.questions[focus.index].kind!=='number')return result
  // No automatic posting. Show at most one pair per source question and learner.
  const ref=hash(JSON.stringify([member.actor,task.id,focus.index]))
  if(tasks.some(t=>t.targetRef===ref)){focus.sent=true;return result}
  const pair=nextPair(focus.grade,focus.skill,parseInt(ref.slice(0,6),16),previous)
  if(pair){
    const token=hash(JSON.stringify([ref,event,focus.action,pair,task.revision]))
    focus.preview={token,prompt:pair.prompt,answer:pair.answer}
    // Server-side metadata. Explicitly removed before returning any report.
    result.proposal={ref,task,pair,token,focus}
  }
  return result
}
