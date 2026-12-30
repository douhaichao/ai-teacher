import {inspectPilotSnapshot} from '../cloud/pilot-catalog.mjs'
import {fingerprint,allowed} from '../cloud/rights.mjs'
import {inspectGroup,mapping,releaseFor} from '../study/release.mjs'
import {check} from '../validation.mjs'

const json=JSON.stringify
const label=x=>typeof x==='string'&&x.trim()&&x.length<=120
const digestOf=({subject,grade,topic,topicRev,material,body})=>
  fingerprint([subject,grade,topic,topicRev,material,body])

// Imports store server-side references and content only. Never issue a new entitlement.
async function replaceSnapshot(db,{domain,origin,generation,digest,revision},rows){
  check(label(domain)&&label(origin)&&Number.isSafeInteger(generation)&&generation>0,422)
  return db.tx(async q=>{
    const head=await q.one('SELECT * FROM editorial.snapshot WHERE domain=$1 AND origin=$2 ORDER BY generation DESC LIMIT 1',domain,origin)
    if(head&&Number(head.generation)===generation&&head.digest===digest)return {replayed:true,positions:rows.length}
    check(!head||generation>Number(head.generation),409,'拒绝旧版本或同代异文')
    await q.run('INSERT INTO editorial.snapshot VALUES($1,$2,$3,$4,$5)',domain,origin,generation,digest,revision)
    for(const r of rows){
      const {passage,topic=null,topicRev=null,grade,subject,body,locator,purpose,stage,rights=null}=r
      const material=passage?fingerprint(passage):null
      if(material)await q.run('INSERT INTO editorial.material VALUES($1,$2,$3) ON CONFLICT DO NOTHING',domain,material,passage)
      const item=digestOf({subject,grade,topic,topicRev,material,body})
      await q.run('INSERT INTO editorial.item VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING',
        domain,item,topic,topicRev,grade,subject,material,json(body))
      await q.run('INSERT INTO editorial.position VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        domain,origin,generation,locator,item,purpose,stage,rights&&json(rights))
    }
    return {replayed:false,positions:rows.length}
  })
}

export async function importPilot(db,dir,now=Date.now()){
  // Include scheduled and expired rows in the private snapshot. Availability is evaluated at read time.
  const s=inspectPilotSnapshot(dir,now,{includeInactive:true})
  const rows=[]
  for(const {pack:p,grant} of s.entries){
    for(const [i,x] of p.questions.entries()){
      const {alt,...body}=x,topic=mapping(p.grade,p.subject,x.prompt)
      const common={subject:p.subject,grade:p.grade,passage:p.passage,topic,
        locator:fingerprint([p.revision,i]),stage:'licensed',rights:grant}
      rows.push({...common,body,purpose:'practice'})
      if(alt)rows.push({...common,body:alt,purpose:'alternate'})
    }
  }
  return replaceSnapshot(db,{domain:'pilot',origin:'packs',generation:s.generation,digest:s.tag,revision:s.version},rows)
}

// Domain and mode come from the offline operator, never an HTTP body. A review watermark alone
// is not a live grant. The release reader must still recognize the exact active version at use.
export async function importGroups(db,{domain,generation,groups,reviewed=false}){
  check(label(domain)&&domain!=='pilot'&&Array.isArray(groups)&&groups.length<=500,422)
  const rows=[]
  for(const group of groups){
    check(group?.topicRev===undefined||group.topicRev===1,422,'旧版凭据只支持初始小点版本')
    const g=inspectGroup(group)
    const confirmed=reviewed&&label(g.reviewer)&&g.approvedHash===g.watermark
    check(!reviewed||confirmed,422,'复核凭据不匹配')
    for(const x of g.items){
      const {marks,role,passage,...body}=x
      rows.push({grade:g.grade,subject:g.subject,topic:g.topic,topicRev:group.topicRev??1,
        body,passage,locator:fingerprint([g.topic,g.revision,role]),purpose:role,
        stage:confirmed?'reviewed':'draft',rights:confirmed?{watermark:g.watermark}:null})
    }
  }
  const digest=fingerprint([reviewed,groups])
  return replaceSnapshot(db,{domain,origin:reviewed?'reviewed':'draft',generation,digest,revision:digest},rows)
}

export async function importReferences(db,{domain,generation,books}){
  check(label(domain)&&domain!=='pilot'&&Array.isArray(books)&&books.length<=3000,422)
  const rows=books.map(b=>{
    check(label(b.key)&&label(b.edition)&&['数学','语文','英语'].includes(b.subject)&&
      Number.isInteger(b.grade)&&b.grade>=1&&b.grade<=9,422)
    return {grade:b.grade,subject:b.subject,stage:'reference',locator:b.key,purpose:'reference',body:{edition:b.edition}}
  })
  const digest=fingerprint(rows)
  return replaceSnapshot(db,{domain,origin:'books',generation,digest,revision:digest},rows)
}

// Private index: no material text, keys or student IDs in projections.
// A fresh policy pin is mandatory even if the previously imported grant has not expired.
export async function inventoryRows(db,domain,{session,dir}={}){
  const rows=await db.tx(q=>q.all(`SELECT p.item,p.purpose,p.stage,p.rights,s.digest,s.generation,
    i.grade,i.subject,i.topic,i.topic_rev,i.material FROM editorial.position p
    JOIN editorial.snapshot s USING(domain,origin,generation)
    JOIN editorial.item i ON i.domain=p.domain AND i.digest=p.item
    WHERE p.domain=$1 AND NOT EXISTS(SELECT 1 FROM editorial.snapshot n
      WHERE n.domain=p.domain AND n.origin=p.origin AND n.generation>p.generation)`,domain))
  const usable=session?.period&&session.kind==='family'&&!session.demo
  const groups=usable&&domain!=='pilot'&&session.study?.release?
    releaseFor({...session,studyGroups:undefined}):[]
  let pin
  if(usable&&domain==='pilot'&&dir)try{pin=inspectPilotSnapshot(dir,session.now)}catch{/* deny */}
  const result=new Map()
  for(const {rights,digest,generation,...r} of rows){
    const inGrade=usable&&(session.owner||session.role==='student'&&session.grade===r.grade)
    const authorized=!!(inGrade&&(r.stage==='licensed'&&pin?.tag===digest&&allowed(rights,session)||
      r.stage==='reviewed'&&groups.some(g=>g.watermark===rights.watermark)))
    const key=r.item+'/'+r.purpose
    const old=result.get(key)
    if(!old||authorized||!old.authorized&&old.stage==='draft')result.set(key,{...r,authorized})
  }
  return [...result.values()]
}

import {validateCandidate,validateGroup} from '../quality/run.mjs'
import {combinationFindings} from '../quality/overlap.mjs'
import {roles} from '../study/release.mjs'

// A partial teaching unit is useful to an editor but never satisfies the release contract.
export function inspectCandidates(groups){
  check(Array.isArray(groups)&&groups.length>0&&groups.length<=300,422)
  const rows=[],units=[],names=new Set()
  for(const g of groups){
    check(g&&Object.keys(g).every(k=>['grade','subject','topic','revision','items'].includes(k))&&
      !names.has(g.topic)&&Array.isArray(g.items)&&[2,6].includes(g.items.length)&&
      g.items.every((x,i)=>x?.role===roles[i]),422,'请核对主题和位置')
    names.add(g.topic)
    const checks=g.items.map(x=>validateCandidate(g,x))
    const findings=g.items.length===6?validateGroup(g).findings:
      [...checks.flatMap(x=>x.findings),...combinationFindings(g.items.map(x=>({...x,topic:g.topic})))]
    const blocked=findings.find(f=>!['manual'].includes(f.state))
    check(!blocked&&checks.every(x=>x.proof),422,'未通过验题 '+g.topic+' '+(blocked?.code??''))
    units.push({topic:g.topic,subject:g.subject,grade:g.grade,count:g.items.length,
      manual:checks.filter(x=>x.state==='manual').length,issues:[...new Set(findings.map(x=>x.code))]})
    for(const [i,x] of g.items.entries()){
      const {role,passage,...body}=x
      rows.push({grade:g.grade,subject:g.subject,topic:g.topic,topicRev:1,body:{...body,proof:checks[i].proof,revision:g.revision},
        passage,locator:fingerprint([g.topic,g.revision,role]),purpose:role,stage:'draft'})
    }
  }
  return {rows,units,digest:fingerprint(groups)}
}
export async function importCandidates(db,{generation,groups}){
  const {rows,units,digest}=inspectCandidates(groups)
  const imported=await replaceSnapshot(db,{domain:'private',origin:'subject-candidates',generation,digest,revision:digest},rows)
  return {...imported,digest,units}
}
