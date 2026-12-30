import {individualReport} from './individual.mjs'
import {trialTotals} from '../../backend/saas/study/trial.mjs'
import {periods,resources} from '../../backend/saas/study/outcomes.mjs'
import {unpack} from './blocks.mjs'
import {channels,counts,date,day,inside,midnight,subjects,windows,filters} from './model.mjs'

const dimensions=(r,f)=>(f.scope==='all'||f.scope===r.scope)&&(f.grade===null||f.grade===r.grade)&&(!f.subject||f.subject===r.subject)
const roles=['parent','teacher','student','unknown']
const empty=keys=>Object.fromEntries(keys.map(k=>[k,0]))
const publicRow=({ids,tasks,...stats})=>({...stats,active:ids.size,...(tasks?{tasks:tasks.size}:{})})
const threshold=5
function users(s,f,w,previous){
  const first=midnight(date(s.started))
  const series=new Map()
  for(let d=w.from;d<w.to;d+=day)series.set(date(d),d<first?null:0)
  const growth={today:0,added:0,previous:0,channels:empty(channels),roles:empty(roles)}
  for(const p of s.pop.people){
    if(p.created==null||p.created>s.at)continue
    if(date(p.created)===date(s.at))growth.today++
    if(inside(w,p.created)){
      growth.added++;growth.channels[p.channel]++;growth.roles[p.initial]++
      const key=date(p.created)
      series.set(key,(series.get(key)||0)+1)
    }else if(inside(previous,p.created))growth.previous++
  }
  if(previous.from<s.started)growth.previous=null
  const coverage=w.to<=s.started?'none':w.from<s.started?'partial':'ready'
  if(coverage==='none'){
    growth.added=null;growth.channels=null;growth.roles=null
  }
  return {users:counts(s.pop,f.scope),growth:{...growth,coverage,since:s.started,series:[...series].map(([date,value])=>({date,value}))}}
}
function totals(){
  return {ids:new Set(),passes:new Set(),sample:new Set(),published:0,started:0,finished:0,actual:0,first:0,retry:0,retest:0,
    pending:0,helped:0,answered:0,right:0,wrong:0,corrected:0,missing:0,due:0,joined:0,assisted:0,independent:0,verified:0}
}
function finish({sample,passes,assisted,...r},extended){
  return {...publicRow(r),...(extended?{assisted,passingStudents:passes.size}:{})}
}
function group(map,key,init=totals){
  if(!map.has(key))map.set(key,init())
  return map.get(key)
}
function taskFacts(t,w,series,skills,extended,bySubject=false){
  const count=bySubject||t.root!=='part'
  const v={published:+(count&&inside(w,t.created)),actual:+(count&&inside(w,t.completed)),first:0,retry:0,retest:0,
    pending:0,helped:0,answered:0,right:0,wrong:0,corrected:0,missing:0,due:0,joined:0,assisted:0,independent:0,verified:0}
  v.started=+(v.published&&(t.submits.length>0||t.root==='started'))
  v.finished=+(v.published&&t.completed!=null)
  if(series&&v.published){
    const d=series.on(t.created);d.published++;d.publishers.add(t.student)
  }
  if(series&&v.actual){
    const d=series.on(t.completed);d.actual++;d.finishers.add(t.student)
  }
  for(const [at,kind] of t.submits)if(inside(w,at)){
    v[kind]++
    if(series)series.on(at).ids.add(t.student)
  }
  for(const q of t.questions){
    if(q.pending)v.pending++
    if(q.missing)v.missing++
    const current=inside(w,q.at)
    let skill
    function sample(){
      if(!skills||skill)return
      const key=extended?JSON.stringify([t.grade,t.subject,q.skill]):q.skill
      skill=group(skills,key,()=>({sample:new Set(),count:0,wrong:0,unfixed:0,failed:0,
        ...(extended?{key:q.skill,subject:t.subject,grade:t.grade,corrected:0,missing:0,due:0,joined:0,assisted:0,independent:0,verified:0}:{})}))
      skill.sample.add(t.student);skill.count++
    }
    if(extended&&q.missing){sample();if(skill)skill.missing++}
    if(current){
      sample()
      if(q.result==='help')v.helped++
      if(q.result==='correct'){v.answered++;v.right++}
      if(q.result==='incorrect'){
        v.answered++;v.wrong++;if(q.fixed)v.corrected++
        if(skill){skill.wrong++;if(!q.fixed)skill.unfixed++;else if(extended)skill.corrected++}
      }
    }
    for(const r of q.rounds){
      if(r.pending)v.pending++
      if(!inside(w,r.due))continue
      sample();v.due++
      if(r.joined)v.joined++
      if(r.assisted)v.assisted++
      if(extended&&skill){
        skill.due++
        for(const k of ['joined','assisted','independent'])if(r[k])skill[k]++
        if(r.pass)skill.verified++
      }
      if(r.independent){v.independent++;if(!r.pass&&skill)skill.failed++}
      if(r.pass)v.verified++
    }
  }
  return v
}
function add(r,v,id){
  r.sample.add(id)
  if(v.first+v.retry+v.retest)r.ids.add(id)
  if(v.verified)r.passes.add(id)
  for(const k in v)r[k]+=v[k]
}
// Follow only the first retest of a corrected, independent initial mistake.
// Count by correction day; later attempts must never overwrite the first outcome.
function observeMath(f,w,asOf){
  const cells=new Map()
  const counts=empty(['upcoming','missing','absent','help','disputed','assisted','failed','passed'])
  let next=null
  function visit(t){
    if(!t.edition||t.scope!=='family'||t.subject!=='数学')return
    for(const q of t.questions){
      if(!q.fixed||!inside(w,q.correctedAt))continue
      const first=q.rounds[0],due=q.correctedAt+7*day
      const gate=q.fresh?.find(v=>v.first&&['covered','combined'].includes(v.state))?.state
      const state=gate??(q.missing?'missing':due>asOf?'upcoming':!first?'missing':
        first.pending?(first.joined?'disputed':'help'):!first.joined?'absent':
        first.assisted?'assisted':first.pass?'passed':first.independent?'failed':'disputed')
      // Check all grades and correction days before applying a narrower filter.
      const key=t.grade+'|'+Math.floor((q.correctedAt+28800000)/day)+'|'+state
      const ids=group(cells,key,()=>new Set())
      if(ids.size<threshold)ids.add(t.student)
      if(!dimensions(t,f))continue
      counts[state]=(counts[state]??0)+1
      if(state==='upcoming'&&(next===null||due<next))next=due
    }
  }
  function finish(){
    if([...cells.values()].some(small))return {status:'protected'}
    const corrected=Object.values(counts).reduce((a,b)=>a+b,0)
    if(!corrected)return {status:'empty'}
    const due=corrected-counts.upcoming-counts.missing-(counts.covered??0)-(counts.combined??0)
    const independent=counts.passed+counts.failed,joined=independent+counts.assisted+counts.disputed
    return {status:'ready',corrected,...counts,due,joined,independent,next:next===null?null:date(next)}
  }
  return {visit,finish}
}
export function formal(tasks,w,f,detail=true,extended=false,observer=null){
  const total=totals(),grades=new Map(),bySubject=new Map(),skills=new Map()
  const series=new Map()
  if(detail){
    const days=[]
    for(let d=w.from;d<w.to;d+=day){
      const cell={ids:new Set(),publishers:new Set(),finishers:new Set(),published:0,actual:0}
      series.set(date(d),cell);days.push(cell)
    }
    series.on=t=>days[Math.floor((t-w.from)/day)]
  }
  for(const t of tasks){
    observer?.visit(t)
    if(!dimensions(t,f))continue
    const v=taskFacts(t,w,detail?series:null,detail?skills:null,extended,!!f.subject)
    if(!Object.values(v).some(Boolean)&&t.root!=='part')continue
    add(total,v,t.student)
    if(detail){
      add(group(grades,t.grade),v,t.student)
      add(group(bySubject,t.subject),t.root?taskFacts(t,w,null,null,extended,true):v,t.student)
    }
  }
  return {total,grades,subjects:bySubject,skills,series}
}
function protect(map,fn){
  if([...map.values()].some(v=>v.sample.size<threshold))return null
  return [...map].map(([key,v])=>({key,...fn(v)}))
}
function extras(s,f,w,formalIDs){
  const all=new Set(formalIDs)
  const data=new Map()
  for(const key of ['practice','legacy','island'])data.set(key,{ids:new Set(),tasks:new Set(),rounds:0,count:0,score:0,judged:0,quizzes:0})
  for(const r of s.events){
    if(!dimensions(r,f)||!inside(w,r.at))continue
    const row=data.get(r.source)
    row.ids.add(r.student);all.add(r.student)
    if(r.task)row.tasks.add(r.task)
    row.rounds++;row.count+=r.count;row.score+=r.score??0;row.judged+=r.judged??0;row.quizzes+=r.quizzes??0
  }
  const values={}
  let small=false
  for(const [key,d] of data){
    if(d.ids.size>0&&d.ids.size<threshold)small=true
    const available=['ready','partial'].includes(s.coverage[key])&&(!s.since[key]||w.to>s.since[key])
    values[key]=available&&(!d.ids.size||d.ids.size>=threshold)?publicRow(d):null
  }
  return {all:small?null:all.size,values,small}
}
function unsafeCut(s,f,w){
  // A filtered report cannot be used to reconstruct one small group via subtraction.
  const dims=['scope','grade','subject'].filter(k=>k==='scope'?f.scope!=='all':k==='grade'?f.grade!==null:!!f.subject)
  if(s.inventory)dims.splice(0,dims.length,'scope','grade','subject')
  if(!dims.length)return false
  const cells=new Map()
  const index=t=>{
    const key=[t.source||'formal',...dims.map(d=>t[d])].join('|')
    group(cells,key,()=>new Set()).add(t.student)
  }
  for(const t of s.tasks){
    if(inside(w,t.created)||inside(w,t.completed)||t.submits.some(([at])=>inside(w,at))||
      t.questions.some(q=>q.pending||q.missing||inside(w,q.at)||q.rounds.some(r=>r.pending||inside(w,r.due))))index(t)
  }
  for(const e of s.events)if(inside(w,e.at))index(e)
  return [...cells.values()].some(ids=>ids.size<threshold)
}
const small=set=>set.size>0&&set.size<threshold
function hideSmallDays(series,filtered,extended){
  const masked=extended&&[...series.values()].some(d=>[d.ids,d.publishers,d.finishers].some(small))
  return [...series].map(([date,{publishers,finishers,...v}])=>({date,...(masked||filtered&&!extended&&v.ids.size<threshold?
    {active:null,published:null,actual:null}:publicRow(v))}))
}
export function newReviews(tasks,samples,w,f,mask){
  const hidden={version:1,status:'protected'}
  if(mask)return hidden
  const facts=[],cells=new Map(),cohorts=new Map(),people=new Set()
  const suppressed=()=>[...cells.values()].some(s=>small(s)||people.size>s.size&&people.size-s.size<threshold)
  const collect=(key,student)=>{
    people.add(student)
    group(cells,key,()=>new Set()).add(student)
  }
  for(const t of tasks)if(t.scope==='family'&&t.subject==='数学')
    for(const q of t.questions)for(const x of q.fresh??[]){
      // Joint cells protect grade, date and outcome complements across both views.
      if(!inside(w,x.due)&&!(x.first&&inside(w,x.source)))continue
      const path=['model','fallback','local'].includes(x.path)?x.path:'none'
      const dims={grade:t.grade,skill:q.skill??'未记录',difficulty:x.difficulty??null,edition:t.edition??null,path}
      const key=JSON.stringify(dims)
      collect([key,date(x.source),date(x.due),x.first,x.state,!!x.mixed].join('|'),t.student)
      if(dimensions(t,f)){
        facts.push(x)
        group(cohorts,key,()=>({...dims,items:[]})).items.push(x)
      }
    }
  if(suppressed())return hidden
  cells.clear();people.clear()
  const active=samples.filter(v=>v.at<w.to&&(v.until??v.at)>=w.from)
  for(const v of active)collect([date(v.at),v.kind,v.cost==null,v.tokens==null,v.reserved!=null&&v.cost>v.reserved].join('|'),v.student)
  const service=suppressed()?null:resources(active,w.from,w.to)
  const byPath=Array.from(cohorts.values(),({items,...dims})=>({...dims,
    mixed:items.filter(x=>x.mixed&&inside(w,x.due)).length,...periods(items,v=>inside(w,v))}))
  return {version:1,status:'ready',...periods(facts,v=>inside(w,v)),byPath,service,
    original:trialTotals(facts.filter(x=>inside(w,x.due)))}
}
// One small joint partition suppresses the whole table, including sibling filters.
export function trialReport(rows,w,f,mask){
  const hidden={status:'protected'}
  if(mask)return hidden
  const cells=new Map(),visible=[],people=new Set()
  for(const v of rows){
    if(!inside(w,v.at)||v.scope!=='family')continue
    people.add(v.student)
    const key=[date(v.at),v.grade,v.subject,v.state].join('|')
    group(cells,key,()=>new Set()).add(v.student)
    if(dimensions(v,f))visible.push(v)
  }
  if([...cells.values()].some(c=>small(c)||people.size>c.size&&people.size-c.size<threshold))return hidden
  return {status:'ready',...trialTotals(visible)}
}
export function supervision(rows,w,f,mask){
  const protectedView={status:'protected'}
  if(mask)return protectedView
  const cells=new Map(),visible=[],people=new Set()
  for(const v of rows){
    if(!inside(w,v.at))continue
    // Joint partitions include both the selection and all sibling/complement cells.
    const key=[date(v.at),v.grade,v.subject,v.entry,v.optional,v.seconds,v.protocol].join('|')
    group(cells,key,()=>new Set()).add(v.student)
    if(dimensions(v,f)){visible.push(v);people.add(v.student)}
  }
  if([...cells.values()].some(small))return protectedView
  const totals={daily:0,resume:0,review:0,optional:0,seconds:0}
  for(const v of visible){
    totals[v.entry]++
    totals.optional+=Number(v.optional)
    totals.seconds+=v.seconds
  }
  return {status:'ready',days:visible.length,students:people.size,...totals}
}
export function report(s,raw,section){
  if(s.packed)s={...s,tasks:{[Symbol.iterator]:()=>unpack(s.packed)}}
  const f=filters(raw,s.at),[w,prev]=windows(f,s.at)
  if(s.pop.individual&&(section==='overview'||section==='users')){
    return {snapshotId:s.id,asOf:s.at,timezone:'Asia/Shanghai',metricVersion:3,filters:{...f,scope:'all'},
      section,status:'ready',...individualReport(s.pop.individual,s.at,w,prev,section==='overview')}
  }
  const out={snapshotId:s.id,asOf:s.at,timezone:'Asia/Shanghai',metricVersion:s.inventory?2:1,filters:f,
    coverage:s.coverage,since:s.since,section,status:'ready',...users(s,f,w,prev)}
  if(section==='users')return out
  if(s.unavailable)return {...out,unavailable:true}
  const filtered=f.grade!==null||f.subject!==''||f.scope!=='all'
  const extended=!!s.inventory,mask=unsafeCut(s,f,w)
  if(extended&&f.source==='formal')out.catalog=usage(s,w,f,mask)
  if(mask&&filtered)return {...out,protected:true}
  const observe=section==='reviews'&&out.catalog?.source==='verified-cache'&&f.scope!=='school'&&(!f.subject||f.subject==='数学')
  const observer=observe&&!mask?observeMath(f,w,s.at):null
  const now=formal(s.tasks,w,f,true,extended,observer),old=formal(s.tasks,prev,f,false).total
  if((filtered||extended)&&small(now.total.sample))return {...out,protected:true}
  if(section==='reviews'&&s.service&&f.source==='formal'&&f.scope!=='school'&&(!f.subject||f.subject==='数学'))
    out.fresh=newReviews(s.tasks,s.service,w,f,mask)
  if(section==='reviews'&&s.monitor&&f.source==='formal'&&f.scope!=='school')
    out.supervision=supervision(s.monitor,w,f,mask)
  if(section==='reviews'&&s.trials&&f.source==='formal'&&f.scope!=='school')
    out.trial=trialReport(s.trials,w,f,mask)
  if(observe)out.observation=observer?.finish()??{status:'protected'}
  const previous=(filtered&&(old.sample.size<threshold||unsafeCut(s,f,prev)))||(extended&&small(old.sample))?null:finish(old,extended)
  const remote=extras(s,f,w,now.total.ids)
  const grades=protect(now.grades,g=>finish(g,extended))?.sort((a,b)=>a.key-b.key)??null
  const bySubject=protect(now.subjects,g=>finish(g,extended))?.sort((a,b)=>subjects.indexOf(a.key)-subjects.indexOf(b.key))??null
  const skills=protect(now.skills,({sample,...v})=>v)?.sort((a,b)=>b.unfixed-a.unfixed||b.count-a.count||a.key.localeCompare(b.key))??null
  // A cut by another dimension must not reveal the large complement of a suppressed cell.
  const hide=extended&&mask
  const suppressSkills=hide||extended&&hiddenSkills(s.tasks,w)
  return {...out,period:finish(now.total,extended),previous,trend:hideSmallDays(now.series,filtered,extended),
    grades:hide?null:grades,subjects:hide?null:bySubject,skills:suppressSkills?null:skills,extra:remote.values,combined:remote.all}
}

// Suppress the complete skill breakdown when another filter could recover a small cohort.
function hiddenSkills(tasks,w){
  const cells=new Map()
  for(const t of tasks)for(const q of t.questions){
    if(!q.missing&&!inside(w,q.at)&&!q.rounds.some(r=>inside(w,r.due)))continue
    const key=JSON.stringify([t.scope,t.grade,t.subject,q.skill])
    group(cells,key,()=>new Set()).add(t.student)
  }
  return [...cells.values()].some(small)
}

function usage(s,w,f,mask){
  const {source,version,entries}=s.inventory
  if(source!=='verified-cache')return {source}
  const cells=new Map(),byRevision=new Map(),used=new Set(),cohorts=new Map()
  const published=new Map()
  let questions=0,variants=0
  const cell=x=>x.grade+'|'+x.subject
  for(const x of entries){
    byRevision.set(x.revision,x)
    if(!dimensions({...x,scope:'family'},f))continue
    const row=group(cells,cell(x),()=>({grade:x.grade,subject:x.subject,groups:0,questions:0,variants:0,used:0}))
    row.groups++;row.questions+=x.questions;row.variants+=x.variants
    questions+=x.questions;variants+=x.variants
  }
  for(const t of s.tasks){
    if(!inside(w,t.created))continue
    const x=byRevision.get(t.revision)
    const current=t.edition===version&&x&&t.scope==='family'&&cell(x)===cell(t)
    const kind=t.edition?(t.targeted?'focus':current?'current':'historical'):'other'
    const edition=t.edition??null
    const cohort=kind+'|'+edition
    // Keep small split and complementary cells hidden even if filters would hide the small side.
    group(published,t.scope+'|'+cell(t)+'|'+cohort,()=>new Set()).add(t.student)
    if(!dimensions(t,f))continue
    const row=group(cohorts,cohort,()=>({kind,version:edition,published:0,started:0,finished:0}))
    if(f.subject||t.root!=='part'){
      row.published++
      if(t.submits.length||t.root==='started')row.started++
      if(t.completed!=null)row.finished++
    }
    if(kind==='current'&&!used.has(t.revision)){
      used.add(t.revision)
      cells.get(cell(t)).used++
    }
  }
  const protect=mask||[...published.values()].some(small)
  const rows=[...cells.values()].sort((a,b)=>a.grade-b.grade||subjects.indexOf(a.subject)-subjects.indexOf(b.subject))
  if(protect)for(const x of rows)x.used=null
  const gaps=[]
  for(let grade=1;grade<=9;grade++)for(const subject of subjects.slice(0,3)){
    const slot={grade,subject}
    if(dimensions({...slot,scope:'family'},f)&&!cells.has(cell(slot)))gaps.push(slot)
  }
  return {source,version,gaps,groups:rows.reduce((n,x)=>n+x.groups,0),questions,variants,
    used:protect?null:used.size,rows,cohorts:protect?null:[...cohorts.values()].sort((a,b)=>b.published-a.published)}
}

// Internal projection for the content pilot. Cut the full partition before applying display
// filters, including complementary cells. Do not expose student-level demand or source IDs.
export function stockGapReport(rows,{read=false,grade=null,subject=null}={}){
  if(!read)return {status:'forbidden'}
  const cells=new Map()
  for(const r of rows){
    if(!r.student||!Number.isInteger(r.grade)||r.grade<1||r.grade>9||!['数学','英语','语文'].includes(r.subject)||
      !['lesson','mapping','rights','manual_reading','covered','editorial','exposure','reservation','time','content'].includes(r.reason))
      return {status:'unavailable'}
    const key=[r.grade,r.subject,r.reason].join('/')
    if(!cells.has(key))cells.set(key,{grade:r.grade,subject:r.subject,reason:r.reason,ids:new Set()})
    cells.get(key).ids.add(r.student)
  }
  const all=new Set(rows.map(r=>r.student))
  if([...cells.values()].some(c=>small(c.ids)||small(new Set([...all].filter(s=>!c.ids.has(s))))))return {status:'protected'}
  return {status:'available',rows:[...cells.values()].filter(c=>(grade===null||grade===c.grade)&&(!subject||c.subject===subject))
    .map(({ids,...r})=>({...r,students:ids.size}))}
}
