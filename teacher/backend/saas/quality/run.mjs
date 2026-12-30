import {roles} from '../study/release.mjs'
import {fingerprint} from '../cloud/rights.mjs'
import {identity,result,validateShape,versions} from './schema.mjs'
import {mathCheck,pairCompatible} from './math.mjs'
import {readingCheck} from './reading.mjs'
import {combinationFindings,projectionMatches} from './overlap.mjs'

export function validateCandidate(context,item,{expected,projection}={}){
  const findings=[]
  const add=(state,code,path)=>findings.push({state,code,path})
  const invalid=validateShape(context,item)
  if(invalid)return result([{state:'reject',code:invalid,path:'candidate'}])
  const stamp=identity(context,item)
  if(expected!==undefined&&stamp.proof!==expected)add('reject','proof_changed','proof')
  if(projection!==undefined&&!projectionMatches(item,projection))add('reject','projection_leak','projection')
  const evidence=context.subject==='数学'?mathCheck(context,item,add):readingCheck(context,item,add)
  return result(findings,{...stamp,evidence})
}

export function validateGroup(g,expected){
  if(!Array.isArray(g?.items)||g.items.length!==roles.length||
    !roles.every(role=>g.items.some(x=>x?.role===role)))
    return result([{state:'reject',code:'six_positions_required',path:'items'}])
  const items=roles.map(role=>g.items.find(x=>x.role===role))
  if(g.origin!==undefined&&g.origin!==null&&(typeof g.origin!=='string'||!/^[0-9a-f]{64}$/.test(g.origin)))
    return result([{state:'reject',code:'invalid_origin',path:'origin'}])
  const checks=items.map(x=>validateCandidate(g,x))
  const findings=checks.flatMap((v,i)=>v.findings.map(f=>({...f,path:roles[i]+'.'+f.path})))
  if(checks.some(v=>!v.proof))return result(findings,{checks})
  const proof=fingerprint([versions,g.origin??null,checks.map(x=>x.proof)])
  if(expected!==undefined&&expected!==proof)findings.push({state:'reject',code:'proof_changed',path:'group'})
  findings.push(...combinationFindings(items.map(x=>({...x,topic:g.topic}))))
  if(g.subject==='数学')for(const i of [0,1]){
    if(checks[i].state==='passed'&&checks[i+4].state==='passed'&&!pairCompatible(g,items[i],items[i+4]))
      findings.push({state:'reject',code:'incompatible_pair',path:[i,i+4]})
  }
  return result(findings,{checks,proof})
}
