import {day,hash,id,scoped} from '../db.mjs'
import {check,uuid,option,text} from '../validation.mjs'
import {learn} from '../learning.mjs'
import {fields,localDay} from '../tutor/policy.mjs'
import {memberFor} from './index.mjs'
import {marker,revisionOf} from './support.mjs'
import {hold} from './release.mjs'
import {blueprint,roomFor,types} from './blueprint.mjs'
import {groupAttempts} from '../attempts.mjs'

const keys=['student','lessons','kind','term','cross','minutes','spacing','start']
const count=state=>Object.values(state.answers).filter(Boolean).length
const segmentView=s=>({day:s.day,seconds:s.seconds,count:s.ids.length})
function summary(e){
  const {plan:p,state:s}=e
  return {id:e.id,title:p.title,revision:e.revision,grade:e.grade,size:p.items.length,answered:count(s),
    status:s.mode,paused:!!s.paused,at:s.index,segment:p.segments[s.index]?.day,segments:p.segments.map(segmentView),created:e.created}
}
async function book(q,c,m,exam,segments){
  for(const s of segments)await q.run('INSERT INTO study.exam_days VALUES($1,$2,$3,$4,$5)',c.space,m.actor,s.day,exam,s.seconds)
}
async function releaseDays(q,c,m,e,today){
  await q.run('DELETE FROM study.exam_days WHERE space=$1 AND student=$2 AND paper=$3 AND local_day>=$4',c.space,m.actor,e.id,today)
}
async function issue(q,c,m,b,epoch){
  const confirm=b.confirmed===true,student=m.actor
  fields(b,confirm?[...keys,'confirmed','request','version','acceptGaps','dates']:keys)
  check(c.owner&&c.study.periodic&&c.study.papersOn,403,'当前不能新增测评')
  if(confirm){
    const known=await q.one('SELECT * FROM study.exams WHERE space=$1 AND student=$2 AND request=$3',c.space,student,uuid(b.request))
    if(known){check(known.version===b.version,409,'请使用新的发布编号');return {id:known.id,replayed:true}}
  }
  const {plan,preview}=await blueprint(q,c,m,b,epoch)
  if(!confirm)return preview
  check(b.version===preview.version&&plan.items.length>0,409,'范围、时间或库存变更，请重新预览')
  check(!plan.incomplete||b.acceptGaps===true,422,'请明确确认缩减版或专项范围')
  check(JSON.stringify(b.dates)===JSON.stringify(plan.segments.map(v=>v.day)),422,'请核对每段的日期')
  const paper=id()
  await hold(q,c,student,plan.items,paper)
  const state={index:0,answers:{},mode:'open',paused:false}
  await q.run(`INSERT INTO study.exams(space,student,id,grade,request,version,created,plan,state,revision)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,c.space,student,paper,m.grade,b.request,b.version,c.now,JSON.stringify(plan),JSON.stringify(state),id())
  await book(q,c,m,paper,plan.segments)
  return {id:paper}
}
function eligible(e,c){
  return e.plan.items.map(v=>{
    const p=c.studyPacks.get(v.pack)
    check(p&&p.grade===e.grade&&p.subject===v.subject&&revisionOf(p)===v.hash&&p.questions[v.index],409,'材料已更新或撤回，暂停本卷，请家长核对')
    return {p,x:p.questions[v.index],v}
  })
}
async function update(q,c,e,closed=false){
  e.revision=id()
  await q.run('UPDATE study.exams SET state=$1,revision=$2,closed=$3,plan=$4 WHERE space=$5 AND student=$6 AND id=$7',
    JSON.stringify(e.state),e.revision,closed?c.now:null,JSON.stringify(e.plan),c.space,e.student,e.id)
  return summary(e)
}
async function score(q,c,e){
  const {state:s,plan:p}=e
  const tasks=await q.all(`SELECT id,progress,completed,assigned_content(id) AS course FROM assignments
    WHERE space=$1 AND student=$2 AND id=ANY($3::uuid[])`,c.space,e.student,s.tasks)
  const actions=await q.all('SELECT task,entry FROM evidence WHERE space=$1 AND student=$2 AND task=ANY($3::uuid[]) ORDER BY seq',c.space,e.student,s.tasks)
  const by=Map.groupBy(actions,a=>a.task),ordered=new Map(tasks.map(t=>[t.id,t]))
  const summaryResult={...summary(e),right:0,wrong:0,corrected:0,assisted:0,pending:0,blank:p.items.length-count(s),items:[]}
  const goals=new Map()
  for(const [i,key] of s.tasks.entries()){
    const r=ordered.get(key)
    check(r&&(!c.catalog||c.catalog.canRead(r.course)),409,'部分材料已撤回')
    const x=r.course.questions[0],a=groupAttempts((by.get(key)??[]).map(v=>v.entry).filter(v=>!v.repeat)),first=a[0]
    const result=r.course.practiceOnly?'blank':!first||first.result==='needs_review'?'pending':first.assisted?'assisted':first.result==='correct'?'right':'wrong'
    if(result!=='blank')summaryResult[result]++
    const corrected=result==='wrong'&&r.progress[0]?.result==='correct'
    if(corrected)summaryResult.corrected++
    const item={id:key,subject:r.course.subject,skill:x.skill,result,corrected,done:!!r.completed,
      prompt:x.prompt,explanation:x.explanation,answer:s.answers[p.items[i].lesson]??'',reference:x.rule.answer}
    summaryResult.items.push(item)
    if(result==='wrong'){
      const name=JSON.stringify([item.subject,x.skill])
      if(!goals.has(name))goals.set(name,{skill:x.skill,subject:item.subject,n:0,id:key})
      const g=goals.get(name)
      g.n++
      if(!corrected)g.id=key
    }
  }
  summaryResult.focus=[...goals.values()].sort((a,b)=>b.n-a.n)[0]??null
  return summaryResult
}
// Finalization runs under the existing family lock, in the same transaction as every verdict and the award.
async function finalize(q,c,m,e,items){
  const {plan:p,state:s}=e,student=m.actor,parts=[]
  const owner=await q.one("SELECT actor FROM members WHERE space=$1 AND role='owner' AND revoked IS NULL",c.space)
  check(owner)
  const service={...c,owner:true,actor:owner.actor,students:[m]}
  for(const {p:pack,x,v} of items){
    const question={...x,questionId:hash(JSON.stringify([v.pack,v.hash,v.index])),
      skillId:hash(JSON.stringify([m.grade,v.subject,x.skill.normalize('NFKC').trim()]))}
    const course={title:p.title,subject:v.subject,pack:v.pack,revision:pack.revision,originIndex:v.index,catalogVersion:c.catalog?.version,
      exam:true,practiceOnly:!s.answers[v.lesson],passage:pack.passage,questions:[question],paper:e.id}
    const issued=await learn(q,service,'assign',{students:[student],request:id()},course)
    parts.push({task:issued.results[0].id,lesson:v.lesson,revision:v.revision,seconds:v.seconds})
  }
  s.tasks=parts.map(v=>v.task)
  await scoped(q,service,async()=>{
    await q.run(`INSERT INTO study.papers(space,student,id,local_day,request,version,issued,grade,parts)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,c.space,student,e.id,p.segments[0].day,e.request,e.version,e.created,m.grade,JSON.stringify(parts))
    await update(q,c,e,true)
  })
  for(const v of parts)if(s.answers[v.lesson])await learn(q,c,'submit',{id:v.task,index:0,answer:s.answers[v.lesson],repeat:false,previous:null,request:id()})
  return {id:e.id,status:s.mode,answered:count(s)}
}
export async function examCall(q,c,action,b){
  const m=memberFor(c,b)
  check(c.kind==='family')
  const args=[c.space,m.actor],today=localDay(c.now),limited={...c,students:[m]}
  const epoch=(await q.one("SELECT max(id) AS epoch FROM audit WHERE space=$1 AND actor=$2 AND action LIKE 'grade.changed.%'",...args)).epoch
  const out=await scoped(q,limited,async()=>{
    if(action==='periodicBlueprint'||action==='periodicPublish'){
      check((action==='periodicPublish')===(b.confirmed===true),422,'请先预览并确认')
      return issue(q,c,m,b,epoch)
    }
    if(action==='periodicList'){
      fields(b,['student'])
      const rows=await q.all('SELECT * FROM study.exams WHERE space=$1 AND student=$2 AND grade=$3 ORDER BY closed NULLS FIRST,created DESC',...args,m.grade)
      return {today,canCreate:c.owner&&c.study.periodic&&c.study.papersOn,types,items:rows.filter(e=>e.state.mode!=='cancel').map(summary)}
    }
    if(action==='periodicPulse'){
      fields(b,['task','request','begin'])
      check(!c.owner&&typeof b.begin==='boolean')
      const paper=uuid(b.task),tag=hash(c.stamp)
      const row=await q.one('SELECT * FROM study.exams WHERE space=$1 AND student=$2 AND id=$3 AND grade=$4 AND closed IS NULL',...args,paper,m.grade)
      check(row&&row.state.opened&&!row.state.paused&&row.plan.segments[row.state.index].day===today,409,'该段不在进行中')
      eligible(row,c)
      const prev=!b.begin&&await q.one('SELECT max(ended) AS at FROM study.exam_intervals WHERE space=$1 AND student=$2 AND paper=$3 AND tag=$4 AND ended BETWEEN $5 AND $6',...args,paper,tag,c.now-30000,c.now)
      await q.run('INSERT INTO study.exam_intervals VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING',...args,uuid(b.request),paper,tag,prev?.at??c.now,c.now)
      return {ok:true}
    }
    const e=await q.one('SELECT * FROM study.exams WHERE space=$1 AND student=$2 AND id=$3 AND grade=$4 FOR UPDATE',...args,uuid(b.id),m.grade)
    check(e&&e.state.mode!=='cancel',404,'没有这份测评')
    const s=e.state,p=e.plan,segment=p.segments[s.index]
    if(e.closed){
      if(action==='paperFinish'&&!c.owner&&b.request===s.finish)return {id:e.id,status:s.mode,replayed:true}
      check(action==='periodicResult',409,'已经交卷，请查看结果')
      return score(q,c,e)
    }
    if(action==='periodicCancel'){
      check(c.owner&&b.confirmed===true&&b.revision===e.revision)
      s.mode='cancel';s.answers={}
      await q.run('DELETE FROM study.stock WHERE space=$1 AND student=$2 AND allocation=$3 AND NOT seen',...args,e.id)
      await releaseDays(q,c,m,e,today)
      return update(q,c,e,true)
    }
    const items=eligible(e,c)
    if(action==='periodicResult')check(false,409,'交卷前不提供答案或讲解')
    if(action==='periodicMove'){
      fields(b,['student','id','revision','dates'])
      check(c.owner&&e.revision===b.revision&&Array.isArray(b.dates)&&b.dates.length===p.segments.length-s.index)
      await releaseDays(q,c,m,e,segment.day)
      const room=await roomFor(q,c,m)
      let prior=today-1
      for(const [i,d] of b.dates.entries()){
        const part=p.segments[s.index+i]
        check(Number.isInteger(d)&&d>prior&&d<=today+75&&room.capacity(d)>=part.seconds,409,'请核对日期，避开已占用或超时的日期')
        part.day=d;prior=d
      }
      await book(q,c,m,e.id,p.segments.slice(s.index))
      return update(q,c,e)
    }
    check(!c.owner)
    if(action==='periodicPause'||action==='periodicResume'){
      check(e.revision===b.revision,409,'进度已更新')
      s.paused=action==='periodicPause'
      return update(q,c,e)
    }
    check(!s.paused,409,'测评已暂停，请先恢复')
    const current=items.filter(x=>segment.ids.includes(x.v.lesson))
    const room=await roomFor(q,c,m)
    const conflict=room.todo.length>0||room.time.left<(s.opened?120:segment.seconds+120)||segment.seconds>(room.minutes*60-120)
    const validDay=today===segment.day
    if(action==='periodicOpen'){
      fields(b,['id'])
      const status=summary(e)
      if(!validDay||conflict)return {...status,blocked:!validDay?today<segment.day?'future':'late':'conflict'}
      if(!s.opened){
        const seen=current.flatMap(({p,x,v})=>v.marks.filter(mark=>mark!== (x.alt?marker(x.alt.prompt):null)))
        await q.run('UPDATE study.stock SET seen=true WHERE space=$1 AND student=$2 AND allocation=$3 AND mark=ANY($4::text[])',...args,e.id,seen)
        s.opened=true;await update(q,c,e)
      }
      return {...summary(e),questions:current.map(({p,x,v})=>({key:v.lesson,subject:v.subject,skill:v.skill,prompt:x.prompt,
        passage:p.passage,options:x.options,answer:s.answers[v.lesson]??''}))}
    }
    check(b.revision===e.revision,409,'另一台设备已保存进度，请重新打开')
    if(action==='periodicSave'){
      fields(b,['id','revision','answers'])
      check(validDay&&s.opened,409,'请检查当天的测评安排')
      check(b.answers&&typeof b.answers==='object'&&!Array.isArray(b.answers),422)
      for(const [k,raw] of Object.entries(b.answers)){
        const item=current.find(x=>x.v.lesson===k)
        check(item&&typeof raw==='string',422,'只能保存本段题目')
        const answer=text(raw,120,true)
        check(!answer||!item.x.options||/^[A-D]$/.test(answer),422,'请核对选项')
        s.answers[k]=answer
      }
      return update(q,c,e)
    }
    if(action==='periodicNext'){
      fields(b,['id','revision','confirmed'])
      check(validDay&&s.opened&&b.confirmed===true&&s.index+1<p.segments.length,409,'请确认分段日期')
      s.index++;s.opened=false
      return update(q,c,e)
    }
    check(action==='paperFinish'&&b.confirmed===true,422,'请确认交卷')
    fields(b,['id','revision','request','confirmed','mode'])
    const mode=option(b.mode,['submit','early','practice'])
    check(s.opened||s.index>0,409,'测评还没有开始')
    if(mode==='submit')check(count(s)===p.items.length&&s.index===p.segments.length-1,409,'仍有空题，请补答或明确提前结束')
    s.finish=uuid(b.request);s.mode=mode
    await releaseDays(q,c,m,e,today+1)
    await update(q,c,e,true)
    return {finish:{e,items}}
  })
  const result=out.finish?await finalize(q,c,m,out.finish.e,out.finish.items):out
  if(['periodicPublish','periodicCancel','periodicMove','paperFinish'].includes(action)&&!result.replayed)await q.audit(c,action,result.id)
  return result
}
