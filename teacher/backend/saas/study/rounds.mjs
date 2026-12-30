import {learnerPlan} from './profile.mjs'
import {capability,outsidePilot,ref} from './individual.mjs'
import {shadowPool} from './pool.mjs'
import {id,hash} from '../db.mjs'
import {marker,shapeOf} from './support.mjs'
import {mapping,available,hold,releaseFor} from './release.mjs'
import {makeRule} from '../../practice/grading.mjs'
import {check} from '../validation.mjs'

// A grant can disappear between two opens. Never save a copy of its answer or passage.
export {shapeOf} from './support.mjs'
const familyOf=x=>x.material?hash(x.material):null
const isMath=row=>row.course.subject==='数学'
const groupFor=(c,row,x)=>releaseFor(c).find(g=>g.subject==='数学'&&g.grade===(row.grade_snapshot??row.grade)&&
  g.topic===mapping(g.grade,'数学',x.prompt))

async function allocate(q,c,row,i,p,x){
  const keys=[c.space,row.student,row.id,i,p.correction,p.due]
  let slot=await q.one('SELECT * FROM study.rounds WHERE space=$1 AND student=$2 AND task=$3 AND idx=$4 AND correction=$5 AND due=$6',...keys)
  const group=groupFor(c,row,x)
  if(c.study.control?.silent&&slot?.exposed==null)return
  if(!slot){
    if(!c.study.newRounds&&p.lastReview)return
    const past=await q.all('SELECT mark,shape,material FROM study.rounds WHERE space=$1 AND student=$2',c.space,row.student)
    const stock=await q.all('SELECT mark,seen FROM study.stock WHERE space=$1 AND student=$2',c.space,row.student)
    const seen=new Set(stock.filter(v=>v.seen).map(v=>v.mark))
    const seenShapes=new Set([shapeOf(x.prompt),...past.map(v=>v.shape)])
    const priorMaterial=new Set(past.map(v=>v.material).filter(Boolean))
    const assigned=await q.all('SELECT id,assigned_content(id) AS course FROM assignments WHERE space=$1 AND student=$2',c.space,row.student)
    for(const a of assigned)for(const [j,item] of a.course.questions.entries()){
      seenShapes.add(shapeOf(item.prompt))
      if(item.alt&&(a.id!==row.id||j!==i))seenShapes.add(shapeOf(item.alt.prompt))
    }
    for(const a of await q.all('SELECT task,question,entry FROM variants WHERE space=$1 AND student=$2',c.space,row.student)){
      if(a.task!==row.id||a.question!==i)seenShapes.add(shapeOf(a.entry.prompt))
    }
    const original=x.alt
    const grade=row.grade_snapshot??row.grade
    const code=capability(grade,'数学',x)
    const safe=v=>v&&(!c.study.individual||outsidePilot(grade,'数学',x)||code&&capability(grade,'数学',v)===code)&&!seen.has(marker(v.prompt))&&!seenShapes.has(shapeOf(v.prompt))&&
      !past.some(r=>r.mark===marker(v.prompt))&&(!familyOf(v)||!priorMaterial.has(familyOf(v)))
    let next=!p.lastReview&&safe(original)?original:null
    if(!next&&group&&c.study.newRounds){
      const [pool]=await available(q,c,{actor:row.student,grade:group.grade},[group])
      next=pool.items.find(v=>/^review[12]$/.test(v.role)&&safe(v))
    }
    const decision=await shadowPool(q,c,{actor:row.student,grade:row.grade_snapshot??c.grade},'review',
      next?[{...next,subject:row.course.subject}]:[],{exempt:next?[marker(next.prompt)]:[]})
    if(!next||c.study.personalized&&!decision.ok)return
    if(next!==original)await hold(q,c,row.student,[next],row.id+'/'+i+'/'+p.due)
    slot=await q.one(`INSERT INTO study.rounds(space,student,task,idx,correction,due,round,position,mark,shape,material,grant_hash,slot,updated)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      ...keys,id(),(p.lastReview?.position??0)+1,marker(next.prompt),shapeOf(next.prompt),familyOf(next),
      next===original?null:group.watermark,next===original?null:next.role,c.now)
  }
  if(slot.grant_hash){
    const v=group?.watermark===slot.grant_hash&&group.items.find(v=>v.role===slot.slot)
    if(!v)return
    x.alt={prompt:v.prompt,rule:makeRule({kind:'number',answer:v.answer}),explanation:v.reason}
  }
  if(!x.alt||marker(x.alt.prompt)!==slot.mark)return
  if(!slot.exposed&&!c.owner){
    await q.run('UPDATE study.rounds SET exposed=$1 WHERE round=$2',c.now,slot.round)
    await q.run(`INSERT INTO study.stock VALUES($1,$2,$3,'review',true,$4)
      ON CONFLICT(space,student,mark) DO UPDATE SET seen=true`,c.space,row.student,slot.mark,c.now)
  }
  return slot
}
export async function resolveRound(q,c,row,i){
  const p=row.progress[i],x=row.course.questions[i]
  if(!p?.due||!p.trouble||p.result!=='correct'||!c.study&&!p.correction)return
  // No legacy submission is evidence of freshness. Explicit existing outcomes remain historical.
  if(!isMath(row)){x.alt=null;return}
  if(c.study?.individual&&(!p.retest||p.verified)){
    const plan=await learnerPlan(q,c,row.student)
    const entry=plan.byRef.get(ref(row.id,i))
    const gate=entry?.gate??(!entry?'history':null)
    if(gate){
      x.reviewGate=gate
      return
    }
  }
  if(c.study&&!c.study.newRounds&&!p.correction)return
  if(!p.correction){
    x.legacy=true
    if(!p.retest)p.awaitingNew=true
    return
  }
  if(!c.study||p.due>c.now||p.verified&&!p.retest)return
  if(!x.alt&&!p.lastReview&&!c.study.individual)return
  const slot=await allocate(q,c,row,i,p,x)
  if(!c.study.control?.silent&&(!slot||!slot.decision)){
    const args=[c.space,row.student,row.id,i,p.correction,p.due]
    if(slot)await q.run('DELETE FROM study.shortage WHERE space=$1 AND student=$2 AND task=$3 AND idx=$4 AND correction=$5 AND due=$6',...args)
    else await q.run('INSERT INTO study.shortage VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',...args)
  }
  if(slot){
    x.round=slot.round;x.position=slot.position
    delete p.awaitingNew
  }else{
    p.awaitingNew=true
    x.alt=null
  }
}
export function bindRound(c,b,x,p,contest=false){
  if(!p?.correction||!b.repeat||contest)return
  check(c.study&&x.round&&(!b.round&&x.position===1||b.round===x.round),409,'复测题已更新，请重新打开')
}
export async function markRound(q,c,x,event){
  const round=x.round??event.round
  if(!round)return
  await q.run(`UPDATE study.rounds SET first_event=coalesce(first_event,$1),first_result=coalesce(first_result,$2),
    decision=$2,assisted=assisted OR $3,updated=$4 WHERE round=$5`,
    event.event,event.result,event.assisted,c.now,round)
}
