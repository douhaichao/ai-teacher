import {day} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'
import {groupAttempts} from '../attempts.mjs'

// V1 continues to report by correction day. These two V2 denominators use due
// time. An unresolved answer counts as participation but cannot yet be judged.
export function trialTotals(events){
  const counts={due:0,joined:0,judged:0,pass:0,fail:0,assisted:0,pending:0,missing:0,
    deferred:0,absent:0,blocked:0,transfer:0,transferred:0}
  for(const v of events){
    if(v.state==='transferPass'||v.state==='transferMiss'){
      counts.transfer++
      if(v.state==='transferPass')counts.transferred++
      continue
    }
    if(!['pass','fail','assisted','pending','missing','deferred','absent','blocked'].includes(v.state))continue
    counts[v.state]++
    counts.due++
  }
  counts.judged=counts.pass+counts.fail+counts.assisted
  counts.joined=counts.judged+counts.pending
  return counts
}

// Replay only the first attempt on each independently issued, immutable grade task.
// Neither a correction nor an adult verdict creates an independent success.
export function traceChecks(rows,now){
  const events=[]
  let due=null,afterHelp=null,closed=false,aidDay=null
  for(const r of rows){
    if(r.created>now)continue
    const history=(r.attempts??[]).filter(e=>e.at<=now)
    const attempts=groupAttempts(history)
    const first=attempts[0]
    const submission=attempts.find(x=>x.action==='submit')
    const reviewed=history.some(x=>x.action==='decide'||x.action==='appeal')
    const independent=first?.action==='submit'&&!first.assisted&&!reviewed&&first.result!=='needs_review'
    if(r.verify&&due!=null&&r.created>=due){
      const state=!submission?'absent':submission.result==='needs_review'?'pending':
        !independent?'assisted':first.result==='correct'?'pass':'fail'
      events.push({at:due,state})
      due=null
      if(state==='pass')closed=true
    }
    if(!first)continue
    if(!r.recall&&afterHelp!=null&&submission&&submission.result!=='needs_review'&&submission.at>afterHelp){
      events.push({at:submission.at,state:independent&&first.result==='correct'?'transferPass':'transferMiss'})
    }
    if(!r.recall)afterHelp=null
    const help=attempts.findLast(a=>a.assisted||a.action==='help')
    if(help&&!r.recall)afterHelp=help.at
    if(closed){
      if(!independent||first.result==='correct')continue
      closed=false
    }
    if(!independent||first.result!=='correct'){
      due=null
      aidDay=localDay(attempts.at(-1).at)
    }else if(!r.verify&&due==null&&(aidDay===null||localDay(first.at)>aidDay))due=first.at+7*day
  }
  if(due!=null&&due<=now){
    const last=rows.findLast(r=>r.created<=now)
    const gap=last.gapUpdated>=due&&last.gapUpdated<=now?last.gap:null
    const state=gap==='open'?'missing':gap==='blocked'?'blocked':
      last.busy?.includes(localDay(due))||last.deferredAt>=due?'deferred':
      last.offeredAt>=due?'absent':'blocked'
    events.push({at:due,state})
  }
  return events
}

// The family and the operations snapshot use the same projection. No prompt,
// response, free text, name or raw content is requested by this query.
export async function gradeTrials(q,spaces,students,at,watermark,bank){
  if(!bank||!students.length)return []
  const rows=await q.all(`WITH people AS (SELECT * FROM unnest($1::uuid[],$2::uuid[]) p(space,student))
    SELECT a.space,a.student,a.grade_snapshot AS grade,a.created,a.id,
      b.content->>'subject' AS subject, s->>'id' AS topic,s->>'revision' AS revision,
      s->'verify' AS verify,s->'recall' AS recall,s->'slot' AS slot,s->>'review' AS review,
      gap.status AS gap,gap.updated AS "gapUpdated",d.delay AS "deferredAt",d.offer AS "offeredAt",
      ARRAY(SELECT x.local_day FROM study.exam_days x WHERE x.space=a.space AND x.student=a.student AND x.local_day<=$5
        UNION SELECT p.local_day FROM study.papers p WHERE p.space=a.space AND p.student=a.student AND p.issued<=$3
        UNION SELECT n.local_day FROM study.coaching n WHERE n.space=a.space AND n.student=a.student AND n.updated<=$3
          AND (n.kind='agenda' OR n.kind='notice' AND n.state->>'skip'='true')) AS busy,
      ev.attempts,ev.changed
    FROM people u JOIN assignments a USING(space,student)
    JOIN members m ON (m.space,m.actor)=(a.space,a.student) AND m.revoked IS NULL AND m.grade=a.grade_snapshot
    JOIN bundles b ON b.space=a.space AND b.id=a.bundle AND b.content ? 'strand'
    CROSS JOIN LATERAL (SELECT b.content->'strand' AS s) st
    JOIN study.grade_scope g ON (g.space,g.student,g.grade)=(a.space,a.student,a.grade_snapshot)
      AND g.policy->'approved'->>(s->>'id')=s->>'revision'
    LEFT JOIN study.verification_gaps gap ON (gap.space,gap.student,gap.grade,gap.topic,gap.revision)=
      (a.space,a.student,a.grade_snapshot,s->>'id',s->>'revision')
    LEFT JOIN LATERAL (SELECT max(n.updated) FILTER (WHERE n.kind='trialDelay') AS delay,
        max(n.updated) FILTER (WHERE n.kind='trialOffer') AS offer FROM study.coaching n
      WHERE n.space=a.space AND n.student=a.student AND n.kind IN ('trialDelay','trialOffer')
        AND n.target=s->>'id' AND n.updated<=$3) d ON true
    LEFT JOIN LATERAL (SELECT bool_or(e.created>$3 OR e.seq>$4) AS changed,
      json_agg(json_build_object('event',e.seq,'at',e.created,'action',e.entry->>'action',
        'result',e.entry->>'result','assisted',e.entry->'assisted') ORDER BY e.seq) AS attempts
      FROM evidence e WHERE e.space=a.space AND e.student=a.student AND e.task=a.id AND e.question=0) ev ON true
    WHERE a.created<=$3 AND NOT (a.progress ? 'tutorWithdrawn') AND g.updated<=$3
    AND NOT EXISTS(SELECT 1 FROM audit au WHERE au.space=a.space AND au.actor=a.student
      AND au.action LIKE 'grade.changed.%' AND au.created>a.created AND au.created<=$3)
    ORDER BY a.created,a.id LIMIT 8193`,spaces,students,at,watermark??Number.MAX_SAFE_INTEGER,localDay(at))
  if(rows.length>8192)throw Error('Trial snapshot budget exceeded')
  const results=[]
  for(const path of Map.groupBy(rows,r=>[r.space,r.student,r.grade,r.topic,r.revision].join('/')).values()){
    const {student,grade,topic,revision,subject}=path[0]
    const t=bank.topics.get(topic)
    if(!t||t.revision!==revision||t.grade!==grade||t.subject!==subject||path.some(x=>x.changed))continue
    const current=path.filter(x=>!t.verification||t.verification.slots?.[x.slot]?.review===x.review&&
      t.verification.slots?.[x.slot]?.state==='active')
    for(const e of traceChecks(current,at))results.push({...e,student,grade,subject,topic})
  }
  return results
}
