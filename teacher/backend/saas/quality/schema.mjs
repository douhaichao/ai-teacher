import {fingerprint} from '../cloud/rights.mjs'
import {roles} from '../study/release.mjs'

export const versions=Object.freeze({schema:1,math:1,reading:1,overlap:1})
export const supplied=s=>typeof s==='string'&&!!s.trim()
const fields=new Set(('role prompt form answer source reason difficulty topicRev mechanism names unit places reduced '+
  'passage passageRev materialId quote quoteRev sentence options evidence rubric kind alternatives level hint').split(' '))
const record=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype
const clean=s=>s.length<=1500&&!/(?:<\s*\/?\s*[a-z!]|javascript\s*:|data\s*:|https?:\/\/|[\x00-\x08\x0b\x0c\x0e-\x1f])/iu.test(s)
const list=(v,max)=>Array.isArray(v)&&v.length<=max&&v.every(s=>supplied(s)&&clean(s))
const topicCode={数学:'M',英语:'E',语文:'C'}

export function validateShape(c,x){
  if(!record(c)||!record(x)||!Number.isInteger(c.grade)||c.grade<1||c.grade>9||
    !supplied(c.subject)||!Object.hasOwn(topicCode,c.subject)||!supplied(c.topic)||!/^G[1-9]-[MCE][1-9]\d{0,5}$/.test(c.topic)||
    !c.topic.startsWith('G'+c.grade+'-'+topicCode[c.subject])||
    !supplied(c.revision)||!clean(c.revision))return 'invalid_context'
  if(Object.keys(x).some(k=>!fields.has(k)))return 'unknown_field'
  if(!supplied(x.source))return 'source_missing'
  if(!roles.includes(x.role)||![1,2,3].includes(x.difficulty)||
    ![x.prompt,x.form,x.answer,x.reason].every(supplied))return 'incomplete'
  if(x.topicRev!==undefined&&(!Number.isSafeInteger(x.topicRev)||x.topicRev<1||x.topicRev!==(c.topicRev??1)))return 'revision_mismatch'
  if(c.topicRev!==undefined&&(!Number.isSafeInteger(c.topicRev)||c.topicRev<1))return 'invalid_context'
  for(const [k,v] of Object.entries(x)){
    if(['topicRev','difficulty'].includes(k))continue
    if(k==='reduced'&&typeof v==='boolean')continue
    if(k==='places'&&Number.isInteger(v)&&v>=0&&v<=12)continue
    if(k==='sentence'&&Number.isInteger(v)&&v>=1&&v<=500)continue
    if(['names','alternatives','options'].includes(k)&&list(v,12))continue
    if(k==='evidence'&&Array.isArray(v)&&v.length<=4&&v.every(a=>record(a)&&
      Object.keys(a).sort().join(',')==='basis,verdict'&&['support','exclude','uncertain'].includes(a.verdict)&&
      supplied(a.basis)&&clean(a.basis)))continue
    if(['reduced','places','sentence','names','alternatives','options','evidence'].includes(k)||
      !supplied(v)||!clean(v))return 'invalid_field'
  }
  if(x.kind==='choice'&&!x.options?.length)return 'missing_options'
  const math=c.subject==='数学'
  const disallowed=math?['passage','passageRev','materialId','quote','quoteRev','sentence','options','evidence','rubric','alternatives','level']:['unit','places','reduced']
  if(disallowed.some(k=>k in x)||x.kind&&!(math?['number']:['choice','open','dictation','poetry','oral']).includes(x.kind))
    return 'wrong_subject_fields'
  return null
}

export function identity(c,x){
  const content=fingerprint([c.grade,c.subject,c.topic,c.topicRev??1,c.revision,x])
  return {content,proof:fingerprint([content,versions])}
}

export function result(findings,detail={}){
  const state=['reject','manual','repair'].find(k=>findings.some(x=>x.state===k))??'passed'
  return {...detail,versions,state,findings,next:{passed:'editorial_review',manual:'expert',repair:'revise',reject:'quarantine'}[state],
    canPublish:false}
}
