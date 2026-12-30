import {hash,id,scoped,day} from '../db.mjs'
import {check,uuid} from '../validation.mjs'
import {fields,localDay} from '../tutor/policy.mjs'
import {learn} from '../learning.mjs'
import {memberFor} from './index.mjs'
import {groupKey} from './individual.mjs'
import {individualFor} from './profile.mjs'
import {settingsFor,tasksFor,usageTime,obligations} from './paper.mjs'
import {budgetFor} from './time.mjs'
import {claimedDay} from './exam-guard.mjs'
import {hold} from './release.mjs'
import {bindTopic,chapterFor,chapterLabel,lessonsFor,grantFor} from './curriculum.mjs'
import {methodFor} from './method.mjs'
import {learningMemory} from './memory.mjs'
import {levels,rankPool,strategy} from './adapt.mjs'
import {supplementAction,canGenerate,requestStage,finishStage} from './supplements.mjs'
import {saveChecks,inspectChecks,records,quickCheck,diagnose,tailor,routeWeakness} from './diagnostics.mjs'
import {marker,shapeOf} from './support.mjs'
import {supplyFor,bindSupply} from './supply.mjs'
import {reasoningSource} from './reasoning.mjs'
import {loadReasonPolicy,permission,controls,setControls,bindFirstSelection} from './reason-policy.mjs'
import {reviewed} from './proven.mjs'
import {guide,guideRows,analyze,applyCause} from './guidance.mjs'
import {prepareLessons} from './preparation.mjs'
import {saveAllowance} from './auto-budget.mjs'
import {nextPlan,findBest,unseen,lessonPlan,channel} from './finder.mjs'
import {blockedFor} from './pool.mjs'
import {chooseSlots,purposes} from './verification.mjs'
import {trackGaps,blockRemoved,closeGap} from './verification-gaps.mjs'

const fingerprint=data=>hash(JSON.stringify(data))
const ref=(c,m)=>[c.space,m.actor,m.grade]
const epoch=(c,m)=>c.study.epochs?.get(m.actor)??null
const ticket=(c,m,bank,row)=>fingerprint([c.stamp,...ref(c,m),epoch(c,m),bank.version,bank.supply.version,row.revision])
const weekdays=['日','一','二','三','四','五','六']
const slots=new Set(['manual','self','daily','weekly'])
const readPolicy=(q,c,m)=>q.one('SELECT revision,policy FROM study.grade_scope WHERE space=$1 AND student=$2 AND grade=$3',...ref(c,m))
const validTopic=(bank,m,key)=>bank.topics.get(key)?.grade===m.grade
const eligible=(policy,t)=>policy?.approved?.[t.id]===t.revision
const groupFor=(plan,t)=>plan.groups.get(groupKey(t.grade,t.subject,{strand:t.id,strandVersion:t.revision}))

async function save(q,c,m,bank,old,b){
  fields(b,['student','version','grade','topics','schedule','weekday','confirmed'])
  check(c.owner&&b.confirmed===true)
  check(m.grade===b.grade&&b.version===old.version,409,'孩子或范围已变化，请刷新')
  check(slots.has(b.schedule)&&Number.isInteger(b.weekday)&&b.weekday>=0&&b.weekday<=6,422)
  check(Array.isArray(b.topics)&&b.topics.length<=60&&(b.topics.length||b.schedule==='manual'),422,'请先选择已学知识点')
  const approved={},chapters={},grants={},checks={},supply={}
  for(const item of b.topics){
    check(item&&validTopic(bank,m,item.id)&&!approved[item.id],422)
    const t=bank.topics.get(item.id)
    check(eligible(old.policy,t)||item.ticket===ticket(c,m,bank,t),409,'请先审看本版练习')
    const prev=chapterFor(old.policy,t,old.lessons)
    check(item.chapter!==undefined||!old.policy.chapters?.[t.id]||prev,409,'请重新关联课时')
    const chapter=bindTopic(item.chapter,t,old.lessons,prev)
    if(chapter)chapters[t.id]=chapter
    grants[t.id]=grantFor(old.policy,t,chapter)
    const allowed=saveChecks(t,old.policy,grants[t.id],item,item.ticket===ticket(c,m,bank,t))
    if(allowed)checks[t.id]=allowed
    const bound=bindSupply(supplyFor(old,t,c,m),t,grants[t.id],item,item.ticket===ticket(c,m,bank,t))
    if(bound)supply[t.id]=bound
    approved[t.id]=t.revision
  }
  const revision=id(),policy={approved,chapters,grants,checks,supply,epoch:epoch(c,m),schedule:b.schedule,weekday:b.weekday}
  await q.run(`INSERT INTO study.grade_scope VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(space,student,grade) DO UPDATE SET revision=excluded.revision,policy=excluded.policy,updated=excluded.updated`,
    ...ref(c,m),revision,JSON.stringify(policy),c.now)
  await blockRemoved(q,c,m,approved)
  return {revision}
}

function evidence(plan,t){
  const g=groupFor(plan,t)
  // A previous homework mistake with exactly this skill is a priority signal only.
  // It cannot grant mastery, choose an unapproved lesson, or reset a seven-day clock.
  const related=[...plan.groups.values()].filter(v=>!v.strand&&v.subject===t.subject&&v.target.skill===t.skill&&v.target.current)
  const exact=t.verification?.goal?[...plan.groups.values()].filter(v=>
    !v.strand&&v.code===t.verification.goal&&v.target.current):related
  const held=exact.some(v=>v.mastered||v.due||v.target.pending||v.target.p.result==='incorrect')
  const misses=related.reduce((n,v)=>n+v.errors.size,0)
  const p=g?.practice
  const count=p?.success??0
  const at=g?.events.at(-1)?.at??0
  const assisted=g?.events.filter(e=>e.assisted).length??0
  const errors=p?.errors??0
  const priority=count===1?0:errors||misses||assisted?1:count===0&&g?2:3
  const status=held?'先按原任务进度跟进':p?.status??(misses?'近期有同考点首错':'尚未练习')
  const why=count===1?'隔周换题，检查能否独立完成':errors>1?'不同题目多次首错，先换情境':
    errors?'订正后换题巩固':assisted?'上次借助提示，这次先独立试':misses?'近期作业有同考点首错':'已确认学过，先做一次诊断'
  return {held,status,errors,assisted,misses,count,at,next:p?.next??null,why,priority,
    blocked:held||!!p?.blocked||!!g?.stopped||!!g?.mastered}
}
export function selectPractice(rows,mode,room){
  const candidates=rows.filter(x=>x.allowed&&!x.blocked&&x.remaining&&!x.deferTo)
    .filter(x=>mode==='mix'||x.unitKey===mode||mode==='weak'&&x.priority<3||x.id===mode)
    .sort((a,b)=>a.priority-b.priority||(b.errors+b.misses)-(a.errors+a.misses)||a.at-b.at||a.id.localeCompare(b.id))
  const limit=Math.min(mode==='mix'||mode.startsWith('unit-')?3:1,Math.max(0,Math.floor((room-120)/120)))
  const chosen=[]
  // Take the most urgent item first, then prefer subjects not yet represented.
  while(chosen.length<limit&&candidates.length){
    const index=candidates.findIndex(x=>!chosen.some(y=>x.subject===y.subject))
    chosen.push(candidates.splice(Math.max(0,index),1)[0])
  }
  return chosen
}

async function compute(q,c,m,bank,scope,mode){
  const plan=await individualFor(q,c,m),today=localDay(c.now)
  const p=await settingsFor(q,c,m)
  check(typeof mode==='string',422)
  const revisit=mode.startsWith('recall-')?mode.slice(7):null
  if(revisit!==null)check(c.owner,403,'回访需由家长单独确认')
  const preference=await methodFor(q,c,m,p)
  const memory=learningMemory(plan,bank,scope.policy,scope.lessons,preference)
  const {list,rows:all}=await tasksFor(q,c,m)
  const items=obligations(list.filter(t=>t.grade_snapshot===m.grade),c.now,plan)
  const time=budgetFor(p.minutes,await usageTime(q,c,m),items)
  const issued=await q.one('SELECT id,request,version,grade FROM study.papers WHERE space=$1 AND student=$2 AND local_day=$3',c.space,m.actor,today)
  const marks=new Set((await q.all('SELECT mark FROM study.stock WHERE space=$1 AND student=$2',c.space,m.actor)).map(v=>v.mark))
  const shapes=new Set()
  for(const a of all)for(const x of a.course?.questions??[]){
    shapes.add(shapeOf(x.prompt))
    if(x.alt)shapes.add(shapeOf(x.alt.prompt))
  }
  for(const {prompt} of await q.all("SELECT entry->>'prompt' AS prompt FROM variants WHERE space=$1 AND student=$2",c.space,m.actor))
    if(prompt)shapes.add(shapeOf(prompt))
  const tagged=[...bank.topics.values()].filter(t=>t.grade===m.grade)
  const blocked=await blockedFor(q,c,m.actor,tagged.flatMap(t=>t.items.map(x=>({...x,grade:m.grade}))),null)
  const additions=await q.all(`SELECT topic,request,grant_id,state,item,level FROM study.grade_supplements
    WHERE space=$1 AND student=$2 AND grade=$3 AND state IN ('approved','draft','request') ORDER BY created,request`,...ref(c,m))
  reviewed(additions,scope.rights)
  const results=await records(q,c,m)
  const replies=await guideRows(q,c,m)
  const choices=new Map(),pools=new Map(),topics=[]
  for(const t of bank.topics.values()){
    if(t.grade!==m.grade)continue
    const chapter=chapterFor(scope.policy,t,scope.lessons)
    const stale=!!scope.policy.chapters?.[t.id]&&!chapter
    const allowed=eligible(scope.policy,t)&&!stale
    const unitKey=chapter?'unit-'+fingerprint([t.subject,chapter.edition,chapter.term,chapter.unit,chapter.sha??null]):null
    if(!allowed&&!c.owner)continue
    const {held,...detail}=evidence(plan,t)
    const record=memory.topics.get(t.id)
    const advice=record?.advice??memory.subjects.find(s=>s.name===t.subject)?.advice
    // A confirmed lapse takes priority over routine practice. Never displace a due
    // seven-day verification or the S11 prerequisite needed for the current error.
    if(record&&record.total.relapses>record.total.recovered&&!detail.blocked&&!detail.count){
      detail.priority=0.75
      detail.why='上次回访遇到困难，换一道题重新巩固。'
    }
    const recall=!!(record?.due&&!held&&detail.count===2&&!groupFor(plan,t)?.stopped)
    const extras=allowed?additions.filter(x=>x.topic===t.id&&x.grant_id===scope.policy.grants?.[t.id]):[]
    const added=extras.filter(x=>x.state==='approved'&&(!x.item.autoProof||detail.count===0&&!recall)).map(({item})=>{
      const {autoProof,...question}=item
      return question
    })
    const group=groupFor(plan,t)
    // Family-approved AI supplements cannot stand in for reviewed verification items.
    const slots=t.verification?chooseSlots(t,detail,group,blocked,recall):null
    const supply=allowed&&!slots?supplyFor(scope,t,c,m):null
    const fresh=supply?unseen(supply.items,blocked).filter(x=>!shapes.has(shapeOf(x.prompt))):[]
    const variants=supply?.enabled?fresh:[]
    const pool=slots?slots.items:unseen([...t.items,...added,...variants],blocked)
      .filter(x=>!marks.has(marker(x.prompt))&&!shapes.has(shapeOf(x.prompt)))
    const verification=slots?{stage:slots.stage,reason:slots.reason,note:slots.note,revision:t.revision}:
      detail.count===1?{stage:'verify',reason:pool.length?null:'seen',revision:t.revision,
        note:pool.length?'验证时会换一道没做过的题。':'新题不足，保留第一次独立答对的记录。'}:null
    const diagnosis=allowed?diagnose(t,group,scope.policy,results,bank):null
    pools.set(t.id,pool)
    const followup=recall&&revisit===t.id
    const base=tailor(strategy(group,detail,t.subject,advice),diagnosis)
    const cause=allowed&&!slots?analyze(group,diagnosis,replies,scope.policy.grants?.[t.id],c.now):null
    const approach=slots?base:applyCause(nextPlan(group,c.now,detail,base,diagnosis),cause,diagnosis)
    if(cause?.turns&&detail.priority===1&&!detail.blocked)detail.priority=.95
    if(approach.pace==='focus'&&!detail.blocked&&detail.priority===1)detail.priority=.9
    const {hint,...adaptive}=followup?
      {...approach,method:'recall',target:2,advice:'用一道新题看看是否还记得，不自动追加练习。',hint:''}:approach
    const {item,stock}=findBest(pool,adaptive,group,c.now,parseInt(fingerprint([m.actor,t.id,detail.at]).slice(0,8),16))
    if(diagnosis?.guide&&!detail.blocked)detail.why=diagnosis.guide
    if(slots&&slots.stage&&!detail.blocked)detail.why=purposes[slots.stage]+' · '+detail.why
    if(followup)detail.why=adaptive.advice
    if(item)choices.set(t.id,hint?{...item,hint:hint+' '+item.hint}:item)
    const target=adaptive.target,needed=stock[target-1]<2&&detail.count!==2
    topics.push({id:t.id,skill:t.skill,subject:t.subject,allowed,...detail,...(record?{memory:record,...(c.owner?{recall}:{})}:{}),remaining:pool.length,adaptive,diagnosis,
      ...(cause?{cause}:{}),...(verification?{verification}:{}),...(slots?{controlled:true}:{}),
      unitKey,chapterName:chapterLabel(chapter),level:item?.level??null,stock,
      ...(c.owner?{cooling:!!(!held&&!group?.stopped&&detail.blocked&&detail.count===0&&detail.next>c.now&&detail.next<=c.now+day),
        supply:supply?{enabled:supply.enabled,match:fresh.some(x=>x.level===target),available:fresh.length,remaining:variants.length}:null,
        source:item?channel(item):null,chapter,reference:t.reference,stale,needed:allowed&&needed,
        needsSave:allowed&&!scope.policy.grants?.[t.id],pending:extras.filter(x=>x.state==='draft').length,added:extras.filter(x=>x.state==='approved').length,
        refill:!slots&&allowed&&!!scope.policy.grants?.[t.id]&&canGenerate(c)&&!plan.quiet&&!plan.exam&&detail.count!==2}:{} )})
  }
  check(['mix','weak'].includes(mode)||topics.some(t=>(t.id===mode||t.id===revisit||t.unitKey&&t.unitKey===mode)&&t.allowed),422,'请重新选择知识点')
  routeWeakness(topics,bank,mode)
  for(const row of topics.filter(t=>t.foundation)){
    const plan={...row.adaptive,target:1,method:'foundation',advice:row.why}
    const picked=rankPool(pools.get(row.id),plan,parseInt(fingerprint([m.actor,row.id,row.at]).slice(0,8),16))
    choices.set(row.id,{...picked.item,hint:'先找出这道题用到的基础规则。'+picked.item.hint})
    row.level=picked.item.level
    row.adaptive=plan
    if(c.owner)row.needed=row.stock[0]<2
  }
  const scheduled=scope.policy.schedule
  const used=await claimedDay(q,c,m.actor,today)||await q.one(`SELECT 1 FROM evidence WHERE space=$1 AND student=$2 AND created>=$3 AND entry->>'action'='submit'
    UNION ALL SELECT 1 FROM study.coaching WHERE space=$1 AND student=$2 AND local_day=$4 AND kind IN ('support','transfer') LIMIT 1`,c.space,m.actor,today*day-28800000,today)
  // This is a single explicit request. Never unblock a mastered topic in the candidate pool.
  const picked=revisit===null?selectPractice(topics,mode,time.left):
    topics.filter(t=>t.allowed&&t.id===revisit&&t.recall&&t.remaining)
  const reason=issued?'issued':!topics.some(t=>t.allowed)?'unconfirmed':!c.study.papersOn||plan.quiet?'paused':plan.exam?'exam':
    items.length?'existing':used?'finished':time.left<240?'time':!picked.length?'none':'ready'
  const selected=reason==='ready'?(picked[0]?.adaptive.pace==='focus'?picked.slice(0,1):picked):[]
  const teaching=lessonPlan(topics,selected,reason)
  const version=fingerprint(['supply-v1',scope.version,plan.version,mode,today,p.revision,preference?.version,reason,results.map(r=>r.request),replies.map(r=>r.request),additions.filter(x=>x.state==='approved').map(x=>x.request),selected.map(t=>[t.id,choices.get(t.id).position,t.level,t.adaptive.method])])
  if(c.owner&&mode==='mix'&&teaching.proposal?.via==='model')
    teaching.proposal.token=fingerprint([version,teaching.need,teaching.proposal.topic])
  const stage=c.study.control.stage
  const view={student:m.actor,grade:m.grade,memory:memory.subjects,scopeVersion:scope.version,version,topics,mode,stage,schedule:scheduled,
    teaching:c.owner?teaching:{note:teaching.note,focus:teaching.focus,limit:teaching.limit},
    ...(c.owner?{lessons:scope.lessons,ai:canGenerate(c),supplyError:!!scope.supply.invalid}:{}),
    weekday:scope.policy.weekday,weekdayName:weekdays[scope.policy.weekday],reason,issued:issued?.grade===m.grade?issued.id:null,
    canPublish:c.owner?!c.study.control.silent:c.study.control.live&&scheduled==='self',
    minutes:time.minutes,seconds:selected.length*120,
    selected:selected.map(t=>({id:t.id,subject:t.subject,skill:t.skill,why:t.why,chapter:t.chapterName,
      level:levels[t.level],method:t.adaptive.advice,adjusted:t.level!==t.adaptive.target,verification:t.count===1}))}
  return {view,issued,chosen:selected.map(t=>({topic:bank.topics.get(t.id),item:choices.get(t.id),checking:t.diagnosis?.enabled===true,method:t.adaptive.method,chapter:t.chapterName,verify:t.count===1}))}
}

async function prepare(q,c,m,bank,action,b,automatic,reasonPolicy){
  const stored=await readPolicy(q,c,m)
  const policy=stored?.policy.epoch===epoch(c,m)?stored.policy:{approved:{},schedule:'manual',weekday:6}
  const lessons=await lessonsFor(q,c,m)
  const scopeVersion=revision=>fingerprint([...ref(c,m),epoch(c,m),bank.version,bank.supply.version,revision,c.study.control.revision,lessons.map(x=>x.revision)])
  const version=scopeVersion(stored?.revision??null)
  const scope={version,policy,lessons,supply:bank.supply}
  scope.rights=permission(c,m,scope,reasonPolicy)
  if(action==='gradeReasonSettings')return setControls(q,c,m,scope,b,reasonPolicy)
  if(action==='gradePrepare'){
    const data=await prepareLessons(q,c,m,bank,scope,b,compute)
    if(c.owner&&!c.demo)data.reasoning=await controls(q,c,m,scope,reasonPolicy)
    return data
  }
  if(action==='gradeBudget')return saveAllowance(q,c,m,scope,b)
  if(action==='gradeGuide'||action==='gradeTurn'||action===reasoningSource)return guide(q,c,m,scope,bank,action,b,await individualFor(q,c,m))
  if([requestStage,finishStage,'gradeDrafts','gradeReview'].includes(action)){
    check(c.owner)
    const row=bank.topics.get(b.topic)
    check(row&&!row.verification&&row.grade===m.grade&&eligible(policy,row)&&policy.grants?.[row.id]&&b.version===version,409,'范围已更新，请重新保存已学范围')
    const {view}=await compute(q,c,m,bank,scope,'mix')
    if((action===requestStage||action===finishStage)&&b.recommendation!==undefined){
      const proposal=view.teaching.proposal
      check(proposal?.via==='model'&&proposal.topic===row.id&&proposal.token===b.recommendation,409,'补题建议已变化，请重新查看题源与计划')
    }
    return supplementAction(q,c,m,bank,row,scope,view.topics.find(t=>t.id===row.id),action,b)
  }
  if(action==='gradeCheck'||action==='gradeRespond')return quickCheck(q,c,m,scope,bank,action,b,await individualFor(q,c,m))
  if(action==='gradeScope'){
    const saved=await save(q,c,m,bank,scope,b)
    if(b.topics.length)await bindFirstSelection(q,c,m,scope,reasonPolicy,scopeVersion(saved.revision))
    return saved
  }
  if(action==='gradeInspect'){
    fields(b,['student','topic'])
    check(c.owner&&validTopic(bank,m,b.topic))
    const t=bank.topics.get(b.topic)
    const extra=supplyFor(scope,t,c,m)
    return {ticket:ticket(c,m,bank,t),
      variants:extra?.items.map(x=>({level:levels[x.level],prompt:x.prompt,options:x.options,
        answer:x.rule.answer,explanation:x.explanation,steps:x.steps}))??[],checks:inspectChecks(t,bank),hint:t.hint,
      ...(t.verification?.goal?{prerequisite:t.verification.prerequisite}:{}),
      items:t.items.filter(x=>!t.verification||t.verification.slots?.[x.position]?.state==='active')
        .map(x=>({level:levels[x.level],prompt:x.prompt,options:x.options,answer:x.rule.answer,explanation:x.explanation,
          ...(t.verification?{purpose:purposes[t.verification.slots[x.position].purpose]}:{})}))}
  }
  check(['gradePreview','gradePublish'].includes(action),404)
  fields(b,action==='gradePreview'?['student','mode']:['student','mode','request','version','confirmed'])
  const result=await compute(q,c,m,bank,scope,b.mode??'mix')
  if(action==='gradePreview'){
    if(automatic&&!c.owner){
      const {topics,reason}=result.view
      await trackGaps(q,c,m,topics,reason)
      if(reason==='ready'&&result.view.schedule==='self'){
        for(const t of result.view.selected)if(t.verification)
          await q.run("INSERT INTO study.coaching VALUES($1,$2,$3,$4,'trialOffer',$5,$6) ON CONFLICT DO NOTHING",
            c.space,m.actor,t.id,localDay(c.now),'{}',c.now)
      }
      if(['time','existing','issued','finished','exam','paused'].includes(reason)){
        for(const t of topics)if(t.allowed&&t.count===1&&t.next&&t.next<=c.now)
          await q.run("INSERT INTO study.coaching VALUES($1,$2,$3,$4,'trialDelay',$5,$6) ON CONFLICT DO NOTHING",
            c.space,m.actor,t.id,localDay(c.now),JSON.stringify({reason}),c.now)
      }
    }
    return result.view
  }
  const {view,issued}=result
  check(b.confirmed===true&&(view.canPublish||automatic&&!c.owner&&c.study.control.live),403,'请由家长确认本次练习')
  uuid(b.request)
  if(issued?.request===b.request&&issued.version===b.version&&issued.grade===m.grade)return {id:issued.id,replayed:true}
  check(view.reason==='ready'&&view.version===b.version&&result.chosen.length,409,'范围、进度或今日任务已更新，请重新预览')
  const occupied=await q.one('SELECT id FROM study.papers WHERE space=$1 AND student=$2 AND request=$3',c.space,m.actor,b.request)
  check(!occupied,409,'该确认编号已用过')
  return result
}
export async function gradeCall(q,c,action,b,automatic=false){
  check(c.study?.individual&&c.kind==='family'&&!c.study.online&&c.study.gradeBank,404,'分级练习未启用')
  const m=memberFor(c,b),base=c.study.gradeBank()
  check(base,409,'题库已更新或不可用，请重新打开')
  const bank={...base,supply:c.study.gradeBank.supply(base)}
  const limited={...c,students:[m]}
  const reasonPolicy=await loadReasonPolicy(q,c,m)
  const result=await scoped(q,limited,()=>prepare(q,c,m,bank,action,b,automatic,reasonPolicy))
  if(action==='gradeBudget')await q.audit(c,b.enabled?'grade.budget.enabled':'grade.budget.disabled',m.actor)
  if(action==='gradeReview')await q.audit(c,'grade.'+b.decision,m.actor)
  if(action==='gradeScope')await q.audit(c,'grade.scope',m.actor)
  if(action==='gradeReasonSettings')await q.audit(c,'grade.reason.settings',m.actor)
  if(action===finishStage&&result.state==='approved')await q.audit(c,'grade.auto.reviewed',m.actor)
  if(!result?.chosen)return result
  const principal=c.owner?c.actor:(await q.one("SELECT actor FROM members WHERE space=$1 AND role='owner' AND revoked IS NULL",c.space))?.actor
  check(principal&&bank.version===c.study.gradeBank()?.version&&bank.supply.version===c.study.gradeBank.supply(base).version,409,'私有题库已更新')
  const service={...limited,owner:true,actor:principal}
  const paper=id(),parts=[]
  for(const {topic,item,verify,method,chapter,checking} of result.chosen){
    const strand={id:topic.id,revision:topic.revision,verify,checking,level:item.level,method,chapter,source:channel(item),
      ...(method==='recall'?{recall:true}:{})}
    if(topic.verification){
      const slot=topic.verification.slots?.[item.position]
      check(slot?.state==='active'&&verify===(slot.purpose==='verify'),409,'验证题用途已更新')
      Object.assign(strand,{goal:topic.verification.goal,purpose:slot.purpose,slot:item.position,review:slot.review})
    }
    const cue=checking&&topic.checks?.cues.find(x=>x.index===item.position)
    if(cue)strand.cue=cue
    const course={title:(strand.recall?'记忆回访':verify?'换题验证':'分级练习')+' · '+topic.skill,strand,subject:topic.subject,questions:[item],paper}
    await scoped(q,service,async()=>{
      await hold(q,c,m.actor,[{marks:[marker(item.prompt)]}],paper)
      await closeGap(q,c,m,topic)
    })
    const issued=await learn(q,service,'assign',{students:[m.actor],request:id()},course)
    parts.push({task:issued.results[0].id,seconds:120,topic:topic.id,revision:topic.revision,level:item.level,method})
  }
  await scoped(q,service,()=>q.run(`INSERT INTO study.papers(space,student,id,local_day,request,version,issued,grade,parts)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,c.space,m.actor,paper,localDay(c.now),b.request,result.view.version,c.now,m.grade,JSON.stringify(parts)))
  await q.audit(c,'grade.published',paper)
  c.study.projections?.delete(m.actor)
  return {id:paper}
}

// Only the student's first visit may turn an approved schedule into a paper.
export async function automaticGrade(q,c,m,observe=()=>{}){
  if(!c.study.gradeBank?.()||!c.study.control.live)return false
  const saved=await scoped(q,c,()=>readPolicy(q,c,m))
  const p=saved?.policy
  if(!p||p.epoch!==epoch(c,m))return false
  if(!['daily','weekly'].includes(p.schedule)){
    if(Object.keys(p.approved).length)observe(await gradeCall(q,c,'gradePreview',{mode:'mix'},true))
    return false
  }
  if(p.schedule==='weekly'&&(localDay(c.now)+4)%7!==p.weekday)return false
  const mode=p.schedule==='daily'?'weak':'mix'
  let preview=await gradeCall(q,c,'gradePreview',{mode},true)
  if(mode==='weak'&&preview.reason==='none'){
    const mix=await gradeCall(q,c,'gradePreview',{mode:'mix'})
    const row=mix.selected[0]
    if(row)preview=await gradeCall(q,c,'gradePreview',{mode:row.id})
  }
  observe(preview)
  if(preview.reason!=='ready')return false
  await gradeCall(q,c,'gradePublish',{mode:preview.mode,request:id(),version:preview.version,confirmed:true},true)
  return true
}
