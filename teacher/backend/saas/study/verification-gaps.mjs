// Writes happen on the student's day visit, scope changes and actual issue.
// Previews and reports only derive the reason, never reserve a paper or spend quota.
export async function trackGaps(q,c,m,topics,reason){
  if(!c.study.control.live||c.study.online)return
  const key=[c.space,m.actor,m.grade]
  const old=await q.all('SELECT * FROM study.verification_gaps WHERE space=$1 AND student=$2 AND grade=$3 AND status<>\'resolved\'',...key)
  const unresolved=new Map(old.map(r=>[r.topic,r]))
  const eligible=['ready','none'].includes(reason)
  for(const t of topics){
    const g=t.verification,r=unresolved.get(t.id)
    if(!g||!t.allowed)continue
    const changed=r&&r.revision!==g.revision
    if(!changed)unresolved.delete(t.id)
    if(!eligible||t.blocked&&t.count!==2)continue
    if(changed&&t.remaining)continue
    unresolved.delete(t.id)
    if(t.remaining||t.count===2){
      if(r)await setState(q,key,t.id,t.count===2?'resolved':'ready',c.now)
      continue
    }
    if(!g.reason)continue
    const status=['unconfirmed','withdrawn'].includes(g.reason)?'blocked':'open'
    await q.run(`INSERT INTO study.verification_gaps AS v VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)
      ON CONFLICT(space,student,grade,topic) DO UPDATE SET revision=excluded.revision,stage=excluded.stage,
      reason=excluded.reason,status=excluded.status,updated=excluded.updated,
      opened=CASE WHEN v.revision<>excluded.revision OR v.status='resolved' THEN excluded.opened ELSE v.opened END
      WHERE (v.status,v.stage,v.revision,v.reason) IS DISTINCT FROM
        (excluded.status,excluded.stage,excluded.revision,excluded.reason)`,...key,t.id,g.revision,g.stage??'unknown',g.reason,status,c.now)
  }
  for(const r of unresolved.values())await setState(q,key,r.topic,'blocked',c.now)
}
async function setState(q,key,topic,status,now){
  await q.run(`UPDATE study.verification_gaps SET status=$5,updated=$6
    WHERE space=$1 AND student=$2 AND grade=$3 AND topic=$4 AND status<>$5 AND status<>'resolved'`,...key,topic,status,now)
}
export async function blockRemoved(q,c,m,approved){
  const key=[c.space,m.actor,m.grade]
  const rows=await q.all("SELECT topic,revision FROM study.verification_gaps WHERE space=$1 AND student=$2 AND grade=$3 AND status IN ('open','ready')",...key)
  for(const r of rows)if(approved[r.topic]!==r.revision)await setState(q,key,r.topic,'blocked',c.now)
}
export const closeGap=(q,c,m,t)=>setState(q,[c.space,m.actor,m.grade],t.id,'resolved',c.now)
