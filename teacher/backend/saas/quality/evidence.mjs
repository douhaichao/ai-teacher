import {fingerprint} from '../cloud/rights.mjs'
import {roles} from '../study/release.mjs'
import {context} from '../authoring/contracts.mjs'
import {validateGroup,validateCandidate} from './run.mjs'
import {versions} from './schema.mjs'
import {studentProjection,conflict,itemMarks} from './overlap.mjs'

// Include the stable dependencies in the proof, never timing or wall-clock values.
export async function examine(q,ctx,b,drafts){
  const started=performance.now()
  const edges=[],findings=[],evidence=[]
  const bind=(kind,value)=>edges.push({kind,dependency:fingerprint(value)})
  const flag=(code,path,state='reject')=>findings.push({code,path,state})
  const {domain}=ctx
  const jobs=await q.all('SELECT slot,plan FROM editorial.job WHERE batch=$1 ORDER BY slot',b.id)
  const c={...context(jobs[0].plan),revision:'editorial-v3'}
  const map=await q.one('SELECT rev,digest FROM editorial.map_version WHERE domain=$1 ORDER BY rev DESC LIMIT 1',domain)
  const origins=await q.all(`SELECT slot,revision,digest,body,checks FROM editorial.candidate
    WHERE batch=$1 ORDER BY slot,revision`,b.id)
  for(const row of origins){
    const plan=jobs[row.slot-1].plan
    if(fingerprint([plan,row.body,row.checks])!==row.digest)flag('origin_changed',row.slot)
    bind('source',row.digest)
  }
  bind('policy',[versions,ctx.rules??1,'projection-v1','editorial-v3'])
  bind('map',[map??null,c.topic,c.topicRev])
  bind('brief',[b.spec,jobs,b.editor])
  const known=await q.all(`SELECT i.digest,i.body,m.body AS passage FROM editorial.item i
    LEFT JOIN editorial.material m ON m.domain=i.domain AND m.digest=i.material
    WHERE i.domain=$1 AND i.grade=$2 AND i.subject=$3 ORDER BY i.digest`,domain,c.grade,c.subject)
  const others=await q.all(`SELECT r.proof,r.drafts FROM editorial.queue x JOIN editorial.run r ON x.proof=r.proof
    JOIN editorial.batch b ON b.id=x.batch WHERE b.domain=$1 AND b.id<>$2 AND x.stage='active'
    AND b.spec->>'topic'=$3 ORDER BY r.proof`,domain,b.id,c.topic)
  for(const o of others)for(const d of o.drafts)known.push({digest:o.proof,body:d.item,passage:d.item.passage})
  const items=drafts.map(r=>r.item)
  if(jobs.length!==items.length)flag('missing_candidate','batch')
  for(const [i,x] of items.entries()){
    const plan=jobs[i]?.plan
    const initial=origins.filter(o=>o.slot===i+1).at(-1)
    if(!initial?.body||initial.checks.state!=='checked')flag('quarantined',i+1)
    if(x.role!==plan?.role||x.form!==plan?.form||x.source!==initial?.body?.item.source)flag('binding_changed',i+1)
    if(/(?:答案[是为：:]|正确选项|answer\s*(?:is|:))/iu.test(x.hint??''))flag('answer_leak',i+1)
    const projection=studentProjection(x)
    const check=validateCandidate(c,x,{projection})
    const detail={slot:i+1,state:check.state,proof:check.proof??null,evidence:check.evidence??null,
      findings:check.findings,projection:fingerprint(projection),expected:x.answer,
      actual:check.evidence?.value??check.evidence?.supported??null}
    evidence.push(detail)
    bind('item',[x,detail])
    bind('teaching',drafts[i].teaching)
    if(x.passage){
      bind('material',[x.materialId,x.passageRev,x.passage])
      if(x.materialId!==fingerprint(['passage',x.passage])||
        x.passageRev!==fingerprint([x.materialId,'reading-v1']))flag('material_changed',i+1)
    }
    if(check.state!=='passed')findings.push(...check.findings.map(f=>({...f,path:x.role+'.'+f.path})))
    if(check.proof){
      for(const mark of itemMarks(x))edges.push({kind:'family',dependency:mark})
      for(const k of known){
        if(!k.body?.prompt)continue
        const issue=conflict(x,{...k.body,passage:k.passage??k.body.passage})
        if(issue){flag(issue,i+1,issue==='possible_overlap'?'manual':'reject');bind('conflict',k.digest)}
      }
    }
  }
  const group=validateGroup({...c,items})
  for(const f of group.findings)if(!findings.some(x=>fingerprint(x)===fingerprint(f)))findings.push(f)
  bind('combination',[roles,group.proof??null,findings])
  const report={versions,edges,evidence,findings,checks:group.checks?.length??0,
    passed:group.state==='passed'&&!findings.length,groupProof:group.proof??null}
  const digest=fingerprint(report)
  return {...report,digest,durationMs:Math.ceil(performance.now()-started)}
}

export const seal=(batch,revision,parent,editor,content,report)=>fingerprint([batch,revision,parent,editor,content,report.digest])
