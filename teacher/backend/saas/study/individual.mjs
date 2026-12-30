import {strandEvidence} from './strand.mjs'
import {day,hash} from '../db.mjs'
import {groupAttempts} from '../attempts.mjs'
import {localDay} from '../tutor/policy.mjs'
import {registeredSkill} from '../practice-templates.mjs'
import {appliedMath} from '../quality/applied.mjs'
import {itemMarks} from '../quality/overlap.mjs'
import {mapping} from './release.mjs'
import {shapeOf} from './support.mjs'

// A template describes exposure. A capability describes what the question actually tests.
// Only the server's registered frames (or an exact reviewed binding) may identify a skill.
export const revision='individual-1'
export function capability(grade,subject,x){
  if(subject!=='数学'||!x?.prompt)return null
  const code=mapping(grade,subject,x.prompt)
  if(code)return code
  const applied=appliedMath(x.prompt)
  return applied?.grade===grade?applied.topic:null
}
// An unverified title cannot be promoted to a pilot code. Keep unrelated, already
// registered exercises in the existing path while editorial bindings are incomplete.
export function outsidePilot(grade,subject,x){
  if(subject!=='数学')return true
  if(grade!==4&&grade!==7)return true
  return !capability(grade,subject,x)&&registeredSkill(grade,x.skill)&&
    !['小数位值','绝对值'].includes(x.skill)&&!/(千分之一|千分位|0[.．]001|绝对值.*差|\|.*\|.*[-−].*\|.*\|)/u.test(x.prompt)
}
export function groupKey(grade,subject,x){
  if(x.strand)return hash(JSON.stringify([grade,subject,x.strand,x.strandVersion]))
  const code=capability(grade,subject,x)
  return hash(JSON.stringify([grade,subject,code??['unmapped',x.skill?.normalize('NFKC').trim()]]))
}
export const ref=(id,i)=>id+'/'+i
const order=(a,b)=>a.at-b.at||a.seq-b.seq||a.event.localeCompare(b.event)
const byDue=(a,b)=>a.p.due-b.p.due||a.ref.localeCompare(b.ref)
const oneDay=(at,now)=>localDay(at)===localDay(now)
const midnight=d=>d*day-28800000
const eligible=e=>e.action==='submit'&&!e.assisted&&e.result!=='needs_review'
const nameOf=g=>g.target.skill
const toDate=at=>new Date(at+28800000).toISOString().slice(5,10).replace('-',' 月 ')+' 日'
const titles={mastered:'已独立掌握',pending:'等待复核',done:'已完成',stopped:'今天先休息',waiting:'等待独立验证',
  due:'到期复测',difficult:'拆开难点',repeated:'换种方法',support:'需要提示',first:'再看一步',manual:'原题回顾',unknown:'待确认'}
const pauseReason={mastered:'已经独立掌握，不再自动加练',waiting:'等待七天独立验证',due:'先做已到期的独立验证',
  stopped:'今天先到这里',pending:'等待原作答复核',manual:'只回顾原任务',done:'已经独立完成',unknown:'能力映射待确认'}

// Replay only authorized, unreplaced assignments for ONE learner. Keep the full horizon for
// proofs and reopenings. The 30-day window applies only to the intensity of current difficulty.
export function project({tasks,now,grade,student,space,since=0,slots=[],quiet=false,exam=false,handled=[]}){
  const groups=new Map(),byRef=new Map(),rounds=new Map(slots.map(r=>[r.round,r]))
  const today=localDay(now)
  for(const t of tasks){
    if(t.student!==student||t.space&&t.space!==space||t.grade_snapshot!==grade||t.created>now||t.practiceOnly||t.progress.tutorWithdrawn)continue
    for(const [i,x] of t.questions.entries()){
      const p=t.progress[i]
      if(!p)continue
      const code=capability(grade,t.subject,x),key=groupKey(grade,t.subject,x)
      const g=groups.get(key)??{key,code,subject:t.subject,points:[],events:[],proofs:[],strand:x.strand,goal:x.goal}
      const history=x.history.filter(e=>e.at<=now)
      const first=groupAttempts(history.filter(e=>!e.repeat))
      const again=groupAttempts(history.filter(e=>e.repeat))
      const pending=p.result==='needs_review'||p.retest?.result==='needs_review'
      const point={id:t.id,index:i,origin:x.origin,prompt:x.prompt,ref:ref(t.id,i),skill:x.skill,p,pending,at:history.at(-1)?.at??p.at,
        current:t.created>=since&&!t.historyOnly,mark:itemMarks(x).at(2)??shapeOf(x.prompt)}
      const attempt=first[0]
      if(x.strand){
        point.purpose=x.purpose
        point.level=x.level??2
        point.method=x.method??'diagnose'
        point.recall=x.recall===true
        point.mark=shapeOf(x.prompt)
        point.reviewed=history.some(e=>e.action==='appeal'||e.action==='decide')
      }
      point.first=attempt
      g.points.push(point)
      for(const e of [...first,...again]){
        if(e.action!=='submit'||e.result==='needs_review'||pending)continue
        const slot=e.repeat&&rounds.get(e.round)
        const real=!!(slot&&slot.task===t.id&&slot.idx===i&&slot.correction===p.correction&&slot.decision===e.result&&
          slot.exposed!=null&&slot.exposed<=e.at&&slot.due<=e.at&&slot.due>=p.at+7*day&&
          slot.shape!==shapeOf(x.prompt)&&!slot.assisted&&!x.unknownExposure&&eligible(e))
        const event={at:e.at,seq:Number(e.seq??0),event:e.event,point,first:attempt===e&&eligible(e)&&!x.unknownExposure&&!point.reviewed,
          gradeMethod:e.gradeMethod,
          real,correct:e.result==='correct',assisted:e.assisted,teaching:e.teaching,response:e.response,mixed:e.mixed}
        g.events.push(event)
        if(real&&code&&p.verified&&event.correct&&p.retest?.round===e.round)g.proofs.push(event)
      }
      groups.set(key,g)
      byRef.set(point.ref,{point,g})
    }
  }
  for(const [key,g] of groups){
    g.events.sort(order)
    g.points.sort((a,b)=>b.at-a.at||a.ref.localeCompare(b.ref))
    if(g.strand)g.practice=strandEvidence(g,now)
    const proof=g.proofs.sort(order).at(-1)
    const newer=g.events.filter(e=>!proof||order(e,proof)>0)
    const reopened=proof&&newer.find(e=>e.first&&!e.correct)
    g.mastered=!!proof&&!reopened
    g.closed=proof?.at??0
    const active=newer.filter(e=>e.point.current&&(!reopened||order(e,reopened)>=0))
    const firstErrors=active.filter(e=>e.first&&!e.correct&&e.at>=now-30*day)
    g.errors=new Set(firstErrors.map(e=>e.point.mark))
    g.at=active.at(-1)?.at??g.closed
    const uncertain=proof?null:g.points.find(z=>z.p.verified&&g.code)
    const opens=g.points.filter(z=>z.current&&!z.p.verified&&(!proof||reopened&&z.first&&
      order({...z.first,seq:Number(z.first.seq??0)},reopened)>=0))
    const pending=(g.strand?g.points:opens).find(z=>z.current&&z.pending)
    const unfinished=(g.strand?g.points:opens).find(z=>z.current&&z.p.result==='incorrect')
    const reviews=opens.filter(z=>z.p.result==='correct'&&z.p.due&&z.p.correction&&z.p.trouble).sort(byDue)
    const latest=reviews.filter(z=>z.p.lastReview).sort((a,b)=>b.p.lastReview.at-a.p.lastReview.at)[0]
    // A failed/assisted round owns the next clock. Other roots cannot bypass its waiting period.
    const review=latest??reviews[0]
    g.failed=!!latest&&active.some(e=>e.point===latest&&e.real&&!e.correct&&e.at===latest.p.lastReview.at)
    g.strong=g.failed||g.errors.size>=2
    g.intense=g.failed||g.errors.size>=3
    const runs=new Map()
    for(const e of active){
      const d=localDay(e.at)
      const r=runs.get(d)??{n:0,stop:false}
      r.n=e.correct?0:r.n+1
      if(r.n>=2)r.stop=true
      runs.set(d,r)
    }
    g.stopped=!!runs.get(today)?.stop
    const days=[...runs.values()]
    g.escalate=days.length>=2&&days.slice(-2).every(r=>r.stop)
    g.due=review?.p.due??null
    g.root=review?.ref
    const assisted=!!active.find(e=>e.assisted)||!!unfinished?.p.assisted
    const support=opens.find(z=>z.p.trouble||z.p.assisted)
    const z=pending??uncertain??review??unfinished??support??opens[0]??proof?.point
    if(!z){
      for(const item of g.points)byRef.get(item.ref).gate='history'
      groups.delete(key)
      continue
    }
    g.target=z
    const known=!!g.code
    const legacy=!known&&outsidePilot(grade,g.subject,{skill:z.skill,prompt:z.prompt})
    const delay=g.strong||days.at(-1)?.stop?1:3
    const lastDifficulty=active.findLast(e=>!e.correct||e.assisted)
    const base=lastDifficulty?.at??z.at
    g.next=g.due??(unfinished?midnight(localDay(base)+delay):null)
    g.stage=g.mastered?'mastered':pending?'pending':uncertain?'unknown':g.stopped?'stopped':
      review?(known||legacy?(g.due<=now?'due':'waiting'):'unknown'):unfinished?
        (g.intense?'difficult':g.strong?'repeated':assisted?'support':'first'):
        support?'manual':z.p.result==='correct'?'done':'unknown'
    if(g.mastered)g.next=null
    g.hold=quiet||exam||!known||!!pauseReason[g.stage]||g.next>now
    g.reason=quiet?'今天已暂停':exam?'今天有独立测评':!known?'仅保留原任务，等待确认能力映射':
      pauseReason[g.stage]??(g.next>now?toDate(g.next)+' 起再练':'')
    if(g.practice){
      if(!pending&&!unfinished&&!g.mastered)g.stage=g.practice.blocked?'waiting':'practice'
      g.next=g.practice.next
      g.hold=g.practice.blocked||quiet||exam
    }
    g.status=g.practice?.status??titles[g.stage]
    g.version=hash(JSON.stringify([revision,space,student,grade,since,key,today,g.stage,g.root,g.next,quiet,exam,
      g.points.map(z=>[z.ref,z.p.event,z.p.retest?.event,z.p.lastReview?.event,z.p.due,z.current])]))
    // Acknowledgement follows the actual two stalled learning days, not the day a parent opens the report.
    const lastTwo=[...runs.keys()].slice(-2)
    g.caseVersion=hash(JSON.stringify([revision,space,student,grade,since,key,lastTwo]))
    g.handled=handled.includes(g.caseVersion)
    for(const point of g.points){
      const row=byRef.get(point.ref)
      if(uncertain&&point.p.verified)row.gate='unknown'
      if(!point.p.due||point.p.verified||point.pending)continue
      row.gate=!point.current?'history':g.mastered||proof&&!opens.includes(point)?'covered':
        quiet||exam||g.stopped||pending?'paused':legacy?null:
        uncertain||!known||!point.p.correction?'unknown':g.root!==point.ref?'combined':null
    }
  }
  const version=hash(JSON.stringify([revision,space,student,grade,since,today,quiet,exam,[...groups.values()].map(g=>g.version).sort()]))
  return {groups,byRef,version,quiet,exam,grade,now}
}

// Shared guard for fresh recommendations. Explicitly selected homework is still accessible.
export function exclusion(plan,subject,x){
  if(!plan)return ''
  if(plan.quiet)return '今天已暂停自动练习'
  if(plan.exam)return '先完成独立测评'
  const g=plan.groups.get(groupKey(plan.grade,subject,x))
  const mapped=capability(plan.grade,subject,x)
  const matching=[...plan.groups.values()].filter(v=>v.strand&&v.subject===subject&&
    (v.goal?v.goal===mapped:v.target.skill===x.skill))
  if(g?.mastered||matching.some(v=>v.mastered))return pauseReason.mastered
  if(matching.some(v=>v.goal&&(v.practice?.success===1||v.target.pending||v.target.p.result!=='correct'||v.practice?.blocked)))
    return '同一目标已有分级练习待处理，先完成原计划'
  if(subject!=='数学')return g?'阅读只在原任务中辅导':''
  if(outsidePilot(plan.grade,subject,x))return ''
  const code=capability(plan.grade,subject,x)
  const alt=x.alt??x.repeat
  if(!code||alt&&capability(plan.grade,subject,alt)!==code)return '题型映射或核验用途待确认'
  if(g?.hold)return g.reason
  return ''
}

export function direction(plan,visible,subject=''){
  const queue=[],exceptions=[]
  const found=new Map(visible.map(t=>[t.id,t]))
  for(const g of plan.groups.values()){
    if(subject&&subject!==g.subject)continue
    const z=g.target,t=found.get(z.id),x=t?.questions[z.index]
    if(!x||g.mastered&&!z.pending&&z.p.result!=='incorrect'||g.stage==='done')continue
    const base={key:g.key,version:g.version,id:z.id,index:z.index,skill:z.skill,subject:g.subject}
    if(z.pending)exceptions.push({...base,review:true,reason:'需要复核作答'})
    else if(g.escalate&&!g.handled&&z.p.result==='incorrect')exceptions.push({...base,version:g.caseVersion,review:false,reason:'两个学习日都卡在这里，建议一起检查前一步'})
    if(plan.quiet||plan.exam||g.practice&&!z.pending&&z.p.result==='correct')continue
    const today=oneDay(z.at,plan.now)
    const later=g.next>plan.now&&!today
    const due=g.stage==='due'
    const blocked=!!x.reviewGate
    const mode=z.pending?'help':g.stopped?'stop':due?(x.repeat&&!blocked?'due':'missing'):
      g.stage==='unknown'?'manual':g.stage==='manual'?'manual':
      g.stage==='waiting'?(g.failed&&!today?'back':'wait'):later?'later':
      g.intense?'back':g.strong||g.stage==='support'?'change':'check'
    const messages={
      stop:['今天先到这里','今天已经连续两次遇到困难，下一次换个方法。'],
      due:['试一道没做过的题','订正已满七天，独立试一次。'],
      help:['等大人看一看','这次作答正在复核。'],
      wait:['等到 '+toDate(g.due??plan.now)+' 再独立试',g.failed?'下次先拆开上次卡住的一步。':z.p.lastReview?.assisted?'上次用过提示，再给自己一点时间。':'已经完成订正，不用反复做。'],
      later:[toDate(g.next??plan.now)+' 起再看这一步','今天不用追加同类题。'],
      manual:['回看原题','暂不安排自动复测。'],
      missing:['等新题补齐','未找到合适的新情境，不算答错。'],
      back:['先拆开上一步',g.failed?'上次的换情境题还没独立做对。':'多次卡在同一点，先看看题目要找什么。'],
      change:['换个方法讲',g.strong?'不同情境都遇到困难了，试试另一种方法。':'从上次需要提示的那一步开始。'],
      check:['看看卡在哪里','先说说题目要你找什么。']
    }
    const actionable=mode==='due'||['check','change','back'].includes(mode)&&z.p.result==='incorrect'
    const [step,why]=messages[mode]
    queue.push({...base,mode,step,why,actionable,priority:mode==='due'?0:mode==='back'&&g.failed?1:actionable?g.intense?2:g.strong?3:4:mode==='stop'?5:6,
      at:z.at,next:g.next,stop:actionable?'完成这一步就可以停。':'今天不再追加同类练习。',strengthen:g.strong})
  }
  queue.sort((a,b)=>a.priority-b.priority||(a.next??Infinity)-(b.next??Infinity)||a.key.localeCompare(b.key))
  return {focus:queue[0]??null,exceptions}
}

// Explicit allowlist. No prompt, submitted text, answer, classmate or private resource is serialized.
export function progressView(plan,lessons,topicFor,subject=''){
  const subjects=['语文','数学','英语'].filter(s=>!subject||subject===s).map(name=>{
    const known=[...plan.groups.values()].filter(g=>g.subject===name).sort((a,b)=>b.at-a.at||a.key.localeCompare(b.key))
    const points=known.map(g=>({skill:nameOf(g),...(g.practice?{practice:g.practice}:{}),stage:g.stage,status:g.status,at:g.at,next:g.next,
      errors:g.errors.size,assisted:g.events.some(e=>e.point.current&&e.assisted&&e.at>g.closed),
      ...(g.mastered?{verifiedAt:g.closed}:{}),source:{id:g.target.id,index:g.target.index}}))
    const confirmed=lessons.filter(l=>l.subject===name)
    const course=confirmed.map(l=>{
      const source=topicFor(l),g=source&&plan.groups.get(source.key)
      const done=!!g?.points.some(z=>z.current&&!z.pending&&z.p.result==='correct'&&
        z.origin&&z.origin.every((v,i)=>v===source.origin[i]))
      return {title:l.detail.lesson,unit:l.detail.unit,done,verified:!!g?.mastered,linked:!!source}
    })
    return {name,course,completed:course.filter(x=>x.done).length,nextLesson:course.find(x=>x.linked&&!x.done&&!x.verified)?.title??null,
      mastered:known.filter(g=>g.mastered).length,points}
  })
  return {grade:plan.grade,version:plan.version,subjects}
}
