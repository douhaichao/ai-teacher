// Read-model oracle for the original gateway. No service reads from both engines.
import {context} from '../access.mjs'
import {scoped} from '../db.mjs'
import {requireThat} from './mysql.mjs'

export async function originalView(db,session,student,day,now){
  requireThat(Number.isInteger(day)&&day>=0&&day<=300000)
  return db.readSlice(async q=>{
    const c=await context(q,session.sid,now,session.stamp)
    requireThat(c.period&&(c.owner?c.students.some(s=>s.actor===student):c.actor===student))
    return scoped(q,c,async()=>{
      const p=[c.space,student]
      const range=[...p,day*86400000-28800000,(day+1)*86400000-28800000]
      const filter=' WHERE space=$1 AND student=$2 AND created>=$3 AND created<$4'
      const tasks=await q.all('SELECT id,created::text,completed::text FROM assignments WHERE space=$1 AND student=$2 ORDER BY assignments.created,id',...p)
      const history=await q.all(`SELECT seq::text,task,created::text,entry->>'result' AS result,
        upper(jsonb_typeof(entry->'assisted')) AS flag_type,jsonb_array_length(entry->'tags') AS tag_count
        FROM evidence WHERE space=$1 AND student=$2 ORDER BY evidence.created,evidence.seq,id`,...p)
      const grades=await q.one(`SELECT count(*)::text AS attempts,
        (count(*) FILTER (WHERE entry->>'result'='correct'))::text AS correct,
        (count(*) FILTER (WHERE entry->'assisted'='true'::jsonb))::text AS helped FROM evidence`+filter,...range)
      const beans=await q.one('SELECT coalesce(sum(delta),0)::text AS beans FROM beans'+filter,...range)
      const usage=await q.one('SELECT sum(cost)::text AS cost,sum(reserved)::text AS reserved,(count(*)-count(cost))::text AS pending FROM usage'+filter,...range)
      return {tasks,history,report:{...grades,...beans,...usage}}
    })
  })
}
