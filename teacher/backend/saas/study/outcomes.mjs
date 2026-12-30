// Only timestamps and adjudicated categories cross into the operations projection.
const week=604800000
export const categories=['pass','fail','assisted','absent','missing','pending','legacy','covered','combined']
export function dueFacts(p,slots,now,hasRepeat,gate){
  if(!p?.trouble||p.result!=='correct'||!p.due)return []
  if(!p.correction)return p.due<=now?[{source:p.due-week,due:p.due,first:true,state:'legacy'}]:[]
  const missing=slots.some(x=>x.correction===p.correction&&x.due===p.due&&x.decision==='missing')
  const ordered=slots.filter(x=>x.correction===p.correction&&x.due<=now&&x.decision!=='missing').sort((a,b)=>a.position-b.position)
  const source=(ordered[0]?.due??p.due)-week
  const facts=ordered.map(x=>({source,due:x.due,first:x.position===1,
    state:!x.decision&&x.assisted?'assisted':!x.decision?((missing||!hasRepeat)&&x.due===p.due?'missing':'absent'):
      x.decision==='needs_review'?'pending':x.assisted?'assisted':x.decision==='correct'?'pass':'fail'}))
  if(!p.verified&&p.due<=now&&!ordered.some(x=>x.due===p.due))
    facts.push({source,due:p.due,first:!facts.length,state:!missing&&hasRepeat&&!p.awaitingNew?'absent':'missing'})
  if(gate==='covered'||gate==='combined')for(const f of facts){
    if(f.due===p.due&&['absent','missing'].includes(f.state))f.state=gate
  }
  return facts
}
export function outcomeSummary(rows){
  const v=Object.fromEntries(categories.map(k=>[k,0]))
  for(const x of rows)v[x.state]=(v[x.state]??0)+1
  const independent=v.pass+v.fail,started=independent+v.assisted,due=started+v.absent+v.missing+(v.covered??0)+(v.combined??0)
  return {...v,independent,started,due}
}
export function periods(facts,inside){
  return {first:outcomeSummary(facts.filter(x=>x.first&&inside(x.source))),later:outcomeSummary(facts.filter(x=>!x.first&&inside(x.due))),all:outcomeSummary(facts.filter(x=>inside(x.due)))}
}
export function resources(samples,from,to){
  let ms=0,cost=0,calls=0,model=0,waiting=0,adult=0,local=0
  let input=0,output=0,unknown=0,pending=0,overrun=0
  const cursors=new Map()
  for(const v of samples){
    if(v.kind==='time'){
      const start=Math.max(from,v.at,cursors.get(v.student)??0),end=Math.min(to,v.until)
      if(end>start){ms+=end-start;cursors.set(v.student,end)}
    }else if(v.at>=from&&v.at<to){
      if(v.kind==='adult')adult++
      else if(v.kind==='local')local++
      else{
        calls++
        if(v.kind==='model')model++
        if(v.cost==null){waiting++;pending+=Number(v.reserved??0)}
        else{
          cost+=Number(v.cost)
          if(v.reserved!=null&&v.cost>v.reserved)overrun++
        }
        if(Number.isSafeInteger(v.tokens?.input)&&Number.isSafeInteger(v.tokens?.output)){
          input+=v.tokens.input;output+=v.tokens.output
        }else unknown++
      }
    }
  }
  return {ms:ms||null,cost:calls&&!waiting?cost:null,waiting,model,fallback:calls-model,local,adult,
    calls,input:calls>unknown?input:null,output:calls>unknown?output:null,unknown,pending,overrun,
    settled:calls>waiting?cost:null,average:calls&&!waiting?Math.round(cost/calls):null}
}
// Personal opt-in observation only. Count each ledger reservation once across
// tutoring, chat, marking and authoring. Never send individual rows to BOS.
export async function observationCosts(q,space,student,from,to){
  return q.all(`SELECT u.created AS at,u.cost,u.reserved,u.tokens,
    coalesce(a.path='timeout',false) AS timeout,
    (a.path IS NOT NULL AND a.path NOT LIKE 'model/%' AND a.path<>'reserved') AS fallback
    FROM public.usage u LEFT JOIN study.model_calls a USING(space,student,request)
    WHERE u.space=$1 AND u.student=$2 AND u.created>=$3 AND u.created<$4 ORDER BY u.created`,
    space,student,from,to)
}
// The caller supplies a live membership list. Never select model text, answers or session tags.
export async function resourceRows(q,spaces,students,from,to){
  return q.all(`WITH people AS (SELECT * FROM unnest($1::uuid[],$2::uuid[]) as u(space,student))
    SELECT i.space,i.student,'time' kind,started AS at,ended AS until,NULL::bigint cost,NULL::jsonb tokens,NULL::bigint reserved
    FROM people JOIN tutor.intervals i USING(space,student) WHERE ended>$3 AND started<$4
    UNION ALL SELECT i.space,i.student,'time',started,ended,NULL,NULL,NULL FROM people JOIN study.exam_intervals i USING(space,student) WHERE ended>$3 AND started<$4
    UNION ALL SELECT a.space,a.student,CASE WHEN a.path LIKE 'model/%' THEN 'model' ELSE 'fallback' END,
      a.created,NULL,u.cost,u.tokens,u.reserved FROM people JOIN study.model_calls a USING(space,student)
      JOIN public.usage u USING(space,student,request) WHERE a.created>=$3 AND a.created<$4
    UNION ALL SELECT e.space,e.student,CASE WHEN e.entry->>'action'='decide' THEN 'adult' ELSE 'local' END,
      e.created,NULL,NULL,NULL,NULL FROM people JOIN evidence e USING(space,student) WHERE e.created>=$3 AND e.created<$4
      AND (e.entry->>'action'='decide' OR (e.entry->>'action'='submit' AND e.entry ? 'teaching' AND coalesce(e.entry->>'teachingPath','local')='local'))
    ORDER BY at`,spaces,students,from,to)
}
