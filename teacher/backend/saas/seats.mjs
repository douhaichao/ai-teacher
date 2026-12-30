import {day} from './db.mjs'
import {check} from './validation.mjs'

// Add-ons consume time only while the base is live. A cancelled base still accounts
// for the time before cancellation. Only same-space transactions may consult this.
function lifetime(extra,terms,now){
  let left=30*day
  let from=extra.starts
  for(const p of terms){
    const end=Math.min(p.ends,p.cancelled??Infinity)
    const start=Math.max(from,p.starts)
    if(end<=start)continue
    if(start+left<=end && start+left<=now)return {ends:start+left,remaining:0}
    left-=Math.max(0,Math.min(now,end)-start)
    from=Math.max(from,end)
  }
  return {ends:now+left,remaining:left}
}
export async function seats(q,space,now){
  const terms=await q.all(`SELECT p.*,o.sku,o.quantity,o.tariff FROM ${q.managed?'teacher_periods':'periods'} p JOIN orders o ON p.ordered=o.id
    WHERE p.space=$1 ORDER BY starts`,space)
  const current=terms.find(p=>p.cancelled==null&&p.starts<=now&&p.ends>now)
  const extras=await q.all(`SELECT e.*,o.quantity FROM extra_periods e JOIN orders o ON e.ordered=o.id
    WHERE e.space=$1 ORDER BY starts`,space)
  const ended=[]
  let plus=0
  for(const e of extras){
    const t=lifetime(e,terms,now)
    e.ends=Math.min(e.cancelled??Infinity,t.ends)
    e.remaining=e.cancelled==null?t.remaining:0
    if(current&&e.remaining>0&&e.starts<=now)plus+=e.quantity
    if(!e.remaining)ended.push(e.ends)
  }
  const base=current?.quantity??0,capacity=base+plus
  const students=await q.all(`SELECT actor,label,grade,held_since FROM members WHERE space=$1 AND role='student'
    AND revoked IS NULL ORDER BY preference DESC,joined,joined_order`,space)
  // An expired base is handled by its own grace window. Never remove a student on downgrade.
  if(current){
    const changedAt=Math.max(current.starts,...ended.filter(n=>n<=now))
    for(const [index,u] of students.entries()){
      const held=index>=capacity?(u.held_since??changedAt):null
      if(held!==u.held_since)await q.run('UPDATE members SET held_since=$3 WHERE space=$1 AND actor=$2',space,u.actor,held)
      u.held_since=held
    }
  }
  const open=await q.all(`SELECT id FROM invites WHERE space=$1 AND revoked IS NULL AND accepted IS NULL
    AND expires>$2 ORDER BY issued,id`,space,now)
  const used=Math.min(students.length,capacity)
  const reserved=Math.min(open.length,capacity-used)
  const available=capacity-used-reserved
  return {current,terms,extras,students,allowed:students.filter(u=>u.held_since==null),
    pending:open.slice(0,reserved),counts:{base,plus,capacity,used,reserved,available,legacy:current?.sku==='legacy'}}
}
export function needSpace(c){
  check(c.seating.current,403,'尚未开通或本期已结束')
  check(c.seating.counts.available>0,409,c.kind==='family'?'没有空余学生席位，请先增购或取消待加入的邀请。':'机构试用席位已满')
}
