import {learningMemory} from './memory.mjs'
import {diagnose,records} from './diagnostics.mjs'
import {chapterFor,chapterLabel,lessonsFor} from './curriculum.mjs'
import {hash} from '../db.mjs'
import {check} from '../validation.mjs'
import {localDay} from '../tutor/policy.mjs'
import {canUseLesson,currentSource} from './release.mjs'
import {revisionOf} from './support.mjs'
import {reservedDay} from './exam-guard.mjs'
import {project,groupKey,progressView} from './individual.mjs'

// Call inside scoped(). The memo belongs only to this authenticated request, never to setupStudy.
// No snapshot(), exam allocation, content preview, AI, notice or reward writes on this path.
export async function individualFor(q,c,m){
  if(!c.study?.individual)return null
  const {actor,grade}=m
  check(c.owner?c.students.some(x=>x.actor===actor&&x.grade===grade):c.actor===actor&&c.grade===grade,404,'无法查看该学生')
  const memo=c.study.projections??=new Map()
  if(memo.has(actor))return memo.get(actor)
  const args=[c.space,actor],today=localDay(c.now)
  const rows=await q.all(`SELECT id,student,grade_snapshot,created,progress,assigned_content(id) AS course FROM assignments
    WHERE space=$1 AND student=$2 ORDER BY created,id`,...args)
  const retired=new Set(rows.map(t=>t.course?.replaces).filter(Boolean))
  const trail=await q.all(`SELECT task,question,seq,entry-'answer'-'reason' AS fact FROM evidence
    WHERE space=$1 AND student=$2 AND created<=$3 ORDER BY seq`,...args,c.now)
  const facts=Map.groupBy(trail,v=>v.task+'/'+v.question)
  const tasks=[]
  for(const t of rows){
    const p=t.course
    if(!p||t.grade_snapshot!==grade||p.strand&&t.created<(c.study.since?.get(actor)??0)||retired.has(t.id)||!canUseLesson(c,p)||c.catalog&&!c.catalog.canRead(p))continue
    tasks.push({id:t.id,grade_snapshot:grade,created:t.created,student:actor,subject:p.subject,
      practiceOnly:p.practiceOnly,historyOnly:!currentSource(c,p),progress:t.progress,
      questions:p.questions.map((x,i)=>({skill:x.skill,prompt:x.prompt,
        ...(p.strand?{strand:p.strand.id,strandVersion:p.strand.revision,goal:p.strand.goal,purpose:p.strand.purpose,level:p.strand.level,method:p.strand.method,recall:p.strand.recall===true}:{}),
        origin:p.pack&&!p.targetRef?[p.pack,p.originIndex??i,p.revision??null]:null,
        history:(facts.get(t.id+'/'+i)??[]).map(e=>({...e.fact,seq:Number(e.seq)}))}))})
  }
  const slots=await q.all('SELECT * FROM study.rounds WHERE space=$1 AND student=$2',...args)
  const controls=await q.all(`SELECT kind,state FROM study.coaching WHERE space=$1 AND student=$2
    AND (kind='handled' OR kind='notice' AND local_day=$3)`,...args,today)
  const skip=await q.one('SELECT skipped FROM tutor.daily WHERE space=$1 AND student=$2 AND local_day=$3',...args,today)
  const quiet=!!skip?.skipped||controls.some(v=>v.kind==='notice'&&v.state.skip)||!!c.study.paused?.has(actor)
  const exam=!!await reservedDay(q,c,actor,today)
  const since=c.study.since?.get(actor)??0
  const plan=project({space:c.space,student:actor,grade,tasks,slots,since,now:c.now,quiet,exam,
    handled:controls.filter(v=>v.kind==='handled').map(v=>v.state.version)})
  plan.version=hash(JSON.stringify([plan.version,c.study.control?.revision,c.study.control?.protocol,c.study.epochs?.get(actor),trail.at(-1)?.seq,c.catalog?.tutorScope?.(grade)??c.catalog?.scope]))
  memo.set(actor,plan)
  return plan
}

export async function viewFor(q,c,m,plan,subject=''){
  const rows=await q.all(`SELECT subject,detail,revision FROM study.lessons WHERE space=$1 AND student=$2 AND grade=$3
    ORDER BY updated,id`,c.space,m.actor,m.grade)
  const original=l=>{
    const p=c.studyPacks.get(l.detail.pack)
    return p&&p.grade===m.grade&&p.subject===l.subject&&revisionOf(p)===l.detail.mappedRevision?p.questions[l.detail.index]:null
  }
  const lessons=rows.filter(l=>!l.detail.key||original(l))
  const view=progressView(plan,lessons,l=>{
    const x=original(l)
    return x?{key:groupKey(m.grade,l.subject,x),origin:[l.detail.pack,l.detail.index,c.studyPacks.get(l.detail.pack).revision??null]}:null
  },subject)
  const bank=c.study.gradeBank?.()
  if(bank){
    const scope=await q.one('SELECT revision,policy FROM study.grade_scope WHERE space=$1 AND student=$2 AND grade=$3',c.space,m.actor,m.grade)
    if(scope&&scope.policy.epoch===(c.study.epochs.get(m.actor)??null)){
      const links=await lessonsFor(q,c,m)
      const checks=await records(q,c,m)
      const memory=learningMemory(plan,bank,scope.policy,links,null,subject)
      for(const s of memory.subjects){
        const part=view.subjects.find(x=>x.name===s.name)
        // A family report shows observations, never a child's saved style preference.
        const {total,week,previous,month,outcomes,due}=s
        part.memory={total,week,previous,month,outcomes,due,topics:[]}
      }
      for(const t of bank.topics.values()){
        const part=view.subjects.find(s=>s.name===t.subject)
        if(!part||t.grade!==m.grade||scope.policy.approved[t.id]!==t.revision)continue
        const g=plan.groups.get(groupKey(t.grade,t.subject,{strand:t.id,strandVersion:t.revision}))
        const done=!!g?.points.some(z=>z.current&&!z.pending&&z.p.result==='correct')
        const chapter=chapterFor(scope.policy,t,links)
        if(scope.policy.chapters?.[t.id]&&!chapter)continue
        const record=memory.topics.get(t.id)
        if(record?.history.length)part.memory.topics.push({skill:t.skill,state:record.state,next:record.next,last:record.last})
        const d=diagnose(t,g,scope.policy,checks,bank)
        if(d?.title)(part.checks??=[]).push({skill:t.skill,focus:d.focus,detail:d.detail,report:d.report,guide:d.guide||d.title})
        part.course.push({title:t.skill,unit:chapter?chapterLabel(chapter):'分级练习',done,verified:!!g?.mastered,linked:true})
        if(done)part.completed++
        else if(!part.nextLesson&&!g?.mastered)part.nextLesson=t.skill
      }
      view.version=hash(JSON.stringify([view.version,scope.revision,bank.version,checks.map(x=>x.request)]))
    }
  }
  view.version=hash(JSON.stringify([view.version,subject,lessons.map(l=>l.revision)]))
  return view
}
export async function learnerPlan(q,c,student){
  const m=c.owner?c.students.find(v=>v.actor===student):{actor:c.actor,grade:c.grade}
  check(m&&m.actor===student,404,'无法查看该学生')
  return individualFor(q,c,m)
}
