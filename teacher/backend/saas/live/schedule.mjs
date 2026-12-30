import {readSQL} from '../../../sql.mjs'
import {day} from '../db.mjs'
import {seats} from '../seats.mjs'
import {legalVersion,acceptedEditions,acceptedEdition} from '../catalog.mjs'
import {check} from '../validation.mjs'
import {localDay} from '../tutor/policy.mjs'

export const zones=['Asia/Shanghai','Asia/Tokyo','Asia/Singapore','Europe/London','America/New_York','America/Los_Angeles','UTC']
const format=new Map(zones.map(zone=>[zone,new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})]))
const pair=c=>[c.space,c.actor]
const validTime=s=>typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s)
const validDate=s=>typeof s==='string'&&/^20\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s
export function clock(now,p){
  const parts=Object.fromEntries(format.get(p.zone).formatToParts(now).map(x=>[x.type,x.value]))
  const date=parts.year+'-'+parts.month+'-'+parts.day,time=parts.hour+':'+parts.minute
  const weekday=new Date(date).getUTCDay()||7
  const {quietFrom:a,quietTo:b}=p
  const quiet=a!==b&&(a<b?time>=a&&time<b:time>=a||time<b)
  return {date,time,weekday,quiet,due:(!p.resume||date>=p.resume)&&p.days.includes(weekday)&&time>=p.at&&!quiet}
}
export function validateSettings(b,now){
  const {zone,at,days,subjects,stage,level,quietFrom,quietTo,resume,personal}=b
  check(zones.includes(zone)&&validTime(at)&&validTime(quietFrom)&&validTime(quietTo),422,'请核对时区、提醒和静默时间。')
  const list=(a,allowed)=>Array.isArray(a)&&a.length>0&&a.length===new Set(a).size&&a.every(x=>allowed.includes(x))
  check(list(days,[1,2,3,4,5,6,7])&&list(subjects,['语文','数学','英语']),422,'至少选择一天和一门学科。')
  check(['auto','daily','mid','final','break'].includes(stage)&&['auto','basic','normal','hard'].includes(level),422,'请选择阶段和难度。')
  check(typeof personal==='boolean'&&b.subscribe===true&&(!personal||b.personalConsent===true),422,'请单独确认站内订阅和个性化选择。')
  const p={zone,at,days,subjects,stage,level,quietFrom,quietTo,resume}
  const today=clock(now,p).date
  check(resume===''||validDate(resume)&&resume>=today,422,'请选择今天或以后的恢复日期。')
  return p
}
const fetchPref=(q,c)=>q.one('SELECT * FROM learner_schedule WHERE space=$1 AND student=$2',...pair(c))
export async function scheduleState(q,c){
  const v=await fetchPref(q,c)
  const settings=v?.settings.zone?v.settings:null
  return {enabled:!!v?.enabled,personal:!!v?.personal,settings,version:v?.version??0,
    today:clock(c.now,settings??{zone:zones[0],days:[]}).date}
}
async function audit(q,c,event){
  await q.run(`INSERT INTO learner_schedule_events SELECT space,student,version,enabled,personal,edition,updated,$3
    FROM learner_schedule WHERE space=$1 AND student=$2`,...pair(c),event)
  await q.audit(c,'schedule.'+event,c.actor)
}
export async function cancelSchedule(q,c,event='cancel'){
  const result=await q.run(`UPDATE learner_schedule SET enabled=false,personal=false,version=version+1,updated=$3,next_check=NULL
    WHERE space=$1 AND student=$2 AND enabled`,...pair(c),c.now)
  if(result.affectedRows)await audit(q,c,event)
}
export async function updateSchedule(q,c,b){
  if(b.action==='unsubscribe')return cancelSchedule(q,c)
  if(b.action==='generic'){
    check((await q.run(`UPDATE learner_schedule SET personal=false,version=version+1,updated=$3,next_check=$3
      WHERE space=$1 AND student=$2 AND enabled AND personal`,...pair(c),c.now)).affectedRows,409,'请刷新订阅设置。')
  }else{
    const settings=validateSettings(b,c.now)
    await q.run(`INSERT INTO learner_schedule VALUES($1,$2,$3,true,$4,$5,1,$6,$6)
      ON CONFLICT(space,student) DO UPDATE SET enabled=true,edition=excluded.edition,personal=excluded.personal,
      settings=excluded.settings,version=learner_schedule.version+1,updated=excluded.updated,next_check=excluded.updated`,
      ...pair(c),legalVersion,b.personal,JSON.stringify(settings),c.now)
  }
  await audit(q,c,b.action==='generic'?'generic':b.personal?'personal':'general')
}
export async function clearSchedule(q,c,erase=false){
  if(!await q.one("SELECT 1 WHERE to_regclass('learner_schedule') IS NOT NULL"))return
  await cancelSchedule(q,c,'revoked')
  if(erase){
    await q.run('DELETE FROM learner_notices WHERE space=$1 AND student=$2',...pair(c))
    // Keep the version for immutable opt-in evidence. Do not retain erased preference values.
    await q.run("UPDATE learner_schedule SET settings='{}' WHERE space=$1 AND student=$2",...pair(c))
  }
}
async function existing(q,c){
  return q.one(`SELECT s.id,s.state,s.grade,s.formal FROM family_sheets s WHERE space=$1 AND student=$2 AND
    (state='open' OR (grade=$3 AND state='paused') OR (state='done' AND (ended>=$4 OR today=$5)))
    ORDER BY CASE state WHEN 'open' THEN 0 WHEN 'done' THEN 1 ELSE 2 END,opened DESC LIMIT 1`,
    ...pair(c),c.grade,localDay(c.now)*day-8*3600000,localDay(c.now))
}
async function active(q,c){
  if(c.localFamily){
    const allowed=await q.one(`SELECT 1 FROM family_agents f JOIN members m ON m.actor=f.student AND m.space=f.space
      JOIN spaces s ON s.id=m.space JOIN accounts u ON u.id=m.actor
      WHERE f.space=$1 AND f.student=$2 AND f.enabled AND f.quiz_ok AND m.revoked IS NULL AND m.role='student'
        AND s.owner<>m.actor AND s.kind='family' AND NOT s.demo AND u.native_id IS NOT NULL AND NOT u.native_admin`,...pair(c))
    if(!allowed)return false
    const membership=await seats(q,c.space,c.now)
    return !!membership.current&&membership.allowed.some(k=>k.actor===c.actor)
  }
  const p=await q.one(`SELECT 1 FROM learner_preferences p JOIN family_agents a USING(space,student)
    JOIN members m ON m.space=p.space AND m.actor=p.student JOIN spaces s ON s.id=m.space
    WHERE p.space=$1 AND p.student=$2 AND p.ai AND p.edition=ANY($3::text[]) AND a.enabled AND m.revoked IS NULL
    AND m.role='student' AND s.owner=p.student AND s.kind='family' AND NOT s.demo
    AND NOT EXISTS(SELECT 1 FROM learner_cases WHERE space=p.space AND student=p.student AND kind IN ('guardian','close','restrict','withdraw','delete') AND status IN ('open','handling','verified'))
    AND (EXISTS(SELECT 1 FROM solo_model_access WHERE space=p.space AND student=p.student AND personal AND encrypted IS NOT NULL)
      OR EXISTS(SELECT 1 FROM periods b JOIN orders o ON o.id=b.ordered WHERE b.space=p.space AND b.starts<=$4 AND b.ends>$4 AND b.cancelled IS NULL AND o.sku='solo'))`,
    ...pair(c),acceptedEditions,c.now)
  return !!p
}
// Both scheduler and foreground use the same transaction and day key. Nothing here can invoke a model.
export async function due(q,c,pref){
  const p=pref??await fetchPref(q,c)
  if(!p?.enabled||!acceptedEdition(p.edition))return null
  const slot=clock(c.now,p.settings)
  if(!slot.due||!await active(q,c))return null
  const current=await existing(q,c)
  if(current?.state==='done'||current?.formal||current&&current.grade!==c.grade)return null
  const args=[...pair(c),slot.date]
  let card=await q.one('SELECT revision,dismissed,sheet FROM learner_notices WHERE space=$1 AND student=$2 AND local_date=$3',...args)
  if(card?.dismissed)return null
  if(!card||card.revision!==p.version){
    card=await q.one(`INSERT INTO learner_notices(space,student,local_date,delivered,revision) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(space,student,local_date) DO UPDATE SET revision=excluded.revision
      RETURNING revision,dismissed,sheet`,...args,c.now,p.version)
  }
  if(card.sheet&&!current)return null
  return {p,slot,current}
}
export async function tick(q,now,localFamily=false){
  const rows=await q.all(`SELECT p.*,m.grade FROM learner_schedule p JOIN members m ON m.space=p.space AND m.actor=p.student
    WHERE p.enabled AND p.next_check<=$1 ORDER BY next_check,student LIMIT 100`,now)
  for(const p of rows){
    const c={space:p.space,actor:p.student,grade:p.grade,now,localFamily}
    const card=await due(q,c,p)
    await q.run('UPDATE learner_schedule SET next_check=$3 WHERE space=$1 AND student=$2',...pair(c),now+(card?3600000:60000))
  }
  return rows.length
}
export async function installSchedule(db,localFamily=false){
  const sql=await readSQL('postgresql/live/03-schedule.sql')
  // Native families use the parent-managed teacher grant, independent of official personal profiles.
  await db.tx(q=>q.exec(localFamily?sql.replaceAll('REFERENCES learner_preferences','REFERENCES family_agents'):sql))
}

export async function practiceSummary(q,now){
  const from=now-7*day
  const cards=await q.one(`SELECT count(*)::int delivered,count(shown)::int shown,count(n.opened)::int opened,
      count(*) FILTER(WHERE dismissed)::int dismissed,
      count(*) FILTER(WHERE s.state='done')::int finished,
      count(*) FILTER(WHERE s.state='done' AND s.snapshot->'target'->>'mode'='retest')::int retests,
      count(*) FILTER(WHERE s.state='done' AND s.snapshot->'target'->>'mode'='retest'
        AND s.snapshot->'answers'->0->>'correct'='true')::int passed
    FROM learner_notices n LEFT JOIN family_sheets s ON s.id=n.sheet AND s.student=n.student AND s.space=n.space
    WHERE delivered>=$1`,from)
  const counts=await q.one(`SELECT count(*)::int subscribers,count(*) FILTER(WHERE personal)::int personalized,
    (SELECT count(*)::int FROM learner_schedule_events WHERE at_ms>=$1 AND action='cancel') cancelled
    FROM learner_schedule WHERE enabled`,from)
  const costs=await q.one(`SELECT count(*) FILTER(WHERE b.personal)::int own,count(*) FILTER(WHERE NOT b.personal)::int official,
    coalesce(sum(coalesce(u.cost,u.reserved)),0) AS spent
    FROM learner_notice_calls b LEFT JOIN usage u ON u.request=b.request AND u.space=b.space AND u.student=b.student AND NOT b.personal
    WHERE b.created>=$1`,from)
  return {...cards,...counts,own:costs.own,official:costs.official,yuan:Number(costs.spent)/10000000}
}

export async function startSchedule(db){
  let task,timer,done=false
  const run=async()=>{
    let delay=30000
    try{if(await db.tx(q=>tick(q,Date.now()))===100)delay=1000}
    catch{console.warn('practice delivery deferred')}
    if(!done)timer=setTimeout(()=>{task=run()},delay).unref()
  }
  await run()
  return async()=>{done=true;clearTimeout(timer);await task}
}
