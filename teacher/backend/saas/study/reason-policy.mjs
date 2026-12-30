import {day,hash,id} from '../db.mjs'
import {check} from '../validation.mjs'
import {localDay,fields} from '../tutor/policy.mjs'
import {rate} from '../advisor.mjs'


const binding=(c,m,scope,author)=>hash(JSON.stringify(['reason-ops-1',c.space,author,c.period.ordered,m.actor,m.grade,
  scope.version,rate.version,c.study.allowModel?'approved':'local']))
// Loaded only by the server for the already authorized member. Children never
// receive financial settings, provider credentials or a parent session.
export const loadReasonPolicy=(q,c,m)=>q.one(`SELECT p.*,a.native_id IS NOT NULL AS linked
  FROM study.reason_policy p JOIN members r ON r.space=p.space AND r.actor=p.author
  JOIN accounts a ON a.id=p.author WHERE p.space=$1 AND p.student=$2 AND r.role='owner' AND r.revoked IS NULL`,c.space,m.actor)
export function permission(c,m,scope,p){
  const match=p&&p.binding===binding(c,m,scope,p.author)&&(!c.owner||p.author===c.actor)
  const active=c.study.control.live&&c.study.papersOn&&!c.study.paused?.has(m.actor)&&!c.study.online
  const send=c.study.allowModel?c.study.model.send:p?.linked&&c.study.localSupplement
  const enabled=active&&match&&p.dialogue&&c.study.control.cloud&&typeof send==='function'
  return {match:!!match,enabled:!!enabled,send:enabled?send:null,review:active&&match?p.review_key:null,
    revision:p?.revision??null}
}
export async function reasonUse(q,c,m){
  const start=localDay(c.now)*day-28800000
  const r=await q.one(`SELECT
    coalesce(sum(coalesce(cost,reserved)) FILTER(WHERE ordered=$3),0) AS used,
    coalesce(sum(coalesce(cost,reserved)) FILTER(WHERE created>=$4),0) AS today,
    count(*) FILTER(WHERE created>=$4) AS calls, bool_or(cost IS NULL) AS pending
    FROM usage WHERE space=$1 AND student=$2 AND (purpose LIKE 'reasoning/%' OR purpose LIKE 'personal/%')`,c.space,m.actor,c.period.ordered,start)
  return {today:Number(r.today),used:Number(r.used),calls:Number(r.calls),pending:!!r.pending}
}
export async function controls(q,c,m,scope,p){
  check(c.owner&&!c.demo)
  const a=permission(c,m,scope,p)
  const possible=c.study.control.live&&c.study.papersOn&&!c.study.paused?.has(m.actor)
  const waiting=!Object.keys(scope.policy.grants??{}).length
  return {version:scope.version,revision:a.revision,possible,waiting,managed:true,
    canTalk:possible&&c.study.control.cloud&&!!(c.study.allowModel||c.native_digest&&typeof c.study.localSupplement==='function'),
    expired:!!(p&&(p.dialogue||p.review_key)&&!a.match),dialogue:!!(a.match&&p.dialogue),
    autoReview:!!(a.match&&p.review_key),...await reasonUse(q,c,m)}
}
export async function setControls(q,c,m,scope,b,p){
  check(c.owner&&!c.demo&&c.kind==='family'&&!c.study.online)
  fields(b,['student','revision','version','dialogue','autoReview','confirmed'])
  const current=await controls(q,c,m,scope,p)
  check(b.confirmed===true&&typeof b.dialogue==='boolean'&&typeof b.autoReview==='boolean',422,'请明确选择授权范围')
  check(current.revision===b.revision&&(!(b.dialogue||b.autoReview)||current.version===b.version),409,'设置已变更，请重新打开')
  if(b.dialogue)check(current.canTalk,409,'请检查模型或辅导开关')
  if(b.autoReview)check(current.possible,409,'请检查个性化练习开关')
  const key=b.autoReview?(current.autoReview?p.review_key:id()):null
  // Changing the grant also retires old auto-approved suggestions at rest.
  // Assigned snapshots and human-reviewed items never carry the auto seal.
  if(!key||key!==p?.review_key)await q.run(`UPDATE study.grade_supplements SET state='draft'
    WHERE space=$1 AND student=$2 AND state='approved' AND item->'autoProof' IS NOT NULL`,c.space,m.actor)
  const next=await q.one(`INSERT INTO study.reason_policy VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    ON CONFLICT(space,student) DO UPDATE SET author=excluded.author,revision=excluded.revision,binding=excluded.binding,
    dialogue=excluded.dialogue,review_key=excluded.review_key,daily=excluded.daily,ceiling=excluded.ceiling,updated=excluded.updated
    RETURNING *`,c.space,m.actor,c.actor,id(),binding(c,m,scope,c.actor),b.dialogue,key,null,null,c.now)
  c.study.reasonMemory.forget(c.space,m.actor)
  return controls(q,c,m,scope,next)
}

// Carry only an owner's matching consent on the first nonempty scope. No topic is
// selected by this operation. Later changes always require fresh consent.
export async function bindFirstSelection(q,c,m,old,policy,version){
  if(!old.rights.match||!policy||policy.author!==c.actor||Object.keys(old.policy.grants??{}).length||
    !(policy.dialogue||policy.review_key))return
  await q.run('UPDATE study.reason_policy SET binding=$4,revision=$5,updated=$6 WHERE space=$1 AND student=$2 AND revision=$3',
    c.space,m.actor,policy.revision,binding(c,m,{version},c.actor),id(),c.now)
}
