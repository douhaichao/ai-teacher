import {recalculate} from '../quality/math.mjs'
import {id} from '../db.mjs'

// Bind the selected page, text, actual learner and lesson version. A source ticket
// grants no rights. No raw text is sent to the editorial lookup or a model.
export function pageCandidate(space,student,lesson,clip){
  const x=clip.selection
  check(x.purpose==='family-read'&&x.status==='confirmed'&&x.page===lesson.detail.page&&
    x.subject===lesson.subject&&x.text&&x.stamp,409,'来源有变化，请重新选页')
  const ticket=fingerprint(['family-page-v1',space,student,lesson.id,lesson.revision,clip.token,x])
  const solved=x.subject==='数学'?recalculate(x.text):null
  if(!solved||solved.error||solved.grade!==x.grade||solved.reduced||solved.places!=null)
    return {ticket,status:'manual',note:'此段仅供阅读，主观题、图表或答案不明确的内容留待人工核对。'}
  return {ticket,status:'pending',note:'已定位原题，尚需独立验题、签收和本家庭的出题许可。',solved}
}
export async function approvedPage(candidate,selection,resolve){
  check(candidate.status==='pending'&&typeof resolve==='function',403,'尚未取得本题授权')
  const entry=await resolve(candidate.ticket)
  const expected=candidate.solved.topic??'G'+selection.grade+'-M1'
  check(entry?.topic===expected&&entry.prompt===selection.text&&entry.evidence==='m4-'+candidate.ticket&&
    entry.history===true&&/^[0-9a-f]{64}$/.test(entry.proof),403,'题目版本或授权已失效')
  return {prompt:selection.text,answer:candidate.solved.value,proof:entry.proof}
}
import {fingerprint} from '../cloud/rights.mjs'
import {check} from '../validation.mjs'
import {inspectCandidates} from './import.mjs'
import {saveMap} from './topics.mjs'
import {validateGroup} from '../quality/run.mjs'
import {conflict} from '../quality/overlap.mjs'
import {enqueue,guard,plain} from '../quality/review.mjs'

// Operator-only intake. Queue drafts in a separate domain so they do not match their own archive.
// Never create a human decision, a family assignment, a provider call or a release grant.
export async function stagePrivate(db,ctx,data){
  guard(ctx,'author')
  const {domain,actor}=ctx
  check(ctx.isolated===true&&/^intake-[a-z0-9-]{1,40}$/.test(domain),403)
  const {groups,actions,teachings,generation}=data
  const {digest,units}=inspectCandidates(groups)
  check(Number.isSafeInteger(generation)&&generation>0&&units.every(u=>u.count===6&&!u.issues.length),422)
  const topics=units.map(({topic,grade,subject})=>({topic,grade,subject,rev:1,action:plain(actions[topic],120)}))
  const all=groups.flatMap(g=>g.items)
  check(all.length<=360,422,'请拆分为较小的独立批次')
  for(let i=0;i<all.length;i++)for(let j=0;j<i;j++)check(!conflict(all[i],all[j]),422,'材料、题干或讲解与其他位置重合')
  const entries=groups.map(g=>{
    const report=validateGroup(g)
    check(report.state==='passed'&&Array.isArray(teachings?.[g.topic])&&teachings[g.topic].length===6,422)
    const drafts=g.items.map((item,i)=>{
      const t=teachings[g.topic][i]
      check(t&&plain(t.action,240)===item.hint&&plain(t.mistake),422)
      const teaching={action:t.action,mistake:t.mistake,...(g.subject==='数学'?
        {expression:plain(t.expression,300)}:{manualReview:true})}
      return {item,teaching}
    })
    return {g,report,drafts}
  })
  const mark=fingerprint([digest,topics,entries.map(x=>x.drafts),generation])
  await saveMap(db,domain,{rev:1,topics})
  const batches=await db.tx(async q=>{
    guard(ctx,'author')
    // A single immutable intake per domain. A restart can resume a partial queue handoff.
    await q.one('SELECT rev FROM editorial.map_version WHERE domain=$1 AND rev=1 FOR UPDATE',domain)
    const previous=await q.all('SELECT id,coalesce((SELECT r.editor FROM editorial.run r WHERE r.batch=b.id AND r.revision=1),b.editor) AS editor,preview FROM editorial.batch b WHERE domain=$1',domain)
    if(previous.length){
      check(previous.length===groups.length&&previous.every(x=>x.preview===mark&&x.editor===actor),409,'旧批次不可覆盖')
      return previous.map(v=>v.id)
    }
    const result=[]
    for(const {g,report,drafts} of entries){
      const batch=id(),topic=g.topic,now=ctx.now()
      const spec={topic,mode:'private',generation,ceiling:0,label:actions[topic],revision:g.revision}
      await q.run('INSERT INTO editorial.batch(id,domain,request,preview,spec,created,editor) VALUES($1,$2,$3,$4,$5,$6,$7)',
        batch,domain,id(),mark,JSON.stringify(spec),now,actor)
      for(const [i,body] of drafts.entries()){
        const slot=i+1,{role,form,difficulty}=body.item
        const plan={topic,topicRev:1,form,role,difficulty,type:'private',seed:0}
        const checks={state:'checked',codes:[],canPublish:false,proof:report.checks[i].proof}
        await q.run("INSERT INTO editorial.job(batch,slot,need,ordinal,plan,state) VALUES($1,$2,$3,1,$4,'checked')",
          batch,slot,fingerprint([domain,mark,topic,role]),JSON.stringify(plan))
        await q.run('INSERT INTO editorial.candidate VALUES($1,$2,1,$3,$4,$5,$6)',batch,slot,
          fingerprint([plan,body,checks]),JSON.stringify(body),JSON.stringify(checks),now)
        await q.run("INSERT INTO editorial.job_event(batch,slot,at,code) VALUES($1,$2,$3,'private_import')",batch,slot,now)
      }
      result.push(batch)
    }
    return result
  })
  const stages={}
  for(const batch of batches){
    const current=await db.tx(q=>q.one('SELECT stage FROM editorial.queue WHERE batch=$1',batch))
    const {stage}=current??await enqueue(db,ctx,batch)
    stages[stage]=(stages[stage]??0)+1
  }
  return {digest,stages,positions:all.length,topics:batches.length}
}
