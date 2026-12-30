import {project,ref} from './individual.mjs'
import {day} from '../db.mjs'

// Keep the text used for capability matching inside the study service. Only a gate
// per original exercise leaves this projection. Never use a future appeal as proof.
export async function coverageGates(q,tasks,records,slots,at,watermark){
  const gates=new Map()
  if(!records.some(r=>r.correction&&r.due<=at&&!r.verified))return gates
  const ids=tasks.map(t=>t.id)
  if(!ids.length)return gates
  const rows=await q.all(`SELECT a.space,a.student,a.id,a.created,a.grade_snapshot,
    b.content->>'subject' AS subject,b.content->'practiceOnly' AS practice,
    e.question,e.seq,e.entry->>'event' AS event,e.created AS at,e.entry->>'action' AS action,
    e.entry->>'result' AS result,e.entry->'assisted' AS assisted,e.entry->'repeat' AS repeat,e.entry->>'round' AS round,
    b.content->'questions'->e.question->>'prompt' AS prompt,b.content->'questions'->e.question->>'skill' AS skill,
    p->>'event' AS current,p->'at' AS answered,p->'lastReview'->'at' AS last_at,p->'lastReview'->>'result' AS last_result,
    p->'retest'->>'round' AS test_round,p->'retest'->>'result' AS test_result
    FROM assignments a JOIN bundles b ON b.space=a.space AND b.id=a.bundle
    JOIN evidence e ON e.space=a.space AND e.student=a.student AND e.task=a.id
    CROSS JOIN LATERAL (SELECT a.progress->e.question::text AS p) pr
    WHERE a.id=ANY($1::uuid[]) AND e.created<=$2 AND e.seq<=$3 ORDER BY e.seq`,ids,at,watermark)
  const facts=new Map(records.map(r=>[ref(r.task,r.question),r]))
  const known=new Map(tasks.map(t=>[t.id,t])),people=new Map()
  for(const r of rows){
    const own=known.get(r.id),fact=facts.get(ref(r.id,r.question))
    if(!own||r.space!==own.space||r.student!==own.student||!fact||fact.newer||r.practice)continue
    const key=[r.space,r.student,r.grade_snapshot].join('/')
    if(!people.has(key))people.set(key,{space:r.space,student:r.student,grade:r.grade_snapshot,now:at,tasks:new Map()})
    const map=people.get(key).tasks
    if(!map.has(r.id))map.set(r.id,{id:r.id,student:r.student,grade_snapshot:r.grade_snapshot,created:r.created,
      subject:r.subject,questions:[],progress:{}})
    const t=map.get(r.id),i=r.question
    while(t.questions.length<=i)t.questions.push({})
    const x=t.questions[i]
    x.skill=r.skill;x.prompt=r.prompt
    x.history??=[]
    x.history.push({event:r.event??String(r.seq),at:r.at,seq:r.seq,action:r.action,result:r.result,
      assisted:r.assisted,repeat:r.repeat,round:r.round})
    t.progress[i]={at:r.answered,event:r.current,result:fact.result,trouble:fact.trouble,due:fact.due,verified:fact.verified,
      correction:fact.correction,...(r.last_at?{lastReview:{at:r.last_at,result:r.last_result}}:{}),
      ...(r.test_round?{retest:{round:r.test_round,result:r.test_result}}:{})}
  }
  for(const person of people.values()){
    const {since}=await q.one("SELECT max(created) AS since FROM audit WHERE space=$1 AND actor=$2 AND action LIKE 'grade.changed.%' AND created<=$3",person.space,person.student,at)
    const plan=project({...person,since:Number(since??0),tasks:[...person.tasks.values()],
      slots:slots.filter(v=>v.round&&person.tasks.has(v.task)).map(v=>({...v,idx:v.question}))})
    for(const [key,v] of plan.byRef)if(['covered','combined'].includes(v.gate))gates.set(key,v.gate)
  }
  return gates
}

// Monitor only short, fixed codes. A single receipt is one day, regardless of device refreshes.
export async function monitorRows(q,spaces,students,at){
  return q.all(`SELECT c.space,c.student,c.updated AS at,c.state->'grade' AS grade,
      c.state->>'subject' AS subject,c.state->>'entry' AS entry,c.state->>'protocol' AS protocol,
      c.state->'optional' AS optional,c.state->'seconds' AS seconds
    FROM unnest($1::uuid[],$2::uuid[]) u(space,student) JOIN study.coaching c USING(space,student)
    WHERE c.kind='agenda' AND c.updated BETWEEN $3 AND $4 AND c.state->>'protocol'='daily-2'`,
    spaces,students,at-91*day,at)
}
