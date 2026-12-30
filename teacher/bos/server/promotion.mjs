import {createReadStream} from 'node:fs'
import {createInterface} from 'node:readline'
import {hash} from '../../backend/saas/db.mjs'
import {date,day,filters,midnight,requireThat} from '../metrics/model.mjs'
import {collect} from './store.mjs'

export const channels=['douyin','tiktok','youtube','direct','unknown']
const valid=/^(douyin|tiktok|youtube|direct)\.([0-9a-f]{32})$/
export const validVisit=v=>typeof v==='string'&&valid.test(v)
// One day's digest is never copied into the registration or order tables.
// The registration can race the first page event, so either can create the visit.
const hit=`WITH seen AS (
  INSERT INTO bos.promo_seen AS v(d,digest,hits,registrations) VALUES($1,$2,1,$4)
  ON CONFLICT(d,digest) DO UPDATE SET hits=v.hits+1,registrations=v.registrations+$4
  RETURNING hits,registrations
), totals AS (
  INSERT INTO bos.promo_days AS a(d,src,pv,uv)
  SELECT $1,$3,1-$4,CASE WHEN hits=1 THEN 1 ELSE 0 END FROM seen
  ON CONFLICT(d,src) DO UPDATE SET pv=a.pv+excluded.pv,uv=a.uv+excluded.uv
)`
function values(v,at){
  const [,src,nonce]=v.match(valid),d=date(at)
  return [d,hash(d+'.'+src+'.'+nonce),src]
}
export function captureSignup(q,actor,at,v){
  if(!validVisit(v))return
  return collect(q,hit+` INSERT INTO bos.promo_join(actor,src,converted)
    SELECT $5,$3,registrations=1 FROM seen`,...values(v,at),1,actor)
}
export async function instrument(db,now){
  const started=now()
  await db.tx(q=>q.run('INSERT INTO bos.promo_info(started) VALUES ($1) ON CONFLICT DO NOTHING',started))
  let purged=''
  const prune=async()=>{
    const d=date(now())
    if(purged===d)return
    await db.tx(q=>q.run('DELETE FROM bos.promo_seen WHERE d<$1',d));purged=d
  }
  await prune()
  const timer=setInterval(()=>prune().catch(()=>{}),3600000)
  timer.unref()
  return {close:()=>clearInterval(timer),async view(v){
    requireThat(validVisit(v))
    const at=now()
    await prune()
    await db.tx(q=>q.run(hit+' SELECT 1',...values(v,at),0))
  }}
}

// The dedicated Nginx log contains only Beijing date, channel and transfer sizes.
// Read appended complete lines once. Cache daily totals, never request data.
export function downloadReader(file){
  let state={offset:0,ino:null,counts:new Map()},pending
  async function update(){
    const {stat}=await import('node:fs/promises')
    const info=await stat(file)
    if(!info.isFile()||state.ino!==null&&(info.ino!==state.ino||info.size<state.offset))throw Error('download ledger changed')
    if(info.size===state.offset)return state.counts
    const start=state.offset
    const input=createReadStream(file,{start,end:info.size-1,encoding:'utf8'})
    const counts=new Map(state.counts)
    let offset=start
    for await(const line of createInterface({input,crlfDelay:Infinity})){
      const size=Buffer.byteLength(line)+1
      if(offset+size>info.size)break
      offset+=size
      const parts=/^(20\d\d-\d\d-\d\d) (douyin|tiktok|youtube|direct|unknown) (\d+) (\d+) (\S+)$/.exec(line)
      if(!parts)continue
      const [,d,c,bytes,len,total]=parts
      if(Number(len)<=0||bytes!==len||total!=='-'&&total!==bytes)continue
      const k=d+' '+c
      counts.set(k,(counts.get(k)??0)+1)
    }
    state={counts,offset,ino:info.ino}
    return counts
  }
  return ()=>pending??=update().finally(()=>{pending=null})
}

const fields=['pv','uv','downloads','registrations','converters','buyers','firstPaid','due','renewed']
function cell(){return Object.fromEntries(fields.map(k=>[k,0]))}
const add=(a,b)=>{for(const k of fields)a[k]+=b[k]}
function finish(x,known,dl){
  const percent=(a,b)=>b?+(a*100/b).toFixed(2):null
  if(!known)x.uv=x.pv=x.converters=null
  if(!known||!dl)x.downloads=null
  x.registerRate=percent(x.converters,x.uv)
  x.payRate=percent(x.buyers,x.registrations)
  x.renewRate=percent(x.renewed,x.due)
  return x
}
export async function promotionReport(db,settings,at,criteria,download){
  requireThat(criteria&&typeof criteria==='object'&&!Array.isArray(criteria)&&Object.keys(criteria).every(k=>['start','end','channel'].includes(k)))
  const {channel='all',...raw}=criteria
  requireThat(channel==='all'||channels.includes(channel))
  const {start,end}=filters(raw,at)
  const from=midnight(start),to=Math.min(at+1,midnight(end)+day)
  let transfers
  try{transfers=await download()}catch{transfers=null}
  const {info,traffic,events}=await db.tx(async q=>{
    const info=await q.one('SELECT started FROM bos.promo_info WHERE singleton')
    const traffic=await q.all('SELECT * FROM bos.promo_days WHERE d BETWEEN $1 AND $2',start,end)
    // Reconstruct original acquisition cohorts and expiring paid subscriptions from
    // verified receipts, not checkout attempts, gifts, trials or browser events.
    const events=await q.all(`WITH people AS (
      SELECT s.id AS space,m.joined,coalesce(j.src,'unknown') AS src,coalesce(j.converted,false) AS converted
      FROM spaces s JOIN accounts a ON a.id=s.owner
      JOIN members m ON m.space=s.id AND m.actor=s.owner
      LEFT JOIN bos.promo_join j ON j.actor=s.owner
      WHERE m.role='student' AND s.kind='family' AND NOT s.demo AND NOT a.demo
      AND m.joined<=$1 AND NOT(s.id::text=ANY($2::text[]))
    ), sales AS (
      SELECT o.space,o.paid,o.id,p.starts,p.ends
      FROM orders o JOIN receipts r ON r.ordered=o.id
      LEFT JOIN solo_quotes h ON h.ordered=o.id
      LEFT JOIN periods p ON p.ordered=o.id
      WHERE o.kind='hupijiao' AND r.provider='hupijiao' AND o.sku='solo'
      AND o.status IN ('paid','granted') AND o.paid=r.paid AND o.amount=r.amount AND r.amount>0
      AND o.refunded IS NULL AND o.paid<=$1 AND p.cancelled IS NULL
      AND (h.plan IN ('month','year') OR h.plan IS NULL AND o.tariff<3)
    ), paid AS (
      SELECT space,min(paid) AS first FROM sales GROUP BY space
    ), periods_ordered AS (
      SELECT space,ends,lead(paid) OVER (PARTITION BY space ORDER BY starts,ends,id) AS next_payment
      FROM sales WHERE starts IS NOT NULL
    ), facts AS (
      SELECT x.src,x.joined AS t,1 AS sign,x.converted::int AS converted,(p.first IS NOT NULL)::int AS buyer,0 AS paid,0 AS due,0 AS renewed
      FROM people x LEFT JOIN paid p USING(space)
      UNION ALL SELECT x.src,p.first,0,0,0,1,0,0 FROM people x JOIN paid p USING(space)
      UNION ALL SELECT x.src,p.ends,0,0,0,0,1,
        CASE WHEN p.next_payment<=p.ends+604800000::bigint THEN 1 ELSE 0 END
      FROM people x JOIN periods_ordered p USING(space)
    ) SELECT src,(t+28800000)/86400000 AS d,sum(sign) AS registrations,sum(converted) AS converters,
      sum(buyer) AS buyers,sum(paid) AS first_paid,sum(due) AS due,sum(renewed) AS renewed
      FROM facts WHERE t>=$3 AND t<$4 GROUP BY src,d`,at,settings.excluded??[],from,to)
    return {info,traffic,events}
  })
  const map=new Map(),bySource=new Map(channels.map(k=>[k,cell()]))
  for(let t=from;t<to;t+=day)for(const c of channels)map.set(date(t)+' '+c,cell())
  for(const {src,d,pv,uv} of traffic)Object.assign(map.get(d+' '+src),{pv:Number(pv),uv:Number(uv)})
  for(const row of events){
    const target=map.get(date(Number(row.d)*day-28800000)+' '+row.src)
    Object.assign(target,{firstPaid:Number(row.first_paid)})
    for(const k of ['registrations','converters','buyers','due','renewed'])target[k]=Number(row[k])
  }
  const days=[],total=cell(),since=date(info.started)
  for(let t=from;t<to;t+=day){
    const d=date(t),item={date:d,...cell()}
    for(const c of channels){
      const k=d+' '+c,part=map.get(k)
      part.downloads=transfers?.get(k)??0
      add(bySource.get(c),part)
      if(channel==='all'||channel===c)add(item,part)
    }
    add(total,item)
    days.push(finish(item,d>=since,!!transfers))
  }
  return {section:'promotion',metricVersion:1,status:'ready',individual:true,asOf:at,started:info.started,downloadsReady:!!transfers,
    filters:{start,end,channel},days,total:finish(total,end>=since,!!transfers),
    channels:channels.map(c=>finish({channel:c,...bySource.get(c)},end>=since,!!transfers))}
}
