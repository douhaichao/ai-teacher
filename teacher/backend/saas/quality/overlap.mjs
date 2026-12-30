import {marker} from '../study/support.mjs'
import {fingerprint} from '../cloud/rights.mjs'
import {shapeOf} from '../study/support.mjs'

const family=(kind,v)=>fingerprint([kind,v])
const canon=s=>s.normalize('NFKC').replaceAll('−','-').toLowerCase().replace(/\s+/gu,'')
function skeleton(x){
  let s=canon(x.prompt)
  for(const name of [...(x.names??[])].sort((a,b)=>b.length-a.length))s=s.replaceAll(canon(name),'某人')
  return s.replace(/小[明红华芳强军伟刚丽林美东亮兰]|[甲乙丙丁]同学/gu,'某人')
}
// Only irreversible marks cross into family stock. Shape marks share the legacy representation.
export function itemMarks(x){
  const marks=[marker(x.prompt),shapeOf(x.prompt),family('frame',shapeOf(skeleton(x)))]
  if(x.passage)marks.push(marker(x.passage),family('passage',shapeOf(x.passage)))
  if(x.materialId)marks.push(family('material',x.materialId))
  if(x.mechanism)marks.push(family('mechanism',x.mechanism))
  if(x.options?.length)marks.push(family('choices',[shapeOf(skeleton(x)),x.options.map(marker).sort()]))
  return [...new Set(marks)]
}
function linked(a,b){
  const text=canon([a.hint,a.reason,a.prompt,a.passage,...(a.options??[])].filter(Boolean).join('\n'))
  return text.includes(canon(b.prompt))||b.passage&&text.includes(canon(b.passage))||
    b.answer&&['答案是','答案为','正确选项是','答案:','answer:','answeris'].some(prefix=>
      text.includes(prefix+canon(b.answer)))&&(/review/.test(b.role)||a.role==='example')
}
export function conflict(a,b){
  if(a.passage&&b.passage){
    const left=canon(a.passage),right=canon(b.passage)
    if(left.includes(right)||right.includes(left))return 'shared_material'
  }
  if(marker(a.prompt)===marker(b.prompt))return 'same_family'
  if(linked(a,b)||linked(b,a))return 'answer_leak'
  const left=new Set(itemMarks(a))
  if(itemMarks(b).some(m=>left.has(m)))return 'same_family'
  if(a.form&&a.form===b.form&&a.topic&&a.topic===b.topic)return 'same_form'
  // Suspected paraphrases are review flags, never a semantic proof.
  const grams=s=>new Set([...s].slice(1).map((_,i)=>s.slice(i,i+2)))
  const one=grams(skeleton(a)),two=grams(skeleton(b))
  if(Math.min(one.size,two.size)>=10&&[...one].filter(x=>two.has(x)).length/Math.max(one.size,two.size)>=0.85)
    return 'possible_overlap'
  return null
}

export function combinationFindings(items){
  const findings=[]
  for(let i=0;i<items.length;i++)for(let j=0;j<i;j++){
    const code=conflict(items[i],items[j])
    if(code)findings.push({code,state:code==='possible_overlap'?'manual':'reject',path:[j,i]})
  }
  return findings
}

// Strictly construct the student projection. Never forward even a nested object from a private draft.
export function studentProjection(x){
  if(typeof x.prompt!=='string'||x.passage!==undefined&&typeof x.passage!=='string'||
    x.options!==undefined&&(!Array.isArray(x.options)||!x.options.every(s=>typeof s==='string')))
    throw Error('题目展示结构不合法')
  return {prompt:x.prompt,...(x.passage?{passage:x.passage}:{}),...(x.options?{options:[...x.options]}:{})}
}
export function projectionMatches(x,actual){
  return fingerprint(studentProjection(x))===fingerprint(actual)
}
