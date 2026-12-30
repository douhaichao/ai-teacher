import {day,hash,id} from '../db.mjs'
import {check} from '../validation.mjs'
import {fields} from '../tutor/policy.mjs'
import {subjects} from './time.mjs'

// Preferences never come from an attempt or a model. Clearing replaces the value with
// a new revision, so a stale second device cannot resurrect a removed preference.
export async function forget(q,c,m){
  await q.run(`UPDATE study.coaching SET state=$4,updated=$5
    WHERE space=$1 AND student=$2 AND target=$3 AND kind='method'`,
    c.space,m.actor,'grade/'+m.grade,JSON.stringify({revision:id()}),c.now)
}
export async function methodFor(q,c,m,p,b=null){
  const epoch=c.study.epochs?.get(m.actor)??null
  if(!c.study.individual||!p.remember||p.epoch!==epoch){
    check(!b,409,'讲法设置已关闭，请刷新')
    return null
  }
  const args=[c.space,m.actor,'grade/'+m.grade]
  const old=(await q.one("SELECT state FROM study.coaching WHERE space=$1 AND student=$2 AND target=$3 AND kind='method'",...args))?.state
  const valid=old?.epoch===epoch&&old.expires>c.now
  const version=hash(JSON.stringify([...args,epoch,p.revision,old?.revision,valid]))
  if(b){
    fields(b,['version','subject','method'])
    check(!c.owner&&b.version===version,409,'讲法偏好已更新，请刷新')
    check(b.method==='forget'||subjects.includes(b.subject)&&['steps','columns'].includes(b.method),422,'请选择一种讲法')
    const state=b.method==='forget'?{revision:id()}:
      {revision:id(),epoch,expires:c.now+30*day,subject:b.subject,method:b.method}
    await q.run(`INSERT INTO study.coaching VALUES($1,$2,$3,0,'method',$4,$5)
      ON CONFLICT(space,student,target,local_day,kind) DO UPDATE SET state=excluded.state,updated=excluded.updated`,
      ...args,JSON.stringify(state),c.now)
    return {ok:true}
  }
  return {version,...(valid?{subject:old.subject,method:old.method,expires:old.expires}:{})}
}

// Attribute at most the next independent, different situation to one method, once.
// Ambiguous sequences, self-correction and aided repetition are not comparisons.
export function methodStats(events=[]){
  const stats=new Map(),seen=new Set()
  let last=null
  for(const e of events){
    if(e.assisted||e.teaching){
      last=e.teaching&&!e.mixed&&e.response!=='supports'?e:null
      continue
    }
    if(!last||!(e.fresh||e.first))continue
    const sample=last
    last=null
    if(e.at<=sample.at||!e.fresh&&sample.mark===e.mark||seen.has(e.mark))continue
    seen.add(e.mark)
    const r=stats.get(sample.teaching)??{wins:0,total:0}
    r.total++
    if(e.correct)r.wins++
    stats.set(sample.teaching,r)
  }
  return stats
}
export function chooseMethod(signal,standard,other,preference){
  if(!other)return
  if(signal?.switchFrom===standard||signal?.switchFrom===other)
    return {columns:signal.switchFrom===standard,why:'上次这一步还没解决，换个角度试试。'}
  const scores=methodStats(signal?.events),a=scores.get(standard),b=scores.get(other)
  if(a?.total>=3&&b?.total>=3&&a.wins*b.total!==b.wins*a.total)
    return {columns:b.wins*a.total>a.wins*b.total,why:'前几次用这个方法后，你独立做对的比例更高。'}
  if(preference)return {columns:preference==='columns',why:'先试试你选的讲法，随时可以换。'}
}
