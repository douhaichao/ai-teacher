import {individualFor} from './study/profile.mjs'
import {exclusion,groupKey} from './study/individual.mjs'
import {replay,pointKey} from './study/personalized.mjs'
import {shadowPool,pairAllowed} from './study/pool.mjs'
import {day,scoped,hash} from './db.mjs'
import {check,uuid,option} from './validation.mjs'
import {snapshot,learn,content} from './learning.mjs'
import {fallback,hold,mapping} from './study/release.mjs'
import {localDay} from './tutor/policy.mjs'
import {reservedDay,claimedDay} from './study/exam-guard.mjs'
import {familyReview} from './study/feedback.mjs'
import {analyze} from './study-focus.mjs'

const bj=8*3600000
const verdict=e=>e?.result==='correct'||e?.result==='incorrect'
import {groupAttempts} from './attempts.mjs'
export {groupAttempts}
// Same scheduling and assisted-retry semantics in the family report and operations projections.
export function reviewRounds(progress,hasRepeat,last,repeats,now){
  let due=progress.trouble&&hasRepeat&&last?.result==='correct'?last.markedAt+7*day:null
  if(!repeats.length&&due!=null)due=progress.due??due
  const out=[]
  for(let j=0;due!=null&&due<=now&&j<=repeats.length;j++){
    if(progress.awaitingNew&&j>=repeats.length)break
    let attempt=repeats[j]
    while(attempt?.action==='help'&&repeats[j+1]?.assisted)attempt=repeats[++j]
    const joined=attempt?.action==='submit'
    out.push({due,attempt,joined})
    if(!attempt||!verdict(attempt)||attempt.result==='correct'&&!attempt.assisted||attempt.action==='help'&&!repeats[j+1])break
    due=attempt.markedAt+7*day
  }
  return out
}
export function aggregate(tasks,ledger,{student,days,subject,grade},now){
  const start=Math.floor((now+bj)/day)*day-bj-(days-1)*day
  const inside=at=>at!=null&&at>=start&&at<=now
  const r={student,days,subject,grade,start,now,published:0,finished:0,answered:0,right:0,wrong:0,corrected:0,
    helped:0,pending:0,missing:0,assisted:0,due:0,joined:0,verified:0,independent:0,earned:0,spent:0,balance:0,details:[]}
  const skills=new Map(),counted=new Set()
  for(const t of tasks){
    if(t.student!==student||t.created>now||subject&&subject!==t.subject||grade!==null&&grade!==(t.grade_snapshot??0))continue
    const published=inside(t.paper?.created??t.created)
    const finished=t.paper?t.paper.finished:t.completed
    if(published&&(!t.paper||!counted.has(t.paper.id))){
      if(t.paper)counted.add(t.paper.id)
      r.published++;if(finished&&finished<=now)r.finished++
    }
    t.questions.forEach((x,i)=>{
      const progress=t.progress[i]??{}
      const trail=x.history.filter(e=>e.at<=now)
      const answers=groupAttempts(trail.filter(e=>!e.repeat))
      const repeats=groupAttempts(trail.filter(e=>e.repeat))
      const first=answers[0],last=answers.at(-1)
      const current=inside(first?.at)
      const assisted=first?.action==='help'||first?.assisted
      const wrong=first?.result==='incorrect'&&!assisted
      const fixed=wrong&&last?.result==='correct'
      let pending=false,risk=false
      if(current){
        if(assisted){r.helped++;risk=true}
        else if(verdict(first)){
          r.answered++
          if(wrong){r.wrong++;if(fixed)r.corrected++;risk=true}
          else r.right++
        }
        if(last.result==='needs_review')pending=true
      }
      const missing=!x.gradedPractice&&(t.subject==='数学'||x.hasRepeat)&&progress.trouble&&(!x.hasRepeat||x.awaitingNew)&&last?.result==='correct'&&inside(last.markedAt)
      if(missing)r.missing++
      const rounds=[]
      for(const {due,attempt,joined} of reviewRounds(x.awaitingNew?{...progress,awaitingNew:true}:progress,x.hasRepeat,last,repeats,now)){
        if(inside(due)){
          r.due++
          if(joined)r.joined++
          if(joined&&attempt.assisted)r.assisted++
          if(joined&&!attempt.assisted&&verdict(attempt)){
            r.independent++
            if(attempt.result==='correct')r.verified++
          }
          if(attempt?.result==='needs_review')pending=true
          const verified=joined&&!attempt.assisted&&attempt.result==='correct'
          if(!verified)risk=true
          rounds.push(!attempt?'未参加':attempt.result==='needs_review'?'待复核':!joined?'已求助，待作答':
            attempt.assisted?(attempt.result==='correct'?'提示后通过':'提示后需再练'):verified?'独立通过':'需再练')
        }
      }
      if(pending)r.pending++
      if(!(published||current||rounds.length||missing))return
      const detail={id:t.id,index:i,subject:t.subject,title:t.title,grade:t.grade_snapshot??0,edition:t.edition??'未记录',
        skill:x.skill,created:t.created,first:!current?first?'区间外':'未作答':assisted?'先求助':!verdict(first)?'待复核':wrong?'答错':'答对',
        fixed:current&&wrong?(fixed?'已订正':'未通过'):'—',rounds:rounds.join('、')||(x.gradedPractice?'分级验证':missing?'待补题':progress.due>now&&x.hasRepeat?'未到期':'—'),pending}
      r.details.push(detail)
      if(current||rounds.length){
        const key=JSON.stringify([t.subject,x.skill])
        const item=skills.get(key)??{subject:t.subject,skill:x.skill,n:0,count:0}
        item.n++
        if(risk&&!progress.verified){
          item.count++
          if(!item.id||!fixed)Object.assign(item,{id:t.id,index:i})
        }
        skills.set(key,item)
      }
    })
  }
  for(const b of ledger){
    if(b.student!==student||b.created>now)continue
    r.balance+=b.delta
    if(!inside(b.created))continue
    if(b.delta>0)r.earned+=b.delta
    else r.spent-=b.delta
  }
  r.weak=[...skills.values()].filter(x=>x.count).sort((a,b)=>b.count-a.count||b.count/b.n-a.count/a.n).slice(0,3)
  return r
}
export async function report(q,c,b,action='report',guided=null){
  check(c.owner&&c.kind==='family'&&(c.period||c.grace))
  const student=uuid(b.student)
  const member=c.students.find(s=>s.actor===student)
  check(member,404,'当前无法查看该学生')
  if(action!=='report')check(c.period,403,'需要有效的家庭套餐')
  if(action==='studyPreference'){
    check(typeof b.paused==='boolean',422,'请选择暂停或恢复')
    await q.run(`INSERT INTO study_preferences(space,student,paused,updated) VALUES($1,$2,$3,$4)
      ON CONFLICT(space,student) DO UPDATE SET paused=EXCLUDED.paused,updated=EXCLUDED.updated`,
      c.space,student,b.paused,c.now)
    return {paused:b.paused}
  }
  const paused=!!(await q.one('SELECT paused FROM study_preferences WHERE space=$1 AND student=$2',c.space,student))?.paused
  const {days=7,subject='',grade=null}=b
  check([1,7,30].includes(days),422,'请选择报告周期')
  option(subject,['','语文','数学','英语'])
  check(grade===null||Number.isInteger(grade)&&grade>=0&&grade<=9,422,'请选择年级')
  const limited={...c,students:[member]}
  const {tasks}=await snapshot(q,limited,true)
  const ledger=await scoped(q,limited,()=>q.all('SELECT student,created,delta FROM beans WHERE space=$1 AND student=$2',c.space,student))
  const r=aggregate(tasks,ledger,{student,days,subject,grade},c.now)
  let {proposal,...plan}=analyze(tasks,r,member,paused)
  const personal=c.study?.individual?await scoped(q,limited,()=>individualFor(q,c,member)):null
  if(personal&&plan.focus){
    const f=plan.focus,t=tasks.find(t=>t.id===f.id)
    const g=t&&personal.groups.get(groupKey(member.grade,t.subject,t.questions[f.index]))
    if(g?.mastered||personal.quiet||personal.exam||g?.stopped){
      proposal=null
      if(f.action!=='review')plan.focus=null
    }
  }
  const today=localDay(c.now)
  const issued=!!await reservedDay(q,c,student,today)||!!await claimedDay(q,c,student,today)||tasks.some(t=>t.targetRef&&localDay(t.created)===today)||!!(c.study&&await q.one(
    'SELECT id FROM study.papers WHERE space=$1 AND student=$2 AND local_day=$3',c.space,student,today))
  const missing=guided?.view.reason==='no_verified_pair'
  const focus=plan.focus
  const relevant=focus&&guided&&focus.subject==='数学'&&focus.skill===guided.view.goal
  // A legacy template for hundredths is not a verified substitute for thousandths.
  if(c.study&&proposal&&(relevant||mapping(member.grade,focus.subject,proposal.task.questions[focus.index].prompt))){
    const allowed=!issued&&(!relevant||missing&&!guided.sent&&guided.view.available>=5)
    proposal=allowed?await fallback(q,c,member,proposal):null
    delete focus.preview
    if(proposal)focus.preview={prompt:proposal.pair.prompt,answer:proposal.pair.answer,token:proposal.token}
    else if(allowed)focus.materialMissing=true
  }
  if(c.study&&issued&&plan.focus)delete plan.focus.preview
  if(plan.focus&&(!c.period||proposal&&c.catalog&&c.catalog.packs.get(proposal.task.pack)?.revision!==proposal.task.revision))delete plan.focus.preview
  if(c.study?.personalized&&c.study.newRounds&&proposal){
    const x=proposal.task.questions[proposal.focus.index]
    const stats=replay(tasks,member.grade,c.now,[],c.study.since?.get(student)??0).get(pointKey(member.grade,proposal.task.subject,x))
    const stopped=stats?.held||stats?.points.some(z=>z.pending||z.p.result==='incorrect'||z.p.due<=c.now&&!z.p.verified&&z.x.repeat)
    const transfer=await scoped(q,limited,()=>q.one("SELECT 1 FROM study.coaching WHERE space=$1 AND student=$2 AND local_day=$3 AND kind='transfer' AND target=$4",c.space,student,today,stats?.key??''))
    if(!stats?.strong||stopped||transfer){
      proposal=null
      delete plan.focus.preview
      delete plan.focus.materialMissing
    }
  }
  if(proposal&&exclusion(personal,'数学',proposal.pair)){
    proposal=null
    if(plan.focus)delete plan.focus.preview
  }
  if(c.study?.personalized&&proposal&&!await scoped(q,limited,()=>pairAllowed(q,c,member,proposal.pair))){
    proposal=null
    if(plan.focus){delete plan.focus.preview;plan.focus.materialMissing=true}
  }
  if(action==='report'){
    // Only the visible summary and the first item of the draft are client-facing.
    if(relevant&&!proposal?.held){
      delete plan.focus.preview
      plan.focus.guided=true
      if(guided.pair)plan.focus.preview={prompt:guided.pair.prompt,answer:guided.pair.answer,token:guided.view.version}
    }
    if(c.study?.stockObserver&&plan.focus?.preview)await scoped(q,limited,()=>shadowPool(q,c,member,'single',
      [{prompt:plan.focus.preview.prompt,subject:plan.focus.subject}]))
    if(c.study)r.follow=await familyReview(q,c,member,tasks,r,paused)
    return {...r,...(guided?{tutor:guided.view}:{}),name:member.label,weak:plan.focus?r.weak.filter(x=>x.id===plan.focus.id&&x.index===plan.focus.index):[],plan}
  }
  check(action==='assignFocus'&&b.confirmed===true&&typeof b.token==='string'&&/^[0-9a-f]{64}$/.test(b.token),422,'请预览并确认练习')
  check(!paused,409,'已暂停该孩子的练习建议')
  const prior=tasks.find(t=>t.recommendToken===b.token)
  if(prior)return {id:prior.id,replayed:true}
  if(c.study)check(!issued,409,'今天已有一份专项练习')
  if(proposal?.held){
    check(b.token===proposal.token,409,'内容已更新，请重新预览')
    const result=await assignTarget(q,c,member,proposal)
    await scoped(q,limited,()=>hold(q,c,student,proposal.held,proposal.ref))
    if(guided)await scoped(q,limited,()=>q.run(`INSERT INTO tutor.daily(space,student,local_day,task,source,updated)
      VALUES($1,$2,$3,$4,$5,$6)`,c.space,student,today,result.id,proposal.ref,c.now))
    return result
  }
  if(guided&&(guided.view.version===b.token||proposal?.focus.skill===guided.view.goal))
    return guided.publish(b.token)
  if(guided)check(!guided.sent,409,'今天已有一份专项练习')
  check(proposal&&proposal.token===b.token&&proposal.focus.grade===member.grade,409,'学习进度已更新，请重新查看建议')
  return assignTarget(q,c,member,proposal)
}
// Only callers holding a verified proposal and the space lock may invoke this path.
export async function assignTarget(q,c,member,{ref,pair,task,token,mode,proof}){
  const student=member.actor
  if(c.study?.personalized)check(await scoped(q,{...c,students:[member]},()=>pairAllowed(q,c,member,pair)),409,'题目已占用，请刷新建议')
  const course=content({title:('专项巩固 · '+pair.skill).slice(0,48),subject:'数学',questions:[pair]})
  if(proof&&!mode)course.lessonProof=proof
  Object.assign(course,{targetRef:ref,recommendToken:token,...(mode?{tutorMode:mode,tutorProof:proof}:{}),pack:task.pack,revision:task.revision,catalogVersion:task.catalogVersion})
  if(c.catalog){
    // Require ongoing distribution rights, not just the right to read a historical assignment.
    const available=c.catalog.packs.get(task.pack)
    check(available&&available.revision===task.revision&&available.grade===member.grade,409,'练习材料已更新')
  }
  const item=course.questions[0]
  item.questionId=hash(JSON.stringify([ref,pair.prompt]))
  item.skillId=hash(JSON.stringify([member.grade,course.subject,pair.skill.normalize('NFKC').trim()]))
  check(!await reservedDay(q,c,student,localDay(c.now)),409,'今天已安排阶段测评')
  check(!await claimedDay(q,c,student,localDay(c.now)),409,'今天已有学习目标，请先完成这一步')
  if(c.study)check(!await q.one('SELECT id FROM study.papers WHERE space=$1 AND student=$2 AND local_day=$3',
    c.space,student,localDay(c.now)),409,'今天已有一份随堂小卷')
  const request=[ref.slice(0,8),ref.slice(8,12),ref.slice(12,16),ref.slice(16,20),ref.slice(20,32)].join('-')
  const saved=await learn(q,c,'assign',{students:[student],request},course)
  return {id:saved.results[0].id,replayed:false}
}
