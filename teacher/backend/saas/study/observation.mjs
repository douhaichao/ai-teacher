import {day,hash,id,scoped} from '../db.mjs'
import {check} from '../validation.mjs'
import {localDay,fields} from '../tutor/policy.mjs'
import {observationCosts,resources,resourceRows} from './outcomes.mjs'
import {trialTotals} from './trial.mjs'
import {observationDecision} from './rollout.mjs'

const midnight=d=>d*day-28800000
const date=d=>new Date(d*day).toISOString().slice(0,10)
const epoch=(c,m)=>c.study.epochs.get(m.actor)??0
const live=(c,m)=>!!c.study.control?.live&&!c.study.paused.has(m.actor)
const active=(q,c,m)=>q.one('SELECT id,started,goal,grade,epoch FROM study.observations WHERE space=$1 AND student=$2 AND stopped IS NULL',c.space,m.actor)
async function stamp(q,c,m,v){
  // Also invalidate a still-open opt-in form after another tab withdraws.
  const revision=v?.id??(await q.one('SELECT count(*)::int AS n FROM study.observations WHERE space=$1 AND student=$2',c.space,m.actor)).n
  return hash(JSON.stringify([c.space,m.actor,m.grade,epoch(c,m),localDay(c.now),revision,c.study.control.revision]))
}
const same=(v,c,m)=>v.grade===m.grade&&v.epoch===epoch(c,m)

export async function toggleObservation(q,c,m,b){
  fields(b,['student','enabled','version','goal','confirmed'])
  check(c.owner&&c.study.individual&&!c.study.online&&b.confirmed===true&&typeof b.enabled==='boolean')
  const previous=await scoped(q,{...c,students:[m]},async()=>{
    const v=await active(q,c,m)
    check(await stamp(q,c,m,v)===b.version,409,'观察状态、日期或年级已变，请刷新')
    return v
  })
  if(b.enabled){
    check(live(c,m)&&(!previous||!same(previous,c,m)),409,'请先核对当前辅导和观察状态')
    check(Number.isInteger(b.goal)&&b.goal>=1&&b.goal<=90,422,'请选择 1 至 90 分钟的目标')
  }else check(previous,409,'已停止观察')
  await scoped(q,{...c,students:[m]},async()=>{
    if(previous)await q.run('UPDATE study.observations SET stopped=$1 WHERE id=$2 AND stopped IS NULL',c.now,previous.id)
    if(b.enabled)await q.run('INSERT INTO study.observations(space,student,grade,epoch,id,started,goal) VALUES($1,$2,$3,$4,$5,$6,$7)',
      c.space,m.actor,m.grade,epoch(c,m),id(),c.now,b.goal)
  })
  await q.audit(c,'study.observation.'+(b.enabled?'start':'stop'),m.actor)
  return {ok:true}
}
export async function methodFor(q,c,m,b){
  const v=await active(q,c,m)
  check(v&&same(v,c,m)&&await stamp(q,c,m,v)===b.version&&localDay(c.now)>localDay(v.started),409,'请刷新观察记录')
  check(typeof b.method==='boolean'&&b.minutes!==null,422,'请先填写陪同时间')
  return {method:b.method}
}

// Use complete Beijing dates. Entry day is excluded to keep earlier records
// from becoming retroactive observations. The current day stays provisional.
export function windows({started,now,events,original,minutes,activity,costs,works,live,topics}){
  const first=localDay(started)+1,today=localDay(now),elapsed=today-first
  function phase(from,end){
    if(from>today)return null
    const until=Math.min(end,today+1),lo=midnight(from),hi=Math.min(now+1,midnight(until))
    const inRange=at=>at>=lo&&at<hi
    const log=minutes.filter(x=>x.local_day>=from&&x.local_day<until)
    const method=log.filter(x=>typeof x.state.method==='boolean')
    const seen=events.filter(x=>inRange(x.at))
    const bill=costs.filter(x=>inRange(x.at))
    const usage=resources(bill.map(x=>({...x,kind:'model'})),lo,hi)
    const clock=resources(activity.filter(x=>x.kind==='time'||x.kind==='adult'),lo,hi)
    return {from:date(from),through:date(until-1),days:log.length,
      minutes:log.length?log.reduce((n,x)=>n+x.state.minutes,0):null,activeMs:clock.ms,adult:clock.adult,
      method:{days:method.length,yes:method.filter(x=>x.state.method).length},
      graded:trialTotals(seen),original:trialTotals(original.filter(x=>inRange(x.due))),
      submitted:works.filter(x=>inRange(x.submitted)).length,reviewed:works.filter(x=>inRange(x.reviewed)).length,
      budget:{calls:usage.calls,settled:usage.settled,cost:usage.cost,waiting:usage.waiting,overrun:usage.overrun,
        pending:usage.pending,input:usage.input,output:usage.output,unknown:usage.unknown,
        timeout:bill.filter(x=>x.timeout).length,fallback:bill.filter(x=>x.fallback).length}}
  }
  const phases=[phase(first,first+7),phase(first+7,today+1)]
  const pairs=[]
  // gradeTrials has already excluded other revisions and withdrawn grants.
  for(const [topic,group] of Map.groupBy(events.filter(x=>x.at>=midnight(first)&&x.at<=now),x=>x.topic)){
    const before=trialTotals(group.filter(x=>x.at<midnight(first+7)))
    const after=trialTotals(group.filter(x=>x.at>=midnight(first+7)))
    if(before.transfer&&after.transfer)pairs.push({subject:group[0].subject,skill:topics?.get(topic)?.skill??topic,before,after})
  }
  return {start:date(first),follow:date(first+7),earliest:date(first+21),elapsed:Math.max(0,elapsed),
    phases,pairs,decision:observationDecision({live,phases,elapsed,pairs})}
}
export async function observationData(q,c,m){
  const result=await scoped(q,{...c,students:[m]},async()=>{
    const v=await active(q,c,m)
    const base={version:await stamp(q,c,m,v),allowed:live(c,m),active:!!v}
    if(!v||!same(v,c,m))return {base:{...base,changed:!!v}}
    const from=localDay(v.started)+1
    const minutes=await q.all(`SELECT local_day,state FROM study.coaching WHERE space=$1 AND student=$2 AND
      target='personal' AND kind='companion' AND local_day>=$3 ORDER BY local_day`,c.space,m.actor,from)
    const works=await q.all('SELECT submitted,reviewed FROM study.fieldwork WHERE space=$1 AND student=$2 AND grade=$3 AND epoch=$4',c.space,m.actor,m.grade,epoch(c,m))
    return {base:{...base,goal:v.goal,method:minutes.find(x=>x.local_day===localDay(c.now))?.state.method??null},
      started:v.started,minutes,works,from:midnight(from)}
  })
  if(result.from!==undefined){
    const {from}=result
    result.activity=await resourceRows(q,[c.space],[m.actor],from,c.now+1)
    result.costs=await observationCosts(q,c.space,m.actor,from,c.now+1)
  }
  return result
}
