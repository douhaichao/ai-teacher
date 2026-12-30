import {day,hash,id,scoped} from '../db.mjs'
import {check,uuid} from '../validation.mjs'
import {readingAudit,pointCodes,pointTypes,firstWriting} from './reading-recall.mjs'
import {writingState} from './reading-written.mjs'
import {learn,learnWriting} from '../learning.mjs'
import {makeRule} from '../../practice/grading.mjs'
import {skills,layout,units,readingSize} from './reading-path.mjs'
import {readerGuidance} from './reading-teacher.mjs'
import {localDay} from '../tutor/policy.mjs'
import {checkOverlap} from './exam-guard.mjs'

const iso=n=>new Date(n*day).toISOString().slice(0,10)
const match='space=$1 AND student=$2 AND job=$3 AND cancelled IS NULL'
const join=` FROM reader_jobs j LEFT JOIN assignments a ON
 (j.space,j.student,j.task)=(a.space,a.student,a.id) `
function meta(book){
  const {id,title,version,lang,grade,art,pages}=book
  return {id,title,version,lang,grade,art,count:pages.length,...readingSize(book)}
}

export function readingStatus(r){
  return {page:r?.page??1,reached:r?.reached??0,finished:!!r?.finished,updated:Number(r?.updated??0),
    ...(r?.writing?{writing:writingState(r)}:{}),quizReady:!!r?.quiz,score:r?.answers?r.quiz.filter((q,i)=>q.answer===r.answers[i]).length:null,
    ...(r?.job?{task:r.task,completed:!!r.completed,
      ...(r.lesson_cursor?{cursorRevision:r.lesson_cursor.revision,...(r.lesson_cursor.page===r.page?
        {part:r.lesson_cursor.part,question:r.lesson_cursor.question}:{})}:{}),
      ...(r.lesson_lock&&!r.submitted?{locked:true}:{}),...(r.lesson_help?{assisted:true}:{})}:{})}
}

function reportRound({answer,score,items,practice,explain,result,drill}){
  return {answer,score,items,practice,explain,result,...(drill&&drill.selected!=null?{exercise:drill.selected===drill.correct}:{})}
}
export async function workState(q,c,shelf){
  const today=localDay(c.now),catalog={}
  if(c.owner)for(const {grade} of c.students){
    if(grade&&!catalog[grade])catalog[grade]=Array.from(shelf(grade).values(),meta)
  }
  const rows=await scoped(q,c,()=>q.all(`SELECT j.*,a.completed,
    (SELECT delta FROM beans b WHERE (b.space,b.student,b.request)=(j.space,j.student,j.task) AND b.product='reward') AS reward,
    ${readingAudit}`+join+
    `WHERE j.space=$1 AND j.cancelled IS NULL AND ($2 OR j.scheduled<=$3)
    ORDER BY j.scheduled,j.created,j.job`,c.space,c.owner,today))
  const jobs=rows.map(r=>{
    const book=shelf(r.grade).get(r.book)
    const available=book?.version===r.edition
    return {job:r.job,student:r.student,grade:r.grade,date:iso(r.scheduled),start:r.first_page,end:r.last_page,
      ...(available?{...meta(book),size:units(book.lang,book.pages.slice(r.first_page-1,r.last_page))}:{title:'读本版本已更换',unavailable:true}),
      count:r.last_page-r.first_page+1,progress:readingStatus(r),
      ...(r.reward?{reward:r.reward}:{}),...(r.lesson_help?{assisted:true}:{}),...(r.submitted&&localDay(Number(r.submitted))===today?{accountedToday:true}:{}),...(r.teacher?{teacher:r.teacher}:{}),
      ...(c.owner&&r.answers&&r.writing?{writtenReport:{prompt:r.writing.prompt,points:r.writing.points,
        types:pointCodes(r.writing).map(code=>pointTypes[code]?.name??null),independent:!!firstWriting(r),
        first:reportRound(r.writing.rounds[0]),latest:reportRound(r.writing.rounds.at(-1))}}:{}),
      ...(c.owner&&r.answers?{first:r.quiz.map((v,i)=>v.answer===r.answers[i]),submitted:iso(localDay(Number(r.submitted)))}:{})}
  })
  return {today:iso(today),catalog,jobs,guides:await readerGuidance(q,c,rows)}
}

export async function planReading(q,c,action,b,shelf){
  check(c.owner)
  return scoped(q,c,async()=>{
    if(action==='readingCancel'){
      const removed=await q.one(`UPDATE reader_jobs SET cancelled=$1 WHERE space=$2 AND job=$3
        AND cancelled IS NULL AND reached=0 RETURNING job`,c.now,c.space,uuid(b.job))
      check(removed,409,'只能撤回还没开始的阅读作业，请刷新后查看')
      return {cancelled:true}
    }
    const student=uuid(b.student),request=uuid(b.request)
    const child=c.students.find(x=>x.actor===student)
    check(child?.grade&&child.grade===b.grade,409,'孩子的年级或席位已变化，请刷新')
    const book=shelf(child.grade).get(b.id)
    check(book&&book.version===b.version,409,'书单已变化，请重新选择')
    const {date,start,daily,through}=b
    const first=typeof date==='string'?Date.parse(date+'T00:00:00Z')/day:NaN
    const total=book.pages.length
    check(Number.isInteger(first)&&iso(first)===date&&/^\d{4}-\d\d-\d\d$/.test(date),422,'请检查开始日期')
    check([start,daily].every(n=>Number.isInteger(n)&&n>=1&&n<=total)&&typeof through==='boolean',422,'请检查起始页和每天页数')
    const fingerprint=hash(JSON.stringify([student,book.id,book.version,date,start,daily,through]))
    const prior=await q.all('SELECT fingerprint FROM reader_jobs WHERE space=$1 AND request=$2',c.space,request)
    if(prior.length){
      check(prior[0].fingerprint===fingerprint,409,'请重新提交新计划')
      return {days:prior.length,replayed:true}
    }
    check(first>=localDay(c.now),422,'请从今天或之后的日期开始')
    const days=through?Math.ceil((total-start+1)/daily):1
    // Explicit family plans supersede untouched recommendations, never an opened page.
    // A conflict below rolls the entire replacement back.
    await q.run(`UPDATE reader_jobs SET cancelled=$1 WHERE space=$2 AND student=$3 AND cancelled IS NULL
      AND teacher IS NOT NULL AND reached=0 AND scheduled BETWEEN $4 AND $5
      AND split_part(book,'-',1)=$6`,c.now,c.space,student,first,first+days-1,book.lang)
    const conflict=await q.one(`SELECT scheduled FROM reader_jobs WHERE space=$1 AND student=$2 AND book=$3
      AND cancelled IS NULL AND scheduled BETWEEN $4 AND $5 ORDER BY scheduled LIMIT 1`,c.space,student,book.id,first,first+days-1)
    check(!conflict,409,conflict&&iso(conflict.scheduled)+' 已安排这本书，请调整日期')
    for(let i=0;i<days;i++){
      const page=start+i*daily
      await q.run(`INSERT INTO reader_jobs(space,student,job,creator,request,fingerprint,scheduled,grade,
        book,edition,first_page,last_page,created,updated) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13)`,
        c.space,student,id(),c.actor,request,fingerprint,first+i,child.grade,book.id,book.version,page,Math.min(page+daily-1,total),c.now)
    }
    return {days}
  })
}

export async function assignmentBook(q,c,b,shelf){
  const row=await scoped(q,c,()=>q.one("SELECT j.*,a.completed,a.progress->'3' AS written_state"+join+
    'WHERE j.space=$1 AND j.student=$2 AND j.job=$3 AND j.cancelled IS NULL AND j.scheduled<=$4',
    c.space,c.actor,uuid(b.job),localDay(c.now)))
  check(row,404,'阅读任务尚未开放或已撤回')
  const book=shelf(row.grade).get(row.book)
  check(book&&row.book===b.id&&row.edition===b.version&&book.version===row.edition,409,'请重新打开阅读任务')
  return {...book,job:row,pages:book.pages.slice(row.first_page-1,row.last_page)}
}

export async function updateJob(q,c,r,fields,...args){
  const next=await scoped(q,c,()=>q.one('UPDATE reader_jobs SET updated=$4,'+fields+' WHERE '+match+' RETURNING *',
    c.space,c.actor,r.job,c.now,...args))
  check(next,409,'请重新打开阅读任务')
  return {...next,completed:r.completed,written_state:r.written_state}
}

// Only a released parent assignment can reach this path. Materialize and mark
// the three server-verified questions in the same transaction as the first answers.
export async function submitJob(q,c,book,answers){
  const r=book.job
  const task=id(),bundle=id()
  const range=r.first_page===r.last_page?r.first_page:r.first_page+'–'+r.last_page
  const course={title:book.title+' · 第'+range+'页',subject:book.lang==='en'?'英语':'语文',
    reading:r.job,passage:book.pages.join('\n\n'),
    questions:r.quiz.map(({prompt,options,answer,why,page},i)=>({
      skill:'阅读·'+skills[layout(r)[i]],prompt,options,
      rule:makeRule({kind:'choice',answer}),explanation:'第 '+(page+r.first_page-1)+' 页 · '+why,alt:null
    }))}
  if(r.writing){
    const w=r.writing
    course.questions.push({skill:'阅读简答·'+skills[w.skill],prompt:w.prompt,written:true,
      rule:makeRule({kind:'manual',answer:w.sample}),explanation:w.points.map(p=>'第 '+(r.first_page+p.page-1)+' 页 · '+p.key).join('。'),alt:null})
  }
  await checkOverlap(q,c,[c.actor],course)
  const json=JSON.stringify(course)
  await q.run('INSERT INTO bundles(space,id,request,fingerprint,content,created) VALUES($1,$2,$3,$4,$5,$6)',
    c.space,bundle,id(),hash(json),json,c.now)
  await q.run('INSERT INTO assignments(space,student,id,bundle,created,grade_snapshot) VALUES($1,$2,$3,$4,$5,$6)',
    c.space,c.actor,task,bundle,c.now,r.grade)
  let completed
  for(const [index,answer] of answers.entries()){
    const result=await learn(q,c,'submit',{id:task,index,answer,request:id(),previous:null})
    completed=result.completed
  }
  if(r.writing)({completed}=await learnWriting(q,c,task,null,r.writing.rounds[0]))
  return updateJob(q,c,{...r,completed},'submitted=$4,answers=$5::jsonb,task=$6,writing=$7::jsonb',
    JSON.stringify(answers),task,r.writing?JSON.stringify(r.writing):null)
}
