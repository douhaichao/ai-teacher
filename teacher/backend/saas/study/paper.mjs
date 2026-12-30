import {checkDispatch} from './rollout.mjs'
import {forget,methodFor} from './method.mjs'
import {individualFor} from './profile.mjs'
import {capability,groupKey,exclusion,ref} from './individual.mjs'
import {studySignals} from './personalized.mjs'
import {filterStock,shadowPool} from './pool.mjs'
import {reservedDay,claimedDay} from './exam-guard.mjs'
import {goalKey} from './feedback.mjs'
import {day,hash,id,scoped} from '../db.mjs'
import {active,check,uuid} from '../validation.mjs'
import {learn} from '../learning.mjs'
import {fields,localDay,measured} from '../tutor/policy.mjs'
import {memberFor,scope} from './index.mjs'
import {marker,revisionOf} from './support.mjs'
import {canUseLesson,hold,releaseFor,available} from './release.mjs'
import {shapeOf} from './rounds.mjs'
import {readingCost,budgetFor,choose,subjects} from './time.mjs'

const budgetChoices=c=>c.study?.individual?[10,15,30]:[10,15]
const baseline={mode:'single',minutes:15,subjects:[],audio:false,model:[],words:false}
export async function settingsFor(q,c,m){
  const row=await q.one('SELECT preferences,version FROM study.plans WHERE space=$1 AND student=$2 AND grade=$3',c.space,m.actor,m.grade)
  return {...baseline,...row?.preferences,revision:row?.version??null}
}
export async function usageTime(q,c,m){
  const start=localDay(c.now)*day-28800000
  const span=await q.all('SELECT started,ended FROM tutor.intervals WHERE space=$1 AND student=$2 AND ended>$3 AND started<$4 UNION ALL SELECT started,ended FROM study.exam_intervals WHERE space=$1 AND student=$2 AND ended>$3 AND started<$4 ORDER BY started',c.space,m.actor,start,c.now)
  return measured(span,start,c.now)+(c.journey?.student===m.actor?c.journey.reserved*1000:0)
}
const correctList=v=>Array.isArray(v)&&new Set(v).size===v.length&&v.every(s=>subjects.includes(s))
function eligibleLessons(c,m,lessons){
  return lessons.filter(l=>{
    const d=l.detail,pack=c.studyPacks.get(d.pack)
    return pack?.grade===m.grade&&pack.subject===l.subject&&revisionOf(pack)===d.mappedRevision&&pack.questions[d.index]
  })
}
async function configure(q,c,m,b,p,epoch){
  fields(b,['student','grade','revision','mode','minutes','subjects','audio','model','words','confirmed','daily','remember','scopeVersion'])
  check(c.owner&&c.kind==='family'&&b.confirmed===true)
  check(b.grade===m.grade&&b.revision===p.revision,409,'年级或设置有变化，请刷新')
  check(['single','confirm','auto'].includes(b.mode)&&budgetChoices(c).includes(b.minutes)&&correctList(b.subjects)&&
    (b.mode==='single'||b.subjects.length)&&correctList(b.model??[])&&(!b.model?.length||c.study.allowModel),422,'请确认策略、学科和时长')
  const prefs={mode:b.mode,minutes:b.minutes,subjects:b.subjects,audio:b.audio===true,words:b.words===true,model:b.model??[]}
  if(b.daily||b.remember){
    check(c.study.individual&&(!b.daily||b.daily===true&&b.mode==='auto')&&(!b.remember||b.remember===true))
    prefs.epoch=epoch
    if(b.remember)prefs.remember=true
    if(b.daily){
      const current=await scope(q,c,m,c.studyPacks,epoch)
      check(current.version===b.scopeVersion,409,'请刷新后重新确认本次授权的课时')
      const linked=eligibleLessons(c,m,current.lessons).filter(l=>b.subjects.includes(l.subject))
      check(linked.length,422,'请先在所选学科确认至少一个已关联题组的课时')
      prefs.daily=true
      prefs.approved=Object.fromEntries(linked.map(l=>[l.id,l.revision]))
    }
  }
  if(p.remember&&(!prefs.remember||p.epoch!==epoch))await forget(q,c,m)
  const version=id()
  await q.run(`INSERT INTO study.plans VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(space,student,grade) DO UPDATE SET preferences=excluded.preferences,version=excluded.version`,
    c.space,m.actor,m.grade,JSON.stringify(prefs),version)
  return {version}
}
export async function tasksFor(q,c,m){
  const rows=await q.all(`SELECT id,grade_snapshot,created,completed,progress,assigned_content(id) AS course FROM assignments
    WHERE space=$1 AND student=$2 ORDER BY created,id`,c.space,m.actor)
  const retired=new Set(rows.map(r=>r.course.replaces).filter(Boolean))
  const list=rows.filter(r=>!retired.has(r.id)&&!r.progress.tutorWithdrawn&&canUseLesson(c,r.course)&&(!c.catalog||c.catalog.canRead(r.course)))
  return {rows,list}
}
export function obligations(list,now,plan=null){
  const items=[]
  for(const t of list){
    const passage=t.course.passage
    const read=passage&&t.course.questions.some((_,i)=>t.progress[i]?.answer)
    t.course.questions.forEach((x,i)=>{
      const p=t.progress[i]
      const due=!plan?.byRef.get(ref(t.id,i))?.gate&&p?.result==='correct'&&!p.verified&&p.due&&p.due<=now&&!p.awaitingNew&&t.course.subject==='数学'&&x.alt
      if(p?.result==='correct'&&!due)return
      const wait=p?.result==='needs_review'||p?.retest?.result==='needs_review'
      const kind=wait?'review':due?'due':p?'correct':'existing'
      items.push({task:t.id,index:i,kind,seconds:wait?0:120,material:passage&&!read&&!wait?marker(passage):null,readSeconds:readingCost(passage)})
    })
  }
  const rank={due:0,correct:1,existing:2,review:3}
  return items.sort((a,b)=>rank[a.kind]-rank[b.kind])
}
function priorities(rows,c){
  const counts=new Map()
  for(const t of rows)for(const [i,x] of t.course.questions.entries()){
    const s=t.progress[i]
    if(!s||s.at<c.now-30*day)continue
    const k=x.skillId??hash(JSON.stringify([t.course.grade,t.course.subject,x.skill]))
    const stat=counts.get(k)??{errors:new Set(),at:0}
    stat.at=Math.max(stat.at,s.at)
    if(s.verified){stat.failed=false;stat.errors.clear();stat.done=localDay(s.lastReview?.at??s.at)===localDay(c.now)}
    else if(s.lastReview?.result==='incorrect'&&!s.lastReview.assisted)stat.failed=true
    else if(s.trouble&&!s.assisted)stat.errors.add(marker(x.prompt))
    counts.set(k,stat)
  }
  return counts
}
async function candidates(q,c,m,scope,p,rows,list,plan,daily=false){
  const used=new Set((await q.all('SELECT mark FROM study.stock WHERE space=$1 AND student=$2',c.space,m.actor)).map(v=>v.mark))
  const add=v=>{if(v)used.add(marker(v))}
  for(const r of rows){
    add(r.course.passage)
    for(const x of r.course.questions){add(x.prompt);add(x.alt?.prompt)}
  }
  const groups=await available(q,c,m,releaseFor(c))
  const held=new Set((await q.all("SELECT target FROM study.coaching WHERE space=$1 AND student=$2 AND local_day=$3 AND kind='transfer' AND state->'done'->>'result'='correct'",c.space,m.actor,localDay(c.now))).map(x=>x.target))
  const last=new Map()
  for(const t of rows)for(const [i,x] of t.course.questions.entries()){
    const r=t.progress[i],key=goalKey(t.grade_snapshot,t.course.subject,x)
    if(r?.verified&&localDay(r.lastReview?.at??r.at)===localDay(c.now))held.add(key)
    if(!r||localDay(r.at)!==localDay(c.now))continue
    if(!last.has(key))last.set(key,[])
    last.get(key).push(r)
  }
  for(const [key,items] of last)if(items.length>=2&&items.sort((a,b)=>b.at-a.at).slice(0,2).every(x=>x.result==='incorrect'))held.add(key)
  const signals=c.study.personalized?await studySignals(q,c,m,list):null
  const stats=signals?null:priorities(rows,c),choices=[],skipped=[]
  if(signals){
    held.clear()
    for(const [key,g] of signals)if(g.held)held.add(key)
  }
  const activity=new Map()
  if(daily)for(const g of plan.groups.values())activity.set(g.subject,Math.max(g.at,activity.get(g.subject)??0))
  for(const [order,l] of scope.lessons.entries()){
    if(!scope.selected.includes(l.id)||!p.subjects.includes(l.subject))continue
    const d=l.detail,pack=c.studyPacks.get(d.pack),orig=pack?.questions?.[d.index]
    const reject=reason=>skipped.push({subject:l.subject,skill:d.skill,reason})
    if(!orig||revisionOf(pack)!==d.mappedRevision||pack.grade!==m.grade||pack.subject!==l.subject){reject('还需关联可用题组');continue}
    if(daily){
      if(l.subject!=='数学'){reject('阅读只在已布置的原题中辅导');continue}
      if(!capability(m.grade,l.subject,orig)){reject('需要先确认知识点映射');continue}
      const g=plan.groups.get(groupKey(m.grade,l.subject,orig))
      if(g?.stage==='done'){reject('已经顺利完成');continue}
    }
    if(plan){
      const why=exclusion(plan,l.subject,orig)
      if(why){reject(why);continue}
    }
    if(used.has(marker(orig.prompt))||pack.passage&&used.has(marker(pack.passage))){reject('已做过或预留了同一材料');continue}
    const x=structuredClone(orig)
    let proof
    const skillId=hash(JSON.stringify([m.grade,l.subject,x.skill.normalize('NFKC').trim()]))
    const stat=signals?signals.get(goalKey(m.grade,l.subject,x)):stats.get(skillId)
    if(held.has(goalKey(m.grade,l.subject,x))||stat?.done){reject(signals?'今天这一点先到这里':'今天已经独立通过');continue}
    if(l.subject==='数学'){
      if(!x.alt||shapeOf(x.prompt)===shapeOf(x.alt.prompt)||used.has(marker(x.alt.prompt))){
        const g=groups.find(g=>g.topic===d.topic)
        const alt=g?.items.find(v=>/^review[12]$/.test(v.role)&&shapeOf(v.prompt)!==shapeOf(x.prompt))
        if(!alt){
          // The linked primary exercise is licensed independently. Never issue its
          // duplicate as verification. The original due clock and shortage path remain.
          if(!daily){reject('缺少不同情境的核验题');continue}
          delete x.alt
        }else{
          x.alt={prompt:alt.prompt,rule:{...x.rule,answer:alt.answer},explanation:alt.reason}
          proof={topic:g.topic,release:g.watermark}
        }
      }
    }else if(!pack.passage||x.rule.kind!=='choice'||!x.explanation){reject('缺少可核对的阅读材料');continue}
    x.skillId=skillId;x.questionId=hash(JSON.stringify([pack.pack,d.mappedRevision,d.index]))
    const rank=stat?.failed?0:stat?.errors.size>=2?1:stat?.errors.size?2:3
    const marks=[x.prompt,x.alt?.prompt,pack.passage].filter(Boolean).map(marker)
    const seconds=120+readingCost(pack.passage)
    choices.push({subject:l.subject,skill:x.skill,lesson:l.id,revision:l.revision,priority:rank,last:daily?activity.get(l.subject)??0:stat?.at??0,seconds,...(daily?{order,needsReviewItem:!x.alt}:{}),
      marks,course:{subject:l.subject,title:'随堂小卷 · '+l.subject,questions:[x],pack:pack.pack,revision:pack.revision,
        passage:pack.passage,catalogVersion:c.catalog?.version,originIndex:d.index,lessonProof:proof,lessonVersion:l.revision}})
  }
  choices.sort((a,b)=>a.priority-b.priority||a.last-b.last||(daily?b.order-a.order:0)||subjects.indexOf(a.subject)-subjects.indexOf(b.subject)||a.lesson.localeCompare(b.lesson))
  const filtered=await filterStock(q,c,m,'daily',choices,({course})=>({...course.questions[0],grade:m.grade,subject:course.subject,passage:course.passage}),
    ({subject,skill},reason)=>skipped.push({subject,skill,reason}))
  return {choices:filtered,skipped}
}
export async function paperCall(q,c,action,b){
  active(c)
  check(c.study&&c.kind==='family',404,'暂未开启随堂小卷')
  const m=memberFor(c,b),args=[c.space,m.actor],today=localDay(c.now)
  const {epoch}=await q.one("SELECT max(id) AS epoch FROM audit WHERE space=$1 AND actor=$2 AND action LIKE 'grade.changed.%'",...args)
  const paused=(await q.one('SELECT paused FROM study_preferences WHERE space=$1 AND student=$2',...args))?.paused
  const principal=c.owner?c.actor:(await q.one("SELECT actor FROM members WHERE space=$1 AND role='owner' AND revoked IS NULL",c.space))?.actor
  check(principal)
  const service={...c,owner:true,actor:principal,students:[m]}
  const result=await scoped(q,{...c,students:[m]},async()=>{
    const p=await settingsFor(q,c,m)
    if(action==='paperSettings')return configure(q,c,m,b,p,epoch)
    if(action==='paperMethod')return methodFor(q,c,m,p,b)
    if(action==='paperPause'||action==='paperResume'){
      fields(b,['student','id'])
      const head=await q.one('UPDATE study.papers SET paused=$4 WHERE space=$1 AND student=$2 AND id=$3 RETURNING id',...args,uuid(b.id),action==='paperPause')
      check(head,404,'没有这份小卷')
      return head
    }
    const publish=action==='paperConfirm'
    check(publish||action==='paperPreview',404,'操作不可用')
    fields(b,publish?['student','version','request','confirmed']:['student'])
    if(publish){
      check(!c.study.control||c.study.control.live||c.owner&&!c.study.control.silent,409,'当前只允许家长确认')
      uuid(b.request)
      check(c.owner?b.confirmed===true:p.mode==='auto'&&b.confirmed===undefined)
    }
    const existing=await q.one('SELECT id,request,version,paused FROM study.papers WHERE space=$1 AND student=$2 AND local_day=$3',...args,today)
    const scheduled=await reservedDay(q,c,m.actor,today)
    const {rows,list}=await tasksFor(q,c,m)
    const plan=await individualFor(q,c,m)
    const todo=obligations(list,c.now,plan)
    const time=budgetFor(p.minutes,await usageTime(q,c,m),scheduled?[...todo,{seconds:scheduled.seconds}]:todo)
    const lessons=await scope(q,c,m,c.studyPacks,epoch)
    const daily=!!(plan&&p.daily&&p.mode==='auto'&&p.epoch===epoch)
    const linked=plan?eligibleLessons(c,m,lessons.lessons):[]
    if(p.daily)lessons.selected=daily?linked.filter(l=>p.approved?.[l.id]===l.revision&&
      (!lessons.chosen||lessons.selected.includes(l.id))).map(l=>l.id):[]
    const {choices,skipped}=await candidates(q,c,m,lessons,p,rows,list,plan,daily)
    const acted=await claimedDay(q,c,m.actor,today)||daily&&(await q.one(`SELECT 1 FROM study.coaching WHERE space=$1 AND student=$2 AND local_day=$3 AND kind IN ('transfer','support')
      UNION ALL SELECT 1 FROM evidence WHERE space=$1 AND student=$2 AND created>=$4 AND entry->>'action'='submit' LIMIT 1`,
      ...args,today,today*day-28800000))
    const prior=rows.some(t=>t.course.targetRef&&localDay(t.created)===today)
    const reason=scheduled&&!existing?'periodic':existing?'issued':!c.study.papersOn||paused?'paused':p.mode==='single'?'single':plan?.quiet?'paused':acted?'finished':prior?'targeted':todo[0]?.kind||
      (!lessons.selected.length?'unconfirmed':!choices.length?'missing':null)
    const selected=reason?[]:choose(choices,time.left).slice(0,plan?1:undefined)
    if(c.study.stockObserver)await shadowPool(q,c,m,'daily',selected.map(({course})=>({
      ...course.questions[0],subject:course.subject,passage:course.passage})))
    const message=reason??(selected.length?'ready':'time')
    for(const x of choices.filter(x=>!selected.includes(x)))skipped.push({subject:x.subject,skill:x.skill,reason:'先保留重点和订正时间'})
    const version=hash(JSON.stringify([args,today,lessons.version,p.revision,selected,paused,prior,...(plan?[plan.version]:[]),c.catalog?.tutorScope?.(m.grade),message]))
    const {approved,epoch:stage,...policy}=p
    if(!publish)return {reason:message,policy:{...policy,...(p.daily?{daily}:{}),...(p.remember?{remember:!!plan&&stage===epoch}:{})},
      ...(plan&&c.owner?{minuteOptions:budgetChoices(c),scopeVersion:lessons.version,linked:linked.map(l=>({subject:l.subject,title:l.detail.lesson,eligible:l.subject==='数学'&&!!capability(m.grade,l.subject,c.studyPacks.get(l.detail.pack).questions[l.detail.index]),approved:daily&&approved?.[l.id]===l.revision}))}:{}),
      ...(plan&&!c.owner?{method:await methodFor(q,c,m,p)}:{}),
      stage:c.study.control?.stage,grade:m.grade,time,version,canModel:!!c.study.allowModel,
      issued:existing?.id,paused:existing?.paused,priority:todo[0]?.task,skipped,items:selected.map(({subject,skill,priority,seconds,needsReviewItem})=>({subject,skill,priority,seconds,...(needsReviewItem?{needsReviewItem}:{})}))}
    if(existing){
      check(b.version===existing.version,409,'今天已有一份小卷，请从学习桌继续')
      return {id:existing.id,replayed:true}
    }
    check(message==='ready'&&b.version===version,409,'课时、计划或今日任务已变化，请刷新')
    check(!await q.one('SELECT id FROM study.papers WHERE space=$1 AND student=$2 AND request=$3',...args,b.request),409,'确认编号已使用')
    if(plan&&daily&&!c.owner){
      // A budget preview is not a grant. Rebuild from facts before consuming stock.
      c.study.projections.delete(m.actor)
      const latest=await individualFor(q,c,m)
      const live=c.study.library?.forSession?.(c)??c.catalog
      const selectedScope=await scope(q,c,m,c.studyPacks,epoch)
      check(selectedScope.version===lessons.version&&latest.version===plan.version,409,'当前学习记录已变化，请刷新')
      for(const item of selected){
        const t=item.course
        const allowed=p.subjects.includes(item.subject)&&p.approved?.[item.lesson]===item.revision&&
          lessons.selected.includes(item.lesson)&&(!live||live.packs.get(t.pack)?.revision===t.revision)
        checkDispatch({issued:true,authorized:allowed,subject:item.subject,entry:'daily',
          current:!latest.quiet&&!latest.exam&&item.revision===t.lessonVersion,
          mastered:latest.groups.get(groupKey(m.grade,item.subject,t.questions[0]))?.mastered})
      }
    }
    return {create:selected,version}
  })
  if(action==='paperSettings')await q.audit(c,'paper.preferences.'+result.version,m.actor)
  if(!result.create)return result
  const paper=id(),parts=[]
  for(const item of result.create){
    const {course,marks,seconds}=item
    await scoped(q,service,()=>hold(q,c,m.actor,[{marks}],paper))
    const issued=await learn(q,service,'assign',{students:[m.actor],request:id()},{...course,paper})
    parts.push({task:issued.results[0].id,seconds,lesson:item.lesson,revision:item.revision})
  }
  await scoped(q,service,()=>q.run(`INSERT INTO study.papers(space,student,id,local_day,request,version,issued,grade,parts)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,...args,paper,today,b.request,result.version,c.now,m.grade,JSON.stringify(parts)))
  await q.audit(c,'paper.created',paper)
  return {id:paper}
}
