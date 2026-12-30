import {readSQL} from '../../sql.mjs'
import {id,day,hash} from '../../backend/saas/db.mjs'
import {population,subjects,summarizeQuestion} from '../metrics/model.mjs'
import {groupAttempts,needsPractice} from '../../backend/saas/attempts.mjs'
import {gradeTrials} from '../../backend/saas/study/trial.mjs'
import {monitorRows,coverageGates} from '../../backend/saas/study/monitor.mjs'
import {dueFacts,resourceRows} from '../../backend/saas/study/outcomes.mjs'
import {taskBuffer} from '../metrics/blocks.mjs'
import {individualSnapshot} from '../metrics/individual.mjs'
import {otherSources} from './local.mjs'

export async function install(db,settings,at,retentionDays=90){
  const ddl=(await readSQL('postgresql/07-bos.sql')).split(';').filter(s=>s.trim())
  await db.tx(async q=>{
    for(const sql of ddl)await q.run(sql)
    await q.run('INSERT INTO bos.meta VALUES(1,$1,NULL) ON CONFLICT DO NOTHING',at)
    if(settings.practice)await q.run('UPDATE bos.meta SET practice_started=coalesce(practice_started,$1)',at)
    await q.run(`INSERT INTO bos.birth SELECT id,NULL,'stock','unknown' FROM accounts WHERE NOT demo ON CONFLICT DO NOTHING`)
    await q.run('DELETE FROM bos.audit WHERE created<$1',at-retentionDays*day)
  })
}
export async function audit(db,actor,action,status,criteria={},at=Date.now()){
  await db.tx(q=>q.run('INSERT INTO bos.audit VALUES($1,$2,$3,$4,$5,$6)',id(),actor,action,status,at,JSON.stringify(criteria)))
}
// Analytics failures must not abort an otherwise valid lesson or account transaction.
export async function collect(q,sql,...args){
  await q.run('SAVEPOINT bos_record')
  try{await q.run(sql,...args)}
  catch{await q.run('ROLLBACK TO SAVEPOINT bos_record');console.warn('BOS collection unavailable')}
  finally{await q.run('RELEASE SAVEPOINT bos_record')}
}
export function birth(q,actor,at,channel,role){
  return collect(q,`INSERT INTO bos.birth VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,actor,at,channel,role)
}
async function readPopulation(q,settings,at){
    const meta=await q.one('SELECT started,practice_started FROM bos.meta WHERE version=1')
    const spaces=await q.all('SELECT id,kind,demo,owner FROM spaces')
    const members=await q.all(`SELECT m.actor,m.space,m.role,m.joined,m.revoked,m.held_since,
      a.native_id,a.demo,b.created,b.channel,b.initial FROM members m JOIN accounts a ON a.id=m.actor LEFT JOIN bos.birth b ON b.actor=m.actor`)
    const pop=population(spaces,members,settings,at)
    if(settings.individual)pop.individual=await individualSnapshot(q,pop,members,at,spaces)
    return {meta,pop}
}
export async function onlyUsers(db,settings,at){
  const {meta,pop}=await db.tx(q=>readPopulation(q,settings,at))
  pop.native.clear();pop.active.clear()
  return {id:id(),at,started:meta.started,pop,coverage:{formal:'error'},since:{},unavailable:true}
}
// Read each student's assignments and evidence in the same short transaction.
// Indexed (space,student) lookups avoid sorting the entire evidence table.
const peopleSql=`unnest($1::uuid[],$2::uuid[]) WITH ORDINALITY AS u(space,student,idx)`
const tasksSql=`SELECT u.idx,a.*, b.content->>'subject' AS subject,jsonb_array_length(b.content->'questions') AS amount,
  b.content->>'paper' AS paper,(b.content->>'originIndex')::int AS origin_idx,
  b.content->>'pack' AS pack,b.content->>'revision' AS revision,b.content->>'replaces' AS replaces,
  b.content->>'catalogVersion' AS edition,(b.content->>'targetRef' IS NOT NULL) AS targeted
  FROM ${peopleSql} CROSS JOIN LATERAL (
    SELECT id,space,student,bundle,created,completed,grade_snapshot AS grade
    FROM assignments WHERE space=u.space AND student=u.student AND created<=$3 AND NOT (progress ? 'tutorWithdrawn') OFFSET 0
  ) a CROSS JOIN LATERAL (SELECT content FROM bundles WHERE space=a.space AND id=a.bundle OFFSET 0) b
  LIMIT 8193`
const factsSql=`SELECT u.idx,g.task,g.question,g.events,g.newer,
  (b.content ? 'strand') AS graded,a.progress->g.question::text->>'correction' AS correction,a.progress->g.question::text->>'result' AS result,
  a.progress->g.question::text->'verified' AS verified,
  a.progress->g.question::text->'awaitingNew' AS "awaitingNew", a.progress->g.question::text->'trouble' AS trouble, a.progress->g.question::text->'due' AS due,
  b.content->'questions'->g.question->>'skillId' AS skill_id,
  b.content->'questions'->g.question->>'difficulty' AS difficulty,
  CASE WHEN b.content->>'revision' ~ '^[a-f0-9]{64}$' AND b.content->>'pack' ~ '^g[1-9]-(cn|en|math)-[0-9]+$'
    THEN b.content->'questions'->g.question->>'skill' END AS published_skill,
  ((b.content->'questions'->g.question->'alt'->'prompt') IS NOT NULL OR EXISTS(
    SELECT 1 FROM variants v WHERE v.space=u.space AND v.student=u.student AND v.task=g.task
    AND v.question=g.question AND v.created<=$3)) AS has_repeat
  FROM ${peopleSql} CROSS JOIN LATERAL (
    SELECT task,question,bool_or(created>$3 OR seq>$4) AS newer,json_agg(json_build_array(seq,created,entry->>'action',entry->>'result',
      entry->'repeat',entry->'assisted',CASE WHEN entry ? 'teaching' THEN coalesce(entry->>'teachingPath','local') END,entry->'mixed') ORDER BY seq) FILTER (WHERE created<=$3 AND seq<=$4) AS events
    FROM evidence WHERE space=u.space AND student=u.student
    GROUP BY task,question
  ) g CROSS JOIN LATERAL (
    SELECT progress,bundle FROM assignments WHERE space=u.space AND student=u.student AND id=g.task OFFSET 0
  ) a CROSS JOIN LATERAL (SELECT content FROM bundles WHERE space=u.space AND id=a.bundle OFFSET 0) b
  LIMIT 16385`
async function scan(db,pop,packs,catalog,at,valid,watermark,study){
  const service=[],monitor=[],trials=[],bank=study?db.readGradeBank?.():null
  const buffer=taskBuffer(),students=Array.from(pop.active,key=>key.split('/'))
  const slice=db.readSlice??db.tx
  for(let start=0;start<students.length;){
    if(!valid())throw Error('Snapshot invalidated')
    const batch=students.slice(start,start+6)
    const args=[batch.map(x=>x[0]),batch.map(x=>x[1]),at]
    const {tasks,records,slots,gates}=await slice(async q=>{
      const [spaces,students]=args
      if(study){
        if(bank){
          const family=batch.filter(([space])=>pop.valid.get(space)==='family')
          const rows=await gradeTrials(q,family.map(x=>x[0]),family.map(x=>x[1]),at,watermark,bank)
          for(const {at,state,student,grade,subject} of rows)trials.push({at,state,student,grade,subject,scope:'family'})
        }
        for(const v of await monitorRows(q,spaces,students,at))if(pop.valid.get(v.space)==='family'&&
          ['daily','resume','review'].includes(v.entry)&&subjects.includes(v.subject)&&Number.isInteger(v.grade)&&v.grade>=1&&v.grade<=9)
          monitor.push({student:v.student,scope:'family',grade:v.grade,subject:v.subject,entry:v.entry,at:v.at,
            seconds:Number(v.seconds)||0,optional:v.optional===1,protocol:v.protocol})
        const stats=await resourceRows(q,spaces,students,at-91*day,at+1)
        for(const v of stats)if(pop.valid.get(v.space)==='family')service.push({student:v.student,at:v.at,kind:v.kind,until:v.until,cost:v.cost,tokens:v.tokens,reserved:v.reserved})
      }
      const slots=study?await q.all(`SELECT u.idx,task,r.idx AS question,correction,due,position,decision,assisted,round,exposed,shape
        FROM ${peopleSql} JOIN study.rounds r USING(space,student) WHERE r.due<=$3 AND r.updated<=$3
        UNION ALL SELECT u.idx,task,r.idx,correction,due,NULL,'missing',false,NULL,NULL,NULL FROM ${peopleSql} JOIN study.shortage r USING(space,student) WHERE r.due<=$3`,...args):[]
      const tasks=await q.all(tasksSql,...args),records=await q.all(factsSql,...args,watermark)
      const replaced=new Set(tasks.map(v=>v.replaces).filter(Boolean))
      const eligible=tasks.filter(t=>t.subject==='数学'&&pop.valid.get(t.space)==='family'&&!replaced.has(t.id)&&
        (!catalog||!t.revision||catalog.canLabel(t.space,t.pack,t.revision)))
      const gates=study?await coverageGates(q,eligible,records,slots,at,watermark):new Map()
      return {tasks,records,slots,gates}
    })
    const bySlot=Map.groupBy(slots,v=>v.idx+'/'+v.task+'/'+v.question)
    if(tasks.length>8192||records.length>16384)throw Error('Analytics page budget exceeded')
    const byId=new Map(),retired=new Set()
    for(const t of tasks){
      if(t.replaces)retired.add(t.idx+'/'+t.replaces)
      t.grade??=0;t.scope=pop.valid.get(t.space)
      t.subject=subjects.includes(t.subject)?t.subject:'未记录'
      if(t.completed>at)t.completed=null
      if(t.scope!=='family'||!/^[a-f0-9]{64}$/.test(t.edition)||!catalog?.canLabel(t.space,t.pack,t.revision))t.edition=null
      t.questions=[];t.submits=[]
      byId.set(t.idx+'/'+t.id,t)
    }
    // A later grade or appeal may have replaced progress during the scan.
    // For changed assignments rebuild the original verdicts from the frozen evidence.
    const changed=new Map()
    for(const r of records)if(r.newer){
      const t=byId.get(r.idx+'/'+r.task)
      if(t)changed.set(t,{passed:0,at:0})
    }
    for(const r of records){
      const t=byId.get(r.idx+'/'+r.task)
      if(!t||!r.events)continue
      let skill='未记录'
      if(t.edition&&r.published_skill&&r.skill_id===hash(JSON.stringify([t.grade,t.subject,r.published_skill.normalize('NFKC').trim()]))){
        skill=r.published_skill
      }else if(!catalog&&!t.revision){
        skill=packs?.get(t.pack)?.questions[t.origin_idx??r.question]?.skill||skill
      }
      const events=r.events.map(([event,at,action,result,repeat,assisted,path,mixed])=>({event,at,action,result,repeat,assisted,path,mixed}))
      const state=changed.get(t)
      if(state){
        const original=groupAttempts(events.filter(e=>!e.repeat))
        if(r.newer){r.trouble=needsPractice(original);r.due=null}
        const last=original.at(-1)
        if(last?.result==='correct'){state.passed++;state.at=Math.max(state.at,last.markedAt)}
      }
      const fact=summarizeQuestion(t,skill,r.has_repeat,r,events,at)
      if(study&&t.scope==='family'&&t.subject==='数学'&&!r.newer&&(!catalog||!t.revision||t.edition)){
        const fresh=dueFacts(r,bySlot.get(r.idx+'/'+r.task+'/'+r.question)??[],at,r.has_repeat,gates.get(r.task+'/'+r.question))
        if(fresh.length){
          const lessons=groupAttempts(events.filter(e=>!e.repeat)).filter(e=>e.action==='submit'&&e.result!=='needs_review'&&['local','model','fallback'].includes(e.path))
          const path=lessons.at(-1)?.path??'none',mixed=lessons.some(e=>e.mixed||e.path!==path)
          const difficulty=/^[1-5]$/.test(r.difficulty)?Number(r.difficulty):null
          fact.fresh=fresh.map(x=>({...x,path,mixed,difficulty}))
        }
      }
      t.questions.push(fact)
    }
    for(const [t,state] of changed)t.completed=state.passed&&state.passed===t.amount?state.at:null
    const parts=new Map(),live=[]
    for(const [key,t] of byId)if(!retired.has(key)){
      live.push(t)
      if(t.paper){
        if(!parts.has(t.paper))parts.set(t.paper,[])
        parts.get(t.paper).push(t)
      }
    }
    // Store no paper ID in an analytics snapshot. Separately count one root, and subject-level items.
    for(const list of parts.values()){
      list.sort((a,b)=>a.created-b.created||a.id.localeCompare(b.id))
      const done=list.every(t=>t.completed!=null)?Math.max(...list.map(t=>t.completed)):null
      const started=list.some(t=>t.submits.length)
      for(const [i,t] of list.entries()){
        t.root=i?'part':started?'started':'head'
        t.completed=done;t.created=list[0].created
      }
    }
    for(const t of live){delete t.paper;buffer.add(t)}
    start+=batch.length
  }
  if(bank&&db.readGradeBank()?.version!==bank.version)throw Error('Trial source changed')
  return {...buffer.finish(),...(study?{service,monitor}:{} ),...(bank?{trials}:{})}
}
export async function materialize(db,settings,packs,home,at,catalog,valid=()=>true){
  const {meta,pop,checks,watermark,study}=await (db.readSlice??db.tx)(async q=>{
    const {meta,pop}=await readPopulation(q,settings,at)
    const checks=settings.practice?await q.all(`SELECT student,space,created AS at,grade,subject,total AS count,right_count AS score FROM bos.checks WHERE created<=$1`,at):[]
    const {watermark}=await q.one('SELECT CASE WHEN is_called THEN last_value ELSE 0 END AS watermark FROM evidence_seq_seq')
    const study=!!(await q.one("SELECT to_regclass('study.shortage') AS v")).v
    return {meta,pop,checks,watermark,study}
  })
  const facts=await scan(db,pop,packs,catalog,at,valid,watermark,study)
  const {events,coverage}=await otherSources(home,pop.native,settings)
  for(const x of checks)if(pop.active.has(x.space+'/'+x.student))events.push({...x,source:'practice',scope:pop.valid.get(x.space)})
  coverage.practice=settings.practice?'ready':'off'
  coverage.formal='ready'
  const since={practice:settings.practice?meta.practice_started:null}
  for(const e of events)if(e.source!=='practice')since[e.source]=Math.min(since[e.source]??Infinity,e.at)
  pop.native.clear();pop.active.clear()
  let inventory
  if(settings.pilotReports===true){
    const {source,version,entries}=catalog?.inventory??{source:'absent',version:null,entries:[]}
    inventory={source,version,entries:entries.filter(x=>!x.spaces||x.spaces.some(id=>pop.valid.get(id)==='family'))
      .map(({spaces,...rest})=>rest)}
  }
  return {id:id(),at,started:meta.started,pop,...facts,events,coverage,since,inventory}
}
