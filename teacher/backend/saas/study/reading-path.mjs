import {evidenceLesson} from './lesson-texts.mjs'
import {articleFit,firstWriting,pointCodes,recallFor} from './reading-recall.mjs'
import {localDay} from '../tutor/policy.mjs'

export const skills=['提取细节','关系推断','理解主旨']
export const layout=r=>r.teacher?.skills??[0,1,2]

// One observation per Beijing day and skill. A correction never replaces a first
// answer. Re-reading the same passage cannot create another mastery observation.
function history(events,skill){
  const days=new Map(),seen=new Set()
  for(const r of events){
    if(r.lesson_help)continue
    const indices=layout(r).flatMap((k,i)=>k===skill?[i]:[])
    // Old unclassified answers retain their broad skill signal. New rubrics
    // have a separate per-point schedule, independent of choice accuracy.
    const writing=r.writing?.skill===skill&&!pointCodes(r.writing).some(Boolean)?firstWriting(r):null
    const assessed=!!writing
    if(!indices.length&&!assessed)continue
    const d=localDay(Number(r.submitted))
    const passage=[r.book,r.edition,r.first_page,r.last_page].join('/')
    const right=indices.every(i=>r.answers[i]===r.quiz[i].answer)&&(!assessed||writing.result==='correct')
    if(!seen.has(passage)||!right)days.set(d,(days.get(d)??true)&&right)
    seen.add(passage)
  }
  let streak=0,weak=false,misses=0,last=null
  const window=[]
  for(const [d,ok] of days){
    last=d
    window.push(ok)
    if(window.length>4)window.shift()
    misses=window.filter(v=>!v).length
    streak=ok?streak+1:0
    if(streak>=3)weak=false
    else if(misses>=2)weak=true
  }
  return {skill,streak:Math.min(3,streak),misses,weak,last,mastered:streak>=3,days:days.size}
}

export function profileFor(rows,child,since=0,today=localDay(Date.now())){
  const own=rows.filter(r=>r.student===child.actor&&r.grade===child.grade&&!r.cancelled&&r.answers&&
    Number(r.created)>=since).sort((a,b)=>Number(a.submitted)-Number(b.submitted)||a.scheduled-b.scheduled||String(a.job).localeCompare(String(b.job)))
  return ['zh','en'].map(lang=>{
    const events=own.filter(r=>r.book.startsWith(lang+'-'))
    const measures=skills.map((_,i)=>history(events,i))
    const weak=measures.filter(v=>v.weak).sort((a,b)=>b.misses-a.misses||a.last-b.last||a.streak-b.streak)
    const focus=weak[0]?.skill??null
    const {points,target}=recallFor(events,today)
    const level=weak.length||target?.mode==='practice'?0:target?.mode==='retest'?1:measures.every(v=>v.mastered)?2:1
    const order=[0,1,2]
    if(focus!==null){
      const other=measures.filter(x=>x.skill!==focus).sort((a,b)=>Number(b.weak)-Number(a.weak)||a.last-b.last||b.misses-a.misses)
      order.splice(0,3,focus,focus,other[0].skill)
    }
    return {lang,level,focus,skills:order,measures,attempts:events.length,points,target}
  })
}


// Full selections, measured independently of font size and pagination.
export const units=(lang,pages)=>(pages.join(' ').match(lang==='zh'?/\p{Script=Han}/gu:/[a-z]+(?:[-’'][a-z]+)*/gi)??[]).length
const targets={zh:[0,90,170,280,425,505,565,650,755,840],en:[0,42,65,88,120,155,195,245,300,370]}
export function readingSize(book){
  const {grade,lang,pages}=book
  const size=units(lang,pages),ratio=size/targets[lang][grade]
  const level=book.difficulty??(/古文|诗经|国学/.test(book.kind)||ratio>=1.15?2:ratio<.88?0:1)
  return {size,level}
}

export function chooseReading({books,rows,free,profile,seconds,journey=false}){
  const {lang,level,focus,skills:order,measures,target:goal,points=[]}=profile
  const waiting=points.filter(p=>p.phase==='waiting')
  const unavailable=new Set()
  for(const r of [...rows,...free]){
    if(!r.cancelled&&(goal||waiting.length||books.get(r.book)?.version===r.edition))unavailable.add(r.book)
  }
  const ranked=[],shorter=[]
  let overTime=false
  for(const b of books.values()){
    if(b.lang!==lang||unavailable.has(b.id))continue
    const {size,level:band}=readingSize(b)
    const normal=targets[lang][b.grade],target=normal*[.77,1,1.25][level]
    // Never substitute a one-line poem or a whole multi-thousand-word novel.
    const short=size<normal*.56
    // Keep the everyday reading volume unchanged. Only use a shorter complete
    // passage when normal stock is low and there is a point to work on.
    const stretch=level===2&&b.kind.includes('长文挑战')
    if(size>normal*(stretch?2.6:1.7))continue
    if(short&&(!(goal||waiting.length)||size<Math.max(normal*.4,lang==='zh'?45:23)||
      /国学|诗歌|诗经/.test(b.kind)||b.pages.join(' ').split(/[。！？.!?]+/u).filter(s=>s.trim()).length<5))continue
    const speed=lang==='zh'?65+26*b.grade:12+11*b.grade
    const cost=150+Math.ceil(size*60/speed)
    if(cost>seconds){overTime=true;continue}
    const distance=Math.abs(Math.log(size/target))-(stretch ? .95:0)+.19*Math.abs(band-level)+
      (/古文|国学|诗经/.test(b.kind)&&level<2 ? .42 : 0)-
      (b.kind?.includes('综合阅读')&&level===band ? .09 : 0)-
      (goal?articleFit(b,goal.code):0)-
      (journey&&evidenceLesson(b)&&(!goal||goal.code==='evidence')&&Math.abs(level-band)<=1 ? .28 : 0)
    const pool=short?shorter:ranked
    pool.push({book:b,size,cost,distance})
  }
  // Save regular-length selections for the delayed test if possible.
  if(ranked.length<=waiting.length&&waiting.length&&goal?.mode!=='retest'&&shorter.length)
    ranked.unshift(...shorter.sort((a,b)=>a.distance-b.distance))
  else{
    ranked.sort((a,b)=>a.distance-b.distance)
    ranked.push(...shorter.sort((a,b)=>a.distance-b.distance))
  }
  // Keep one unseen full article for each pending check, including when
  // other practice points compete for the last few titles.
  if(goal?.mode!=='retest'&&waiting.length&&ranked.length&&ranked.length<=waiting.length)
    return {reason:overTime?'time':'reserved'}
  if(!ranked.length)return {reason:overTime?'time':'exhausted'}
  const {book,size,cost}=ranked[0]
  const note=goal?goal.mode==='retest'?'七天换文复测 · '+goal.name+'，请独立完成':
    goal.mode==='followup'?'换篇再练 · '+goal.name:
    '简答专项 · '+goal.name+'，新篇连续命中 '+goal.streak+'/2 天':
    focus!==null?'重点练习'+skills[focus]+'，连续达标 '+measures[focus].streak+'/3 天':
    profile.fixed?'按家长选择的难度练习':level===2?'三类题已稳定答对，试试更有挑战的内容':'用三类题了解你的阅读情况'
  return {book,start:1,end:book.pages.length,cost,
    teacher:{paired:true,level,size,cost,skills:order,focus,reason:note+'。',
      ...(goal?{target:goal}:{}),...(waiting.length?{resting:waiting.map(x=>x.code)}:{})}}
}
