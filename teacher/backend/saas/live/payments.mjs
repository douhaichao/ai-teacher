import {createHmac,timingSafeEqual} from 'node:crypto'
import {check,uuid} from '../validation.mjs'
import {context} from '../access.mjs'
import {purchased} from '../solo/offers.mjs'
import {deliver} from '../billing.mjs'
import {passBeans} from '../catalog.mjs'

export const site=process.env.TEACHER_ORIGIN||'https://s.xiats.com'
if(!site.startsWith('https://')||new URL(site).origin!==site)throw Error('Invalid HTTPS origin')
const gateway=process.env.TEACHER_PAYMENT_URL||'https://www.xiats.com/api/pay/deeptutor/create'
if(new URL(gateway).protocol!=='https:')throw Error('Invalid bridge URL')
export const reference=id=>'DT'+Buffer.from(uuid(id).replaceAll('-',''),'hex').toString('base64url')
function decode(ref){
  check(typeof ref==='string'&&/^DT[A-Za-z0-9_-]{22}$/.test(ref),422)
  const raw=Buffer.from(ref.slice(2),'base64url').toString('hex')
  const id=raw.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5')
  check(reference(id)===ref,422)
  return id
}
export function signature(key,method,ts,raw){
  return createHmac('sha256',key).update('dt-v1\n'+method+'\n'+ts+'\n'+raw).digest('hex')
}
export function verify(key,method,headers,raw,now){
  const ts=headers['x-dt-time'],mac=headers['x-dt-signature']
  check(/^\d{10}$/.test(ts)&&Math.abs(now-Number(ts)*1000)<=120000&&/^[a-f0-9]{64}$/.test(mac)
    &&timingSafeEqual(Buffer.from(mac,'hex'),Buffer.from(signature(key,method,ts,raw),'hex')),403)
}
function validQR(url){
  try{
    const u=new URL(url)
    return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&/^(?:[a-z0-9-]+\.)*(?:xunhupay|dpweixin)\.com$/.test(u.hostname)
  }catch{return false}
}
export function payments(db,key,send=fetch,clock=Date.now,profiles=null){
  if(!/^[0-9a-f]{64}$/.test(key))throw Error('Invalid bridge configuration')
  const pending=new Map()
  async function checkout(o){
    const now=clock()
    for(const [id,item] of pending)if(now>=item.expires)pending.delete(id)
    if(pending.has(o.id))return pending.get(o.id).value
    check(pending.size<1000,429)
    const value=(async()=>{
      const trade=reference(o.id),body=JSON.stringify({trade,amount:o.amount,sku:o.sku,quantity:o.quantity,...(o.offer?{offer:o.offer}:{})})
      const ts=String(Math.floor(now/1000))
      try{
        const response=await send(gateway,{method:'POST',redirect:'error',signal:AbortSignal.timeout(22000),body,
          headers:{'Content-Type':'application/json','X-DT-Time':ts,'X-DT-Signature':signature(key,'create',ts,body)}})
        if(!response.ok)throw Error()
        const raw=await response.text()
        verify(key,'qr',Object.fromEntries(response.headers),raw,clock())
        const data=JSON.parse(raw)
        if(data.trade!==trade||data.amount!==o.amount||!validQR(data.qr))throw Error()
        return {qr:data.qr,amount:o.amount,expires:now+285000}
      }catch{pending.delete(o.id);check(false,503,'暂时无法获取付款码，请稍后查询订单后重试')}
    })()
    pending.set(o.id,{value,expires:now+285000})
    return value
  }
  async function order(action,input,sid,stamp){
    const o=await db.tx(async q=>{
      const c=await context(q,sid,clock(),stamp)
      if(c.solo)await profiles?.allowed(q,c,action,input)
      check((c.owner||c.solo)&&!c.demo&&c.kind==='family')
      const row=await q.one('SELECT * FROM orders WHERE id=$1 AND space=$2 FOR UPDATE',uuid(input.order),c.space)
      check(row,404,'未找到订单')
      if(action==='paymentStatus')return {status:row.status}
      if(action==='claimBonus'){
        check(c.solo&&row.sku==='solo'&&row.kind==='hupijiao'&&row.status==='granted',409,'这笔订单没有可领取的奖励。')
        // A retry after a dropped response must be safe. Never expose the claimant to another browser.
        const reward=await q.one(`UPDATE solo_quotes SET bonus_claim=$2
          WHERE ordered=$1 AND bonus>0 AND plan IN ('month','year')
          AND (bonus_claim IS NULL OR bonus_claim=$2) RETURNING bonus`,row.id,uuid(input.claim))
        return {beans:reward?.bonus??0}
      }
      check(row.status==='pending'&&(c.solo?row.sku==='solo':['family','extra'].includes(row.sku))&&row.amount>0,409,'请刷新查看订单状态')
      if(c.solo){
        const deal=await purchased(q,row)
        if(row.tariff>=3)row.offer=deal.plan
      }
      check(row.sku!=='extra'||c.period||row.kind==='hupijiao',409,'请先续购家庭套餐')
      if(row.kind!=='hupijiao'){
        await q.run("UPDATE orders SET kind='hupijiao' WHERE id=$1",row.id)
        await q.audit(c,'checkout.requested',row.id)
      }
      return row
    })
    return action==='checkout'?checkout(o):o
  }
  async function notify(raw,headers){
    const now=clock()
    verify(key,'paid',headers,raw,now)
    const b=JSON.parse(raw),id=decode(b.trade)
    check(b.status==='OD'&&b.currency==='CNY'&&Number.isSafeInteger(b.amount)&&b.amount>0,422)
    for(const v of [b.event,b.txn])check(typeof v==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(v),422)
    await db.tx(async q=>{
      const o=await q.one("SELECT * FROM orders WHERE id=$1 AND kind='hupijiao' FOR UPDATE",id)
      check(o&&o.amount===b.amount&&['family','extra','solo'].includes(o.sku),409)
      const deal=o.sku==='solo'?await purchased(q,o):null
      const prior=await q.all('SELECT * FROM receipts WHERE ordered=$1 OR event=$2 OR txn=$3',id,b.event,b.txn)
      if(prior.length){
        const r=prior[0]
        check(prior.length===1&&r.provider==='hupijiao'&&r.ordered===id&&r.event===b.event&&r.txn===b.txn&&r.amount===b.amount&&o.status==='granted',409)
        return
      }
      check(o.status==='pending',409)
      await q.run("INSERT INTO receipts VALUES('hupijiao',$1,$2,$3,$4,$5)",b.event,b.txn,id,b.amount,now)
      await q.run("UPDATE orders SET status='paid',paid=$2 WHERE id=$1",id,now)
      await q.run('INSERT INTO outbox(ordered) VALUES($1)',id)
      await q.audit({space:o.space,actor:null,now},'receipt.confirmed',id)
      await deliver(q,now)
      check((await q.one('SELECT status FROM orders WHERE id=$1',id)).status==='granted',503)
      // This write commits together with the verified receipt and the membership.
      if(deal&&passBeans(deal.plan))await q.run('UPDATE solo_quotes SET bonus=$2 WHERE ordered=$1',id,passBeans(deal.plan))
    })
    pending.delete(id)
    const payload=JSON.stringify({trade:b.trade,txn:b.txn,granted:true}),ts=String(Math.floor(clock()/1000))
    return {payload,headers:{'content-type':'application/json','x-dt-time':ts,'x-dt-signature':signature(key,'ack',ts,payload)}}
  }
  return {order,notify}
}
