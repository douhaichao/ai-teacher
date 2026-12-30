import {observationData,toggleObservation,methodFor,windows} from './observation.mjs'
import {practiceStep} from './drill.mjs'
import {individualFor,viewFor} from './profile.mjs'
import {direction} from './individual.mjs'
import {gradeStart,personalizedPlan,pointKey} from './personalized.mjs'
import {day,hash,scoped} from '../db.mjs'
import {groupAttempts} from '../attempts.mjs'
import {check} from '../validation.mjs'
import {localDay,fields} from '../tutor/policy.mjs'
import {snapshot} from '../learning.mjs'
import {memberFor} from './index.mjs'
import {marker} from './support.mjs'
import {dueFacts,periods,resourceRows,resources} from './outcomes.mjs'

export function goalKey(grade,subject,x){return pointKey(grade,subject,x)}
const label={check:'再独立试一次',change:'换个方法讲',back:'先复习上一步',wait:'到期再用新题验证',done:'已经独立通过',help:'等大人看一看',missing:'等新题补齐',due:'试一道没做过的题'}
const recent=(at,now)=>at>=now-30*day&&at<=now
// Recompute from effective verdicts. A previously acknowledged exception is specific to this evidence.
export function decisions(tasks,grade,now,history=[],prereqs=new Map()){
  const today=localDay(now),groups=new Map(),queue=[],exceptions=[],held=new Set()
  for(const t of tasks)if(t.grade_snapshot===grade)t.questions.forEach((x,index)=>{
    const p=t.progress[index]
    if(!p)return
    const key=goalKey(grade,t.subject,x)
    if(!groups.has(key))groups.set(key,{points:[],attempts:[],wrong:[],pass:0})
    const g=groups.get(key),a=groupAttempts(x.history.filter(e=>!e.repeat)),b=groupAttempts(x.history.filter(e=>e.repeat))
    const item={key,id:t.id,index,skill:x.skill,subject:t.subject,p,x,at:x.history.at(-1)?.at??p.at}
    g.points.push(item)
    const independent=e=>e?.action==='submit'&&!e.assisted&&e.result==='incorrect'
    if(independent(a[0]))g.wrong.push({mark:marker(x.prompt),at:a[0].at})
    if(p.verified&&p.correction)g.pass=Math.max(g.pass,p.retest?.at??p.lastReview?.at??0)
    for(const e of [...a,...b])if(e.action==='submit'&&recent(e.at,now))g.attempts.push({...e,item})
  })
  for(const [key,g] of groups){
    const points=g.points.sort((a,b)=>b.at-a.at)
    const pending=points.find(z=>z.p.result==='needs_review'||z.p.retest?.result==='needs_review')
    const attempts=g.attempts.filter(e=>!g.pass||e.at>g.pass).sort((a,b)=>a.at-b.at)
    const mistakes=new Set(g.wrong.filter(e=>recent(e.at,now)&&e.at>g.pass).map(e=>e.mark)).size
    const failed=attempts.some(e=>e.repeat&&!e.assisted&&e.result==='incorrect')
    const last=attempts.at(-1),two=attempts.length>=2&&attempts.slice(-2).every(a=>a.result==='incorrect')
    const live=points.filter(z=>!z.p.verified&&z.at>g.pass&&(recent(z.at,now)||z.p.due))
    const due=live.find(z=>z.p.due&&z.p.due<=now&&z.x.repeat)
    const z=pending??due??live.find(v=>v.p.result==='incorrect')??live.find(v=>v.p.trouble)
    const transferred=history.some(v=>v.target===key&&v.local_day===today&&v.kind==='transfer'&&v.state.done?.result==='correct'&&points.some(p=>p.id===v.state.task&&p.p.result==='correct'))
    if(transferred||g.pass&&localDay(g.pass)===today||two&&localDay(last.at)===today)held.add(key)
    if(!z)continue
    const {id,index,skill,subject,p,x}=z
    const version=hash(JSON.stringify([key,points.map(v=>[v.id,v.p.event,v.p.retest?.event,v.p.lastReview?.event]).sort(),p.due]))
    const base={key,id,index,skill,subject,version}
    const resolved=history.some(v=>v.kind==='handled'&&v.target===key&&v.state.version===version)
    if(pending||two&&!resolved)exceptions.push({...base,review:!!pending,reason:pending?'需要复核作答':'连续两次仍未解决'})
    const earlier=prereqs.get(key),swap=two||failed||mistakes>=2
    const mode=pending?'help':due?'due':transferred?'wait':p.result==='correct'&&subject==='数学'&&p.due<=now&&(x.awaitingNew||!x.hasRepeat)?'missing':
      swap?(earlier&&two?'back':'change'):p.result==='correct'?'wait':'check'
    const why=pending?'这题正在等复核。':transferred?'今天换个情境也做对了，订正满七天再独立确认。':
      due?'订正已满七天，还没参加不算错。':two?(localDay(last.at)===today?'连续两次还没解决，今天先停在这里。':'上次连续两次遇到困难，这次换个方法。'):failed?'上次换题还没独立做对。':
      mistakes>=2?'近 30 天有两道不同的首错。':p.assisted?'提示后已尝试，还要独立确认。':p.result==='correct'?'当堂已经订正，暂不重复加练。':'先确认这一步是否熟悉。'
    const step=mode==='back'?'先复习「'+earlier+'」':mode==='change'?subject==='数学'?
      (last?.teaching==='number-line'||last?.teaching==='place-grid'?'改用一步算式，标出每个数量的含义':'换用图示，标出数位或到零的距离'):
      '换个角度，圈出原文中的人物、时间和动作':mode==='wait'&&subject!=='数学'?'下次阅读时再观察':label[mode]
    const actionable=!held.has(key)&&!p.verified&&(mode==='due'||p.result==='incorrect'&&!pending)
    queue.push({...base,mode,step,why,actionable,priority:pending?0:due?1:two?2:failed||mistakes>=2?3:4,
      at:z.at,stop:actionable?'完成这一步就可以停。':'今天不再追加同类练习。',strengthen:failed||mistakes>=2})
  }
  queue.sort((a,b)=>a.priority-b.priority||b.at-a.at)
  return {focus:queue[0]??null,exceptions,held}
}
import {workshopSignals} from './workshops.mjs'
import {gradeTrials} from './trial.mjs'
import {weekly,weekChanges,weeklyBrief} from './weekly.mjs'
async function context(q,c,m,tasks,subject='',grade=m.grade){
  const args=[c.space,m.actor]
  const history=await q.all("SELECT target,local_day,kind,state,updated FROM study.coaching WHERE space=$1 AND student=$2 AND (local_day>=$3 OR kind IN ('reminders','handled')) ORDER BY local_day DESC",...args,localDay(c.now)-(c.study.personalized?30:0))
  const lessons=await q.all('SELECT subject,detail FROM study.lessons WHERE space=$1 AND student=$2 AND grade=$3',...args,m.grade)
  const prereqs=new Map()
  for(const {subject,detail:d} of lessons)if(d.prerequisite&&lessons.some(l=>l.subject===subject&&l.detail.lesson===d.prerequisite&&l.detail.lesson!==d.lesson)){
    prereqs.set(hash(JSON.stringify([m.grade,subject,d.topic??d.skill])),d.prerequisite)
  }
  const value=c.study.personalized?personalizedPlan(tasks,m.grade,c.now,history,gradeStart(c,m),prereqs):
    decisions(tasks,m.grade,c.now,history,prereqs)
  if(c.study.individual&&grade===m.grade){
    const plan=await individualFor(q,c,m)
    const current=direction(plan,tasks,subject)
    const profile=await viewFor(q,c,m,plan,subject)
    // Never show a previous duplicate's due time after another root has verified the capability.
    if(value.insight&&tasks.find(t=>t.id===value.insight.id)?.questions[value.insight.index]?.reviewGate)value.insight=null
    Object.assign(value,current,{profile})
  }
  return {...value,history,enabled:!!history.find(v=>v.kind==='reminders')?.state.enabled}
}
export async function familyReview(q,c,m,tasks,r,paused){
  const list=tasks.filter(t=>t.student===m.actor&&(!r.subject||t.subject===r.subject)&&(r.grade===null||r.grade===t.grade_snapshot))
  const samples=await resourceRows(q,[c.space],[m.actor],r.start,r.now+1)
  const trials=c.study.individual?await gradeTrials(q,[c.space],[m.actor],c.now,null,c.study.gradeBank?.()):[]
  const observation=c.owner&&c.study.individual&&!c.study.online&&!r.subject&&(r.grade===null||r.grade===m.grade)?await observationData(q,c,m):null
  const graded=trials.filter(v=>(!r.subject||v.subject===r.subject)&&(r.grade===null||r.grade===v.grade))
  const limited={...c,students:[m]}
  return scoped(q,limited,async()=>{
    const {focus,exceptions,enabled,insight,history,profile}=await context(q,c,m,list,r.subject,r.grade??m.grade)
    const slots=await q.all(`SELECT task,idx,correction,due,position,decision,assisted FROM study.rounds WHERE space=$1 AND student=$2
      UNION ALL SELECT task,idx,correction,due,NULL,'missing',false FROM study.shortage WHERE space=$1 AND student=$2`,c.space,m.actor)
    const facts=[],missing=new Set()
    for(const t of list)if(t.subject==='数学')t.questions.forEach((x,i)=>{
      const p=t.progress[i]
      const rows=dueFacts(p,slots.filter(v=>v.task===t.id&&v.idx===i),c.now,!!x.repeat||x.hasRepeat&&!x.awaitingNew,x.reviewGate)
      if(rows.some(row=>row.state==='missing'&&row.due===p?.due))missing.add(t.id+'/'+i)
      facts.push(...rows)
    })
    const plan=profile?await individualFor(q,c,m):null
    const off=paused||c.study.control?.silent
    const changes=profile?weekChanges(plan,list,r.subject,off,missing,graded):null
    const brief=profile?weeklyBrief(plan,changes,exceptions,history,r.subject,off,facts,graded):null
    const week=c.study.personalized?weekly(list,facts,history,c.now,focus,exceptions,paused,r.subject):null
    if(brief){
      if(observation){
        brief.observation=observation.base
        if(observation.started!==undefined)Object.assign(brief.observation,windows({...observation,now:c.now,events:graded,
          original:facts,live:observation.base.allowed&&!off,topics:c.study.gradeBank?.()?.topics}))
      }
      week.tip=brief.adult
      const revisions=await q.all("SELECT revision FROM study.lessons WHERE space=$1 AND student=$2 AND grade=$3 AND detail ? 'workshop'",c.space,m.actor,m.grade)
      const signals=workshopSignals(history,m.grade,r.subject,localDay(c.now),new Set(revisions.map(v=>v.revision)))
      if(signals.length)brief.workshops=signals
    }
    return {version:1,...(profile?{profile,changes,brief,stage:c.study.control?.stage}:{}),...(week?{week}:{}),...(!paused&&insight?{insight}:{}),focus:paused?null:focus,exceptions,enabled,...periods(facts,at=>at>=r.start&&at<=r.now),
      service:resources(samples,r.start,r.now+1)}
  })
}
export async function followCall(q,c,action,b){
  check(c.study&&c.kind==='family')
  const m=memberFor(c,b),args=[c.space,m.actor],today=localDay(c.now)
  const write=async(target,kind,state,date=0)=>q.run(`INSERT INTO study.coaching VALUES($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT(space,student,target,local_day,kind) DO UPDATE SET state=excluded.state,updated=excluded.updated`,
    ...args,target,date,kind,JSON.stringify(state),c.now)
  if(action==='followProfile'){
    fields(b,['student'])
    check(c.study.individual,404,'本机未启用学习档案')
    return scoped(q,{...c,students:[m]},async()=>viewFor(q,c,m,await individualFor(q,c,m)))
  }
  if(action==='followObservation')return toggleObservation(q,c,m,b)
  if(action==='followMinutes'){
    fields(b,['student','date','minutes','method','version'])
    check(c.owner&&c.study.individual&&!c.study.online)
    check(b.date===today,409,'日期已改变，请刷新周报')
    check(b.minutes===null||Number.isInteger(b.minutes)&&b.minutes>=0&&b.minutes<=1440,422,'请填写 0 到 1440 的整数分钟')
    const extra=b.method===undefined?{}:await scoped(q,{...c,students:[m]},()=>methodFor(q,c,m,b))
    await scoped(q,{...c,students:[m]},()=>b.minutes===null?
      q.run("DELETE FROM study.coaching WHERE space=$1 AND student=$2 AND target='personal' AND kind='companion' AND local_day=$3",...args,today):
      write('personal','companion',{minutes:b.minutes,...extra},today))
    return {ok:true}
  }
  if(action==='followSettings'){
    fields(b,['student','enabled'])
    check(c.owner&&typeof b.enabled==='boolean')
    await scoped(q,c,()=>write('personal','reminders',{enabled:b.enabled}))
    await q.audit(c,'study.reminders.'+b.enabled,m.actor)
    return {ok:true}
  }
  if(c.study.control?.silent&&action==='followToday'&&!c.owner)return {resting:true,focus:null,remind:false}
  const drill=action==='followPractice'
  if(drill)check(!c.study.control?.silent,409,'自动辅导已暂停')
  const owner=action==='followHandled'
  fields(b,owner?['student','version']:drill?['version','answer']:[])
  check(c.owner===owner&&(drill?c.study.individual:['followHandled','followToday','followSkip'].includes(action)))
  const pause=await q.one('SELECT paused FROM study_preferences WHERE space=$1 AND student=$2',...args)
  if(!owner&&pause?.paused){
    check(!drill,409,'辅导已暂停')
    return c.study.individual?{focus:null,resting:true}:{focus:null}
  }
  const limited={...c,students:[m]}
  const {tasks}=await snapshot(q,limited)
  return scoped(q,limited,async()=>{
    if(action==='followSkip'){await write('personal','notice',{skip:true},today);return {ok:true}}
    if(owner&&c.study.individual&&typeof b.version==='string'&&await q.one(
      "SELECT 1 FROM study.coaching WHERE space=$1 AND student=$2 AND kind='handled' AND state->>'version'=$3",...args,b.version))
      return {ok:true}
    const {exceptions,focus,enabled,profile}=await context(q,c,m,tasks)
    if(owner){
      const v=exceptions.find(x=>x.version===b.version&&!x.review)
      check(v,409,'请先查看最新作答或处理复核')
      await write(v.key,'handled',{version:v.version})
      return {ok:true}
    }
    const silent=await q.one(`SELECT state->'skip' AS skip FROM study.coaching WHERE space=$1 AND student=$2 AND local_day=$3 AND kind='notice'
      UNION ALL SELECT 'true'::jsonb FROM tutor.daily WHERE space=$1 AND student=$2 AND local_day=$3 AND skipped`,...args,today)
    if(c.study.individual&&(focus||drill)){
      const plan=await individualFor(q,c,m)
      const step=await practiceStep(q,c,m,plan,focus,drill?b:null)
      if(drill){
        check(step,409,'这一步已结束，请刷新学习进度')
        return step
      }
      if(step){
        focus.drill=step.version
        focus.stop='可以自选一道不计分的小练习。'
      }
    }
    if(silent?.skip)return {focus:null,remind:false,...(profile?{profile,resting:true}:{})}
    const hour=Math.floor((c.now+28800000)/3600000)%24
    const remind=!!(focus?.actionable&&enabled&&!silent&&hour>=8&&hour<21)
    if(remind)await write('personal','notice',{sent:true},today)
    return {focus,remind,...(profile?{profile}:{})}
  })
}
