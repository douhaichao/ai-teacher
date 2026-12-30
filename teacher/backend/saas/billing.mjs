// In-process payment simulator. No web callback, real merchant or external network.
import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto'
import {id,day} from './db.mjs'
import {check,uuid} from './validation.mjs'
import {availableOffers,purchased,quoteSolo} from './solo/offers.mjs'
import {price,tariff} from './catalog.mjs'
const secret=randomBytes(32)
const sign=body=>createHmac('sha256',secret).update(body).digest()
export const quote=(kind,n=1)=>kind==='school'?0:price('family',n)
export async function period(q,space,now){
  return q.one(`SELECT ordered, starts, ends FROM ${q.managed?'teacher_periods':'periods'} WHERE space=$1 AND cancelled IS NULL
    AND starts<=$2 AND ends>$2 ORDER BY ends DESC LIMIT 1`,space,now)
}
export async function createOrder(q,c,key,choice={}){
  check(c.owner||c.solo)
  const fixed=c.demo||c.kind==='school'
  const sku=c.demo?'sample':c.kind==='school'?'school':(choice.sku??(c.solo?'solo':'family'))
  check(c.solo?sku==='solo':fixed||['family','extra'].includes(sku),422,'套餐类型有误')
  const n=fixed?2:(choice.quantity??1)
  const base=price(sku,n)
  check(base!==null,422,'请输入有效的学生席位数量')
  const existing=await q.one('SELECT * FROM orders WHERE space=$1 AND request=$2',c.space,uuid(key))
  if(existing){
    check(existing.kind!=='bos_gift',409,'请刷新后重新下单。')
    check(existing.sku===sku&&existing.quantity===n,409,'此订单编号已用于另一份报价')
    if(c.solo)check((await purchased(q,existing)).plan===(choice.plan??'month'),409,'该请求对应其他套餐。')
    check(choice.amount==null||choice.amount===existing.amount,409,'订单金额不符')
    return existing
  }
  const item=c.solo?await quoteSolo(q,c,choice):null
  const amount=item?.amount??base
  check(choice.amount==null||choice.amount===amount,409,'报价已变化，请刷新')
  if(sku==='extra')check(c.period,409,'请先开通家庭基础套餐')
  if(c.kind==='school')check(!await q.one('SELECT id FROM orders WHERE space=$1',c.space),409,'机构试用限一次')
  const pending=await q.one("SELECT * FROM orders WHERE space=$1 AND status IN ('pending','paid')",c.space)
  check(!pending,409,'请先处理已有订单')
  const row=await q.one(`INSERT INTO orders(space,id,request,kind,amount,status,created,sku,quantity,tariff)
    VALUES ($1,$2,$3,$4,$5,'pending',$6,$7,$8,$9) RETURNING *`,c.space,id(),key,c.kind==='school'?'trial':q.online?'online':'sandbox',amount,c.now,sku,n,item?3:tariff)
  if(item)await q.run('INSERT INTO solo_quotes(ordered,revision,plan,amount,days,percent) VALUES($1,$2,$3,$4,$5,$6)',
    row.id,item.revision,item.plan,item.amount,item.days,item.percent)
  await q.audit(c,'order.created',row.id)
  return row
}
export function simulate(order,now){
  const body=JSON.stringify({merchant:'island-lab',currency:'CNY',event:'test-'+order.id,txn:'sim-'+order.id,
    space:order.space,order:order.id,amount:order.amount,state:'success',paid:now})
  return {body,mac:sign(body)}
}
export async function acceptReceipt(q,packet,now){
  if(!Buffer.isBuffer(packet.mac)||packet.mac.length!==32||!timingSafeEqual(packet.mac,sign(packet.body))){
    await q.audit({space:null,actor:null,now},'receipt.invalid_signature')
    return false
  }
  const r=JSON.parse(packet.body)
  const o=await q.one('SELECT * FROM orders WHERE id=$1 FOR UPDATE',uuid(r.order))
  if(!o || o.space!==r.space || r.merchant!=='island-lab' || r.state!=='success' || r.currency!=='CNY' ||
     o.amount!==r.amount || !Number.isSafeInteger(r.paid)||r.paid<o.created||r.paid>now){
    await q.audit({space:o?.space??null,actor:null,now},'receipt.mismatch',r.order)
    return false
  }
  const prior=await q.one('SELECT * FROM receipts WHERE ordered=$1 OR event=$2 OR txn=$3',o.id,r.event,r.txn)
  if(prior)return prior.ordered===o.id && prior.event===r.event && prior.txn===r.txn
  if(o.status!=='pending')return false
  await q.run("INSERT INTO receipts VALUES ('simulator',$1,$2,$3,$4,$5)",r.event,r.txn,o.id,r.amount,r.paid)
  await q.run("UPDATE orders SET status='paid',paid=$2 WHERE id=$1",o.id,r.paid)
  await q.run('INSERT INTO outbox(ordered) VALUES($1)',o.id)
  return true
}
export async function deliver(q,now){
  const pending=await q.all(`SELECT o.* FROM outbox b JOIN orders o ON o.id=b.ordered
    WHERE b.delivered IS NULL AND o.status='paid' ORDER BY o.paid,o.id FOR UPDATE`)
  for(const o of pending){
    await q.one('SELECT id FROM spaces WHERE id=$1 FOR UPDATE',o.space)
    if(o.sku==='extra'){
      await q.run('INSERT INTO extra_periods(space,ordered,starts) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',o.space,o.id,o.paid)
    }else{
    const last=await q.one(`SELECT max(ends) AS until FROM ${q.managed?'teacher_periods':'periods'} WHERE space=$1 AND cancelled IS NULL`,o.space)
    const days=o.sku==='solo'?(await purchased(q,o)).days:30
    const start=Math.max(o.paid,last.until||0)
    await q.run('INSERT INTO periods(space,ordered,starts,ends) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',o.space,o.id,start,start+days*day)
    }
    await q.run("UPDATE orders SET status='granted' WHERE id=$1",o.id)
    await q.run('UPDATE outbox SET delivered=$2 WHERE ordered=$1',o.id,now)
    await q.audit({space:o.space,actor:null,now},'subscription.granted',o.id)
  }
}
export async function billing(q,c,action,b){
  check((c.owner||c.solo) && !c.demo)
  if(action==='order')return createOrder(q,c,b.request,b)
  const o=await q.one('SELECT * FROM orders WHERE id=$1 AND space=$2 FOR UPDATE',uuid(b.order),c.space)
  check(o&&o.kind!=='bos_gift',404,'订单不存在')
  check(o.kind!=='hupijiao',409,'已生成付款请求，请先核对订单状态')
  check(o.kind!=='online'||action==='cancelOrder')
  if(action==='cancelOrder'){
    check(o.status==='pending',409,'订单已处理')
    await q.run("UPDATE orders SET status='closed' WHERE id=$1",o.id)
    await q.audit(c,'order.closed',o.id)
    return {ok:true}
  }
  if(action==='simulate'){
    check(!['refunded','closed'].includes(o.status),409,'此订单已关闭或退款')
    if(o.status==='pending'&&o.sku==='extra')check(c.period,409,'基础套餐已到期，请先取消增购订单再续购')
    if(o.status==='pending'&&b.amount!=null)check(b.amount===o.amount,409,'确认金额与原单不符')
    check(await acceptReceipt(q,simulate(o,c.now),c.now),409,'订单核对未通过')
    return {accepted:true}
  }
  check(action==='refund' && o.kind==='sandbox' && ['granted','refunded'].includes(o.status),409,'该订单不可模拟退款')
  if(o.status!=='refunded'){
    await q.run("UPDATE orders SET refunded=$2,status='refunded' WHERE id=$1",o.id,c.now)
    if(o.sku==='extra')await q.run('UPDATE extra_periods SET cancelled=$2 WHERE ordered=$1',o.id,c.now)
    else await q.run('UPDATE periods SET cancelled=$2 WHERE ordered=$1',o.id,c.now)
    await q.audit(c,'subscription.refunded',o.id)
  }
  return {ok:true}
}
export async function summary(q,c){
  const last=await q.one(`SELECT max(ends) AS last FROM ${q.managed?'teacher_periods':'periods'} WHERE space=$1 AND cancelled IS NULL AND ends<=$2`,c.space,c.now)
  c.grace=!c.period && (c.heldSince!=null?c.now<c.heldSince+7*day:last.last!=null && c.now<Number(last.last)+7*day)
  if(!c.owner&&!c.solo)return {}
  const orders=await q.all(`SELECT id,kind,status,amount,created,starts,ends,sku,quantity,tariff FROM orders o LEFT JOIN periods p
    ON p.ordered=o.id WHERE o.space=$1 AND o.kind<>'bos_gift' ORDER BY created DESC`,c.space)
  for(const item of orders){
    if(item.sku==='extra'){
      const e=c.seating.extras.find(x=>x.ordered===item.id)
      if(e)Object.assign(item,{starts:e.starts,ends:e.ends,remaining:e.remaining,paused:!c.period&&e.remaining>0})
    }
  }
  if(c.solo){
    const quotes=await q.all('SELECT ordered,plan,days,percent,bonus,bonus_claim IS NOT NULL AS claimed FROM solo_quotes x JOIN orders o ON o.id=x.ordered WHERE o.space=$1',c.space)
    const byId=new Map(quotes.map(x=>[x.ordered,x]))
    for(const item of orders)if(item.sku==='solo'){
      const {bonus,claimed,...quote}=byId.get(item.id)??{plan:'month',days:30,percent:100}
      Object.assign(item,quote)
      if(bonus>0&&item.status==='granted'&&item.kind==='hupijiao')item.reward={beans:bonus,claimed}
    }
    const gifts=await q.all(`SELECT g.plan,p.starts,p.ends FROM periods p JOIN solo_gifts g ON g.ordered=p.ordered
      WHERE p.space=$1 AND p.cancelled IS NULL AND p.ends>$2 ORDER BY p.starts`,c.space,c.now)
    return {orders,...(gifts.length?{gifts}:{}),offers:await availableOffers(q,c.space),nextBase:Math.max(c.now,...c.seating.terms.filter(p=>p.cancelled==null).map(p=>p.ends))}
  }
  const waiting=orders.find(o=>['pending','paid'].includes(o.status))
  return {orders,capacity:{...c.seating.counts,awaiting:waiting?.quantity??0},
    paused:c.seating.students.filter(u=>u.held_since!=null),
    nextBase:Math.max(c.now,...c.seating.terms.filter(p=>p.cancelled==null).map(p=>p.ends))}
}
