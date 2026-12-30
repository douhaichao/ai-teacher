import {scoped,id,hash} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'
import {check,uuid} from '../validation.mjs'
import {settingsFor,usageTime,tasksFor,obligations} from './paper.mjs'
import {individualFor} from './profile.mjs'
import {budgetFor} from './time.mjs'
import {readingAudit} from './reading-recall.mjs'
import {chooseReading,profileFor} from './reading-path.mjs'

const levels=p=>({zh:p?.zh_level??-1,en:p?.en_level??-1})
function profilesFor(rows,member,since,pref,today){
  return profileFor(rows,member,since,today).map(p=>{
    const choice=levels(pref)[p.lang]
    return {...p,adaptive:p.level,fixed:choice!==-1,level:choice===-1?p.level:choice}
  })
}
export async function tutorPreference(q,c,b){
  const student=uuid(b.student)
  check(c.owner&&c.students.some(m=>m.actor===student))
  if(b.journey!==undefined){
    check(process.env.FAMILY_JOURNEY!=='off'&&typeof b.journey==='boolean'&&Object.keys(b).length===2,422,'请单独设置学习桌')
    await scoped(q,c,()=>q.run(`INSERT INTO reader_tutor(space,student,paused,updated,journey) VALUES($1,$2,false,$3,$4)
      ON CONFLICT(space,student) DO UPDATE SET journey=excluded.journey,updated=excluded.updated`,c.space,student,c.now,b.journey))
    return {journey:b.journey}
  }
  const setting=b.zh!==undefined||b.en!==undefined
  check(setting?b.paused===undefined&&[b.zh,b.en].every(v=>[-1,0,1,2].includes(v)):
    typeof b.paused==='boolean',422,'请确认自动阅读设置')
  return scoped(q,c,async()=>{
    if(setting)await q.run(`INSERT INTO reader_tutor(space,student,paused,updated,zh_level,en_level) VALUES($1,$2,false,$3,$4,$5)
      ON CONFLICT(space,student) DO UPDATE SET zh_level=excluded.zh_level,en_level=excluded.en_level,updated=excluded.updated`,
      c.space,student,c.now,b.zh,b.en)
    else await q.run(`INSERT INTO reader_tutor(space,student,paused,updated) VALUES($1,$2,$3,$4)
      ON CONFLICT(space,student) DO UPDATE SET paused=excluded.paused,updated=excluded.updated`,
      c.space,student,b.paused,c.now)
    return setting?{zh:b.zh,en:b.en}:{paused:b.paused}
  })
}

export async function readerGuidance(q,c,rows){
  const prefs=await scoped(q,c,()=>q.all('SELECT student,paused,zh_level,en_level,journey FROM reader_tutor WHERE space=$1',c.space))
  return (c.owner?c.students:[c]).map(m=>{
    const pref=prefs.find(p=>p.student===m.actor)
    return {student:m.actor,grade:m.grade,...(process.env.FAMILY_JOURNEY!=='off'?{journey:!!pref?.journey}:{}),paused:!!pref?.paused,levels:levels(pref),
      held:!!c.study.paused?.has(m.actor)||!c.study.control?.live||!c.study.control?.cloud,
      profiles:profilesFor(rows,m,c.study.since?.get(m.actor),pref,localDay(c.now))}
  })
}

// One slot per language under authorize()'s space lock. An explicit withdrawal
// consumes that slot for today. Only upgrade a legacy slice if it was never opened.
export async function readingDay(q,c,books,canGenerate,preview){
  check(!c.owner&&c.grade)
  const today=localDay(c.now),args=[c.space,c.actor]
  if(!canGenerate||c.study.control?.silent)return {reason:'held'}
  const personal=!preview&&q.personalGuard&&[4,7].includes(c.grade)&&await q.one('SELECT 1 FROM family_agents WHERE space=$1 AND student=$2 AND enabled',...args)
  return scoped(q,c,async()=>{
    const pref=await q.one('SELECT paused,zh_level,en_level FROM reader_tutor WHERE space=$1 AND student=$2',...args)
    if(pref?.paused)return {reason:'paused'}
    const rows=await q.all(`SELECT j.*,a.completed,a.progress AS task_progress,${readingAudit} FROM reader_jobs j LEFT JOIN assignments a
      ON (a.space,a.student,a.id)=(j.space,j.student,j.task)
      WHERE j.space=$1 AND j.student=$2 ORDER BY j.scheduled DESC`,...args)
    const member={actor:c.actor,grade:c.grade}
    const status={},open=[],legacy={}
    for(const profile of profilesFor(rows,member,c.study.since?.get(c.actor),pref,today)){
      if(personal&&!profile.target)continue
      const {lang}=profile
      const own=rows.filter(r=>r.book.startsWith(lang+'-'))
      const due=own.filter(r=>r.scheduled===today)
      if(due.length===1&&due[0].teacher&&!due[0].teacher.paired&&!due[0].cancelled&&!due[0].reached&&due[0].grade===c.grade)
        legacy[lang]=due[0]
      else if(due.length){status[lang]='scheduled';continue}
      if(own.some(r=>!r.cancelled&&r.scheduled<today&&!r.completed&&
        (!r.answers||!r.task_progress||Object.values(r.task_progress).some(p=>p?.result==='needs_review'))&&(!r.teacher||r.grade===c.grade)&&
        (r.grade!==c.grade||books.get(r.book)?.version===r.edition))){status[lang]='continue';continue}
      open.push(profile)
    }
    if(personal&&!open.length)return {reason:'held'}
    if(!open.length)return {reason:Object.values(status).includes('scheduled')?'scheduled':'continue',status}
    const plan=await individualFor(q,c,member)
    if(plan.quiet||plan.exam)return {reason:'rest'}
    const prefs=await settingsFor(q,c,member)
    const {list}=await tasksFor(q,c,member)
    // An already graded reading stays in the notebook. Its optional
    // corrections must not consume every subsequent day's reading slot.
    const required=list.filter(t=>!t.course.reading||!rows.some(j=>j.task===t.id&&j.answers))
    const time=budgetFor(prefs.minutes,await usageTime(q,c,member),obligations(required,c.now,plan))
    // Reloading a day that only had room for one selection cannot spend that
    // same time again. Submitted assignments are already in the obligations.
    const replacements=new Set(Object.values(legacy))
    const committed=rows.filter(r=>!r.cancelled&&r.scheduled===today&&!r.task&&!replacements.has(r))
      .reduce((sum,r)=>sum+(r.teacher?.cost??0),0)
    const seconds=time.left-120-(c.journey?0:committed)
    if(seconds<(committed?150:420))return {reason:'time'}
    const free=await q.all(`SELECT book,edition,reached,updated,finished FROM reader_state
      WHERE space=$1 AND student=$2`,...args)
    // Reserve equal time first. Redistribute any slack, never split an article.
    const pick=(profile,limit)=>chooseReading({books,rows,free,profile,seconds:limit,journey:!!c.journey})
    // If only one subject will fit, give a due delayed check priority.
    open.sort((a,b)=>Number(b.target?.mode==='retest')-Number(a.target?.mode==='retest')||
      (a.target?.due??'').localeCompare(b.target?.due??''))
    const selections=open.map(p=>pick(p,Math.floor(seconds/open.length)))
    if(open.length===2&&open[0].target?.mode==='retest'&&selections[0].reason==='time'){
      const priority=pick(open[0],seconds)
      if(priority.book){
        selections[0]=priority
        selections[1]=pick(open[1],seconds-priority.cost)
      }
    }
    let spare=seconds-selections.reduce((n,x)=>n+(x.cost??0),0)
    for(const [i,p] of open.entries()){
      if(selections[i].reason){
        selections[i]=pick(p,spare)
        spare-=selections[i].cost??0
      }
      status[p.lang]=selections[i].reason??(preview?'ready':'new')
    }
    const picks=selections.filter(x=>x.book)
    if(!picks.length)return {reason:selections[0].reason,status}
    if(preview){
      const plans=picks.map(({book,start,end,teacher})=>({lang:book.lang,title:book.title,start,end,level:teacher.level,size:teacher.size,target:teacher.target??null}))
      return {reason:'ready',grade:c.grade,...plans[0],plans,status}
    }
    const issued=[]
    for(const {book,start,end,teacher} of picks){
      const old=legacy[book.lang]
      if(old)check(await q.one(`UPDATE reader_jobs SET cancelled=$1 WHERE space=$2 AND student=$3 AND job=$4
        AND reached=0 AND cancelled IS NULL RETURNING job`,c.now,...args,old.job),409,'请刷新阅读计划')
      const job=id()
      await q.run(`INSERT INTO reader_jobs(space,student,job,creator,request,fingerprint,scheduled,grade,book,edition,
        first_page,last_page,created,updated,teacher)
        VALUES($1,$2,$3,$2,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12,$13::jsonb)`,
        ...args,job,id(),hash(JSON.stringify([book.id,start,end,teacher,today])),today,c.grade,book.id,
        book.version,start,end,c.now,JSON.stringify(teacher))
      issued.push(job)
    }
    return {reason:'new',job:issued[0],issued,status}
  })
}
