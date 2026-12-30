import {day} from '../db.mjs'
import {localDay,fields} from '../tutor/policy.mjs'
import {tasksFor} from './paper.mjs'
import {levels} from './adapt.mjs'
import {allowance} from './auto-budget.mjs'

const note={
  time:'保留订正时间，暂不增加题量。',none:'没有合适的新题，保留原有进度。',unconfirmed:'请先确认已学范围。',
  paused:'额外练习已暂停。',exam:'今天保留给独立测评。',existing:'先处理未完成的作业、订正或复核。',
  issued:'已安排练习，从原任务继续。',finished:'今天的练习已经结束。',expired:'本期服务将在备课时间前到期。'
}
const warmup={数学:'读清问题，标出已知量和需要求的量。',语文:'读一遍材料，指出作判断的依据。',英语:'先通读句子或单词，说说大意。'}
const exit={数学:'代回题意，检查单位和结果是否合理。',语文:'把选择放回原文，用一句话说明理由。',英语:'再读一遍，核对意思和用法。'}
function lesson(view,c,bank){
  const {reason,schedule,selected,topics}=view
  const tomorrow=localDay(c.now)
  const scheduled=schedule==='daily'||schedule==='weekly'&&(tomorrow+4)%7===view.weekday
  const automatic=scheduled&&c.study.control.live
  const list=reason==='ready'?(schedule==='daily'?selected.slice(0,1):selected):[]
  const sections=list.map(x=>{
    const row=topics.find(t=>t.id===x.id)
    const goal=bank.topics.get(x.id)
    const test=x.verification||!!row.controlled
    return {subject:x.subject,skill:x.skill,level:x.level,why:x.why,chapter:x.chapter,verification:x.verification,
      objective:test?'独立完成，先不看讲解。':'学会'+(row.diagnosis?.enabled?goal.checks.focus:row.skill),
      steps:test?['自己读题，独立完成。','提交后再检查思路。']:
        [warmup[x.subject],row.cause?.strategy??x.method,exit[x.subject]],
      criterion:x.verification?'独立通过后停止自动加练。':'首次独立通过后，满七天再换题验证。'}
  })
  const waiting=topics.filter(x=>x.allowed&&x.count===1&&x.next>c.now).length
  const message=note[reason]??(sections[0]?.why||view.teaching.note)
  return {date:new Date(c.now+28800000).toISOString().slice(0,10),reason,automatic,waiting,message,sections,
    minutes:sections.length?sections.length*2+2:0}
}

// Evaluate tomorrow with a fresh, read-only projection. Never publish a future paper,
// transfer a pending assignment or bypass the daily gate based on this forecast.
export async function prepareLessons(q,c,m,bank,scope,b,compute){
  fields(b,['student'])
  const today=(await compute(q,c,m,bank,scope,'mix')).view
  const issued=[]
  if(today.issued){
    const {list}=await tasksFor(q,c,m)
    for(const t of list){
      const {strand,paper}=t.course
      if(!strand||paper!==today.issued||t.grade_snapshot!==m.grade)continue
      const row=today.topics.find(x=>x.id===strand.id&&x.allowed)
      if(!row||bank.topics.get(strand.id)?.revision!==strand.revision)continue
      const progress=t.progress[0]
      const status=progress?.result==='correct'?(progress.trouble?'已订正':progress.assisted?'借助提示完成':'已完成'):
        progress?.result==='incorrect'?'待订正':progress?'待复核':'待完成'
      issued.push({subject:row.subject,skill:row.skill,level:levels[strand.level],status,
        mode:strand.recall?'记忆回访':strand.verify?'独立验证':'分级练习'})
    }
  }
  const later={...c,now:c.now+day,study:{...c.study,projections:new Map()}}
  const next=Number(c.period.ends)<=later.now||c.study.validUntil<=later.now?{...today,reason:'expired',selected:[],topics:[]}:
    (await compute(q,later,m,bank,scope,'mix')).view
  const causes=today.topics.filter(t=>t.allowed&&t.cause).sort((a,b)=>b.at-a.at).map(t=>({
    skill:t.skill,subject:t.subject,...t.cause}))
  return {today:{...lesson(today,c,bank),issued},next:lesson(next,later,bank),causes,
    ...(c.owner?{version:scope.version,auto:await allowance(q,c,m,scope)}:{})}
}
