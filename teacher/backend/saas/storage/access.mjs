import {hash} from '../migration/batch.mjs'
import {key,requireThat} from './mysql.mjs'

// Sessions are provisioned by the trusted identity adapter. Never accept a role,
// tenant, active seat list or user identifier from a request as proof of authority.
export const sessionDigest=(env,sid)=>hash(['family-session',env,sid])
export async function member(q,space,actor){
  const row=await q.one(`SELECT m.actor_id,m.role_code,m.grade,a.member_rev
    FROM member m JOIN access_seat a USING(space_id,actor_id)
    WHERE m.space_id=? AND m.actor_id=? AND m.inactive=0 AND a.held=0 AND a.valid_from<=? AND a.valid_to>?`+q.lock,
    space,key(actor),q.now,q.now)
  requireThat(row)
  return row
}
export async function scope(q,db,auth,mode='any',student=null){
  requireThat(db.role==='service'&&auth&&typeof auth.sid==='string'&&auth.sid.length>=16&&auth.sid.length<=256&&
    typeof auth.stamp==='string'&&auth.stamp.length>0&&Object.keys(auth).every(k=>k==='sid'||k==='stamp'))
  const row=await q.one('SELECT space_id,actor_id,member_rev FROM access_session WHERE digest=? AND stamp=? AND expires>?'+q.lock,
    sessionDigest(db.environment,auth.sid),key(auth.stamp),q.now)
  requireThat(row)
  const space=row.space_id,actor=row.actor_id
  const me=await member(q,space,actor)
  requireThat(me.member_rev===row.member_rev&&(mode==='any'||mode===me.role_code))
  const owner=me.role_code==='owner'
  if(student!==null){
    requireThat(owner||actor===student)
    requireThat((await member(q,space,student)).role_code==='student')
  }
  return {actor,space,owner,student,revision:me.member_rev}
}
export async function visible(q,c){
  if(!c.owner)return [c.actor]
  return (await q.all(`SELECT m.actor_id FROM member m JOIN access_seat a USING(space_id,actor_id)
    WHERE m.space_id=? AND m.role_code='student' AND m.inactive=0 AND a.held=0
    AND a.valid_from<=? AND a.valid_to>? ORDER BY m.actor_id`+q.lock,c.space,q.now,q.now)).map(r=>r.actor_id)
}
