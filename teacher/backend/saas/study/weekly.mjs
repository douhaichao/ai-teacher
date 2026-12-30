import {trialTotals} from './trial.mjs'
import {day} from '../db.mjs'
import {groupAttempts} from '../attempts.mjs'
import {localDay} from '../tutor/policy.mjs'
import {outcomeSummary} from './outcomes.mjs'

const date=at=>new Date(at+28800000).toISOString().slice(0,10)
export function weekly(tasks,facts,history,now,focus,exceptions,paused,subject){
  const from=(localDay(now)-6)*day-28800000,inside=t=>t>=from&&t<=now
  const subjects=['语文','数学','英语'].filter(s=>!subject||s===subject)
    .map(name=>({name,attempted:0,first:0,independent:0,assisted:0,corrected:0,pending:0}))
  const ids=new Set()
  let next=null
  for(const t of tasks){
    const row=subjects.find(v=>v.name===t.subject)
    if(!row||t.historyOnly||t.practiceOnly||t.progress.tutorWithdrawn)continue
    ids.add(t.id)
    t.questions.forEach((x,i)=>{
      const p=t.progress[i]
      if(!p)return
      if(!x.reviewGate&&t.subject==='数学'&&p.result==='correct'&&!p.verified&&p.due>now&&(!next||p.due<next))next=p.due
      const all=groupAttempts(x.history.filter(e=>!e.repeat&&e.at<=now))
      const submissions=all.filter(e=>e.action==='submit')
      const recent=submissions.filter(e=>inside(e.at))
      if(recent.length)row.attempted++
      if(recent.some(e=>e.assisted))row.assisted++
      if(p.result==='needs_review'){if(recent.length)row.pending++;return}
      const first=submissions[0]
      if(first&&inside(first.at)&&!first.assisted&&all[0]===first&&first.result!=='needs_review'){
        row.first++
        if(first.result==='correct')row.independent++
      }
      const last=submissions.at(-1)
      if(last?.result==='correct'&&inside(last.markedAt)&&submissions.some(e=>e.result==='incorrect'))row.corrected++
    })
  }
  const transfer=history.filter(v=>v.kind==='transfer'&&ids.has(v.state.task)&&v.state.done&&inside(v.updated))
  const review=outcomeSummary(facts.filter(x=>inside(x.due)))
  const tip=paused?'个性化辅导已暂停。':exceptions.length?'先和孩子核对「'+exceptions[0].skill+'」的作答。':
    focus?focus.skill+' · '+focus.step:next?'下次复测前，请让孩子自己说一遍思路。':
    review.pass?'本周已有独立通过的复测，可以让孩子说说这次是怎么想的。':
    review.started?'本周已经参加复测，可以一起回顾当时卡住的一步。':
    subjects.some(v=>v.attempted)?'请孩子选一道题，说说自己是怎么判断的。':'本周还没有作答，可以从一道短题开始。'
  return {from:date(from),through:date(now),subjects,review,transfer:transfer.length,
    transferred:transfer.filter(v=>v.state.done.result==='correct').length,next:next?date(next):null,tip}
}

// The parent view uses the very same ability groups and effective verdicts as the desk.
// A weekly change is dated by the child's attempt. An unattempted new assignment is separate.
export function weekChanges(plan,tasks,subject='',paused=false,missing=new Set(),graded=[]){
  const from=(localDay(plan.now)-6)*day-28800000
  const current=tasks.filter(t=>t.grade_snapshot===plan.grade&&!t.historyOnly&&!t.practiceOnly&&
    !t.progress.tutorWithdrawn&&(!subject||subject===t.subject))
  const visible=new Set(current.map(t=>t.id)),rows=[]
  const stamp=at=>new Date(at+28800000).toISOString().slice(5,16).replace('T',' ')
  for(const g of plan.groups.values()){
    if(subject&&g.subject!==subject)continue
    const events=g.events.filter(e=>e.at>=from&&e.point.current&&visible.has(e.point.id))
    const z=g.target
    if(!visible.has(z.id)||!z.current)continue
    const last=events.at(-1)
    const recentPending=g.points.find(p=>p.pending&&p.current&&p.at>=from&&visible.has(p.id))
    const trial=g.practice?.success===1&&g.next&&g.next<=plan.now
    const state=trial?graded.find(v=>v.topic===g.strand&&v.at===g.next)?.state:null
    if(!last&&!recentPending&&!trial&&!(g.due&&g.due<=plan.now&&!g.mastered))continue
    const evidence=recentPending??last?.point??z
    const assisted=events.some(e=>e.assisted)
    const proof=g.mastered&&g.closed>=from
    // Elapsed calendar time includes the waiting interval. It is not active study time.
    const previous=g.proofs.filter(e=>e.at<g.closed).at(-1)?.at??0
    const since=g.events.find(e=>e.point.current&&visible.has(e.point.id)&&
      e.at>(g.mastered?previous:g.closed)&&(!g.mastered||e.at<=g.closed)&&(!e.correct||e.assisted))?.at
    const elapsed=since?Math.max(0,(g.mastered?g.closed:plan.now)-since):null
    const gap=state==='missing'||g.due&&g.due<=plan.now&&missing.has(z.ref)
    const result=recentPending?'等待复核':proof?'独立复测通过':g.practice&&z.reviewed?'已由家长复核':gap?'缺少新题':
      state==='deferred'?'已顺延':state==='blocked'?'暂缓验证':!last?'到期未交':!last.correct?'仍需帮助':
      last.assisted?'提示后做对':last.first?'独立首答正确':'已订正，待独立确认'
    const why=recentPending?'尚无最终判定。':proof?'换了新情境，未用提示。':
      gap?'缺题不算答错。':state==='deferred'?'当天的学习安排已满或暂停。':
      state==='blocked'?'暂未安排有效验证，不计为答错。':g.stopped?'同一天连续两次卡住，今天停止加练。':g.failed?'上次独立复测未通过。':
      g.errors.size>1?'近 30 天有 '+g.errors.size+' 种题面首次独立做错。':
      assisted?'本周用过提示，辅助作答单独记录。':!last?'未交不算答错。':
      last.first&&last.correct?'第一次作答就做对了。':'根据最近一次有效作答更新。'
    const next=g.mastered?'已停止同类自动练习':recentPending?'请先复核原作答':paused?'已暂停自动辅导':
      gap?'等有合适的新题再验证':state==='deferred'?'下次学习时再安排':state==='blocked'?'等待可用的新题或学习安排':
      g.practice?z.p.result!=='correct'?'先完成原题订正':g.next>plan.now?stamp(g.next)+' 起用不同题目'+(g.practice.success?'独立验证':'再练'):'可在分级练习中换题巩固':
      g.subject!=='数学'?'只回顾原文，由家长确认':g.stage==='done'?'已完成，不追加同类题':
      g.stage==='unknown'?'待确认知识点，暂不加练':g.due>plan.now?stamp(g.due)+' 起换题验证':
      g.due?'已到期，核对新题是否齐备':g.next>plan.now?stamp(g.next)+' 起再看这一步':
      g.strong?'换个讲法，先核对关键步骤':'回到原题，先说清题目要求'
    rows.push({id:evidence.id,index:evidence.index,subject:g.subject,skill:z.skill,at:recentPending?.at??last?.at??g.due??g.next,
      result,why,next,assisted,proof,elapsed,priority:recentPending?0:proof?2:last?.correct?3:1})
  }
  for(const t of current)if(t.created>=from&&t.created<=plan.now){
    const index=t.questions.findIndex((_,i)=>!t.progress[i])
    if(index>=0)rows.push({id:t.id,index,subject:t.subject,skill:t.questions[index].skill,at:t.created,result:'还没作答',
      why:'这份作业还有未交的题，不计入弱项。',next:'从原作业继续',priority:4})
  }
  rows.sort((a,b)=>a.priority-b.priority||b.at-a.at||a.id.localeCompare(b.id)||a.index-b.index)
  return {rows,mastered:rows.filter(x=>x.proof).length,assisted:rows.filter(x=>x.assisted).length}
}

// Child-specific, seven Beijing calendar days. No extrapolation for unreported days.
export function weeklyBrief(plan,changes,exceptions,history,subject,paused,facts,graded){
  const today=localDay(plan.now),from=(today-6)*day-28800000
  const inside=at=>at>=from&&at<=plan.now
  const time=history.filter(v=>v.kind==='companion'&&v.local_day>=today-6&&v.local_day<=today&&Number.isInteger(v.state.minutes))
  const rows=changes.rows
  const ability=rows.find(v=>v.proof)??rows.find(v=>v.result==='独立首答正确')
  const hard=rows.find(v=>['仍需帮助','提示后做对','已订正，待独立确认'].includes(v.result))
  const due=rows.find(v=>['等待复核','缺少新题','已顺延','暂缓验证','到期未交'].includes(v.result))
  const describe=x=>x.subject+' · '+x.skill+'，'+x.result
  const soon=[...plan.groups.values()].filter(g=>!g.mastered&&g.next>plan.now&&g.target.current&&
    (!subject||subject===g.subject)).sort((a,b)=>a.next-b.next)[0]
  const next=paused?'自动辅导已暂停，原作业保留。':plan.exam?'考试日不加练，考后再安排。':
    plan.quiet?'今天休息，明天再看安排。':due?due.skill+' · '+due.next:
    hard?hard.skill+' · '+hard.next:soon?new Date(soon.next+28800000).toISOString().slice(5,16).replace('T',' ')+' 起 · '+soon.target.skill:
    rows.some(r=>r.result==='还没作答')?'今天先继续原作业。':'暂时没有到期任务。'
  return {version:2,day:today,independent:ability?describe(ability):'本周还没有可确认的独立作答。',
    challenge:hard?describe(hard):due?describe(due)+'，暂不判为弱项。':'暂未发现需要加练的困难。',
    next,actions:exceptions.length,adult:exceptions.length?'有 '+exceptions.length+' 项需要处理，先看「'+exceptions[0].skill+'」。':'本周暂无需要家长处理的事项。',
    today:time.find(v=>v.local_day===today)?.state.minutes??null,days:time.length,
    minutes:time.length?time.reduce((n,v)=>n+v.state.minutes,0):null,
    original:trialTotals(facts.filter(v=>inside(v.due))),graded:trialTotals(graded.filter(v=>inside(v.at)))}
}
