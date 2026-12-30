import {scoped,hash} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'
import {check} from '../validation.mjs'
import {protectedWork,readingLock} from './exam-guard.mjs'
import {teacherDay} from './teacher-day.mjs'
import {readingDay} from './reading-teacher.mjs'
import {settingsFor} from './paper.mjs'

// No second planner or writable copy of a task. Original job/assignment IDs
// remain the durable receipts. One space transaction coordinates both writers.
export const readingSeconds=j=>j.teacher?.cost??150+Math.ceil(60*j.size/(j.lang==='en'?12+11*j.grade:65+26*j.grade))
export async function journeyOn(q,c,student=c.actor){
  if(!c.study?.individual||c.study.online||c.kind!=='family'||!c.native_digest||c.demo||!c.period||process.env.FAMILY_JOURNEY==='off')return false
  return !!(await scoped(q,c,()=>q.one('SELECT journey FROM reader_tutor WHERE space=$1 AND student=$2',c.space,student)))?.journey
}
export function reserveReading(c,work){
  const jobs=work.jobs.filter(j=>!j.unavailable&&j.date<=work.today&&
    (!j.progress.task||j.date===work.today||j.accountedToday))
  c.journey={student:c.actor,reserved:jobs.reduce((total,j)=>total+readingSeconds(j),0)}
}
export async function ensureJourney(q,c,b,reader){
  check(!c.owner&&await journeyOn(q,c))
  check(Object.keys(b).length===0,422)
  check(!await protectedWork(q,c,true),423,'请先完成正在进行的测评。')
  let work=await reader.readingAssignments(q,c)
  if(await readingLock(q,c))return {work,follow:{resting:true},reason:'rest'}
  reserveReading(c,work)
  const day=await readingDay(q,c,reader.gradeShelf(c.grade),typeof reader.sender(c)==='function',false)
  if(day.job)work=await reader.readingAssignments(q,c)
  reserveReading(c,work)
  const follow=await teacherDay(q,c,{})
  return {work,follow,reason:day.reason,status:day.status,issuedNow:follow.issuedNow,resting:follow.resting}
}

// The snapshot is built from the same permission-filtered view as the desk.
// Only opaque original identifiers cross to the browser, never answer keys.
export async function journeySnapshot(q,c,work,tasks){
  if(!work||c.owner||!work.guides[0]?.journey)return {}
  const lock=await readingLock(q,c)
  const {minutes}=await scoped(q,c,()=>settingsFor(q,c,c))
  const list=[],waiting=[],today=work.today
  for(const j of work.jobs){
    if(j.unavailable||j.date>today||j.progress.completed||j.progress.task)continue
    const p=j.progress,independent=j.teacher?.target?.mode==='retest'&&!j.assisted
    const start=p.reached?'接着读':'开始阅读'
    const detail=p.finished?(p.quizReady?'继续答题':'开始答题'):independent?'独立复测':start
    const position=p.finished?(p.quizReady?'理解题'+(p.question!=null?' · 第 '+(p.question+1)+' 题':''):'正文已读完'):
      '第 '+(j.start+p.page-1)+' 页'+(p.part!=null?' · 第 '+(p.part+1)+' 句':'')
    const reason=independent?'七天后的新文章。请独立找出原文依据。':j.teacher?.reason||
      (j.lang==='en'?'家长指定。听一句，跟读一句，再用原文说出理由。':'家长指定。找出最能说明人物想法的句子。')
    list.push({id:j.job,action:'readStart',title:j.title,subject:j.lang==='en'?'英语':'语文',
      reason,detail,position,grade:j.grade,seconds:readingSeconds(j),size:j.size,unit:j.lang==='en'?'词':'字',
      rank:lock===j.job?0:!j.teacher?p.reached?1:2:p.reached?3:independent?4:5,date:j.date})
  }
  for(const t of tasks){
    if(t.completed||t.historyOnly||t.practiceOnly||t.exam||t.paper?.paused||t.paper?.blocked)continue
    const left=t.questions.filter((_,i)=>!['needs_review','correct'].includes(t.progress[i]?.result))
    if(t.questions.some((_,i)=>t.progress[i]?.result==='needs_review'))waiting.push(t.id)
    const answered=t.questions.filter((_,i)=>!!t.progress[i]?.result).length
    if(!left.length)continue
    const j=work.jobs.find(j=>j.job===t.reading)
    const retry=j?.progress.writing?.canRetry&&!j.unavailable
    const correcting=t.questions.some((_,i)=>t.progress[i]?.result==='incorrect')
    const id=retry?j.job:t.paper?.id??t.id
    const previous=list.find(v=>v.id===id)
    if(previous){previous.seconds+=left.length*120;continue}
    list.push({id,task:t.id,action:retry?'readStart':t.paper?'deskFolder':'deskTask',title:t.title,subject:t.subject,
      detail:correcting?'去订正':answered?'继续作业':'开始作业',position:retry?'按采分点补充答案':'还需完成 '+left.length+' 题',
      grade:t.grade_snapshot,seconds:left.length*120,
      reason:correcting?'已记入错题本。补上遗漏的步骤，整份作业达标后结算。':'先做已布置的作业，做完再安排新的练习。',
      rank:correcting?6:answered?1:2,date:String(t.created)})
  }
  list.sort((a,b)=>a.rank-b.rank||a.date.localeCompare(b.date)||a.id.localeCompare(b.id))
  const queue=lock?list.filter(v=>v.id===lock):list
  const revision=hash(JSON.stringify([today,c.grade,queue,waiting,minutes]))
  return {journey:{today,minutes,queue,waiting:waiting.length,revision,lock}}
}

export async function checkpoint(q,c,book,b){
  const r=book.job
  check(r&&r.reached&&await journeyOn(q,c),403)
  const {page,part,question,revision}=b
  check(Number.isInteger(page)&&page===r.page&&revision===(r.lesson_cursor?.revision??0)&&
    !r.answers,409,'另一台设备已更新，请重新打开作业。')
  const {pageParts}=await import('./reading-scaffold.mjs')
  check((question==null&&Number.isInteger(part)&&part>=0&&part<pageParts(book.pages[page-1],book.lang).length)||
    (part==null&&Number.isInteger(question)&&question>=0&&r.quiz&&question<r.quiz.length+Number(!!r.writing)),422,'请重新选择位置')
  const cursor={page,part,question,revision:revision+1}
  const row=await scoped(q,c,()=>q.one(`UPDATE reader_jobs SET lesson_cursor=$4::jsonb,updated=$5
    WHERE space=$1 AND student=$2 AND job=$3 AND cancelled IS NULL AND submitted IS NULL AND page=$6
    AND coalesce((lesson_cursor->>'revision')::int,0)=$7 RETURNING job`,
    c.space,c.actor,r.job,JSON.stringify(cursor),c.now,page,revision))
  check(row,409,'另一台设备已更新，请重新打开作业。')
  return cursor
}
export async function rewardReceipt(q,c,job){
  check(!c.owner&&await journeyOn(q,c))
  return scoped(q,c,async()=>{
    const r=await q.one(`SELECT j.task, b.delta FROM reader_jobs j
      JOIN assignments a ON (a.space,a.student,a.id)=(j.space,j.student,j.task)
      JOIN beans b ON (b.space,b.student,b.request)=(j.space,j.student,j.task) AND b.product='reward'
      WHERE j.space=$1 AND j.student=$2 AND j.job=$3 AND j.cancelled IS NULL AND a.completed IS NOT NULL`,c.space,c.actor,job)
    check(r,409,'作业尚未通过或奖励待确认，请稍后再看。')
    const {balance}=await q.one('SELECT sum(delta)::int AS balance FROM beans WHERE space=$1 AND student=$2',c.space,c.actor)
    return {...r,balance}
  })
}
