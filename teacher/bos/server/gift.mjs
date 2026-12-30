import {day,hash,id} from '../../backend/saas/db.mjs'
import {requireThat,date,midnight} from '../metrics/model.mjs'
import {validId} from './casework.mjs'

const durations=new Map([['month',30],['year',365]])
const reasons=['gift','campaign','support']
const conflict=(ok,msg)=>{
  if(!ok)throw {bosStatus:409,giftMessage:msg}
}
const result=g=>({plan:g.plan,reason:g.reason,starts:g.starts,ends:g.ends,created:g.created})
const select=`SELECT g.plan,g.reason,g.created,g.operator,p.space,p.starts,p.ends
  FROM solo_gifts g JOIN periods p ON p.ordered=g.ordered`

// The operational directory only exposes independent accounts. No student profiles.
async function directory(q,b,now,excluded){
  const {query='',offset=0}=b,limit=10
  requireThat(Object.keys(b).every(k=>['action','query','offset'].includes(k)||k==='status'&&b.status==='all')&&
    typeof query==='string'&&query.length<=64&&Number.isSafeInteger(offset)&&offset>=0&&offset%limit===0)
  const text=query.trim().normalize('NFKC').toLowerCase()
  requireThat(/^[\p{L}\d_-]{0,32}$/u.test(text))
  const directorySource=q.managed?'SELECT * FROM teacher_directory':`
      SELECT DISTINCT ON (a.id) a.id,a.login,a.login_blocked,m.joined,s.id AS space,false AS pending_workspace
      FROM accounts a JOIN spaces s ON s.owner=a.id JOIN members m ON m.actor=a.id AND m.space=s.id
      WHERE NOT a.demo AND NOT s.demo AND s.kind='family' AND m.role='student' AND m.revoked IS NULL
      ORDER BY a.id,m.joined,s.id`
  const row=await q.one(`WITH matched AS (
      SELECT * FROM (${directorySource}) d
      WHERE joined<=$1 AND strpos(login,$2)>0 AND NOT (space::text=ANY($3::text[]))
    ), portion AS (SELECT * FROM matched ORDER BY (login=$2) DESC,joined DESC,login LIMIT $4 OFFSET $5)
    SELECT count(*)::int AS total,(SELECT json_agg(item) FROM (
      SELECT login,joined,login_blocked AS blocked,${q.managed?'pending_workspace,':''}
        (SELECT count(*)::int FROM audit WHERE action='account.login' AND actor=t.id) AS logins,
        (SELECT max(created) FROM audit WHERE action='account.login' AND actor=t.id) AS last_login,
        (SELECT max(p.ends) FROM ${q.managed?'teacher_periods':'periods'} p WHERE NOT t.pending_workspace AND p.space=t.space AND p.cancelled IS NULL) AS until
      FROM portion t ORDER BY (t.login=$2) DESC,t.joined DESC,t.login
    ) item) AS items FROM matched`,now,text,excluded,limit,offset)
  return {total:row.total,items:row.items??[],offset,limit,now}
}

// An end date is inclusive in Beijing. Periods are stored as [starts, ends).
function endOfDate(value){
  requireThat(typeof value==='string'&&/^[1-9]\d{3}-\d\d-\d\d$/.test(value))
  const at=midnight(value)
  requireThat(Number.isSafeInteger(at)&&date(at)===value)
  return at+day
}

// Issuing always requires the exact login and a fresh, session-bound preview.
export async function gift(q,b,session,profiles,now,excluded=[]){
  if(b?.action==='list')return directory(q,b,now,excluded)
  const issue=b?.action==='issue'
  const fields=issue?['action','login','request','preview','plan','reason','confirmed']:['action','login']
  const custom=issue&&b.plan==='custom'
  if(custom)fields.push('endDate')
  const selectedEnd=custom?endOfDate(b.endDate):null
  requireThat((issue||b?.action==='lookup')&&typeof b.login==='string'&&b.login.length<=64&&
    Object.keys(b).every(k=>fields.includes(k)),422)
  const login=b.login.trim().normalize('NFKC').toLowerCase()
  requireThat(/^[\p{L}\d_-]{3,32}$/u.test(login),422)
  if(issue)requireThat(validId(b.request)&&b.confirmed===true&&(custom||durations.has(b.plan))&&
      reasons.includes(b.reason)&&typeof b.preview==='string'&&/^[a-f0-9]{64}$/.test(b.preview),422)

  // Use the space lock also held by checkout and paid delivery. A paid renewal
  // between preview and final confirmation must invalidate the old preview.
  const account=await q.one(`SELECT a.id AS actor,s.id AS space,m.grade
    FROM accounts a JOIN spaces s ON s.owner=a.id JOIN members m ON m.space=s.id AND m.actor=a.id
    WHERE a.login=$1 AND NOT a.demo AND NOT s.demo AND s.kind='family'
      AND m.role='student' AND m.revoked IS NULL FOR UPDATE OF s,a,m`,login)
  conflict(account&&!excluded.includes(account.space),'未找到可开通的个人学习号，请核对完整登录账号。')
  const {actor,space}=account
  if(issue){
    const prior=await q.one(select+' WHERE g.request=$1',b.request)
    if(prior){
      conflict(prior.operator===session.actor&&prior.space===space&&prior.plan===b.plan&&prior.reason===b.reason&&(!custom||prior.ends===selectedEnd),
        '该请求已处理，请重新查询。')
      return {login,...result(prior),repeated:true}
    }
  }
  const permission=await profiles?.permissions(q,account)
  conflict(!permission?.closing&&!permission?.restricted,'账号正在处理隐私申请，暂时不能开通。')
  const rule=await q.one('SELECT revision,enabled,cycle,daily FROM solo_policy WHERE singleton FOR UPDATE')
  conflict(rule?.enabled,'平台已暂停 AI 服务，请先核对额度设置。')
  const term=await q.one(`SELECT ordered,ends FROM ${q.managed?'teacher_periods':'periods'} WHERE space=$1 AND cancelled IS NULL
    AND ends>$2 ORDER BY ends DESC LIMIT 1`,space,now)
  const pending=await q.one(`SELECT id FROM orders WHERE space=$1 AND status IN ('pending','paid') LIMIT 1`,space)
  const model=await q.one('SELECT revision,personal FROM solo_model_access WHERE space=$1 AND student=$2',space,actor)
  const entry=await q.one('SELECT ai_at FROM solo_enrollments WHERE space=$1 AND student=$2',space,actor)
  const request=issue?b.request:id()
  const preview=hash(JSON.stringify([session.stamp,request,login,actor,space,account.grade,term,pending,rule,model,entry,permission]))
  if(!issue){
    const recent=await q.all(select+' WHERE p.space=$1 ORDER BY g.created DESC,p.starts DESC LIMIT 5',space)
    return {login,request,preview,until:term?.ends??null,now,personal:!!model?.personal,
      needsProfile:account.grade==null,needsAI:permission?!permission.ai:!!entry&&!entry.ai_at,
      pending:!!pending,cycle:rule.cycle,daily:rule.daily,recent:recent.map(result)}
  }
  conflict(preview===b.preview,'账号、授权或权益已变化，请重新查询后确认。')
  const starts=term?.ends??now,ends=custom?selectedEnd:starts+durations.get(b.plan)*day
  conflict(ends>starts,'结束日期必须晚于已有权益的到期时间，不能缩短已开通的服务。')
  const ordered=id()
  // Periods and usage have a composite FK to orders. A gift is a non-payable
  // ledger anchor only. No paid timestamp, receipt, payment callback or outbox.
  await q.run(`INSERT INTO orders(space,id,request,kind,amount,status,created,sku,quantity,tariff)
    VALUES($1,$2,$3,'bos_gift',0,'gift',$4,'solo',1,3)`,space,ordered,id(),now)
  await q.run('INSERT INTO periods(space,ordered,starts,ends) VALUES($1,$2,$3,$4)',space,ordered,starts,ends)
  await q.run('INSERT INTO solo_gifts(ordered,request,operator,plan,reason,created) VALUES($1,$2,$3,$4,$5,$6)',
    ordered,request,session.actor,b.plan,b.reason,now)
  const record={plan:b.plan,reason:b.reason,starts,ends,created:now}
  await q.run(`INSERT INTO bos.audit(request,actor,action,status,created,criteria)
    VALUES($1,$2,'gift.issue',200,$3,$4)`,id(),session.actor,now,JSON.stringify({ordered,...record}))
  return {login,...record,repeated:false}
}
