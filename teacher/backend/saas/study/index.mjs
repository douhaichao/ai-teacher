import {workshopFor,workshopList} from './workshops.mjs'
import {fieldAction,fieldList} from './fieldwork.mjs'
import {lessonGuide} from './coaching.mjs'
import {gradeReader} from './grade-bank.mjs'
import {confirmedTopics} from '../authoring/topics.mjs'
import {coverage,targets} from './coverage.mjs'
import {hash,id,scoped} from '../db.mjs'
import {active,check,option,text,uuid} from '../validation.mjs'
import {localDay} from '../tutor/policy.mjs'
import {revisionOf,signals,setConsent,modelKey} from './support.mjs'
import {learn,content} from '../learning.mjs'
import {protectedWork} from './exam-guard.mjs'
import {sources,prepareFile,storeFile,pageFor,clipAction} from './materials.mjs'
import {mapping,available,releaseFor,roles} from './release.mjs'

export function setupStudy(options,library,papers,online){
  return options?{online,library,papers,rounds:new Map(),
    pageResolver:!online&&options.individual&&typeof options.pageResolver==='function'?options.pageResolver:null,
    localSupplement:!online?options.localSupplement:null,
    gradeBank:!online&&options.gradeBank?gradeReader(options.gradeBank):null,
    guardOnly:options.guardOnly===true,individual:!online&&options.personalized===true&&options.individual===true&&options.newRounds!==false,
    personalized:(!online||options.publicApproved===true&&options.spaces instanceof Set)&&options.personalized===true,
    blockedCards:options.blockedCards,allowedCodes:options.allowedCodes,validUntil:options.validUntil,
    stockObserver:!online&&typeof options.stockObserver==='function'?options.stockObserver:null,
    python:options.python??process.env.FAMILY_PDF_PYTHON??'python',
    periodic:options.periodic!==false,model:options.model,coaching:options.coaching!==false,papersOn:options.papersOn!==false,newRounds:options.newRounds!==false,release:options.release,spaces:options.spaces}:null
}
export function enableStudy(c,config){
  if(!config||c.demo||!c.period||config.validUntil<=c.now||config.spaces&&!config.spaces.has(c.space))return
  c.study={...config,individual:config.individual&&c.kind==='family',sourceConfig:config,allowModel:!!(c.kind==='family'&&config.model?.enabled&&config.model?.verifiedRates&&config.model.spaces?.has(c.space)&&typeof config.model.send==='function')}
}
export function memberFor(c,b){
  active(c)
  check(c.study,404,'此功能未开启')
  if(!c.owner){
    check(!b.student||b.student===c.actor,404,'无法查看该学生')
    return {grade:c.grade,actor:c.actor}
  }
  const m=c.students.find(s=>s.actor===b.student)
  check(m,404,'无法查看该学生')
  return m
}
export async function authorizeFile(q,c,b){
  check(c.owner&&c.study&&!c.study.online)
  active(c)
  const source=b.reference?(await sources(q,c)).find(x=>x.id===b.reference):null
  check(!b.reference||source,404,'不可用的资料引用')
  const existing=await scoped(q,c,()=>q.all('SELECT digest FROM study.materials WHERE space=$1',c.space))
  return async()=>({actor:c.actor,space:c.space,file:await prepareFile(c,b,existing.map(x=>x.digest),source)})
}
function catalogOptions(packs,grade,groups){
  const options=new Map()
  for(const p of packs.values())if(p.grade===grade)p.questions.forEach((x,i)=>{
    const key=modelKey(p,i)
    const reviewed=groups.find(g=>g.origin===key&&g.subject===p.subject&&g.grade===grade)
    options.set(key,{key,pack:p.pack,mappedRevision:revisionOf(p),subject:p.subject,skill:x.skill,
      title:p.title,topic:p.subject==='数学'?mapping(grade,p.subject,x.prompt):reviewed?.topic??null,index:i})
  })
  return options
}
export async function scope(q,c,m,packs,epoch){
  const groups=releaseFor(c),options=catalogOptions(packs,m.grade,groups),today=localDay(c.now)
  const args=[c.space,m.actor,m.grade]
  const rows=await q.all(`SELECT id,subject,detail,revision,source FROM study.lessons
    WHERE space=$1 AND student=$2 AND grade=$3 ORDER BY updated DESC,id`,...args)
  const lessons=rows.filter(r=>!r.detail.key||options.has(r.detail.key)).map(r=>({...r,detail:{...r.detail,topic:options.get(r.detail.key)?.topic??null}}))
  const choice=await q.one('SELECT selection,version FROM study.choices WHERE space=$1 AND student=$2 AND grade=$3 AND today=$4',...args,today)
  const selected=lessons.filter(r=>choice&&choice.selection.epoch===epoch&&choice.selection[r.id]===r.revision).map(x=>x.id)
  const version=hash(JSON.stringify([...args,epoch,today,groups.map(g=>g.watermark),[...options.keys()],lessons.map(r=>r.revision),choice?.version]))
  return {lessons,selected,chosen:!!choice,version,options,today,unavailable:rows.length-lessons.length}
}
function detailFor(b,options){
  const subject=option(b.subject,['数学','语文','英语'])
  const mapped=b.key?options.get(b.key):null
  check(!b.key||mapped&&mapped.subject===subject,422,'请重新选择本年级、本学科的考点')
  const skill=mapped?.skill??text(b.skill,60)
  const edition=text(b.edition??'',60,true)
  const term=edition?option(b.term,['上册','下册','全册']):null
  const unit=edition?text(b.unit,60):null
  const lesson=text(b.lesson||skill,80)
  const prerequisite=text(b.prerequisite??'',80,true)
  return {subject,detail:{...(mapped??{}),skill,edition,term,unit,lesson,prerequisite}}
}
async function saveLesson(q,c,m,b,current){
  check(c.owner&&b.confirmed===true,403,'请确认学生已经学过')
  const {subject,detail}=detailFor(b,current.options)
  if(b.workshop){
    check(c.study.individual&&b.workshopConfirmed===true,422,'请单独确认已学过这个示范点')
    detail.workshop=workshopFor(m.grade,subject,b.workshop).id
  }
  const source=b.source?uuid(b.source):null
  if(source){
    const doc=await q.one('SELECT pages FROM study.materials WHERE space=$1 AND id=$2',c.space,source)
    check(doc&&Number.isInteger(b.page)&&b.page>=1&&b.page<=doc.pages,422,'请核对来源页码')
    detail.page=b.page
  }
  const previous=b.id?current.lessons.find(x=>x.id===uuid(b.id)):null
  check(!b.id||previous,409,'原课时已变化')
  const same=current.lessons.find(x=>x.subject===subject&&x.source===source&&
    ['edition','unit','term','lesson','skill','key','page','workshop'].every(k=>x.detail[k]===detail[k]))
  if(same&&same.id!==previous?.id)return {id:same.id,replayed:true}
  const key=previous?.id??id(),revision=id()
  const record=()=>q.run(`INSERT INTO study.lesson_versions (space,student,id,grade,subject,source,detail,updated,revision)
    SELECT space,student,id,grade,subject,source,detail,updated,revision FROM study.lessons
    WHERE space=$1 AND student=$2 AND id=$3 ON CONFLICT DO NOTHING`,c.space,m.actor,key)
  if(previous){
    await record()
    await q.run('DELETE FROM study.clips WHERE space=$1 AND student=$2 AND lesson=$3',c.space,m.actor,key)
  }
  await q.run(`INSERT INTO study.lessons VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT(space,student,id) DO UPDATE SET subject=excluded.subject,source=excluded.source,
      detail=excluded.detail,updated=excluded.updated,revision=excluded.revision`,
    c.space,m.actor,key,m.grade,subject,source,JSON.stringify(detail),c.now,revision)
  await record()
  return {id:key,revision}
}
export async function lessonCall(q,c,packs,action,b,prepared){
  active(c)
  check(c.study,404,'暂未开启课程目录')
  const fileAction=['lessonUpload','lessonRemoveFile','lessonMaterials','lessonOutline','lessonPage'].includes(action)
  const m=fileAction?null:memberFor(c,b)
  if(fileAction)check(c.owner)
  const epoch=m?(await q.one("SELECT max(id) AS epoch FROM audit WHERE space=$1 AND actor=$2 AND action LIKE 'grade.changed.%'",c.space,m.actor)).epoch:null
  const references=['lessonMaterials','lessonPage','lessonSource','lessonShare'].includes(action)?await sources(q,c):[]
  if(!c.owner&&['lessonGuide','lessonExcerpt'].includes(action))check(!await protectedWork(q,c),423,'先完成独立测评。')
  const field=action.startsWith('lessonField')
  const guarded=!c.owner&&c.study.individual&&(field||action==='lessonOverview')&&await protectedWork(q,c)
  if(field)check(!guarded,423,'先完成独立测评。')
  const result=await scoped(q,m?{...c,students:[m]}:c,async()=>{
    if(action==='lessonUpload')return storeFile(q,c,prepared)
    if(action==='lessonMaterials'){
      const files=await q.all('SELECT id,title,pages,reference FROM study.materials WHERE space=$1 ORDER BY created DESC',c.space)
      return {files,references,...(!c.study.online&&c.kind==='family'?{preview:true}:{})}
    }
    if(action==='lessonPage'){
      const {digest,...v}=await pageFor(q,c,uuid(b.id),b.page,references)
      return v
    }
    if(action==='lessonOutline'){
      const file=await q.one('SELECT id,title,pages,outline FROM study.materials WHERE space=$1 AND id=$2',c.space,uuid(b.id))
      check(file,404,'资料不可用')
      return file
    }
    if(action==='lessonRemoveFile'){
      check(b.confirmed===true)
      await q.run('DELETE FROM study.materials WHERE space=$1 AND id=$2',c.space,uuid(b.id))
      return {ok:true}
    }
    if(action==='lessonConsent')return setConsent(q,c,m.actor,b)
    const current=await scope(q,c,m,packs,epoch)
    const {version,options,lessons,selected,today}=current
    if(['lessonSource','lessonShare','lessonRevoke','lessonExcerpt','lessonCandidate','lessonAssignClip'].includes(action))
      return clipAction(q,c,m,current,action,b,references)
    if(action==='lessonGuide')return lessonGuide(q,c,current,b)
    if(action==='lessonOverview'){
      const personal=await signals(q,c,m,packs)
      const base={version,grade:m.grade,selected,personal,unavailable:current.unavailable}
      if(!c.study.online&&c.kind==='family'){
        const clips=await q.all('SELECT lesson,revision,token FROM study.clips WHERE space=$1 AND student=$2',c.space,m.actor)
        base.clips=Object.fromEntries(clips.filter(x=>lessons.some(l=>l.id===x.lesson&&l.revision===x.revision)).map(x=>[x.lesson,x.token]))
      }
      if(c.study.individual&&!guarded)base.fieldwork=await fieldList(q,c,m)
      if(c.study.individual&&c.owner)base.workshops=workshopList(m.grade)
      if(!c.owner)return {...base,lessons:lessons.map(({id,detail,subject})=>({id,subject,detail:{
        skill:detail.skill,lesson:detail.lesson,...(c.study.individual&&detail.workshop?{guided:true}:{}),unit:detail.unit,edition:detail.edition,term:detail.term}}))}
      const licensed=releaseFor(c)
      const groups=await available(q,c,m,licensed)
      const plan=targets.filter(k=>k.startsWith('G'+m.grade+'-'))
      const inventory={space:coverage(licensed),student:coverage(groups,plan)}
      const stock=lessons.map(l=>{
        const group=groups.find(g=>g.topic===l.detail.topic)
        const left=group?.items.map(x=>x.role)??[]
        return {id:l.id,left:left.length,missing:roles.filter(x=>!left.includes(x)),complete:left.length===roles.length}
      })
      return {...base,inventory,stock,lessons,options:[...options.values()]}
    }
    check(b.version===version,409,'课时、授权或年级有变化，请刷新')
    if(field)return fieldAction(q,c,m,action,b)
    if(action==='lessonConfirm')return saveLesson(q,c,m,b,current)
    if(action==='lessonRemove'){
      check(c.owner)
      await q.run('DELETE FROM study.lessons WHERE space=$1 AND student=$2 AND id=$3 AND grade=$4',c.space,m.actor,uuid(b.id),m.grade)
      return {ok:true}
    }
    if(action==='lessonChoose'){
      check(!c.owner&&Array.isArray(b.selected)&&b.selected.length<=lessons.length)
      check(new Set(b.selected).size===b.selected.length,422,'课时重复，请刷新')
      if(!b.selected.length)await q.run(`INSERT INTO study.coaching VALUES($1,$2,'personal',$3,'notice','{"skip":true}',$4)
        ON CONFLICT(space,student,target,local_day,kind) DO UPDATE SET state=excluded.state,updated=excluded.updated`,
        c.space,m.actor,today,c.now)
      const entries=b.selected.map(key=>{
        const row=lessons.find(x=>x.id===key)
        check(row,409,'请选择已确认的课时')
        return [row.id,row.revision]
      })
      await q.run(`INSERT INTO study.choices VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT(space,student,grade) DO UPDATE SET today=excluded.today,selection=excluded.selection,version=excluded.version`,
        c.space,m.actor,m.grade,today,JSON.stringify({epoch,...Object.fromEntries(entries)}),id())
      return {ok:true}
    }
    check(false,404,'没有这个操作')
  })
  if(action==='lessonAssignClip'){
    const {approved,request,skill,ticket}=result
    const course=content({subject:'数学',title:'课时练习',questions:[{kind:'number',skill:skill.slice(0,40),prompt:approved.prompt,answer:approved.answer}]})
    // No source links or editorial solutions enter a task. The immutable snapshot is
    // permitted only for grants retaining submitted history. Replays share one key.
    const issued=await learn(q,c,'assign',{request,students:[m.actor]},{...course,pageProof:{ticket,proof:approved.proof}})
    return {id:issued.results[0].id}
  }
  if(['lessonShare','lessonRevoke','lessonConsent','lessonUpload','lessonRemoveFile','lessonRemove','lessonConfirm','lessonChoose'].includes(action)){
    await q.audit(c,action+(result.revision?'.'+result.revision:action==='lessonConsent'?'.'+b.enabled:''),result.id??(action==='lessonRemove'||action==='lessonRemoveFile'?b.id:m?.actor))
  }
  return result
}

// Resolve a versioned topic scope from the existing lesson revisions. Bindings are created by
// the trusted mapping service, never inferred from a book title, lesson name or district.
export function mappedLessonScope(record,current,member,binding){
  const {grade,actor}=member
  if(!record||!binding||!Array.isArray(binding.lessons)||binding.actor!==actor||binding.grade!==grade||binding.scopeVersion!==current.version||
    binding.mapRevision!==record?.digest)return []
  const confirmed=[]
  for(const row of current.lessons){
    const b=binding.lessons.find(x=>x.id===row.id&&x.revision===row.revision)
    if(!b||!row.detail.topic||typeof b.target!=='string'||b.target.split('@')[0]!==row.detail.topic)continue
    if(!b.special){
      const m=record.graph.alignments.find(a=>a.id===b.mapping)
      if(!m||row.detail.term!==m.term||row.detail.unit!==m.unit||
        row.detail.edition!==m.edition||row.detail.lesson!==m.lesson)continue
    }
    confirmed.push(b)
  }
  return confirmedTopics(record,{...binding,grade,revision:binding.mapRevision,confirmed,selected:current.selected})
}
