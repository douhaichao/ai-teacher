import {date,day,inside,midnight} from './model.mjs'

// Only anonymous, snapshot-local indices are used for distinct users. A learner
// may have more than one membership. Keep the first eligible join date.
export async function individualSnapshot(q,pop,members,at,spaces){
  const owners=new Map(spaces.filter(s=>s.kind==='family').map(s=>[s.id,s.owner]))
  const people=new Map(),bySpace=new Map()
  for(const m of members){
    if(owners.get(m.space)!==m.actor||m.demo||m.role!=='student'||m.joined>at||!pop.valid.has(m.space))continue
    const p=people.get(m.actor)??{index:people.size,joined:m.joined,current:false,entitled:false}
    p.joined=Math.min(p.joined,m.joined)
    const current=m.revoked==null||m.revoked>at
    p.current||=current
    people.set(m.actor,p)
    bySpace.set(m.space+'/'+m.actor,{p,current})
  }
  const payments=[]
  // A successful notification creates exactly one receipt per order. Keep
  // refunded sales in their original day and book returns on their own day.
  const rows=await q.all(`SELECT o.space,s.owner,r.paid,r.amount,o.refunded,
      CASE WHEN h.plan IS NOT NULL THEN h.plan WHEN o.tariff<3 THEN 'month' ELSE 'other' END AS plan
    FROM receipts r JOIN orders o ON o.id=r.ordered JOIN spaces s ON s.id=o.space
    LEFT JOIN solo_quotes h ON h.ordered=o.id
    WHERE o.sku='solo' AND o.kind='hupijiao' AND r.provider='hupijiao'
      AND r.amount=o.amount AND r.amount>0 AND r.paid=o.paid AND r.paid<=$1
      AND o.status IN ('paid','granted','refunded')`,at)
  for(const row of rows){
    const member=bySpace.get(row.space+'/'+row.owner)
    if(member)payments.push({buyer:member.p.index,plan:row.plan,amount:row.amount,paid:row.paid,
      refunded:row.refunded!=null&&row.refunded<=at?row.refunded:null})
  }
  const periods=await q.all(`SELECT DISTINCT p.space,s.owner FROM periods p
    JOIN orders o ON o.id=p.ordered JOIN spaces s ON s.id=p.space
    WHERE o.sku='solo' AND o.kind IN ('hupijiao','bos_gift') AND p.starts<=$1 AND p.ends>$1
      AND (p.cancelled IS NULL OR p.cancelled>$1)`,at)
  for(const {space,owner} of periods){
    const member=bySpace.get(space+'/'+owner)
    if(member?.current)member.p.entitled=true
  }
  const activity=[]
  // No questions, replies, model keys, trade numbers or login names leave storage.
  for(const row of await q.all(`SELECT space,student,(created+28800000)/86400000 AS d,count(*) AS n
      FROM solo_turns WHERE reply IS NOT NULL AND created<=$1 GROUP BY space,student,d`,at)){
    const member=bySpace.get(row.space+'/'+row.student)
    if(member)activity.push({index:member.p.index,day:Number(row.d)*day-28800000,count:Number(row.n)})
  }
  return {people:[...people.values()],payments,activity}
}

const amounts=()=>({orders:0,grossFen:0,refunds:0,refundFen:0,netFen:0})
const labels={trial:'试用',month:'月卡',year:'年卡',other:'其他套餐'}
function receipts(payments,w,days){
  const totals=amounts(),buyers=new Set()
  const plans=new Map(Object.entries(labels).map(([key,label])=>[key,{label,...amounts()}]))
  const daily=new Map(days.map(({date})=>[date,{date,...amounts()}]))
  for(const row of payments){
    const plan=plans.get(row.plan)??plans.get('other')
    if(inside(w,row.paid)){
      buyers.add(row.buyer)
      for(const item of [totals,plan,daily.get(date(row.paid))]){
        item.orders++;item.grossFen+=row.amount;item.netFen+=row.amount
      }
    }
    if(inside(w,row.refunded)){
      for(const item of [totals,plan,daily.get(date(row.refunded))]){
        item.refunds++;item.refundFen+=row.amount;item.netFen-=row.amount
      }
    }
  }
  if(!plans.get('other').orders&&!plans.get('other').refunds)plans.delete('other')
  return {...totals,buyers:buyers.size,plans:[...plans.values()],days:[...daily.values()]}
}

export function individualReport(data,at,w,prev,overview){
  const users={total:data.people.length,current:0,entitled:0}
  const growth={today:0,added:0,previous:0,coverage:'ready'}
  const series=new Map(),today=midnight(date(at))
  for(let t=w.from;t<w.to;t+=day)series.set(date(t),{date:date(t),value:0})
  for(const p of data.people){
    if(p.current)users.current++
    if(p.entitled)users.entitled++
    if(p.joined>=today)growth.today++
    if(inside(w,p.joined)){
      growth.added++
      series.get(date(p.joined)).value++
    }else if(inside(prev,p.joined))growth.previous++
  }
  growth.series=[...series.values()]
  const active=new Set()
  let turns=0
  for(const row of data.activity)if(inside(w,row.day)){active.add(row.index);turns+=row.count}
  const result={individual:true,users,growth,activity:active.size>0&&active.size<5?null:{active:active.size,turns}}
  if(overview)result.receipts=receipts(data.payments,w,growth.series)
  return result
}
