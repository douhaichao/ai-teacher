// Operator-published local math scope. Student and guardian requests never supply
// a role, reviewer or solution. Changing the academic contract invalidates scope.
// Publishing a previously reviewed, unchanged slot does not reset the child's clock.
import {hash} from '../db.mjs'
import {solveTopic} from './math.mjs'
import {itemMarks,combinationFindings} from '../quality/overlap.mjs'

const digest=x=>hash(JSON.stringify(x))
const text=(x,max=120)=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=max
const requireValid=ok=>{if(!ok)throw Error('独立验证题组的用途、审核或验算未通过')}
export const purposes={diagnose:'初次诊断',transfer:'换题巩固',verify:'独立验证'}
export function contractOf(v){
  const r=v.verification
  return digest(['verify-v1',v.id,v.skill,v.hint,r.goal,r.revision,r.prerequisite,
    r.example.prompt,r.example.answer,r.example.explanation,v.items.map((x,i)=>
      [x.prompt,x.answer,x.explanation,r.slots[i].purpose,r.slots[i].form])])
}
export const approvalOf=(contract,position,s)=>digest([contract,position,s.reviewer,s.publisher,s.license])
export function verifyScope(v,grade,subject){
  const r=v.verification
  if(!r){
    // Ordinary S9 skills retain their original contract. A new exact pilot
    // cannot silently borrow that contract to use an untagged reserve.
    if(subject==='数学'&&[4,7].includes(grade)&&v.items.some(x=>solveTopic(x.prompt)?.[0]===grade))
      return {unconfirmed:true}
    return null
  }
  requireValid(subject==='数学'&&[4,7].includes(grade)&&r.goal==='G'+grade+'-M1'&&
    text(r.revision)&&text(r.prerequisite)&&r.slots?.length===v.items.length&&r.example&&
    text(r.example.prompt,380)&&text(r.example.explanation,300)&&text(r.example.answer,60))
  const contract=contractOf(v),forms=new Set()
  const rows=[...v.items,r.example].map((x,i)=>{
    const solved=solveTopic(x.prompt)
    requireValid(solved&&solved[0]===grade&&solved[2]===x.answer&&!forms.has(solved[1]))
    forms.add(solved[1])
    const s=r.slots[i]
    if(i===v.items.length)return {prompt:x.prompt,role:'example',reason:x.explanation}
    requireValid(s&&Object.hasOwn(purposes,s.purpose)&&s.form===solved[1]&&
      ['pending','active','withdrawn'].includes(s.state))
    if(s.state==='active')requireValid(text(s.reviewer)&&text(s.publisher)&&text(s.license)&&
      s.review===approvalOf(contract,i,s))
    return {prompt:x.prompt,role:s.purpose,reason:x.explanation,form:s.form}
  })
  for(const role of Object.keys(purposes))requireValid(rows.filter(x=>x.role===role).length>=2)
  requireValid(!combinationFindings(rows).length)
  const slots=r.slots.map(s=>({purpose:s.purpose,form:s.form,state:s.state,review:s.state==='active'?s.review:null}))
  return {goal:r.goal,contract,slots,version:digest([contract,slots]),prerequisite:r.prerequisite,example:r.example}
}

export function currentVerification(c,course){
  const p=course.strand
  if(!p?.goal)return true
  const t=c.study?.gradeBank?.()?.topics.get(p.id)
  const slot=t?.verification?.slots?.[p.slot]
  return t?.revision===p.revision&&t.verification?.goal===p.goal&&slot?.state==='active'&&
    slot.review===p.review&&slot.purpose===p.purpose&&t.items[p.slot]?.prompt===course.questions[0]?.prompt
}
const compact=s=>s.normalize('NFKC').toLowerCase().replace(/[−+\-]?\d+(?:\.\d+)?/gu,'#').replace(/[\s，。？！,.?!]/gu,'')
// Only fingerprints of an exposed exercise are retained, never a message or an answer.
export function shownMarks(bank,grade,text,packs){
  const out=new Set()
  if(!bank||!text)return out
  const body=compact(text)
  const check=x=>{
    if(!x?.prompt)return
    const frame=compact(x.prompt)
    if(frame.length>=6&&body.includes(frame))for(const mark of itemMarks(x))out.add(mark)
  }
  for(const t of bank.topics.values())if(t.grade===grade&&t.subject==='数学')
    for(const x of t.items)check(x)
  for(const p of packs?.values()??[])if(p.grade===grade&&p.subject==='数学')
    for(const x of p.questions){check(x);check(x.alt)}
  return out
}

export function chooseSlots(t,detail,group,blocked,recall){
  const v=t.verification
  if(v.unconfirmed)return {items:[],note:'未确认该目标的验证用途，暂不派题。',reason:'unconfirmed'}
  const stage=detail.count===1?'verify':group?.events.length||recall?'transfer':'diagnose'
  const byPurpose=v.slots.map((slot,i)=>({...slot,item:t.items[i]})).filter(x=>x.purpose===stage)
  const active=byPurpose.filter(x=>x.state==='active')
  const items=active.map(x=>x.item).filter(x=>!itemMarks(x).some(k=>blocked.has(k)))
  const reason=items.length?null:byPurpose.some(x=>x.state==='pending')?'pending':
    byPurpose.some(x=>x.state==='withdrawn')?'withdrawn':'seen'
  const message={pending:'新题还在审核',withdrawn:'题目已撤回，等待替换',seen:'需要不同情境的新题'}
  const note=detail.count===2&&!recall?'已掌握，不再自动加练。':
    purposes[stage]+' · '+(reason?message[reason]+'，保留进度。':'本次只选未见题。')
  return {stage,reason,items,note}
}
