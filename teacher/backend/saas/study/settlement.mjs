import {check} from '../validation.mjs'
import {canUseLesson} from './release.mjs'

export async function header(q,c,row){
  return q.one('SELECT * FROM study.papers WHERE space=$1 AND student=$2 AND id=$3 FOR UPDATE',c.space,row.student,row.course.paper)
}
export async function writablePart(q,c,row){
  if(!row.course.paper)return
  const head=await header(q,c,row)
  check(head&&head.parts.some(v=>v.task===row.id),409,'小卷内容已变更')
  check(!head.paused||c.owner,409,'小卷已暂停，请先恢复')
}
export async function settlePaper(q,c,row){
  const head=await header(q,c,row)
  const args=[c.space,row.student,head.id]
  const records=await q.all(`SELECT id,completed,assigned_content(id) AS course FROM assignments
    WHERE space=$1 AND student=$2 AND id=ANY($3::uuid[]) ORDER BY id FOR UPDATE`,
    c.space,row.student,head.parts.map(x=>x.task))
  if(records.length!==head.parts.length||records.some(t=>!t.completed||!canUseLesson(c,t.course)||
    c.catalog&&!c.catalog.canRead(t.course)))return
  if(!head.settled){
    await q.run(`INSERT INTO beans VALUES($1,$2,$3,'reward',20,$4)`,...args,c.now)
    await q.run('UPDATE study.papers SET settled=$4 WHERE space=$1 AND student=$2 AND id=$3',...args,c.now)
  }
}
export async function attachHeaders(q,c,visible){
  const ids=[...new Set(visible.map(r=>r.course.paper).filter(Boolean))]
  if(!ids.length)return
  const heads=await q.all('SELECT * FROM study.papers WHERE space=$1 AND id=ANY($2::uuid[])',c.space,ids)
  const rows=new Map(visible.map(r=>[r.id,r]))
  for(const head of heads){
    const parts=head.parts.map(v=>rows.get(v.task))
    const finished=parts.every(r=>r?.completed)?Math.max(...parts.map(r=>r.completed)):null
    const meta={id:head.id,paused:head.paused,paid:!!head.settled,done:parts.filter(r=>r?.completed).length,
      size:parts.length,finished,blocked:parts.includes(undefined),created:head.issued,
      seconds:head.parts.reduce((s,v)=>s+v.seconds,0)}
    parts.forEach((r,i)=>{if(r)r.paper={...meta,part:i+1}})
  }
}
