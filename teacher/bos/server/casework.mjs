import {createCipheriv,randomBytes} from 'node:crypto'
import {id,day} from '../../backend/saas/db.mjs'
import {requireThat as ok} from '../metrics/model.mjs'

const roles=['privacy','support','finance','technical']
export function duty(o){
  if(!o)return null
  if(o.caseRole!==undefined)return roles.includes(o.caseRole)?o.caseRole:null
  return o.privacyControl===true||o.privacyControl===undefined&&o.name==='admin'&&o.export===true?'privacy':null
}
export const reports=o=>o?.caseRole===undefined||o.reportAccess===true
export const validId=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(x)
const validActions={
  queue:[],lookup:['ticket','purpose'],apply:['ticket','scope','purpose','confirmed'],
  approve:['grant','confirmed'],deny:['grant','confirmed'],redeem:['grant','key','confirmed'],
  disposal:['ticket','step','confirmed'],order:['order','purpose'],status:[]
}
const exact=(b,allowed)=>Object.keys(b).every(k=>k==='action'||allowed.includes(k))
const purposes=['identity','fulfil','reconcile','dispute']
export function safeMeta(b){
  return {action:typeof b?.action==='string'&&Object.hasOwn(validActions,b.action)?b.action:'invalid',
    purpose:purposes.includes(b?.purpose)?b.purpose:'',...(validId(b?.ticket)?{ticket:b.ticket}:{}),
    ...(validId(b?.grant)?{grant:b.grant}:{}),...(validId(b?.order)?{order:b.order}:{}),
    ...(['identity','export'].includes(b?.scope)?{scope:b.scope}:{}),
    ...(['sent','ack','na','retired'].includes(b?.step)?{step:b.step}:{})}
}
async function ticket(q,t){
  ok(validId(t))
  const v=await q.one(`SELECT id,space,student,kind,status FROM learner_cases WHERE id=$1 FOR UPDATE`,t)
  ok(v?.status==='handling',409)
  return v
}
async function identity(q,t,now){
  const r=await q.one(`SELECT a.login,p.ai,p.photo,p.edition,
    EXISTS(SELECT 1 FROM periods WHERE space=$1 AND starts<=$3 AND ends>$3 AND cancelled IS NULL) AS paid
    FROM accounts a LEFT JOIN learner_preferences p ON p.student=a.id AND p.space=$1 WHERE a.id=$2`,t.space,t.student,now)
  ok(r,409)
  return r
}
function envelope(data,key){
  ok(typeof key==='string'&&/^[a-f0-9]{64}$/.test(key))
  const iv=randomBytes(12),enc=createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv)
  const body=Buffer.concat([enc.update(JSON.stringify(data),'utf8'),enc.final(),enc.getAuthTag()])
  return {version:1,iv:iv.toString('base64'),body:body.toString('base64')}
}
export async function casework(q,actor,role,b,now,can){
  const meta=safeMeta(b),a=meta.action
  ok(role,403)
  ok(a!=='invalid'&&exact(b,validActions[a]))
  const manager=role==='privacy'
  if(['apply','approve','deny','disposal','redeem'].includes(a))ok(b.confirmed===true)
  async function done(out,t=meta.ticket,purpose=meta.purpose){
    await q.run('INSERT INTO privacy_log VALUES($1,$2,$3,$4,$5,200,$6)',id(),actor,t??null,a,purpose,now)
    return out
  }
  if(a==='order'){
    ok(role==='finance',403)
    ok(validId(b.order)&&['reconcile','dispute'].includes(b.purpose))
    const order=await q.one(`SELECT o.id,o.amount,o.status,o.paid,o.refunded,EXISTS(SELECT 1 FROM receipts WHERE ordered=o.id) AS reconciled
      FROM orders o WHERE o.id=$1`,b.order)
    ok(order,409)
    return done({order})
  }
  if(a==='status'){
    ok(manager||role==='technical',403)
    const sweep=await q.one('SELECT ran,counts FROM privacy_sweep')
    const codes=await q.all('SELECT status,count(*)::int AS total FROM bos.audit WHERE created>$1 GROUP BY status ORDER BY status',now-day)
    const usage=await q.one("SELECT count(*)::int AS calls,count(*) FILTER(WHERE cost IS NULL)::int AS pending FROM usage WHERE created>$1 AND purpose LIKE 'solo/%'",now-day)
    const {latency}=await q.one(`SELECT round(avg((criteria->>'elapsedMs')::int))::int AS latency
      FROM bos.audit WHERE created>$1 AND criteria ? 'elapsedMs'`,now-day)
    return done({sweep,codes,usage,latency})
  }
  ok(manager||role==='support',403)
  if(a==='queue'){
    const grants=await q.all(`SELECT id,ticket,field_scope,purpose,requested,expires,state,requester=$1 AS mine,
        CASE WHEN $2 THEN requester END AS requester
        FROM privacy_grants WHERE (requester=$1 OR $2) AND state IN ('pending','approved') AND expires>$3
        ORDER BY requested LIMIT 100`,actor,manager,now)
    if(!manager)return done({grants})
    const disposals=await q.all(`SELECT ticket,erased,review_at,processor,retired FROM privacy_disposals
      WHERE retired IS NULL OR processor IN ('pending','sent') ORDER BY review_at LIMIT 100`)
    const audit=await q.all('SELECT operator_id,ticket,action,purpose,at_ms FROM privacy_log ORDER BY at_ms DESC LIMIT 30')
    const denied=await q.all(`SELECT actor,action,status,created FROM bos.audit WHERE action IN ('privacyCases','casework')
       AND status>=400 ORDER BY created DESC LIMIT 20`)
    return done({grants,disposals,audit,denied})
  }
  if(a==='disposal'){
    ok(manager,403);ok(validId(b.ticket))
    const row=await q.one('SELECT * FROM privacy_disposals WHERE ticket=$1 FOR UPDATE',b.ticket)
    ok(row,409)
    if(b.step==='retired'){
      ok(!row.retired&&now>=Number(row.review_at),409)
      await q.run('UPDATE privacy_disposals SET retired=$2,updated=$2 WHERE ticket=$1',b.ticket,now)
    }else{
      ok(row.processor==='pending'&&['sent','na'].includes(b.step)||row.processor==='sent'&&b.step==='ack',409)
      await q.run('UPDATE privacy_disposals SET processor=$2,updated=$3 WHERE ticket=$1',b.ticket,b.step,now)
    }
    return done({ok:true},b.ticket,b.step)
  }
  if(['lookup','apply'].includes(a)){
    ok(['identity','fulfil'].includes(b.purpose))
    const t=await ticket(q,b.ticket)
    if(a==='lookup'){
      const {login,ai,photo,paid,edition}=await identity(q,t,now)
      return done({masked:login.slice(0,1)+'＊＊＊'+(login.length>4?login.slice(-1):''),paid,ai:!!ai,photo:!!photo,
        kind:t.kind,...(manager?{edition}:{})})
    }
    ok(b.scope==='identity'&&b.purpose==='identity'&&['copy','correct','guardian'].includes(t.kind)
      ||b.scope==='export'&&b.purpose==='fulfil'&&t.kind==='copy',403)
    await q.run("UPDATE privacy_grants SET state='expired' WHERE expires<=$1 AND state IN ('pending','approved')",now)
    const grant=id()
    ok(await q.one(`INSERT INTO privacy_grants(id,ticket,requester,field_scope,purpose,requested,expires,state)
      VALUES($1,$2,$3,$4,$5,$6,$7,'pending') ON CONFLICT DO NOTHING RETURNING id`,
      grant,t.id,actor,b.scope,b.purpose,now,now+day),409)
    return done({grant},t.id,b.scope)
  }
  ok(validId(b.grant))
  const g=await q.one('SELECT * FROM privacy_grants WHERE id=$1 FOR UPDATE',b.grant)
  ok(g&&Number(g.expires)>now,409)
  const t=await ticket(q,g.ticket)
  if(a==='approve'||a==='deny'){
    ok(manager&&g.requester!==actor,403)
    ok(g.state==='pending',409)
    ok(a==='deny'||can(g.requester,['support','privacy']),403)
    await q.run('UPDATE privacy_grants SET reviewer=$2,state=$3,expires=$4 WHERE id=$1',g.id,actor,a==='approve'?'approved':'denied',now+600000)
    return done({ok:true},t.id,g.field_scope)
  }
  ok(a==='redeem'&&g.requester===actor,403)
  ok(g.state==='approved',409)
  ok(can(g.reviewer,['privacy']),403)
  const r=await identity(q,t,now)
  let out
  if(g.field_scope==='identity'){
    ok(!Object.hasOwn(b,'key'))
    out={login:r.login,expires:Math.min(now+60000,Number(g.expires))}
  }else{
    ok(t.kind==='copy',403)
    const row=await q.one(`SELECT m.grade,p.province,p.school,r.city,r.district FROM members m
      LEFT JOIN learner_preferences p ON p.space=m.space AND p.student=m.actor
      LEFT JOIN family_quiz_region r ON r.space=m.space AND r.student=m.actor WHERE m.space=$1 AND m.actor=$2`,t.space,t.student)
    const declarations=await q.all('SELECT edition,declared_as,confirmed_at FROM learning_legal_receipts WHERE actor=$1 ORDER BY confirmed_at',t.student)
    out={encrypted:envelope({ticket:t.id,issued:now,...r,...row,declarations},b.key)}
  }
  await q.run("UPDATE privacy_grants SET state='spent' WHERE id=$1",g.id)
  return done(out,t.id,g.field_scope)
}
