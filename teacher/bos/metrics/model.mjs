import {groupAttempts,reviewRounds} from '../../backend/saas/reports.mjs'
export const day=86400000
export const date=t=>new Date(Number(t)+8*3600000).toISOString().slice(0,10)
export const midnight=d=>Date.parse(d+'T00:00:00+08:00')
export const subjects=['语文','数学','英语','未记录']
export const channels=['register','created','invited','teacher','other']
export const sources=['formal','practice','legacy','island']
export function requireThat(ok,status=422){
  if(!ok)throw Object.assign(Error('bos'),{bosStatus:status})
}
export function filters(raw,asOf){
  requireThat(raw&&typeof raw==='object'&&!Array.isArray(raw))
  requireThat(Object.keys(raw).every(k=>['start','end','scope','grade','subject','source'].includes(k)))
  const {start=date(asOf-6*day),end=date(asOf),scope='all',grade=null,subject='',source='formal'}=raw
  for(const v of [start,end])requireThat(typeof v==='string'&&/^20\d\d-\d\d-\d\d$/.test(v)&&Number.isFinite(midnight(v))&&date(midnight(v))===v)
  requireThat(end>=start&&end<=date(asOf)&&midnight(end)-midnight(start)<90*day)
  requireThat(['all','family','school'].includes(scope)&&[null,0,1,2,3,4,5,6,7,8,9].includes(grade))
  requireThat(['',...subjects].includes(subject)&&sources.includes(source))
  requireThat(!['legacy','island'].includes(source)||(!subject&&scope!=='school'))
  return {start,end,scope,grade,subject,source}
}
export function windows(f,now){
  const from=midnight(f.start),last=midnight(f.end)+day,to=Math.min(now+1,last),length=last-from
  return [{from,to},{from:from-length,to:to-length}]
}
export const inside=(w,t)=>t!=null&&t>=w.from&&t<w.to
export function population(spaces,members,conf,now){
  const excluded=new Set(conf.excluded||[]),approved=new Set(conf.schools||[])
  const valid=new Map(),uncertain=new Set()
  for(const s of spaces){
    if(s.demo||excluded.has(s.id))continue
    if(s.kind==='school'&&!approved.has(s.id)){uncertain.add(s.id);continue}
    valid.set(s.id,s.kind)
  }
  const people=new Map(),roles=[],active=new Set(),native=new Map()
  for(const m of members){
    const scope=valid.get(m.space)
    if(!scope||m.demo||m.joined>now)continue
    const id=m.actor
    if(!people.has(id))people.set(id,{id,created:m.created??null,channel:channels.includes(m.channel)?m.channel:'other',initial:m.initial??'unknown'})
    if(m.revoked!=null&&m.revoked<=now)continue
    const role=m.role==='student'?'student':scope==='school'?'teacher':'parent'
    roles.push({id,scope,role,held:m.held_since!=null})
    if(role==='student'){
      active.add(m.space+'/'+id)
      if(m.native_id&&scope==='family')native.set(m.native_id,id)
    }
  }
  for(const t of conf.teachers||[]){
    if(valid.has(t.space)&&people.has(t.actor)&&t.starts<=now&&t.expires>now&&!t.revoked)
      roles.push({id:t.actor,scope:valid.get(t.space),role:'teacher',held:false})
  }
  return {people:[...people.values()],valid,roles,active,native,unconfirmed:uncertain.size}
}
export function counts(pop,scope){
  const selected=k=>scope==='all'||scope===k
  const sets={parent:new Set(),teacher:new Set(),student:new Set(),current:new Set()}
  let held=0,family=0,school=0
  for(const k of pop.valid.values())if(selected(k))k==='family'?family++:school++
  for(const r of pop.roles)if(selected(r.scope)){
    sets[r.role].add(r.id);sets.current.add(r.id)
    if(r.role==='student'&&r.held)held++
  }
  return {total:pop.people.length,unknown:pop.people.filter(p=>p.created==null).length,unconfirmed:pop.unconfirmed,
    family,school,held,...Object.fromEntries(Object.entries(sets).map(([k,s])=>[k,s.size]))}
}
// The caller supplies a projection with no free text, answer fields or feedback.
export function summarizeQuestion(t,skill,hasRepeat,progress,events,now){
  const orig=[],again=[]
  let initial=true
  for(const e of events){
    if(e.at>now)continue
    if(e.action==='submit'){
      t.submits.push([e.at,e.repeat?'retest':initial?'first':'retry'])
      if(!e.repeat)initial=false
    }
    ;(e.repeat?again:orig).push(e)
  }
  const attempts=groupAttempts(orig),repeats=groupAttempts(again),first=attempts[0],last=attempts.at(-1)
  const assisted=first?.action==='help'||first?.assisted
  const result=assisted?'help':first?.result
  const rounds=reviewRounds(progress,hasRepeat,last,repeats,now).map(({due,attempt,joined})=>
    ({due,joined,assisted:!!(joined&&attempt.assisted),pending:attempt?.result==='needs_review',independent:!!(joined&&!attempt.assisted&&['correct','incorrect'].includes(attempt.result)),pass:!!(joined&&!attempt.assisted&&attempt.result==='correct')}))
  const fixed=result==='incorrect'&&last?.result==='correct'
  return {skill,at:first?.at,result,fixed,correctedAt:fixed?last.markedAt:undefined,pending:last?.result==='needs_review',
    missing:!!(!progress.graded&&t.subject==='数学'&&progress.trouble&&(!hasRepeat||progress.awaitingNew)&&last?.result==='correct'),rounds}
}
