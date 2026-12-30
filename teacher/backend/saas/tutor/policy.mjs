import {reservedDay,claimedDay} from '../study/exam-guard.mjs'
import {day,hash,id,scoped} from '../db.mjs'
import {check,uuid} from '../validation.mjs'
import {canUseLesson} from '../study/release.mjs'
import {target} from './evidence.mjs'
const offset=8*3600000
export const localDay=now=>Math.floor((now+offset)/day)
export const fields=(b,allowed)=>check(Object.keys(b).every(k=>allowed.includes(k)),422,'请检查辅导参数')
export function measured(rows,start,end){
  let cursor=start,ms=0
  for(const r of rows){
    const from=Math.max(cursor,r.started),until=Math.min(end,r.ended)
    if(until>from){ms+=until-from;cursor=until}
  }
  return ms||null
}
export async function policy(q,c,member,config){
  const today=localDay(c.now),start=today*day-offset
  const args=[c.space,member.actor]
  const {epoch:gradeEpoch}=await q.one("SELECT max(id) AS epoch FROM audit WHERE space=$1 AND actor=$2 AND action LIKE 'grade.changed.%'",...args)
  const paused=!!(await q.one('SELECT paused FROM study_preferences WHERE space=$1 AND student=$2',...args))?.paused
  return scoped(q,{...c,students:[member]},async()=>{
    const row=await q.one("SELECT * FROM tutor.prefs WHERE space=$1 AND student=$2 AND subject='数学'",...args)
    const daily=await q.one('SELECT * FROM tutor.daily WHERE space=$1 AND student=$2 AND local_day=$3',...args,today)
    const issued=await q.all('SELECT source FROM tutor.daily WHERE space=$1 AND student=$2 AND source IS NOT NULL',...args)
    const logs=await q.all('SELECT started,ended FROM tutor.intervals WHERE space=$1 AND student=$2 AND ended>$3 AND started<$4 ORDER BY started',...args,start,c.now)
    const paper=await reservedDay(q,c,member.actor,today)||await claimedDay(q,c,member.actor,today)||c.study&&await q.one('SELECT id FROM study.papers WHERE space=$1 AND student=$2 AND local_day=$3',...args,today)
    const strategy=c.study&&await q.one('SELECT preferences FROM study.plans WHERE space=$1 AND student=$2 AND grade=$3',...args,member.grade)
    const goal=target(member.grade)
    return {paused,gradeEpoch,today,start,issued:new Set(issued.map(x=>x.source)),minutes:strategy?.preferences.minutes??row?.minutes??15,mode:row?.mode??'preview',revision:row?.revision??null,
      covered:!!goal&&!!row?.covered.includes(goal.key),daily:paper?{task:paper.id}:daily,usedMs:measured(logs,start,c.now),
      allowAuto:config.auto===true&&(!strategy||strategy.preferences.mode==='single'),materials:config.materials==='synthetic-v1'}
  })
}
// Only a parent's explicit confirmation covers this grade. Never carry automatic consent to a different skill.
export async function settings(q,c,member,b,p){
  check(c.owner)
  fields(b,['student','mode','minutes','confirmed','revision','grade'])
  check(b.grade===member.grade&&b.revision===p.revision,409,'年级或设置已变化，请刷新')
  check(['off','preview','auto'].includes(b.mode)&&[10,15].includes(b.minutes),422,'请选择辅导模式和时长')
  const goal=target(member.grade)
  check(goal&&typeof b.confirmed==='boolean',422,'请核实已学范围')
  if(b.mode==='auto')check(p.allowAuto&&b.confirmed&&!p.paused,409,'自动练习需要单独授权并确认已学')
  const revision=id()
  await scoped(q,{...c,students:[member]},()=>q.run(`INSERT INTO tutor.prefs(space,student,subject,mode,minutes,covered,revision,updated)
    VALUES($1,$2,'数学',$3,$4,$5,$6,$7) ON CONFLICT(space,student,subject) DO UPDATE SET mode=excluded.mode,
    minutes=excluded.minutes,covered=excluded.covered,revision=excluded.revision,updated=excluded.updated`,
    c.space,member.actor,b.mode,b.minutes,b.confirmed?[goal.key]:[],revision,c.now))
  if(b.mode!=='auto')await withdraw(q,c,member)
  return {revision}
}
export async function preferenceChanged(q,c,member,paused){
  check(c.owner&&member)
  await scoped(q,{...c,students:[member]},()=>q.run('UPDATE tutor.prefs SET revision=$1,updated=$2 WHERE space=$3 AND student=$4',
    id(),c.now,c.space,member.actor))
  if(paused)await withdraw(q,c,member)
}
async function withdraw(q,c,member){
  check(c.owner&&member)
  return scoped(q,{...c,students:[member]},()=>q.run(`UPDATE assignments a SET progress='{"tutorWithdrawn":true}'::jsonb
    WHERE a.space=$1 AND a.student=$2 AND completed IS NULL AND progress='{}'::jsonb
    AND assigned_content(a.id)->>'tutorMode'='auto'
    AND NOT EXISTS(SELECT 1 FROM evidence e WHERE e.space=a.space AND e.student=a.student AND e.task=a.id)
    AND NOT EXISTS(SELECT 1 FROM tutor.intervals t WHERE t.space=a.space AND t.student=a.student AND t.task=a.id)`,c.space,member.actor))
}
// Empty heartbeat is the start of a segment. Device clocks never supply seconds.
export async function pulse(q,c,b){
  check(!c.owner)
  fields(b,['request','task','begin'])
  const request=uuid(b.request),task=uuid(b.task),tag=hash(c.stamp)
  check(typeof b.begin==='boolean',422,'请重新打开作业')
  return scoped(q,c,async()=>{
    const row=await q.one(`SELECT assigned_content(id) AS course,progress FROM assignments a WHERE space=$1 AND student=$2 AND id=$3
      AND NOT EXISTS(SELECT 1 FROM assignments r WHERE r.space=a.space AND r.student=a.student AND assigned_content(r.id)->>'replaces'=$4)`,
      c.space,c.actor,task,task)
    check(row?.course&&!row.progress.tutorWithdrawn&&canUseLesson(c,row.course)&&(!c.catalog||c.catalog.canRead(row.course)),404,'找不到这份作业')
    const open=row.course.questions.some((x,i)=>{
      const s=row.progress[i]
      return !s||s.result==='incorrect'||(s.result==='correct'&&!s.verified&&s.due&&s.due<=c.now&&s.retest?.result!=='needs_review')
    })
    check(open,409,'这份练习已结束')
    const prev=b.begin?null:await q.one(`SELECT task,ended FROM tutor.intervals WHERE space=$1 AND student=$2
      AND session_tag=$3 AND ended>=$4 AND ended<=$5 ORDER BY ended DESC LIMIT 1`,c.space,c.actor,tag,c.now-30000,c.now)
    const started=prev?.task===task?prev.ended:c.now
    await q.run('INSERT INTO tutor.intervals VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING',c.space,c.actor,request,task,tag,started,c.now)
    return {ok:true}
  })
}
