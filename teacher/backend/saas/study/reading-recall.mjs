import {localDay} from '../tutor/policy.mjs'

// Point codes are stable across passages and languages. Only published codes and
// fixed instructions may be passed into a new model prompt, never old answers.
export const pointTypes={
  detail:{name:'定位关键信息',skill:0,ask:'直接问原文明确写出的一个具体人物、时间、地点、物品或动作。用“谁、哪里、什么、哪个”或 Who / Where / What 开头，不问理由'},
  sequence:{name:'梳理顺序与变化',skill:0,ask:'联系前后两处，问先后顺序或前后发生的变化。题干使用“先后、后来、变化”或 what changed / what happened next'},
  cause:{name:'解释原因与结果',skill:1,ask:'根据前后线索解释具体事件发生的原因，答案必须能解释原因，不能把题干换一种说法当成答案。题干用“为什么”或 Why 开头，不能只要求复述做法'},
  intent:{name:'推断行为目的',skill:1,ask:'由具体行为推断人物的用意，必须出现“目的、用意、想达到”或 purpose / trying to achieve'},
  feeling:{name:'分析人物感受',skill:1,ask:'结合言行推断人物的情绪或态度，必须出现“感受、心情、态度”或 feel / attitude'},
  evidence:{name:'用原文支持观点',skill:1,ask:'给出一个明确判断，追问文中哪处证据支持该判断。题干必须出现“证据、依据、能说明、能证明”或 evidence / supports / shows that'},
  main:{name:'概括主旨',skill:2,ask:'概括文章核心意思。题干必须出现“主旨、主要、概括”或 main idea / mainly'},
  effect:{name:'分析表达效果',skill:2,ask:'指定原文中的写法或用词，分析它对表达有什么作用，必须出现“表达效果、作用”或 effect'}
}
const patterns=[
  ['evidence',/证据|依据|能证明|能说明|支持.{0,10}(观点|判断)|哪些?细节.{0,6}(看出|体现)|\bevidence\b|\bsupports?\b|\bshows? (?:that|how)\b/i],
  ['effect',/作用|表达效果|写作手法|这样写.{0,5}好处|\beffect\b/i],
  ['intent',/目的|用意|意图|想达到|是为了什么|\bpurpose\b|\btry(?:ing)? to (achieve|do)\b/i],
  ['cause',/为什么|为何|原因|缘故|导致|因果|什么使得|是什么让|\bwhat (?:made|led|caused)\b|\bwhy\b|\breasons?\b|\bcaus(?:ed?|es)\b/i],
  ['main',/概括|主旨|大意|主题|主要(讲|内容|写|描|说|介绍|观点|意思|想|表达|反映|说明|告诉)|中心思想|最想告诉|\bmain (?:idea|message|point|theme)\b|\bmainly\b|\bsummari[sz]e/i],
  ['feeling',/感受|情绪|心情|态度|心境|\bfeel(?:ing|s|ings)?\b|\bfelt\b|\battitude\b/i],
  ['sequence',/后来|接下来|之后发生|先后|顺序|变化|前后|改变了什么|\b(?:changed?|changes|next|sequence|in order|afterwards)\b/i],
  ['detail',/什么|哪里|哪[儿个些一位种里天项两几座]|谁|多少|何时|何处|几[时点个种]|做了|怎样|怎么|\b(?:who|what|which|how|where|when|name|list)\b/i]
]
export function classifyPoint(ask){
  return patterns.find(([,pattern])=>pattern.test(ask))?.[0]??null
}
export function pointCodes(w){
  // Earlier two-part questions stored a joined prompt with no per-point ask.
  const split=w.prompt?.match(/[^？?]+[？?]/gu)??[]
  return (w.points??[]).map((p,i)=>Object.hasOwn(pointTypes,p.code)?p.code:
    classifyPoint(p.ask??(split.length===2?split[i]:'')))
}

// Compute from original evidence on each read. Appeals never make an uncertain
// per-point verdict into independent proof. This also handles historical jobs.
function originalWriting(row){
  const first=row.writing?.rounds?.[0]
  if(row.lesson_help||!first||first.result==='needs_review'||row.written_state?.result==='needs_review')return null
  if(row.audit?.length){
    const [start,next]=row.audit
    if(start.action!=='submit'||start.assisted||next&&next.action!=='submit')return null
  }else if(row.written_state?.action==='decide'&&row.writing.rounds.length===1)return null
  return first
}

// A whole-answer review must never certify both sub-points. Only a
// specifically adjudicated point can contribute while the rest are pending.
export function firstWriting(row){
  const original=originalWriting(row),w=row.writing
  if(!w?.rulings||row.lesson_help||!w.rounds?.[0]||row.audit?.[0]?.assisted)return original
  const items=w.points.map((_,i)=>{
    const decision=w.rulings[i]?.verdict
    return decision?{hit:decision==='pending'?undefined:decision==='pass'}:original?.items?.[i]??{}
  })
  return items.some(x=>typeof x.hit==='boolean')?{items}:null
}

// Caller supplies only this student's grade and language, in submission order.
// Aggregate repeated prompts of one type on the same day as a single observation.
function observations(events){
  const seen=new Set(),records=new Map()
  for(const row of events){
    if(seen.has(row.book)||!row.submitted)continue
    seen.add(row.book)
    const mark=firstWriting(row)
    if(!mark?.items)continue
    const date=localDay(Number(row.submitted))
    const target=row.teacher?.target
    pointCodes(row.writing).forEach((code,i)=>{
      const hit=mark.items[i]?.hit
      if(!code||typeof hit!=='boolean')return
      if(!records.has(code))records.set(code,new Map())
      const days=records.get(code)
      const current=days.get(date)??{date,hit:true}
      current.hit&&=hit
      if(target?.code===code)current.target=target
      days.set(date,current)
    })
  }
  return records
}

export const dateOf=d=>new Date(d*86400000).toISOString().slice(0,10)
function track(code,days,today){
  let phase='observe',streak=0,due=null,failed=0,scheduled=null,mastered=null
  const recent=[]
  for(const {date,hit,target} of days.values()){
    recent.push(hit)
    if(recent.length>4)recent.shift()
    const misses=recent.filter(hit=>!hit).length
    if(phase==='observe'||phase==='mastered'){
      if(!hit&&misses>=2){
        phase='practice';streak=0;mastered=null;scheduled=date
      }
      continue
    }
    if(phase==='practice'){
      if(!hit)streak=0
      if(target?.mode!=='practice')continue
      scheduled=date
      if(hit&&++streak===2){phase='waiting';due=date+7}
      continue
    }
    // Ordinary reading and corrected answers cannot replace a delayed check.
    if(target?.mode!=='retest'||target.due!==dateOf(due)||date<due)continue
    scheduled=date
    due=null
    if(hit){
      phase='mastered';mastered=date
      recent.length=0
    }else{
      failed++;phase='practice';streak=0
    }
  }
  if(phase==='waiting'&&today>=due)phase='retest'
  return {code,name:pointTypes[code].name,phase,streak,failed,misses:recent.filter(ok=>!ok).length,
    days:days.size,window:recent.length,due:due==null?null:dateOf(due),mastered:mastered==null?null:dateOf(mastered),scheduled}
}

export function recallFor(events,today){
  const states=Array.from(observations(events),([code,days])=>track(code,days,today))
  const queue=states.filter(x=>x.phase==='practice'||x.phase==='retest').sort((a,b)=>
    Number(b.phase==='retest')-Number(a.phase==='retest')||
    (a.due??'').localeCompare(b.due??'')||a.scheduled-b.scheduled||b.misses-a.misses||a.code.localeCompare(b.code))
  // Bridge a single missed point to the next article without promoting it
  // to a persistent weakness. Do not count the same book twice.
  const last=events.at(-1),mark=last&&firstWriting(last)
  const missed=mark?.items&&events.find(r=>r.book===last.book)===last
    ?pointCodes(last.writing).filter((code,i)=>code&&mark.items[i]?.hit===false):[]
  const follow=states.find(p=>missed.includes(p.code)&&['observe','mastered'].includes(p.phase))
  // A supported first attempt is neither a miss nor a mastery event. If
  // possible, let the next new text ask for the same evidence independently.
  const assisted=last?.lesson_help&&last.writing?.rounds?.[0]
  const retry=assisted&&assisted.result!=='needs_review'&&!last.written_state?.action?.includes('decide')&&
    last.written_state?.result!=='needs_review'&&events.find(r=>r.book===last.book)===last
  const codes=retry?pointCodes(last.writing):[]
  const eligible=code=>code&&!states.some(p=>p.code===code&&['waiting','mastered'].includes(p.phase))
  const point=codes.find((code,i)=>eligible(code)&&assisted.items?.[i]?.hit===false)??codes.find(code=>eligible(code)&&code==='evidence')??codes.find(eligible)
  const guided=point?{code:point,name:pointTypes[point].name,phase:'followup',streak:0,misses:0,due:null,failed:0}:null
  const next=queue[0]??(follow?{...follow,phase:'followup',streak:0}:guided)
  const target=next?{code:next.code,name:next.name,mode:next.phase,streak:next.streak,
    misses:next.misses,due:next.due,failed:next.failed}:null
  return {points:states.map(({scheduled,...rest})=>rest),target}
}

export function targetInstructions(target,resting=[]){
  const type=pointTypes[target.code]
  const companion=['detail','sequence','cause','main','evidence','intent','feeling','effect'].find(code=>code!==target.code&&!resting.includes(code))
  const other=pointTypes[companion??(target.code==='detail'?'sequence':'detail')]
  const [first,second]=target.code==='detail'?[type,other]:[other,type]
  return `本次简答题严格考查「${type.name}」。第一问，${first.ask}。第二问，围绕文中不同信息，${second.ask}。两问不能考同一事实。重点采分点 key 必须直接回答该问并有原文依据，不能用无关细节代替推理。${target.mode==='retest'?'本次为独立复测，不能暗示解题步骤、提示答案或提到此前的练习。':'换一个具体情境，题干不能直接给出答案。'}`
}

export function articleFit(book,code){
  const s=book.pages.join(' ')
  const story=/故事|童话|回忆|综合阅读/.test(book.kind)
  const markers={
    sequence:/接着|之前|起初|后来|最初|终于|忽然|第二天|过了|最后|\b(?:before|after|then|next|finally|later|once)\b/i,
    cause:/因为|所以|才发现|结果|原来|于是|没想到|如果|却|\b(?:because|but|when|so|instead|since|if)\b/i,
    intent:/想|为[了让]|打算|决定|希望|试着|\b(?:wanted|decided|plan|hopes?|tried|trying)\b/i,
    feeling:/笑|心|担心|愁|喜|难过|害怕|哭|叹|\b(?:fear|felt|feel|happy|cried|afraid|sad|smil\w+)\b/i,
    evidence:/观察|记录|发现|材料|调查|研究|数据|\b(?:report|found|results|data|evidence|record\w*)\b/i,
    effect:/好像|仿佛|宛如|像|犹如|如同|“|\b(?:like|as|seemed)\b/i
  }
  return (markers[code]?.test(s) ? .19 : 0)+(story&&['intent','sequence','feeling','cause'].includes(code) ? .08 : 0)
}

// Only the first two event headers are needed to detect a disputed first
// answer. This expression is used inside the existing family-scoped queries.
export const readingAudit=`a.progress->'3' AS written_state,
  CASE WHEN j.writing IS NOT NULL AND j.task IS NOT NULL THEN
    (SELECT jsonb_agg(jsonb_build_object('action',seqs.entry->>'action','assisted',seqs.entry->'assisted') ORDER BY seqs.seq)
     FROM (SELECT e.entry,e.seq FROM evidence e WHERE (e.space,e.student,e.task)=(j.space,j.student,j.task)
       AND e.question=3 AND e.entry->>'repeat'='false' ORDER BY e.seq LIMIT 2) AS seqs)
  END AS audit`
