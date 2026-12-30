import {day,id,scoped} from '../db.mjs'
import {check} from '../validation.mjs'
import {quotaWindow} from './offers.mjs'
import {rate} from '../advisor.mjs'

const fen=100000
const midnight=now=>Math.floor((now+8*3600000)/day)*day-8*3600000
const fields='enabled,revision,daily,cycle,platform'
const limits=q=>q.one('SELECT '+fields+' FROM solo_policy WHERE singleton FOR UPDATE')
const spend='coalesce(sum(coalesce(cost,reserved)) FILTER(WHERE created>=$5 AND created<$6),0)::bigint'
const pending="count(*) FILTER(WHERE cost IS NULL)"
const active="count(*) FILTER(WHERE cost IS NULL AND created>$2::bigint-90000)"
async function globalUse(q,now){
  return q.one(`SELECT coalesce(sum(coalesce(cost,reserved)) FILTER(WHERE created>=$1::bigint),0) AS spent,
    count(*) FILTER(WHERE created>=$1::bigint) AS calls, ${pending} AS pending,
    ${active} AS active FROM usage WHERE purpose LIKE 'solo/%' AND created>=least($1::bigint,$2::bigint-90000)`,midnight(now),now)
}
async function metered(q,c,rule){
  const usage=await q.one(`SELECT ${spend} AS used,
    coalesce(sum(coalesce(cost,reserved)) FILTER(WHERE created>=$3),0) AS today,
    count(*) FILTER(WHERE created>=$3) AS calls,count(*) FILTER(WHERE created>$4::bigint-60000) AS recent,
    count(*) FILTER(WHERE cost IS NULL AND created>$4::bigint-90000) AS busy,
    count(*) FILTER(WHERE cost IS NULL) AS unresolved,
    count(*) FILTER(WHERE cost IS NULL AND created>$4::bigint-3600000) AS uncertain, bool_or(cost>reserved) AS over
    FROM usage WHERE space=$1 AND ordered=$2 AND purpose LIKE 'solo/%'`,c.space,c.period.ordered,midnight(c.now),c.now,rule.from,rule.until)
  const spent=Number(usage.used),today=Number(usage.today)
  const percent=(n,cap)=>Math.max(0,Math.min(100,Math.floor(100*(cap*fen-n)/(cap*fen))))
  return {usage,spent,today,display:{active:rule.enabled,cycle:percent(spent,rule.cycle),day:percent(today,rule.daily),
    calls:Number(usage.calls),pending:Number(usage.unresolved)}}
}
// Imported development orders are never a source of paid quota.
export async function verifiedTerm(q,c){
  if(c.period?.sku!=='solo')return false
  if(q.managed)return !!await q.one('SELECT 1 FROM teacher_periods WHERE space=$1 AND ordered=$2 AND cancelled IS NULL',c.space,c.period.ordered)
  return !!await q.one(`SELECT 1 FROM orders o WHERE o.space=$1 AND o.id=$2 AND o.sku='solo'
    AND ((o.kind='bos_gift' AND o.status='gift' AND EXISTS(SELECT 1 FROM solo_gifts WHERE ordered=o.id))
      OR (o.kind='hupijiao' AND o.status='granted' AND EXISTS(SELECT 1 FROM receipts r
        WHERE r.ordered=o.id AND r.provider='hupijiao' AND r.amount=o.amount AND r.paid=o.paid)))`,
    c.space,c.period.ordered)
}
export async function allowance(q,c={}){
  const {cycle,daily,enabled}=await limits(q)
  const rule={cycle,daily,enabled}
  const current=await quotaWindow(q,c,rule)
  return !current.plan||current.plan==='month'?rule:{...current,standard:cycle,dayLimit:daily}
}
export async function balance(q,c){
  if(!c.period)return null
  return (await metered(q,c,await quotaWindow(q,c,await limits(q)))).display
}
// Lock the singleton, check all limits and reserve the maximum cost in the same transaction.
// Unknown bills continue to consume the reservation even across process restarts.
export async function reserveSolo(q,c,body,evidence,inputBytes,{workspace=false}={}){
  check(c.solo&&c.period&&c.period.sku==='solo'&&!c.demo&&c.role==='student')
  const rule=await quotaWindow(q,c,await limits(q))
  check(rule.enabled,429,'AI 暂停服务，仍可以复习错题和做小卷。')
  check(body.model===rate.model&&!body.stream&&body.thinking?.type==='disabled'&&Number.isInteger(body.max_tokens)&&
    body.max_tokens>0&&body.max_tokens<=7500&&inputBytes>0&&inputBytes+640<=(workspace?131072:32000),422,'内容太长，请框选更小的范围或简短提问。')
  const cap=(inputBytes+640)*rate.input+body.max_tokens*rate.output
  const {usage,spent,today}=await metered(q,c,rule)
  check(!usage.over&&Number(usage.uncertain)<2,429,'有未核对的 AI 用量，请稍后再试。')
  check(!Number(usage.busy),429,'还有一道题正在处理，请等待结果。')
  check(Number(usage.recent)<6,429,'提问太快，请稍等一分钟再试。')
  check(spent+cap<=rule.cycle*fen,429,'本期 AI 可用额度不足，下期恢复。错题和本地小卷可继续使用。')
  check(Number(usage.calls)<120&&today+cap<=rule.daily*fen,429,'今天的 AI 使用已达保护上限，北京时间明天恢复。')
  const global=await globalUse(q,c.now)
  check(Number(global.spent)+cap<=rule.platform*fen&&Number(global.active)<12,429,'当前 AI 服务繁忙或达到平台保护上限，请稍后再试。')
  const ref=id()
  await scoped(q,c,()=>q.run(`INSERT INTO usage(space,student,request,purpose,ordered,evidence,reserved,created)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,c.space,c.actor,ref,'solo/'+rate.version,c.period.ordered,evidence,cap,c.now))
  return {ref,space:c.space,student:c.actor,body}
}
export async function riskPolicy(q,b,now){
  if(b.action==='update'){
    const {cycle,daily,platform,enabled,revision}=b
    check(b.confirmed===true&&typeof enabled==='boolean'&&[cycle,daily,platform,revision].every(Number.isSafeInteger)&&
      daily>=1&&daily<=cycle&&cycle<=400&&platform>=daily&&platform<=1000000,422,'请核对额度和单位。')
    const changed=await q.one('UPDATE solo_policy SET enabled=$1,cycle=$2,daily=$3,platform=$4,revision=revision+1 WHERE singleton AND revision=$5 RETURNING revision',enabled,cycle,daily,platform,revision)
    check(changed,409,'规则已更新，请刷新后重试。')
  }else check(b.action==='status',422)
  const rule=await limits(q),g=await globalUse(q,now)
  return {...rule,spentFen:Number(g.spent)/fen,calls:Number(g.calls),pending:Number(g.pending)}
}
