// Platform authoring only. Prices and amounts are integer 10^-7 yuan. No family ledger imports.
import {check} from '../validation.mjs'
import {fingerprint} from '../cloud/rights.mjs'
import {randomUUID} from 'node:crypto'

export const dayOf=t=>Math.floor((t+28800000)/86400000)
const number=(n,min=0)=>Number.isSafeInteger(n)&&n>=min
const validMode=x=>['fixture','ark'].includes(x)
const amount=n=>{check(number(n),422,'计费数值超出范围');return n}
const cost=(price,input,output)=>amount(input*price.inputPrice+output*price.outputPrice+price.fixed)
export function upperBound(price){
  return cost(price,price.inputCap,price.outputCap)
}

export function validateRate(p){
  check(p?.verified===true&&number(p.inputCap,1)&&number(p.outputCap,1)&&
    p.inputCap<=32000&&p.outputCap<=4096&&number(p.inputPrice)&&number(p.outputPrice)&&number(p.fixed)&&
    number(p.expires,1)&&number(p.daily,1)&&number(p.pendingLimit,1)&&number(p.starts)&&p.starts<p.expires&&
    typeof p.model==='string'&&/^[a-zA-Z0-9_.-]{1,96}$/.test(p.model)&&
    Object.keys(p).sort().join(',')==='daily,expires,fixed,inputCap,inputPrice,model,outputCap,outputPrice,pendingLimit,starts,verified'&&
    upperBound(p)>0,422,'费率、限额或计费维度未确认')
}

export async function configureBudget(db,admin,mode,revision,price){
  check(admin?.budgetAdmin===true&&validMode(mode),403)
  check(number(revision,1),422)
  if(price!==null)validateRate(price)
  const json=JSON.stringify(price??{disabled:true})
  return db.tx(async q=>{
    const old=await q.one('SELECT revision FROM editorial.author_policy WHERE mode=$1 FOR UPDATE',mode)
    check(revision===(old?.revision??0)+1,409,'预算配置已变更')
    // Rate changes cannot reset a freeze or an outstanding reservation.
    await q.run(`INSERT INTO editorial.author_policy(mode,revision,config) VALUES ($1,$2,$3)
      ON CONFLICT(mode) DO UPDATE SET revision=excluded.revision,config=excluded.config`,mode,revision,json)
  })
}

export async function policy(q,mode,now){
  if(!validMode(mode))return null
  const p=await q.one('SELECT * FROM editorial.author_policy WHERE mode=$1 FOR UPDATE',mode)
  if(!p||p.frozen||p.config.disabled||now<p.config.starts||now>=p.config.expires)return null
  validateRate(p.config)
  return {revision:p.revision,price:p.config}
}

export async function ledger(q,mode,now,batch=null){
  const r=await q.one(`SELECT
    coalesce(sum(coalesce(cost,reserved)) FILTER(WHERE day=$2),0)::text AS daily,
    coalesce(sum(coalesce(cost,reserved)) FILTER(WHERE batch=$3),0)::text AS allocated,
    coalesce(sum(cost) FILTER(WHERE batch=$3),0)::text AS settled,
    coalesce(sum(reserved) FILTER(WHERE cost IS NULL AND batch=$3),0)::text AS reserved,
    count(*) FILTER(WHERE cost IS NULL)::int AS pending
    FROM editorial.attempt WHERE mode=$1`,mode,dayOf(now),batch)
  return Object.fromEntries(Object.entries(r).map(([k,v])=>[k,amount(Number(v))]))
}

// Must be called in the same transaction as the lease -> sent transition.
export async function reserve(q,batch,slot,now){
  const {mode,rate,ceiling}=batch.spec
  const current=await policy(q,mode,now)
  check(current&&fingerprint(current)===fingerprint(rate),409,'编题额度不可用或费率已更新')
  const {price}=rate,bound=upperBound(price),use=await ledger(q,mode,now,batch.id)
  check(use.pending<price.pendingLimit&&use.daily+bound<=price.daily&&use.allocated+bound<=ceiling,
    429,'平台编题额度不足或存在待核账单')
  const request=randomUUID()
  await q.run(`INSERT INTO editorial.attempt(request,batch,slot,attempt,mode,day,reserved,sent)
    VALUES($1,$2,$3,1,$4,$5,$6,$7)`,request,batch.id,slot,mode,dayOf(now),bound,now)
  return request
}

export async function reconcile(q,request,bill,now){
  const attempt=await q.one(`SELECT a.*,b.spec FROM editorial.attempt a JOIN editorial.batch b ON b.id=a.batch
    WHERE a.request=$1 FOR UPDATE`,request)
  check(attempt,404,'找不到编题请求')
  const {mode,batch,slot,spec}=attempt
  if(!bill||typeof bill.id!=='string'||!/^[a-zA-Z0-9_.:-]{1,160}$/.test(bill.id)||
    !number(bill.input,1)||!number(bill.output))return {state:'pending'}
  const receipt=fingerprint([mode,bill.id]),usage={input:bill.input,output:bill.output}
  const conflict=async()=>{
    await q.run('UPDATE editorial.author_policy SET frozen=true WHERE mode=$1',mode)
    return {state:'conflict'}
  }
  if(attempt.cost!==null){
    if(receipt!==attempt.receipt||fingerprint(usage)!==fingerprint(attempt.usage))return conflict()
    return {state:'duplicate',amount:Number(attempt.cost)}
  }
  if(await q.one('SELECT request FROM editorial.attempt WHERE mode=$1 AND receipt=$2',mode,receipt))return conflict()
  const p=spec.rate.price
  if(!number(bill.input*p.inputPrice+bill.output*p.outputPrice+p.fixed))return conflict()
  const total=cost(p,bill.input,bill.output)
  const excess=total>Number(attempt.reserved)||bill.input>p.inputCap||bill.output>p.outputCap
  await q.run(`UPDATE editorial.attempt SET cost=$1,usage=$2,receipt=$3,settled=$4
    WHERE request=$5 AND cost IS NULL`,total,JSON.stringify(usage),receipt,now,request)
  if(excess)await q.run('UPDATE editorial.author_policy SET frozen=true WHERE mode=$1',mode)
  await q.run('INSERT INTO editorial.job_event(batch,slot,at,code) VALUES ($1,$2,$3,$4)',
    batch,slot,now,excess?'over_limit':'settled')
  return {state:excess?'over_limit':'settled',amount:total}
}

// Only the backend billing channel receives raw provider receipts. A late bill never revives a draft.
export function postReceipt(db,admin,request,bill,now=Date.now()){
  check(admin?.budgetAdmin===true,403)
  return db.tx(async q=>{
    const result=await reconcile(q,request,bill,now)
    if(['settled','over_limit'].includes(result.state)){
      await q.run(`UPDATE editorial.job SET state='isolated' FROM editorial.attempt a
        WHERE a.request=$1 AND editorial.job.batch=a.batch AND editorial.job.slot=a.slot
        AND editorial.job.state='pending'`,request)
    }
    return result
  })
}
