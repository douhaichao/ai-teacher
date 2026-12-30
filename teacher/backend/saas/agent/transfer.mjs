// Project the notebook from the immutable first submission plus the latest
// per-point ruling. A missed cron tick, refresh or retry cannot create a mark.
import {sourceOf} from './variant-check.mjs'
import {arithmetic} from './calculation.mjs'
import {hash} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'
import {clusters,matched,pointName,pointOf,inferred} from './transfer-bank.mjs'

export const partState=(a,part)=>{
  if(!a.value&&!(part==='result'&&a.unsure))return 'skip'
  const ruling=a.rulings?.[part]
  if(ruling)return ruling.verdict
  if(part==='result')return a.correct?'pass':'miss'
  return a.process?.score===2?'pass':'pending'
}
export function paperLog(list){
  const rows=[],seen=new Set()
  for(const r of list){
    const {items,answers,targets}=r.snapshot
    for(const [index,t] of items.entries()){
      const target=targets?.[index]??r.snapshot.target
      const a=answers[index],point=pointOf(t),fresh=!seen.has(t.shape)
      seen.add(t.shape)
      if(!point||r.state==='void'||!a?.marked)continue
      const add=(part,code)=>{
        const status=partState(a,part),ruling=a.rulings?.[part],step=part==='steps'
        rows.push({id:r.id+'/'+index+'/'+part,ref:r.id,index,part,code,name:t.origin?t.title:pointName(code),
          status,goal:a.goal??2,subject:t.subject??'数学',help:!!a.help,at:Number(a.at),fresh,shape:t.shape,revision:ruling?.revision??0,ruling,
          prompt:t.prompt,answer:step?a.work:a.unsure?'暂时不会':a.value,key:step?t.why:String(t.answer),why:t.why,
          suggestion:a.process,quiz:!!t.quiz,quizRole:t.quizRole,mode:target?.mode??(t.quiz?'quiz':'first'),target:target?.code===code?target:null,
          observation:step?(status==='pending'?'思路还需核对，暂不计对错。':status==='pass'?'步骤完整。':'步骤有遗漏。'):
            status==='skip'?'暂时跳过，未计入错题。':status==='pending'?'等待家长核对。':status==='miss'?(clusters[point]?.[3]??t.hint):'结果正确。'})
      }
      add('result',point)
      if(!t.choice&&a.value&&(a.work||target?.code===point+'.steps'))add('steps',point+'.steps')
    }
  }
  return {rows,seen}
}
export function homeworkLog(source,grade){
  return source.flatMap(r=>{
    const code=inferred(r.skill,r.prompt??'')
    if(!code||([4,7].includes(grade)&&['groups','relation'].includes(clusters[code][0])!==(grade===4)))return []
    const id='task/'+r.id+'/'+r.num
    return [{id,ref:r.id,index:Number(r.num),code,name:pointName(code),part:'task',subject:'数学',mode:'homework',fresh:true,
      shape:id,at:Number(r.at),goal:r.goal??2,status:'miss',help:r.help===true,observation:'来自原作业。'+clusters[code][3],prompt:r.prompt}]
  })
}
const dateOf=e=>localDay(e.at)
const point=code=>code.split('.')[0]
const dueMode=s=>s.due==null?'practice':'retest'
export function relevant(s,t){
  return !!s&&s.phase!=='mastered'&&s.anchor===t.anchor&&dueMode(s)===t.mode&&s.next===t.due
}
function step(s,e,checks,goal){
  const d=dateOf(e),pass=e.status==='pass',t=e.target
  if((e.part==='scan'||e.part==='dialogue')&&pass)return // an uploaded answer cannot establish unassisted work
  if(t&&!relevant(s,t))return // review lost its prerequisite after adjudication
  if(e.status==='pending'||e.status==='skip'||!e.fresh){
    if(t&&e.status==='pending')s.pending=true
    if(t&&e.status==='skip')s.next=d+1
    return
  }
  if(!e.help){
    s.last.push(pass)
    if(s.last.length>5)s.last.shift()
  }else s.assisted++
  if(t?.mode==='retest'&&!e.help){
    checks.push({code:e.code,due:s.due,at:d,pass,sheet:e.ref})
    s.test={at:d,pass}
    if(pass){
      s.phase='mastered';s.mastered=d;s.due=null;s.next=null
      return
    }
  }
  if(!pass){
    s.goal=e.goal??goal??2
    s.anchor=e.id;s.phase='practice';s.streak=0;s.next=d+1;s.due=null
    s.lastMiss=d;s.mastered=null;s.since=d;s.pending=false
  }else if(!e.help&&s.phase==='practice'&&d>=s.next){
    s.streak++
    s.next=d+(s.streak===s.goal?7:1)
    if(s.streak===s.goal){s.due=s.next;s.phase='waiting'}
  }else if(t&&e.help)s.next=d+1
}
export function replay(c,log,extra=[],pool=[],verified=[]){
  const today=localDay(c.now),states=new Map(),checks=[]
  const rows=log.rows.concat(extra).sort((a,b)=>a.at-b.at)
  const canonical=v=>arithmetic(String(v??''))?.identity??String(v??'').normalize('NFKC').replace(/[\s。！？，,!?]+/g,'').toLowerCase()
  const uploaded=new Set(rows.filter(e=>e.part==='scan'||e.part==='dialogue').map(e=>canonical(e.prompt)).filter(Boolean))
  for(const e of rows){
    if(!states.has(e.code))states.set(e.code,{code:e.code,name:e.name,phase:'observe',streak:0,last:[],assisted:0})
    step(states.get(e.code),e,checks,c.goal)
  }
  const tracks=[],blocked=new Set()
  for(const s of states.values()){
    if(s.phase==='observe')continue
    blocked.add(point(s.code))
    const {last,...v}=s
    v.misses=last.filter(ok=>!ok).length
    v.sample=last.length
    v.repeat=v.misses>=2
    if(s.phase==='waiting'&&today>=s.next)v.phase='retest'
    if(s.phase!=='mastered'&&today>=s.next&&!s.pending){
      const transfer=s.due!=null
      const scan=latestMistake(rows,s.code),origin=sourceOf(scan)?.origin
      const personal=origin?verified.filter(t=>t.origin===origin&&t.point===s.code&&t.grade===c.grade&&t.subject===scan.subject&&!log.seen.has(t.shape)):[]
      const available=matched(s.code,log.seen,scan?.prompt)
        .concat(pool.filter(x=>pointOf(x)===point(s.code)&&!log.seen.has(x.shape)),personal)
      const item=available.find(x=>!!x.reserved===transfer&&!uploaded.has(canonical(x.prompt)))
      v.gap=!item
      if(item){
        const target={code:s.code,mode:dueMode(s),anchor:s.anchor,due:s.next,goal:s.goal,...(item.origin?{title:item.title}:{})}
        const ticket=hash(JSON.stringify([c.space,c.actor,c.grade,today,target,item.shape]))
        v.offer={target,ticket,item}
      }
    }
    tracks.push(v)
  }
  tracks.sort((a,b)=>Number(b.phase==='retest')-Number(a.phase==='retest')||
    Number(b.repeat)-Number(a.repeat)||b.misses-a.misses||a.next-b.next||a.since-b.since||a.code.localeCompare(b.code))
  const offers=tracks.flatMap(x=>x.offer?[x.offer]:[])
  const pack=[]
  for(const x of offers){
    if(pack.length&&x.target.mode!==pack[0].target.mode)break
    if(pack.some(y=>point(y.target.code)===point(x.target.code)))continue
    pack.push(x)
    if(pack.length===3||!c.solo&&x.target.mode==='retest')break
  }
  const offer=pack[0]
  if(pack.length>1)offer.ticket=hash(JSON.stringify(pack.map(x=>x.ticket)))
  return {rows,blocked,checks,states,offer,offers,pack,tracks:tracks.map(({offer,anchor,...v})=>v)}
}
export const latestMistake=(rows,code)=>rows.findLast(e=>(e.part==='scan'||e.part==='dialogue'||e.quiz&&e.part==='result')&&e.code===code&&e.status==='miss')
export const reasonFor=t=>(t.title??pointName(t.code))+(t.mode==='retest'?'。已经在 '+t.goal+' 天独立做对，今天换个新情境，试试不用提示能不能做对。':
  '。上次这里丢了分，今天换一道同类题试试。')+(t.code.endsWith('.steps')?'这次请写出思路。':'')
export function report(data,today,days=7){
  const start=today-days+1
  const checks=data.checks.filter(x=>x.at>=start)
  const open=data.tracks.filter(s=>s.due!=null&&today>=s.due)
  const due=checks.filter(x=>x.due>=start).length+open.filter(x=>x.due>=start).length
  const recent=data.rows.filter(x=>dateOf(x)>=start)
  return {today,days,tracks:data.tracks,summary:{due,absent:open.filter(x=>x.due<today&&!x.gap&&!x.pending).length,
      gap:open.filter(x=>x.gap).length,tested:checks.length,passed:checks.filter(x=>x.pass).length,
      assisted:recent.filter(x=>x.help&&['result','card','dialogue','task'].includes(x.part)).length,pending:data.rows.filter(x=>x.status==='pending').length},
    entries:data.rows.filter(e=>e.status!=='pass'||e.ruling||e.target||e.help).reverse()
      .map(({id,shape,target,fresh,...e})=>({...e,day:dateOf(e)}))}
}
