import {createHash} from 'node:crypto'
import {content} from '../learning.mjs'

function canonical(v){
  if(Array.isArray(v))return v.map(canonical)
  if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]))
  return v
}
export const fingerprint=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex')
export const hashOK=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
const group=v=>typeof v==='string'&&/^g[1-9]-(math|cn|en)-\d{1,4}$/.test(v)
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v)
export function requireValid(ok){if(!ok)throw Error('Invalid private practice release')}
function exact(row,keys){
  requireValid(row&&typeof row==='object'&&!Array.isArray(row)&&Object.keys(row).sort().join('|')===keys.sort().join('|'))
}
// Reconstruct through the same validator as local ingestion. Reject embedded source paths or extra fields.
function validated(row){
  requireValid(group(row.pack)&&row.grade===Number(row.pack[1]))
  const subject={math:'数学',cn:'语文',en:'英语'}[row.pack.split('-')[1]]
  requireValid(row.subject===subject&&Boolean(row.passage)===(subject!=='数学'))
  const questions=row.questions.map(x=>({
    ...x.rule,skill:x.skill,prompt:x.prompt,options:x.options,explanation:x.explanation,
    repeat:x.alt&&{...x.alt.rule,prompt:x.alt.prompt,explanation:x.alt.explanation}
  }))
  const normalized={grade:row.grade,...content({...row,id:row.pack,questions},true)}
  requireValid(normalized.questions.every(x=>x.rule.kind===(subject==='数学'?'number':'choice')))
  requireValid(fingerprint(normalized)===fingerprint(row))
  requireValid(!/(?:https?:\/\/|file:\/\/|[a-zA-Z]:\\\\|data:[\w/]+;base64,)/i.test(JSON.stringify(row)))
  return normalized
}
export function inventory(packs){
  requireValid(Array.isArray(packs)&&packs.length>0&&packs.length<=2700)
  const seen=new Set()
  return packs.map(validated).map(p=>{
    requireValid(!seen.has(p.pack));seen.add(p.pack)
    return {pack:p.pack,revision:fingerprint(p),grade:p.grade,subject:p.subject,questions:p.questions.length,
      variants:p.questions.filter(q=>q.alt).length,status:'pending'}
  }).sort((a,b)=>a.pack.localeCompare(b.pack,'en'))
}
const audiences=['paid-families','spaces']
export function validateGrant(g){
  exact(g,['pack','revision','audience','spaces','from','until','purpose','evidence','state'])
  requireValid(group(g.pack)&&hashOK(g.revision)&&audiences.includes(g.audience)&&Array.isArray(g.spaces))
  requireValid(g.audience==='spaces'?g.spaces.length>0&&g.spaces.every(uuid):g.spaces.length===0)
  requireValid(Number.isSafeInteger(g.from)&&g.from>=0&&(g.until===null||Number.isSafeInteger(g.until)&&g.until>g.from))
  requireValid(g.purpose==='family-practice'&&typeof g.evidence==='string'&&/^[a-z0-9._-]{1,80}$/i.test(g.evidence))
  requireValid(['active','history','revoked'].includes(g.state))
}
export function validatePolicy(p){
  exact(p,['format','version','enabled','grants','generation'])
  requireValid(p.format===1&&hashOK(p.version)&&typeof p.enabled==='boolean'&&Number.isSafeInteger(p.generation)&&p.generation>0)
  requireValid(Array.isArray(p.grants)&&p.grants.length<=5400)
  const seen=new Set()
  for(const g of p.grants){
    validateGrant(g);requireValid(!seen.has(g.revision));seen.add(g.revision)
  }
  return p
}
export function allowed(g,c,history=false){
  return !!(g&&c.period&&c.kind==='family'&&!c.demo&&(c.owner||c.role==='student')&&
    (g.state==='active'||history&&g.state==='history')&&
    g.from<=c.now&&(g.until===null||c.now<g.until)&&
    (g.audience==='paid-families'||g.audience==='spaces'&&g.spaces.includes(c.space)))
}
export function buildPilot(packs,grants,now=Date.now()){
  const entries=inventory(packs),byId=new Map(packs.map(p=>[p.pack,p]))
  const reviewed=new Map(entries.map(x=>[x.pack,x.revision]))
  const selected=[]
  for(const g of grants){
    validateGrant(g)
    if(g.state!=='active')continue
    requireValid(g.from<=now&&(g.until===null||g.until>now)&&reviewed.get(g.pack)===g.revision)
    selected.push(byId.get(g.pack))
  }
  selected.sort((a,b)=>a.pack.localeCompare(b.pack,'en'))
  inventory(selected)
  const bundle={format:1,packs:selected}
  return {bundle,version:fingerprint(bundle)}
}
export function verifiedPacks(bundle,version){
  exact(bundle,['format','packs'])
  requireValid(bundle.format===1&&hashOK(version)&&fingerprint(bundle)===version)
  const revisions=new Map(inventory(bundle.packs).map(row=>[row.pack,row.revision]))
  return new Map(bundle.packs.map(row=>[row.pack,{...row,revision:revisions.get(row.pack)}]))
}
