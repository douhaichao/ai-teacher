import {check} from '../validation.mjs'
import {price} from '../catalog.mjs'

const ids=['trial','month','year']
const fields='revision,trial,trial_on,month,month_on,year,year_on,trial_percent'
export async function prices(q,b={action:'status'}){
  if(b.action==='publish'){
    check(Number.isSafeInteger(b.revision)&&b.revision>0&&b.revision<2147483647&&
      ids.every(k=>typeof b[k+'_on']==='boolean'&&Number.isSafeInteger(b[k])&&b[k]>=1&&b[k]<=999999)&&
      Number.isSafeInteger(b.trial_percent)&&b.trial_percent>=1&&b.trial_percent<=100,422,'请检查金额和试用额度。')
    const changed=await q.one(`UPDATE solo_prices SET revision=revision+1,
      trial=$2,trial_on=$3,month=$4,month_on=$5,year=$6,year_on=$7,trial_percent=$8
      WHERE singleton AND revision=$1 RETURNING `+fields,
      b.revision,b.trial,b.trial_on,b.month,b.month_on,b.year,b.year_on,b.trial_percent)
    check(changed,409,'套餐已更新，请刷新后重试。')
    return changed
  }
  check(b.action==='status',422)
  return q.one('SELECT '+fields+' FROM solo_prices WHERE singleton')
}

export async function availableOffers(q,space){
  const p=await prices(q)
  const paid=await q.one(`SELECT 1 FROM orders WHERE space=$1 AND
    (paid IS NOT NULL OR status IN ('paid','granted','refunded')) LIMIT 1`,space)
  return ids.filter(k=>p[k+'_on']&&(k!=='trial'||!paid)).map(plan=>({
    plan,revision:p.revision,amount:p[plan],days:plan==='year'?365:30,percent:plan==='trial'?p.trial_percent:100
  }))
}
export async function quoteSolo(q,c,choice){
  const plan=choice.plan===undefined?'month':choice.plan
  const item=(await availableOffers(q,c.space)).find(x=>x.plan===plan)
  check(item,409,'该套餐已下架或不符合购买条件，请刷新。')
  if(choice.plan!==undefined||choice.revision!==undefined)
    check(choice.revision===item.revision&&choice.amount===item.amount,409,'套餐已变更，请刷新后重新选择。')
  else check(item.amount===price('solo',1),409,'价格已更新，请刷新后重新选择。')
  return item
}
export async function purchased(q,row){
  check(row.sku==='solo'&&row.quantity===1,409,'订单类型不符。')
  if(row.tariff<3){
    check(row.amount===price('solo',1),409,'历史月卡金额不符。')
    return {plan:'month',days:30,percent:100,amount:row.amount}
  }
  const item=await q.one('SELECT plan,days,percent,amount,revision FROM solo_quotes WHERE ordered=$1',row.id)
  check(item&&item.amount===row.amount,409,'套餐报价与订单不符。')
  return item
}

export const scaledPoints=(cycle,percent)=>Math.max(1,Math.floor(cycle*percent/100))
// Twelve contiguous periods cover the whole year, including the final five days.
export async function quotaWindow(q,c,rule){
  if(!c.period)return rule
  const {starts,ends,ordered}=c.period
  const item=await q.one(`SELECT plan,percent FROM solo_quotes WHERE ordered=$1
    UNION ALL SELECT plan,100 AS percent FROM solo_gifts WHERE ordered=$1`,ordered)
  if(item?.plan==='custom'){
    // Repeat the standard monthly allowance in 30-day windows, stopping
    // exactly at the selected date even if the last window is shorter.
    const span=30*86400000,index=Math.floor((c.now-starts)/span),from=starts+index*span
    return {...rule,plan:'custom',number:index+1,count:Math.ceil((ends-starts)/span),
      from,until:Math.min(ends,from+span),daily:Math.min(rule.cycle,rule.daily)}
  }
  const count=item?.plan==='year'?12:1
  const duration=ends-starts
  const index=Math.max(0,Math.min(count-1,Math.floor((c.now-starts)*count/duration)))
  const cycle=scaledPoints(rule.cycle,item?.percent??100)
  return {...rule,cycle,daily:Math.min(rule.daily,cycle),plan:item?.plan??'month',
    number:index+1,count,from:starts+Math.ceil(index*duration/count),until:starts+Math.ceil((index+1)*duration/count)}
}
