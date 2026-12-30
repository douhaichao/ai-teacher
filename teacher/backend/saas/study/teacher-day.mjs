import {automaticGrade} from './grade-planner.mjs'
import {checkDispatch,protocol} from './rollout.mjs'
import {groupKey} from './individual.mjs'
import {day,hash,id,scoped} from '../db.mjs'
import {check} from '../validation.mjs'
import {fields,localDay} from '../tutor/policy.mjs'
import {memberFor} from './index.mjs'
import {currentSource} from './release.mjs'
import {individualFor} from './profile.mjs'
import {followCall} from './feedback.mjs'
import {paperCall,tasksFor,settingsFor,usageTime,obligations} from './paper.mjs'
import {budgetFor,portion} from './time.mjs'

// One command, one space transaction. Only opening the student's desk may claim a
// day. Report, profile and parent paper previews do not call this function.
export async function teacherDay(q,c,b){
  fields(b,[])
  check(c.study?.individual&&!c.owner&&c.kind==='family')
  const m=memberFor(c,b),today=localDay(c.now),args=[c.space,m.actor,today]
  if(c.study.control?.silent)return {resting:true,focus:null,remind:false}
  const view=await followCall(q,c,'followToday',{})
  if(view.resting)return view
  const {plan,p,prior}=await scoped(q,c,async()=>({
    plan:await individualFor(q,c,m),p:await settingsFor(q,c,m),
    prior:(await q.one("SELECT state FROM study.coaching WHERE space=$1 AND student=$2 AND local_day=$3 AND kind='agenda'",...args))?.state
  }))
  if(plan.exam||plan.quiet)return {...view,remind:false,focus:null,resting:true}
  const epoch=c.study.epochs?.get(m.actor)??null
  // The personal teacher owns optional daily issuance. Existing homework and due reviews remain visible.
  const personal=q.personalGuard&&[4,7].includes(c.grade)&&!!await q.one('SELECT 1 FROM family_agents WHERE space=$1 AND student=$2 AND enabled',c.space,c.actor)
  const daily=!personal&&c.study.control?.live&&p.daily&&p.mode==='auto'&&p.epoch===epoch
  let preview,graded,issuedNow=false
  const free=!personal&&!prior&&!view.focus?.actionable&&!view.focus?.drill&&view.focus?.mode!=='stop'
  if(free&&c.study.gradeBank)issuedNow=await automaticGrade(q,c,m,v=>{graded=v})
  // A confirmed, due self-service check outranks an unrelated new lesson. Opening
  // the card never consumes the child's self-service confirmation.
  const selfCheck=graded?.schedule==='self'&&graded.canPublish&&graded.reason==='ready'&&
    graded.selected.find(x=>x.verification)
  if(daily&&free&&!issuedNow&&!selfCheck){
    preview=await paperCall(q,c,'paperPreview',{})
    if(preview.reason==='ready'){
      await paperCall(q,c,'paperConfirm',{request:id(),version:preview.version})
      issuedNow=true
    }
  }
  return scoped(q,c,async()=>{
    const {list}=await tasksFor(q,c,m)
    const todo=obligations(list,c.now,plan)
    const time=budgetFor(p.minutes,await usageTime(q,c,m),todo)
    const end=(reason,why)=>({...view,issuedNow,remind:false,focus:null,day:{...portion(time,0),reason,why}})
    if(prior&&(prior.grade!==m.grade||prior.epoch!==epoch))return end('changed','年级已变化，请重新确认学习范围。')
    const rows=new Map(list.filter(t=>t.grade_snapshot===m.grade&&currentSource(c,t.course)&&
      !t.course.practiceOnly&&t.created>=(c.study.since?.get(m.actor)??0)).map(t=>[t.id,t]))
    // Recheck the immutable daily receipt on resume. Legacy receipts had no
    // protocol. Never invalidate one just because the child answered since then.
    if(prior?.protocol&&['daily','review'].includes(prior.entry)){
      const t=rows.get(prior.id),item=t?.course.questions[prior.index]
      const g=item&&plan.groups.get(groupKey(m.grade,t.course.subject,item))
      const objective=prior.entry==='daily'&&t?.course.strand&&!t.course.passage&&item?.strand===t.course.strand.id
      checkDispatch({issued:true,entry:prior.entry,subject:prior.subject,objective,authorized:!item||t.course.subject===prior.subject,
        current:prior.protocol===protocol&&/^[0-9a-f]{64}$/.test(prior.watermark)&&/^[0-9a-f]{64}$/.test(prior.version),
        mastered:prior.entry==='daily'&&g?.mastered&&g.closed<t.created})
    }
    const matches=(a,b)=>a&&b&&a.id===b.id&&a.index===b.index
    const paused=new Set((await q.all('SELECT id FROM study.papers WHERE space=$1 AND student=$2 AND paused',c.space,m.actor)).map(x=>x.id))
    const canResume=t=>t&&!paused.has(t.course.paper)
    const focus=view.focus
    const doneToday=[...plan.groups.values()].some(g=>g.events.some(e=>e.point.current&&e.at>=today*day-28800000&&e.correct))
    // An outstanding assigned question takes precedence over a new check. A
    // correction is a separate action, still subject to the original rest rules.
    const unfinished=todo.find(v=>v.kind==='existing'&&canResume(rows.get(v.task))&&
      (!prior||matches(prior,{id:v.task,index:v.index})))
    const resume=unfinished&&(prior?.mode==='resume'||!prior&&!doneToday&&focus?.mode!=='stop')
    let goal=!resume&&(focus?.actionable||focus?.drill)?focus:null
    // Never redirect an already claimed step to a second task upon refresh.
    if(prior&&!matches(prior,goal))goal=null
    if(!goal){
      const item=unfinished
      if(item&&(prior||!doneToday)&&(!prior||prior.mode==='resume')&&focus?.mode!=='stop'){
        const t=rows.get(item.task),x=t.course.questions[item.index]
        goal={id:t.id,index:item.index,mode:'resume',actionable:true,subject:t.course.subject,skill:x.skill,
          step:t.course.subject==='数学'||t.course.strand?'先独立试一道题':'先读原文，再找一句依据',
          why:t.course.paper?'从确认过的课时接着学。':'先完成已经布置的这一步。',stop:'做完这一步就可以停。'}
      }
    }
    if(!goal){
      if(prior||doneToday||preview?.reason==='finished'){
        if(focus&&(!prior||matches(focus,prior))&&!focus.actionable&&!focus.drill)
          return {...view,day:{...portion(time,0),reason:focus.mode,why:focus.why}}
        return end('finished','今天的目标已结束，其他内容可以留到下次。')
      }
      if(graded?.reason==='time'&&!issuedNow)return end('time','留出订正时间后，今天不再加练。')
      if(selfCheck){
        const dose=portion(time,graded.seconds)
        if(!dose.count)return end('time','独立验证留到下次，进度已保存。')
        return {...view,issuedNow:false,remind:false,focus:null,day:{...dose,reason:'graded',
          why:'上次你独立做对了。今天换一道没见过的题，自己试一试。',skill:selfCheck.skill}}
      }
      const gap=graded?.topics.find(t=>t.allowed&&!t.blocked&&t.verification?.reason)
      if(gap&&!issuedNow&&graded.reason==='none')return end('missing',gap.skill+' · '+gap.verification.note)
      if(focus)return {...view,day:{...portion(time,0),reason:focus.mode,why:focus.why}}
      if(!daily)return view
      const messages={time:'时间不够做完并订正，今天先到这里。',unconfirmed:'请和家长确认这次学过的课时。',paused:'今天已暂停新增练习。',
        review:'等家长复核后继续。',issued:'今天的小卷可以从作业里查看。',missing:'暂时没有合适的新题，今天不用加练。'}
      return end(preview?.reason??'rest',messages[preview?.reason]??'今天不用追加练习，原作业会保留。')
    }
    const t=rows.get(goal.id)
    if(!canResume(t))return end('paused','这一步已暂停，请先查看原任务。')
    const item=todo.find(v=>v.task===goal.id&&v.index===goal.index)
    const seconds=120+(item?.material?item.readSeconds:0)
    const dose=portion(time,seconds,!!goal.drill&&goal.actionable)
    if(!dose.count)return end('time','留出订正时间后不够做完，原题留到下次。')
    if(!dose.optional&&goal.actionable)delete goal.drill
    const waiting=todo.filter(v=>rows.has(v.task)&&!(v.task===goal.id&&v.index===goal.index))
    const heldCheck=graded?.reason==='existing'&&graded.topics.some(x=>x.allowed&&x.count===1&&x.next<=c.now)
    const deferred=waiting.some(v=>v.kind==='due')||goal.mode==='resume'&&(focus?.mode==='due'||heldCheck)?
      '到期复测已保留，先做完这一步。':waiting.some(v=>v.kind==='review')?'还有作答等待复核，不再追加新卷。':
      waiting.length?'其他作业已保留，今天先完成这一项。':''
    const version=hash(JSON.stringify([args,m.grade,epoch,p.revision,plan.version,goal.id,goal.index,goal.mode,dose,c.catalog?.scope]))
    if((daily||issuedNow)&&!prior){
      const receipt={revision:c.study.control.revision,protocol:c.study.control.protocol,subject:goal.subject,
        entry:issuedNow?'daily':goal.mode==='due'?'review':'resume',grade:m.grade,epoch,id:goal.id,index:goal.index,mode:goal.mode,version,policy:p.revision,
        source:t.course.paper??t.id,watermark:plan.version,seconds,optional:dose.optional}
      await q.run("INSERT INTO study.coaching VALUES($1,$2,'personal',$3,'agenda',$4,$5)",...args,JSON.stringify(receipt),c.now)
    }
    return {...view,issuedNow,remind:view.remind&&matches(focus,goal),focus:goal,
      day:{...dose,version,reason:goal.mode,why:goal.why,...(deferred?{deferred}:{})}}
  })
}
