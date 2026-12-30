import {individualFor} from './profile.mjs'
import {exclusion,ref} from './individual.mjs'
import {shadowPool,filterStock} from './pool.mjs'
import {hash,day} from '../db.mjs'
import {check,option} from '../validation.mjs'
import {scope} from './index.mjs'
import {localDay} from '../tutor/policy.mjs'
import {marker,revisionOf} from './support.mjs'
import {shapeOf} from './rounds.mjs'
import {settingsFor,tasksFor,obligations,usageTime} from './paper.mjs'
import {budgetFor,readingCost} from './time.mjs'
import {marksFor} from './exam-guard.mjs'

export const types={week:'周测',unit:'单元测验',month:'月考',mid:'期中测评',final:'期末测评'}
const duration={week:30,unit:40,month:60,mid:90,final:120}
export const calendar=n=>new Date(n*day).toISOString().slice(0,10)
export async function roomFor(q,c,m){
  const {minutes}=await settingsFor(q,c,m)
  const {rows,list}=await tasksFor(q,c,m)
  const personal=await individualFor(q,c,m)
  const todo=obligations(list,c.now,personal),today=localDay(c.now)
  const time=budgetFor(minutes,await usageTime(q,c,m),todo)
  const booked=await q.all(`SELECT local_day FROM study.papers WHERE space=$1 AND student=$2 AND local_day>=$3
    UNION SELECT local_day FROM study.coaching WHERE space=$1 AND student=$2 AND local_day>=$3 AND kind='agenda'
    UNION SELECT local_day FROM study.exam_days WHERE space=$1 AND student=$2 AND local_day>=$3
    UNION SELECT local_day FROM tutor.daily WHERE space=$1 AND student=$2 AND local_day>=$3 AND task IS NOT NULL`,c.space,m.actor,today)
  const busy=new Set(booked.map(d=>d.local_day))
  for(const t of rows)if(t.course.targetRef)busy.add(localDay(t.created))
  if(todo.length)busy.add(today)
  const upcoming=new Map()
  for(const r of list)for(const [i,x] of r.course.questions.entries()){
    const p=r.progress[i]
    if(!personal?.byRef.get(ref(r.id,i))?.gate&&p?.due>c.now&&x.alt&&!p.verified&&r.course.subject==='数学'){
      const d=localDay(p.due)
      upcoming.set(d,(upcoming.get(d)??0)+120)
    }
  }
  const capacity=d=>busy.has(d)?0:Math.max(0,(d===today?time.left:minutes*60)-(upcoming.get(d)??0)-120)
  return {minutes,capacity,today,rows,time,todo,personal}
}
export function schedule(items,start,spacing,capacity,limit){
  const segments=[],rest=[]
  let total=0,d=start
  for(const item of items){
    if(total+item.seconds>limit){rest.push(item);continue}
    let segment=segments.at(-1)
    if(!segment||segment.seconds+item.seconds>capacity(segment.day)||segment.ids.length>=12){
      let next=d
      while(capacity(next)<item.seconds&&next<start+45)next++
      if(next>=start+45){rest.push(item);continue}
      segment={day:next,seconds:0,ids:[]}
      segments.push(segment);d=next+spacing
    }
    segment.ids.push(item.lesson)
    segment.seconds+=item.seconds;total+=item.seconds
  }
  return {segments,rest,total}
}
export async function blueprint(q,c,m,b,epoch){
  const kind=option(b.kind,Object.keys(types)),term=option(b.term,['上册','下册','全册','专项'])
  check(Number.isInteger(b.minutes)&&b.minutes>=5&&b.minutes<=duration[kind]&&[1,2,3,7].includes(b.spacing),422,'请核对时长与日程')
  const {today,rows,minutes,capacity,personal}=await roomFor(q,c,m)
  check(Number.isInteger(b.start)&&b.start>=today&&b.start<=today+30,422,'请从未来一个月内选择开始日期')
  const {lessons,version}=await scope(q,c,m,c.studyPacks,epoch)
  check(Array.isArray(b.lessons)&&b.lessons.length>0&&b.lessons.length<=72&&new Set(b.lessons).size===b.lessons.length,422,'请勾选 1 至 72 个已学课时')
  const selected=b.lessons.map(id=>lessons.find(l=>l.id===id))
  check(selected.every(Boolean),409,'有课时已经变更，请重新确认孩子和范围')
  if(kind==='unit')check(new Set(selected.map(l=>JSON.stringify([l.subject,l.detail.unit]))).size===1,422,'单元卷请只选同一学科的一个单元')
  const used=new Set((await q.all('SELECT mark FROM study.stock WHERE space=$1 AND student=$2',c.space,m.actor)).map(v=>v.mark))
  const shapes=new Set()
  for(const r of rows){
    for(const mark of marksFor(r.course))used.add(mark)
    for(const x of r.course.questions)if(r.course.subject==='数学'){
      shapes.add(shapeOf(x.prompt))
      if(x.alt)shapes.add(shapeOf(x.alt.prompt))
    }
  }
  for(const x of await q.all('SELECT entry FROM variants WHERE space=$1 AND student=$2',c.space,m.actor)){
    used.add(marker(x.entry.prompt));shapes.add(shapeOf(x.entry.prompt))
  }
  for(const v of await q.all('SELECT shape,mark FROM study.rounds WHERE space=$1 AND student=$2',c.space,m.actor)){
    shapes.add(v.shape);used.add(v.mark)
  }
  const gaps=[],items=[],keys=new Set(),extras=[]
  const gap=(l,reason)=>gaps.push({subject:l.subject,skill:l.detail.skill,reason})
  for(const l of selected){
    const {detail:d,subject}=l
    if(!d.term&&term!=='专项'){gap(l,'教材待核，另选专项范围');continue}
    if(term==='专项'&&d.term||d.term&&d.term!==term&&b.cross!==true){gap(l,'不在已确认学期内');continue}
    const p=c.studyPacks.get(d.pack),x=p?.questions[d.index]
    if(!x||revisionOf(p)!==d.mappedRevision||p.grade!==m.grade||p.subject!==subject){gap(l,'没有获准的对应题');continue}
    const why=exclusion(personal,subject,x)
    if(why){gap(l,why);continue}
    const math=subject==='数学'
    if(!x.explanation||(!math&&(!p.passage||!x.options))||math&&(!x.alt||x.rule.kind!=='number')){gap(l,'材料或评分依据不全');continue}
    const marks=marksFor({passage:p.passage,questions:[x]})
    if(marks.some(k=>used.has(k))||math&&(shapes.has(shapeOf(x.prompt))||used.has(shapeOf(x.prompt)))){
      gap(l,'同题、同篇或已预留，需补新题');continue
    }
    if(math){shapes.add(shapeOf(x.prompt));marks.push(shapeOf(x.prompt))}
    for(const k of marks)used.add(k)
    const key=JSON.stringify([subject,d.topic||x.skill])
    const item={lesson:l.id,revision:l.revision,pack:p.pack,index:d.index,hash:d.mappedRevision,subject,skill:x.skill,
      marks:[...new Set(marks)],seconds:120+readingCost(p.passage),points:5,form:math?'数值填空':'阅读选择',
      level:math&&!/[应用求比共还]|多少.*[米元]/.test(x.prompt)?'基础':'应用',rule:math?'按数值核对':'根据原文选项判定',
      passage:!!p.passage,unit:d.unit,term:d.term,edition:d.edition}
    if(keys.has(key))extras.push(item)
    else{items.push(item);keys.add(key)}
  }
  // First cover distinct objectives, then add a second representation if time permits.
  const ordered=await filterStock(q,c,m,'periodic',items.concat(extras),i=>{
    const p=c.studyPacks.get(i.pack)
    return {...p.questions[i.index],subject:p.subject,grade:p.grade,passage:p.passage}
  },({subject,skill},reason)=>gaps.push({subject,skill,reason}))
  const {segments,rest,total}=schedule(ordered,b.start,b.spacing,capacity,b.minutes*60)
  for(const l of rest)gaps.push({subject:l.subject,skill:l.skill,reason:'超出时长或没有可用时段'})
  const chosen=ordered.filter(i=>!rest.includes(i))
  if(c.study.stockObserver)await shadowPool(q,c,m,'periodic',chosen.map(i=>{
    const pack=c.studyPacks.get(i.pack)
    return {...pack.questions[i.index],passage:pack.passage,subject:pack.subject,grade:pack.grade}
  }))
  const title=types[kind]+(term==='专项'?' · 专项练习':' · '+term)
  const plan={v:1,items:chosen,segments,kind,title,term,total,cap:minutes,gaps,spacing:b.spacing,
    incomplete:!!gaps.length||term==='专项',requested:selected.length,shifted:!!segments.length&&segments[0].day!==b.start}
  const token=hash(JSON.stringify([c.space,m.actor,m.grade,version,c.catalog?.scope,...(personal?[personal.version]:[]),b.lessons,b.start,b.minutes,b.cross===true,plan]))
  const preview={...plan,items:chosen.map(({pack,index,hash,marks,revision,...v})=>v),version:token}
  return {plan,preview}
}
