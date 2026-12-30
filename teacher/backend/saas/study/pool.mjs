import {individualFor} from './profile.mjs'
import {exclusion,groupKey} from './individual.mjs'
import {check,uuid} from '../validation.mjs'
import {fingerprint} from '../cloud/rights.mjs'
import {itemMarks,combinationFindings,conflict} from '../quality/overlap.mjs'
import {marker} from './support.mjs'
import {hold,roles} from './release.mjs'

const intents=['single','daily','periodic','review']
const compatible=(role,purpose)=>purpose==='review'?['review1','review2','alternate'].includes(role):
  ['diagnostic1','diagnostic2','practice'].includes(role)

// Candidate records are resolved on the server, including grants and course confirmations.
// Used by both the read-only comparison and the isolated transactional rehearsal.
export function assessStock(item,scope,blocked){
  if(!intents.includes(scope.purpose)||!compatible(item.role,scope.purpose))return 'purpose'
  if(item.grade!==scope.grade)return 'grade'
  if(!scope.active||!item.allowed)return 'rights'
  if(!item.confirmed)return 'unconfirmed'
  if(!item.reviewed)return 'review'
  if(scope.purpose==='review'&&item.subject!=='数学')return 'manual_reading'
  if(item.unknown)return 'unknown_exposure'
  if(!item.prompt)return 'missing'
  for(const mark of itemMarks(item))if(blocked.has(mark))return blocked.get(mark)
  return null
}

export function comparePool(entries,scope,blocked=new Map()){
  const exclusions={},chosen=[],marks=new Map(blocked)
  for(const item of entries){
    const reason=assessStock(item,scope,marks)
    if(reason){exclusions[reason]=(exclusions[reason]??0)+1;continue}
    chosen.push(item)
    for(const mark of itemMarks(item))marks.set(mark,'same_family')
  }
  return {chosen,exclusions}
}

// Six roles must be simultaneously satisfiable. Do not add the marginal role counts.
export function completeSet(items){
  const pools=roles.map(role=>({role,items:items.filter(x=>
    (x.roles??[x.role]).includes(role)&&x.reviewed&&x.allowed&&x.prompt&&x.form)}))
    .sort((a,b)=>a.items.length-b.items.length)
  const chosen=[],taken=new Set()
  let attempts=0
  function search(n){
    if(n===roles.length)return true
    const {role,items}=pools[n]
    for(const x of items){
      if(++attempts>50000)return false
      if(chosen.some(y=>y.form===x.form||y.topic!==x.topic||y.topicRev!==x.topicRev||y.grade!==x.grade||
        y.subject!==x.subject||y.id&&x.id===y.id))continue
      const marks=itemMarks(x)
      if(marks.some(k=>taken.has(k)))continue
      const entry={...x,role}
      if(combinationFindings([...chosen,entry]).length)continue
      chosen.push(entry)
      for(const k of marks)taken.add(k)
      if(search(n+1))return true
      chosen.pop()
      for(const k of marks)taken.delete(k)
    }
    return false
  }
  const complete=search(0)
  return {complete,limited:attempts>50000,
    byRole:Object.fromEntries(pools.map(p=>[p.role,p.items.length])),
    selection:complete?Object.fromEntries(chosen.map(x=>[x.role,x.id])):{}}
}

export async function blockedFor(q,c,student,entries,omit,exempt=new Set()){
  const args=[c.space,student],blocked=new Map()
  const stock=await q.all('SELECT mark,seen,allocation FROM study.stock WHERE space=$1 AND student=$2',...args)
  for(const row of stock)if(row.allocation!==omit&&(row.seen||!exempt.has(row.mark)))
    blocked.set(row.mark,row.seen?'seen':'reserved')
  const remember=(item,reason)=>{
    if(item?.prompt)for(const k of itemMarks(item))blocked.set(k,reason)
  }
  const tasks=await q.all('SELECT assigned_content(id) AS course FROM assignments WHERE space=$1 AND student=$2',...args)
  for(const {course} of tasks){
    if(course?.passage)blocked.set(marker(course.passage),'material')
    for(const x of course?.questions??[]){
      remember({...x,passage:course.passage},'assigned')
      if(x.alt&&!exempt.has(marker(x.alt.prompt)))remember(x.alt,'reserved')
    }
  }
  for(const {entry} of await q.all('SELECT entry FROM variants WHERE space=$1 AND student=$2',...args))
    if(!exempt.has(marker(entry.prompt)))remember(entry,'variant')
  for(const r of await q.all('SELECT mark,shape FROM study.rounds WHERE space=$1 AND student=$2',...args)){
    blocked.set(r.mark,'round');blocked.set(r.shape,'round')
  }
  // Expand legacy exact marks into their shape/material families when the source is known.
  const expand=x=>{
    if(x?.prompt&&blocked.has(marker(x.prompt)))remember(x,blocked.get(marker(x.prompt)))
  }
  for(const p of c.studyPacks?.values()??[]){
    if(p.grade!==entries[0]?.grade)continue
    for(const x of p.questions){expand(x);expand(x.alt)}
  }
  for(const g of c.studyGroups??[])for(const x of g.items)expand(x)
  for(const x of entries)expand(x)
  return blocked
}

// Called within the existing scoped transaction. resolve must reload current policy, student,
// grade epoch, course version and allowed rows, never trust a preview supplied by the browser.
export async function allocatePool(q,c,{student,purpose,action,request,token},resolve){
  check(c.owner?c.students.some(m=>m.actor===student):c.actor===student,403)
  check(intents.includes(purpose)&&['preview','confirm','display','release'].includes(action),422)
  const args=[c.space,student],write=action!=='preview'
  if(write)uuid(request)
  const alloc='pool/'+request
  const old=write&&await q.one('SELECT * FROM study.pool_holds WHERE space=$1 AND student=$2 AND request=$3 FOR UPDATE',...args,request)
  if(old)check(old.purpose===purpose&&old.token===token,409,'占用请求已变化')
  if(action==='release'){
    check(old,409)
    if(old.status==='held'){
      await q.run('DELETE FROM study.stock WHERE space=$1 AND student=$2 AND allocation=$3 AND NOT seen',...args,alloc)
      await q.run("UPDATE study.pool_holds SET status='released' WHERE space=$1 AND student=$2 AND request=$3",...args,request)
      return {status:'released'}
    }
    return {status:old.status}
  }
  const live=await resolve(q,c,student,purpose)
  const grade=c.owner?c.students.find(m=>m.actor===student)?.grade:c.grade
  check(c.period&&live?.active&&live.grade===grade&&live.epoch&&live.version&&live.student===student&&live.space===c.space,409,'授权或年级已变化')
  const {entries}=live
  check(Array.isArray(entries)&&entries.length<=72,422)
  const blocked=await blockedFor(q,c,student,entries,old?alloc:null)
  const {chosen,exclusions}=comparePool(entries,{...live,purpose},blocked)
  const next=fingerprint([args,purpose,live.grade,live.epoch,live.version,chosen])
  if(action==='preview')return {count:chosen.length,exclusions,token:next}
  check(token===next&&chosen.length>0&&chosen.length===entries.length&&!combinationFindings(chosen).length,409,'请重新确认范围或更换题目')
  const marks=[...new Set(chosen.flatMap(itemMarks))].sort()
  if(old){
    check(old.status!=='released'&&fingerprint(old.marks)===fingerprint(marks),409)
    if(action==='display'&&old.status==='held'){
      const updated=await q.all('UPDATE study.stock SET seen=true WHERE space=$1 AND student=$2 AND allocation=$3 AND NOT seen RETURNING mark',...args,alloc)
      check(updated.length===marks.length,409,'题目已经展示或被撤回')
      await q.run("UPDATE study.pool_holds SET status='seen' WHERE space=$1 AND student=$2 AND request=$3",...args,request)
      return {status:'seen'}
    }
    return {status:old.status,replayed:true}
  }
  check(action==='confirm',409)
  await hold(q,c,student,[{marks}],alloc)
  await q.run("INSERT INTO study.pool_holds VALUES ($1,$2,$3,$4,$5,$6,'held')",...args,request,purpose,token,marks)
  return {status:'held'}
}

// Only count summaries leave the transaction. An optional observer cannot affect selection.
export async function shadowPool(q,c,member,purpose,entries,{exempt=[]}={}){
  if(!c.study?.stockObserver&&!c.study?.personalized)return
  const rows=entries.map((x,ordinal)=>({...x,ordinal,role:purpose==='review'?'alternate':'practice',grade:x.grade??member.grade,
    confirmed:x.confirmed??true,reviewed:x.reviewed??true,allowed:x.allowed??true}))
  const blocked=await blockedFor(q,c,member.actor,rows,null,new Set(exempt))
  const {chosen,exclusions}=comparePool(rows,{purpose,grade:member.grade,active:!!c.period},blocked)
  const problems=combinationFindings(chosen).map(f=>f.code)
  const facts={purpose,grade:member.grade,old:entries.length,eligible:chosen.length,exclusions,problems}
  try{await c.study.stockObserver?.(facts)}catch{/* Optional reporters cannot veto the original selection. */}
  return {eligible:new Set(chosen.map(v=>v.ordinal)),ok:chosen.length===entries.length&&!problems.length}
}

// Called before budgeting so an excluded item cannot consume the child's study time.
// Compare the primary AND its reserved variant. Keep the first eligible item in plan order.
export async function filterStock(q,c,m,purpose,options,describe,reject){
  if(!c.study?.personalized||!options.length)return options
  const rows=options.map(describe)
  const blocked=await blockedFor(q,c,m.actor,rows,null)
  const accepted=[]
  const plan=await individualFor(q,c,m),seen=new Set()
  return options.filter((option,i)=>{
    // A stage exam tests only the primary. Its sealed alternate must qualify again at review time.
    const first=rows[i],alt=purpose==='periodic'?null:first.alt
    if(plan){
      const why=exclusion(plan,first.subject,first)
      if(why){reject(option,why);return false}
      if(seen.has(groupKey(m.grade,first.subject,first))){reject(option,'同类能力只保留一道题');return false}
    }
    const batch=[first,...(alt?[{...alt,role:'review1',subject:first.subject,grade:m.grade}]:[])]
    const ok=batch.every(x=>!itemMarks(x).some(k=>blocked.has(k)))&&
      !combinationFindings(batch).length&&!batch.some(x=>accepted.some(y=>conflict(x,y)))
    if(!ok){reject(option,'同类题、同篇材料或核验题已占用，需补新题');return false}
    if(plan)seen.add(groupKey(m.grade,first.subject,first))
    accepted.push(...batch)
    for(const x of batch)for(const mark of itemMarks(x))blocked.set(mark,'reserved')
    return true
  })
}
export async function pairAllowed(q,c,m,pair){
  if(!c.study?.personalized)return true
  const options=await filterStock(q,c,m,'single',[pair],x=>({...x,subject:'数学',grade:m.grade,alt:x.repeat}),()=>{})
  return options.length===1
}

export async function personalInventory(q,c,m,groups){
  const rows=groups.flatMap(g=>g.items.map(x=>({...x,grade:m.grade})))
  if(!rows.length)return groups
  const blocked=await blockedFor(q,c,m.actor,rows,null)
  return groups.map(g=>({...g,items:g.items.filter(x=>!itemMarks(x).some(k=>blocked.has(k)))}))
}
