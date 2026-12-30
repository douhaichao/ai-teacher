import {day} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'
import {groupKey} from './individual.mjs'
import {chapterFor} from './curriculum.mjs'

const score=()=>({wins:0,total:0})
const add=(s,ok)=>{s.total++;if(ok)s.wins++}
const blank=()=>({attempts:0,independent:score(),assisted:0,corrected:0,transfer:score(),recall:score(),relapses:0,recovered:0})
const methods=()=>({step:score(),contrast:score()})
const labels={step:'拆步骤',contrast:'作对比'}
const intervals=[7,14,30,60]
const resultOf=x=>x.pending?'待复核':x.reviewed?'已复核':x.assisted?(x.correct?'提示后答对':'提示后答错'):
  x.proof?(x.recovered?'重新掌握':'独立掌握'):
  x.relapse?'掌握后首错':x.independent?x.correct?'独立答对':'首次答错':'未独立作答'

// Replay an authorized topic once. A submission, a correction and a help click on the
// same situation must never become three opportunities to learn or three method trials.
function trace(g,now){
  const entries=new Map(),seen=new Set(),facts=[],pairs=[]
  for(const e of g?.events??[]){
    if(!e.point.current)continue
    const list=entries.get(e.point)??[]
    list.push(e)
    entries.set(e.point,list)
  }
  const proofSet=new Set(g?.proofs)
  const ordered=(g?.points??[]).filter(p=>p.current&&p.first&&p.first.at<=now)
    .sort((a,b)=>a.first.at-b.first.at||a.first.seq-b.first.seq)
  let ready=false,reopen=false,step=1,anchor=null,help=null,correction=null,misses=0,last=null
  for(const p of ordered){
    if(seen.has(p.mark)){help=correction=null;continue}
    seen.add(p.mark)
    const list=entries.get(p)??[],first=list[0]
    const at=p.first.at
    const x={at,pending:p.pending,reviewed:p.reviewed,recall:!!p.recall}
    facts.push(x)
    if(p.pending||p.reviewed||!first||first.event!==p.first.event){
      help=correction=null
      if(ready&&!p.pending){step=0;anchor=p.at}
      continue
    }
    x.independent=!!first.first
    x.assisted=!!first.assisted
    x.correct=first.correct
    const fixed=!first.correct&&list.find(e=>e.correct)
    x.corrected=!!fixed
    x.proof=proofSet.has(first)
    if(x.independent){
      last=at
      x.transfer=!!(correction&&at>correction.at&&!x.recall)
      if(help&&at>help.at&&at-help.at<=30*day&&!x.recall)
        pairs.push({at,method:help.gradeMethod,correct:x.correct})
    }
    // Consume the previous help even if this trial was assisted. A correction
    // may itself start one new observation, never complete the current one.
    correction=x.independent&&fixed?fixed:null
    help=null
    const used=list.filter(e=>e.gradeMethod||e.teaching||e.mixed)
    const hint=used.at(-1)
    if(hint&&Object.hasOwn(labels,hint.gradeMethod)&&hint.assisted&&
      used.every(e=>e.gradeMethod===hint.gradeMethod&&!e.teaching&&!e.mixed))help=hint
    if(x.proof){
      ready=true
      x.recovered=reopen
      reopen=false
      step=misses>=2?0:1
      anchor=at
      misses=0
    }else if(ready&&x.independent&&!x.correct){
      ready=false
      x.relapse=true
      reopen=true
      anchor=null
      misses=2
    }else if(ready){
      step=x.independent?Math.min(intervals.length-1,step+1):0
      anchor=at
    }else if(!x.independent||!x.correct)misses++
  }
  const blocked=ordered.some(p=>p.pending||p.p.result!=='correct')
  const stable=ready&&g?.mastered
  const interval=stable?intervals[step]:null
  const next=stable&&!blocked?anchor+interval*day:null
  return {facts,pairs,last,interval,next,due:next!==null&&now>=next}
}

function count(facts){
  const s=blank()
  for(const x of facts){
    if(x.pending||x.reviewed||(!x.independent&&!x.assisted))continue
    s.attempts++
    if(x.independent){
      add(s.independent,x.correct)
      if(x.transfer)add(s.transfer,x.correct)
      if(x.recall)add(s.recall,x.correct)
    }
    if(x.assisted)s.assisted++
    if(x.corrected)s.corrected++
    if(x.relapse)s.relapses++
    if(x.recovered)s.recovered++
  }
  return s
}
function summary(rows,today){
  const facts=rows.flatMap(x=>x.facts)
  const recent=facts.filter(x=>today-localDay(x.at)<30)
  const current=recent.filter(x=>today-localDay(x.at)<7)
  const previous=recent.filter(x=>{const d=today-localDay(x.at);return d>=7&&d<14})
  const total=count(facts)
  const outcomes=methods()
  for(const r of rows)for(const p of r.pairs)if(today-localDay(p.at)<90)add(outcomes[p.method],p.correct)
  return {total,week:count(current).independent,previous:count(previous).independent,month:count(recent).independent,
    outcomes,due:rows.filter(x=>x.due).length}
}

// Prefer the learner's explicit, still valid choice. Otherwise require comparable
// samples or two unsuccessful transfers before trying a different explanation.
export function recommendation(outcomes,pref){
  const {step:a,contrast:b}=outcomes
  const result=(method,reason)=>({method,label:labels[method],reason})
  if(pref)return result(pref==='columns'?'contrast':'step','按你选的讲法，随时可以换。')
  if(a.total>=3&&b.total>=3){
    const delta=a.wins*b.total-b.wins*a.total
    if(Math.abs(delta)*5>=a.total*b.total)
      return result(delta>0?'step':'contrast','这种提示之后，换题独立答对的比例较高。')
  }
  for(const [m,n] of [['step','contrast'],['contrast','step']]){
    const x=outcomes[m],y=outcomes[n]
    if(x.total>=2&&x.wins===0&&(!y.total||y.wins))
      return result(n,'用过「'+labels[m]+'」后，换题仍有困难，试试另一种讲法。')
  }
  return null
}

export function learningMemory(plan,bank,policy,lessons,preference=null,subject=''){
  const topics=new Map(),subjects=[],today=localDay(plan.now)
  for(const name of ['语文','数学','英语']){
    if(subject&&name!==subject)continue
    const rows=[]
    for(const t of bank.topics.values()){
      if(t.subject!==name||t.grade!==plan.grade||policy.approved[t.id]!==t.revision||
        policy.chapters?.[t.id]&&!chapterFor(policy,t,lessons))continue
      const g=plan.groups.get(groupKey(t.grade,name,{strand:t.id,strandVersion:t.revision}))
      const row=trace(g,plan.now)
      rows.push(row)
      const {last,next,due,interval,facts}=row
      const history=facts.slice(-6).reverse().map(x=>({at:x.at,
        text:(x.recall?'回访 · ':'')+resultOf(x)+(x.corrected?'，已订正':'')}))
      const total=count(facts)
      const state=g?.points.some(x=>x.current&&x.pending)?'等待复核':
        g?.points.some(x=>x.current&&x.p.result==='incorrect')?'先完成原题订正':
        total.relapses>total.recovered?'掌握后遇到困难，重新巩固':due?'可自选回访':
        next?'已掌握，保持停练':g?.practice?.status??'暂无记录'
      const local=methods()
      for(const p of row.pairs)if(today-localDay(p.at)<90)add(local[p.method],p.correct)
      const advice=recommendation(local,preference?.subject===name?preference.method:null)
      topics.set(t.id,{last,next,due,interval,state,total,history,advice})
    }
    if(!rows.length)continue
    const s=summary(rows,today)
    const advice=recommendation(s.outcomes,preference?.subject===name?preference.method:null)
    subjects.push({name,...s,advice})
  }
  return {topics,subjects}
}
