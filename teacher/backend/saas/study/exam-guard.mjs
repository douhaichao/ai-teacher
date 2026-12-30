import {check} from '../validation.mjs'
import {marker} from './support.mjs'

export async function readingLock(q,c){
  if(!q.examGuard||c.owner||c.role==='owner')return null
  return (await q.one('SELECT job FROM reader_jobs WHERE space=$1 AND student=$2 AND lesson_lock AND submitted IS NULL AND cancelled IS NULL',c.space,c.actor))?.job??null
}
export async function sheetLock(q,c){
  if(!q.personalGuard||c.owner||c.role==='owner')return null
  return (await q.one("SELECT id FROM family_sheets WHERE space=$1 AND student=$2 AND state='open' AND formal",c.space,c.actor))?.id??null
}
export async function protectedWork(q,c,reader=false){
  if(await sheetLock(q,c))return true
  if(!q.examGuard||c.owner||c.role==='owner')return false
  if(!reader&&await readingLock(q,c))return true
  return !!await q.one(`SELECT 1 FROM study.exams WHERE space=$1 AND student=$2 AND closed IS NULL
    AND (state->>'opened'='true' OR (state->>'index')::int>0)
    UNION ALL SELECT 1 FROM study.rounds r JOIN assignments a ON a.id=r.task AND a.space=r.space AND a.student=r.student
    WHERE r.space=$1 AND r.student=$2 AND r.exposed IS NOT NULL AND r.first_event IS NULL AND NOT r.assisted
    AND (a.progress->(r.idx::text)->>'due')::bigint=r.due AND (a.progress->(r.idx::text)->>'correction')=r.correction::text LIMIT 1`,c.space,c.actor)
}
export async function reservedDay(q,c,student,today){
  if(!q.examGuard)return null
  return q.one(`SELECT d.paper AS id,d.seconds FROM study.exam_days d
    WHERE d.space=$1 AND d.student=$2 AND d.local_day=$3`,c.space,student,today)
}
export const marksFor=p=>[p.passage,...p.questions.flatMap(x=>[x.prompt,x.alt?.prompt])].filter(Boolean).map(marker)
export async function checkOverlap(q,c,students,course){
  if(!q.examGuard||!students.length)return
  const rows=await q.all('SELECT plan FROM study.exams WHERE space=$1 AND student=ANY($2::uuid[]) AND closed IS NULL',c.space,students)
  if(!rows.length)return
  const marks=new Set(marksFor(course))
  check(!rows.some(r=>r.plan.items.some(i=>i.pack===course.pack||i.marks.some(m=>marks.has(m)))),
    409,'内容与独立测评重叠。请先交卷，或在阶段测评里明确转为练习。')
}

// An existing homework step or a voluntary diagnostic can consume the same delegated
// day as an automatically issued paper. Only return the student's own task reference.
export async function claimedDay(q,c,student,today){
  if(!c.study?.individual)return null
  return q.one(`SELECT state->>'id' AS id FROM study.coaching
    WHERE space=$1 AND student=$2 AND local_day=$3 AND kind='agenda' AND target='personal'`,
    c.space,student,today)
}
