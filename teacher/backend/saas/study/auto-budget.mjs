import {day,hash,id,scoped} from '../db.mjs'
import {check} from '../validation.mjs'
import {localDay,fields} from '../tutor/policy.mjs'
import {rate,budget} from '../advisor.mjs'
import {canGenerate,generateSupplement} from './supplements.mjs'
import {protectedWork} from './exam-guard.mjs'

const fen=100000
const match=(c,m,version)=>hash(JSON.stringify(['budget-1',c.space,c.actor,c.period.ordered,m.actor,m.grade,
  version,rate.version,c.study.allowModel?'approved':'local']))
const policy=(q,c,m)=>q.one('SELECT * FROM study.teacher_budget WHERE space=$1 AND student=$2',c.space,m.actor)
const paid=(q,c,m)=>q.all(`SELECT u.ordered,u.reserved,u.cost,a.local_day,s.state
  FROM study.auto_fills a JOIN usage u USING(space,student,request)
  JOIN study.grade_supplements s USING(space,student,request)
  WHERE a.space=$1 AND a.student=$2 AND (u.ordered=$3 OR a.local_day=$4 OR u.cost IS NULL)
  ORDER BY a.created DESC`,c.space,m.actor,c.period.ordered,localDay(c.now))
function totals(c,rows){
  const sum=rs=>rs.reduce((n,v)=>n+Number(v.cost??v.reserved),0)
  const today=rows.filter(x=>x.local_day===localDay(c.now))
  return {today:sum(today),used:sum(rows.filter(x=>x.ordered===c.period.ordered)),
    pending:rows.some(x=>x.cost===null),status:today[0]?.state??null}
}
function available(c,m){
  return canGenerate(c)&&c.study.control.live&&c.study.papersOn&&!c.study.paused?.has(m.actor)
}
export async function allowance(q,c,m,scope){
  check(c.owner)
  const pref=await policy(q,c,m)
  const same=pref?.author===c.actor&&pref?.binding===match(c,m,scope.version)
  return {revision:pref?.revision??null,enabled:!!(same&&pref.enabled),expired:!!(pref?.enabled&&!same),
    possible:available(c,m)&&Object.keys(scope.policy.grants??{}).length>0,
    dailyFen:same?pref.daily/fen:0,cycleFen:same?pref.ceiling/fen:0,maxFen:Math.floor(rate.limit/fen),
    ...totals(c,await paid(q,c,m))}
}
export async function saveAllowance(q,c,m,scope,b){
  check(c.owner&&!c.demo&&c.kind==='family'&&!c.study.online)
  fields(b,['student','revision','version','dailyFen','cycleFen','enabled','confirmed'])
  const before=await allowance(q,c,m,scope)
  check(typeof b.enabled==='boolean'&&b.confirmed===true,422,'请确认本次设置')
  check(before.revision===b.revision&&(!b.enabled||scope.version===b.version),409,'请刷新预算和已学范围')
  const d=b.enabled?b.dailyFen:0,limit=b.enabled?b.cycleFen:0
  if(b.enabled){
    check(before.possible,409,'请先确认已学范围和模型授权')
    check(Number.isSafeInteger(d)&&Number.isSafeInteger(limit)&&d>=1&&d<=limit&&limit<=before.maxFen,422,'请设置有效的每日及本期上限')
  }
  await q.run(`INSERT INTO study.teacher_budget VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT(space,student) DO UPDATE SET author=excluded.author,revision=excluded.revision,
    binding=excluded.binding,enabled=excluded.enabled,daily=excluded.daily,ceiling=excluded.ceiling,updated=excluded.updated`,
    c.space,m.actor,c.actor,id(),match(c,m,scope.version),b.enabled,d*fen,limit*fen,c.now)
  return allowance(q,c,m,scope)
}

// Only the service can derive the topic and difficulty. No student-provided task,
// student id, prompt, model name or amount enters this command.
function pick(view){
  if(['unconfirmed','paused','exam','time'].includes(view.reason))return null
  const rows=view.topics.filter(t=>t.allowed&&!t.controlled&&t.count!==2)
  if(rows.some(t=>t.pending))return null
  return rows.filter(t=>t.refill&&t.needed&&!t.deferTo&&(!t.blocked||t.cooling)&&
    !(t.supply?.match&&!t.supply.enabled)&&t.adaptive.attempts>0)
    .sort((a,b)=>a.priority-b.priority||a.stock[a.adaptive.target-1]-b.stock[b.adaptive.target-1]||
      b.errors-a.errors||a.id.localeCompare(b.id))[0]
}

// A narrow family grant, re-read on both sides of the network operation. The child's
// authenticated session remains a student; this context is never returned to a route.
async function service(q,authorize){
  const child=await authorize(q)
  check(!child.owner&&child.kind==='family'&&child.period&&!child.demo&&child.heldSince===null)
  const m=child.seating.allowed.find(x=>x.actor===child.actor&&x.grade===child.grade)
  check(m)
  const row=await q.one(`SELECT a.author,a.revision,u.native_id FROM study.teacher_budget a
    JOIN members parent ON (parent.space,parent.actor)=(a.space,a.author)
    JOIN accounts u ON u.id=a.author
    WHERE a.space=$1 AND a.student=$2 AND a.enabled AND parent.revoked IS NULL AND parent.role='owner'`,child.space,m.actor)
  check(row&&!await protectedWork(q,child))
  return {space:child.space,actor:row.author,owner:true,kind:'family',demo:false,role:'owner',
    period:child.period,now:child.now,students:[m],seating:child.seating,autoLocal:!!row.native_id,
    stamp:row.revision,autoRevision:row.revision}
}
export async function autoFill(db,authorize,catalog,gradeCall){
  let chosen
  const request=id()
  const before=async(q,c)=>{
    const m=c.students[0]
    check(c.study?.individual&&available(c,m)&&!c.study.online&&c.study.gradeBank?.())
    const view=await gradeCall(q,c,'gradePreview',{student:m.actor,mode:'mix'})
    const target=pick(view)
    check(target)
    const pref=await policy(q,c,m)
    check(pref.enabled&&pref.revision===c.autoRevision&&pref.binding===match(c,m,view.scopeVersion))
    const marker=JSON.stringify([pref.revision,c.period.ordered,localDay(c.now),view.scopeVersion,target.id,target.adaptive.target,target.at,target.stock])
    if(chosen)check(chosen===marker,409,'补题条件已改变')
    chosen=marker
    return {request,student:m.actor,version:view.scopeVersion,topic:target.id,level:target.adaptive.target,confirmed:true}
  }
  const reserve=async(q,c,b,bound)=>{
    const m=c.students[0],pref=await policy(q,c,m)
    const wallet=await budget(q,c)
    const use=totals(c,await paid(q,c,m))
    // The just-created usage reservation is in the family wallet, but is not yet
    // linked to auto_fills. Any other unsettled use stops automatic spending.
    check(wallet.pending===1&&!wallet.frozen&&!use.pending&&!use.status&&use.today+bound<=pref.daily&&use.used+bound<=pref.ceiling,429)
    await scoped(q,c,()=>q.run('INSERT INTO study.auto_fills VALUES ($1,$2,$3,$4,$5,$6)',c.space,m.actor,b.request,pref.revision,localDay(c.now),c.now))
    await q.audit(c,'grade.automatic.request',m.actor)
  }
  return generateSupplement(db,q=>service(q,authorize),catalog,gradeCall,null,{before,reserve})
}

// One in-flight job per student. A failed or interrupted request retains its daily
// receipt and its reservation. No retries, no polling and no blocking on a provider.
export function preparationQueue(db,catalog,gradeCall,reset){
  const running=new Map()
  let closed=false
  const drain=async()=>{await Promise.allSettled([...running.values()])}
  return {
    trigger(key,authorize){
      if(closed||running.has(key))return
      const job=autoFill(db,authorize,catalog,gradeCall)
        .catch(()=>null).finally(()=>{running.delete(key);reset?.()})
      running.set(key,job)
    },
    drain,
    async close(){closed=true;await drain()}
  }
}
