import {check} from '../validation.mjs'
import {fingerprint} from '../cloud/rights.mjs'
import {completeSet,comparePool} from '../study/pool.mjs'

const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=10000
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_.-]{1,64}$/.test(s)
export function topicStatus(items,scope,blocked){
  const mapped=items.filter(i=>i.mapped)
  const checked=mapped.filter(i=>i.reviewed)
  const licensed=checked.filter(i=>i.allowed)
  const assessed=comparePool(licensed,scope,blocked)
  const shape=completeSet(licensed)
  return {mapped:mapped.length,reviewed:checked.length,authorized:licensed.length,
    positions:shape.byRole,complete:shape.complete,limited:shape.limited,
    free:assessed.chosen.length,exclusions:assessed.exclusions}
}

// 'free' counts only mutually compatible, unheld, unseen items for the requested purpose.
// Bound commitments are removed from demand as well as from free inventory.
export function gapFor(d){
  const {required,bound,free,reserve=0}=d
  check([required,bound,free,reserve].every(count)&&bound<=required,422,'无效库存或计划')
  const missing=Math.max(0,required-bound+reserve-free)
  const reason=!d.learned?'lesson':!d.mapped?'mapping':!d.authorized?'rights':
    d.purpose==='review'&&d.subject!=='数学'?'manual_reading':!missing?'covered':
    d.pending?'editorial':d.unknown?'exposure':d.held?'reservation':d.noTime?'time':'content'
  return {reason,missing,author:reason==='content'&&d.canAuthor===true}
}

// Run on the full internal cohort, never on a filtered dashboard. A public batch contains only
// curriculum parameters, not the students, mistakes, dates of birth or source papers.
export function buildNeeds(rows){
  const groups=new Map()
  for(const d of rows){
    const gap=gapFor(d)
    if(!gap.author)continue
    // Only a fixed editorial floor can ask for a reading reserve. No student-triggered scheduling.
    if(d.purpose==='manualReview')check(d.curriculumFloor===true&&!d.student&&['语文','英语'].includes(d.subject),422,'阅读保留题只允许教研备题')
    const {domain,topic,revision,purpose,form,difficulty,window}=d
    check([domain,topic,form,window].every(key)&&/^G[1-9]-[MCE][1-9]\d*$/.test(topic)&&
      Number.isSafeInteger(revision)&&revision>0&&['diagnostic','example','transfer','review','manualReview'].includes(purpose)&&
      [1,2,3].includes(difficulty),422,'缺口参数不合法')
    const payload={domain,topic,revision,purpose,form,difficulty,window}
    const id=fingerprint(payload)
    if(!groups.has(id))groups.set(id,{payload,sample:new Set(),missing:0,floor:0})
    const g=groups.get(id)
    if(d.curriculumFloor===true)g.floor=Math.max(g.floor,gap.missing)
    else if(d.student){
      g.sample.add(d.student)
      g.missing=Math.max(g.missing,gap.missing)
    }
  }
  const output=[]
  for(const [key,g] of groups){
    const count=Math.max(g.floor,g.sample.size>=5?g.missing:0)
    if(count)output.push({key,...g.payload,count})
  }
  const priority={review:0,manualReview:0,diagnostic:1,transfer:2,example:3}
  return output.sort((a,b)=>priority[a.purpose]-priority[b.purpose]||a.window.localeCompare(b.window)||a.key.localeCompare(b.key))
}

// Replace a complete scan for one domain and window. No jobs, calls or fees are created by a scan.
export async function saveNeeds(db,domain,window,rows){
  check(key(domain)&&key(window)&&rows.every(r=>r.domain===domain&&r.window===window),422)
  const needs=buildNeeds(rows)
  return db.tx(async q=>{
    const old=await q.all("SELECT key FROM editorial.need WHERE domain=$1 AND payload->>'window'=$2",domain,window)
    const active=new Set(needs.map(n=>n.key))
    for(const r of old)if(!active.has(r.key))await q.run('DELETE FROM editorial.need WHERE domain=$1 AND key=$2',domain,r.key)
    for(const n of needs)await q.run(`INSERT INTO editorial.need VALUES ($1,$2,$3)
      ON CONFLICT(domain,key) DO UPDATE SET payload=excluded.payload WHERE editorial.need.payload<>excluded.payload`,
      domain,n.key,JSON.stringify(n))
    return needs
  })
}
