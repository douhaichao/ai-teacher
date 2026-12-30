import {readSupply} from './supply.mjs'
import {readFileSync,statSync} from 'node:fs'
import {shapeOf} from './support.mjs'
import {verifyScope} from './verification.mjs'
import {linkSkills} from './dependencies.mjs'
import {catalogueInfo} from './curriculum.mjs'
import {hash} from '../db.mjs'
import {makeRule,assess} from '../../practice/grading.mjs'

// This catalogue is local family material. Never merge it into a public grant or a browser asset.
const names={M:'数学',C:'语文',E:'英语'}
const ok=value=>{if(!value)throw Error('分级专项材料校验未通过')}
const short=(s,n)=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=n
export function validateGradeBank(raw){
  ok(raw?.version===1&&Array.isArray(raw.topics)&&raw.topics.length>0&&raw.topics.length<=500)
  const topics=new Map(),skills=new Set(),used=new Set()
  for(const v of raw.topics){
    ok(/^L[1-9][MCE][1-9][0-9]?$/.test(v.id)&&!topics.has(v.id)&&short(v.skill,32)&&short(v.hint,140))
    const subject=names[v.id[2]],grade=Number(v.id[1])
    const tag=[grade,subject,v.skill].join('/')
    ok(!skills.has(tag)&&Array.isArray(v.items)&&v.items.length>=6&&v.items.length<=50)
    skills.add(tag)
    const items=v.items.map((x,i)=>{
      ok(short(x.prompt,380)&&short(x.explanation,300)&&short(x.answer,60))
      const shape=x.prompt.normalize('NFKC').toLowerCase().replace(/\d+(?:\.\d+)?/g,'#').replace(/\s+/g,'')
      ok(!used.has(shape))
      used.add(shape)
      const rule=makeRule({kind:subject==='数学'?'number':'choice',answer:x.answer})
      ok(assess(x.answer,rule).result==='correct')
      if(subject!=='数学'){
        ok(Array.isArray(x.options)&&x.options.length===4&&x.options.every(y=>short(y,100))&&
          new Set(x.options.map(y=>y.normalize('NFKC').toLowerCase())).size===4&&/^[A-D]$/.test(x.answer))
      }else ok(!x.options)
      return {prompt:x.prompt,rule,alt:null,skill:v.skill,hint:v.hint,explanation:x.explanation,
        ...(x.options?{options:x.options}:{}),strand:v.id,position:i}
    })
    const verification=verifyScope(v,grade,subject)
    const revision=hash(JSON.stringify([v.id,items,...(verification?[verification.contract??'unconfirmed']:[])]))
    // Keep S9 identity stable across teaching metadata edits. Invalidate outstanding previews separately.
    const {reference,levels}=catalogueInfo(v)
    topics.set(v.id,{id:v.id,grade,subject,skill:v.skill,hint:v.hint,revision,reference,levels,...(verification?{verification}:{}),
      items:items.map((x,i)=>({...x,level:Number(levels[i])}))})
  }
  // An explanation must never be a scored question or a short check elsewhere.
  const spoken=new Set([...topics.values()].flatMap(t=>t.verification?.example?[shapeOf(t.verification.example.prompt)]:[]))
  if(spoken.size)for(const v of raw.topics)for(const x of [...v.items,v.checks?.probe,v.checks?.repair])
    if(x)ok(!spoken.has(shapeOf(x.prompt)))
  linkSkills(raw.topics,topics)
  return {topics,version:hash(JSON.stringify([...topics.values()].map(x=>[x.revision,x.levels,x.reference,...(x.checks?[x.checks.signature]:[]),...(x.verification?[x.verification.version]:[])])))}
}
export function gradeReader(path){
  let stamp,bank,reason='disabled'
  function read(){
    if(!path)return null
    try{
      const s=statSync(path)
      if(!s.isFile()||s.size>5000000){stamp=bank=null;reason='invalid-file';return null}
      const current=[s.ino,s.ctimeMs,s.mtimeMs,s.size].join('/')
      if(current!==stamp){
        bank=validateGradeBank(JSON.parse(readFileSync(path,'utf8')))
        stamp=current
      }
      reason='loaded'
      return bank
    }catch(e){
      stamp=bank=null
      reason=e.code==='ENOENT'?'missing':e.code?'unreadable':'invalid-content'
      return null
    }
  }
  read.supply=readSupply(path)
  read.status=()=>{
    const current=read()
    return current?{reason,revision:current.version,topics:current.topics.size,
      items:[...current.topics.values()].reduce((sum,t)=>sum+t.items.length,0)}:{reason}
  }
  return read
}
