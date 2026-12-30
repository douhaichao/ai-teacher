import {promptText,reviewHints,subjects} from './quiz-sources.mjs'
import {subjectFor} from './scan.mjs'

// Match only within a subject. Keep independent subskills (e.g. place vs time).
const key=(subject,name)=>subject+'|'+name.normalize('NFKC').toLowerCase()
  .replace(/[\s·、，,()《》“”/\-]/g,'').replace(/(?:的)?(?:辨析|应用|运用|专项|用法|练习|计算)$/,'')
const usable=name=>{
  if(typeof name!=='string'||name.length<2||name.length>32||/待确认|待匹配|说清步骤/.test(name))return false
  try{return !!promptText(name)}catch{return false}
}
export function dailyMix(ctx,recall){
  const {cal,count,subject,prompt,sources}=ctx
  const constraint=prompt.replace(/(?:只考|只练|仅限)(?:语文|数学|英语|英文)(?=$|[，。\s])/g,'')
  if(cal.stage!=='daily'||cal.todayOnly||count<2||/只(?:考|练|做|出|复习)|仅限|专项|不要新题/.test(constraint))return null
  const inScope=s=>subjects.includes(s)&&(subject==='自动'||subject===s)
  const seen=new Map(),paused=new Set(),active=new Map()
  const remember=(s,n)=>{
    if(inScope(s)&&usable(n))seen.set(key(s,n),s+' · '+n)
  }
  for(const e of recall.rows)remember(e.subject??subjectFor(e.code),e.name)
  for(const t of recall.tracks){
    if(!inScope(t.subject)||!usable(t.name)||t.code.endsWith('.steps'))continue
    const k=key(t.subject,t.name)
    remember(t.subject,t.name)
    if(t.pending||t.phase!=='practice')paused.add(k)
    else if(!active.has(k))active.set(k,t)
  }
  const weak=[...active].filter(([k])=>!paused.has(k)).map(([,t])=>t)
    .sort((a,b)=>b.misses-a.misses||b.lastMiss-a.lastMiss).slice(0,count-1)
  const explore=Math.min(2,count-Math.max(1,weak.length))
  const slots=weak.map(({code,subject,name})=>({role:'review',code,subject,name}))
  while(slots.length<count-explore)slots.push({role:'warmup'})
  while(slots.length<count)slots.push({role:'explore'})
  // Reuse the existing spare candidate. It never increases the issued count.
  if(count>=3)slots.push(explore===2&&weak.length?slots[0]:{role:'explore'})
  const hints=reviewHints(sources)
  return {slots,weak,seen,paused,active,explore,hints,
    avoid:[...seen.values()].slice(-24).concat(hints)}
}

export function mixTask(mix,i,count){
  const slot=mix.slots[i],prefix=i===count?'备选，另换情境。':''
  if(slot.role==='review')return {重点:prefix+'错题巩固，精确匹配指定考点，换情境提问。skill 原样填写指定考点。',指定学科:slot.subject,指定考点:slot.name}
  if(slot.role==='explore')return {重点:prefix+'新方向，ref 必须为 0。在已开放范围找未考过的相邻考点，换解法或考查角度，不能只是换数字、措辞或情境。'}
  return {重点:'热身。优先用学过的对话考点，有对应提问须填编号，没有时按年级选一个基础考点。'}
}

// Task roles, mastery IDs, and the quota are assigned only by the server.
export function matchSlot(mix,id,subject,name,ref){
  const slot=mix.slots[id-1],k=key(subject,name)
  if(!slot||mix.paused.has(k))return null
  if(slot.role==='review'){
    if(key(slot.subject,slot.name)!==k)return null
    return {quizRole:slot.role,code:slot.code,name:slot.name}
  }
  if(mix.active.has(k))return null
  if(slot.role==='explore'){
    if(ref!==0||mix.seen.has(k)||mix.hints.some(h=>name.includes(h)||h.includes(name)))return null
    // A narrower-looking alias of an existing point is still consolidation.
    for(const known of mix.seen.keys()){
      const [s,term]=known.split('|'),candidate=k.slice(subject.length+1)
      if(s===subject&&Math.min(term.length,candidate.length)>=3&&(term.includes(candidate)||candidate.includes(term)))return null
    }
  }
  return {quizRole:slot.role}
}
export function pickMix(ctx,items){
  const selected=[],keys=new Set()
  let fresh=0
  for(const t of items){
    const k=key(t.subject,t.title)
    if(keys.has(k)||t.quizRole==='explore'&&fresh===2)continue
    keys.add(k)
    if(t.quizRole==='explore')fresh++
    selected.push(t)
    if(selected.length===ctx.count)break
  }
  return selected.sort((a,b)=>Number(a.quizRole==='explore')-Number(b.quizRole==='explore'))
}
