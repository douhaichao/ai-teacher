import test from 'node:test'
import assert from 'node:assert/strict'
import {appendFile,mkdtemp,unlink,rmdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setup} from '../../backend/saas/test/solo-fixture.mjs'
import {id} from '../../backend/saas/db.mjs'
import {sample} from './individual-fixture.mjs'
import {install} from '../server/store.mjs'
import {date,midnight,day} from '../metrics/model.mjs'
import {captureSignup,instrument,downloadReader,promotionReport} from '../server/promotion.mjs'

test('渠道、去重、跨天注册与支付、到期七天、未归因、排除非实付和已退款订单',async t=>{
  const {app,now}=await setup(t,true),db=app.db,at=now(),start=midnight(date(at))
  let stamp=start-day
  await install(db,{},stamp)
  const track=await instrument(db,()=>stamp)
  t.after(track.close)
  const tag='tiktok.'+'a'.repeat(32),second='youtube.'+'b'.repeat(32)
  const read=(filter={},settings={})=>promotionReport(db,settings,at,filter,async()=>new Map([[date(at)+' tiktok',2]]))
  const {b,c}=await db.tx(q=>sample(q,at))
  await assert.rejects(track.view('tiktok.private'),{bosStatus:422})
  await track.view(tag);await track.view(tag)
  await db.tx(q=>captureSignup(q,b.actor,stamp,tag))
  stamp=start
  await track.view(tag)
  await db.tx(q=>captureSignup(q,c.actor,stamp,second))
  await track.view(second)
  const report=await read(),[yesterday,today]=report.days.slice(-2)
  assert.equal(report.days[0].uv,null)
  assert.deepEqual([yesterday.uv,yesterday.pv,yesterday.registerRate,yesterday.buyers,yesterday.payRate],[1,2,100,1,100])
  assert.deepEqual([today.uv,today.pv,today.registerRate,today.buyers,today.payRate,today.firstPaid],[2,2,50,0,0,1])
  assert.deepEqual([report.total.firstPaid,report.total.registrations,report.total.downloads],[2,4,2])
  assert.equal((await read({channel:'tiktok'})).total.payRate,100)
  assert.equal((await read({channel:'douyin'})).total.payRate,null)
  assert.equal((await read({channel:'unknown'})).total.registrations,2)
  assert.equal((await read({},{excluded:[b.space]})).total.firstPaid,1)
  assert.ok(!JSON.stringify(report).includes(b.actor))
  assert.equal((await db.tx(q=>q.all('select d from bos.promo_seen'))).length,2)
  await assert.rejects(read({channel:'bad'}),{bosStatus:422})
  await assert.rejects(read({start:date(start-90*day)}),{bosStatus:422})
  // Three paid subscriptions. One early renewal, one exactly on day 7, one too late.
  for(const [i,offset] of [-1,7,8].entries()){
    await db.tx(async q=>{
      const who=id(),space=id(),joined=start-70*day
      await q.run('INSERT INTO accounts(id,login,demo) VALUES($1,$2,false)',who,'test-'+who)
      await q.run("INSERT INTO spaces VALUES($1,'Test','family',$2,false,$3)",space,who,joined)
      await q.run("INSERT INTO members(space,actor,label,role,grade,joined) VALUES($1,$2,'Test','student',7,$3)",space,who,joined)
      const v='douyin.'+String(i).repeat(32)
      await captureSignup(q,who,joined,v)
      const due=start-10*day
      for(const paid of [due-30*day,due+offset*day]){
        const key=id(),began=paid===due-30*day?paid:Math.max(due,paid)
        await q.run("INSERT INTO orders(space,id,request,kind,amount,status,created,sku,quantity,tariff,paid) VALUES($1,$2,$3,'hupijiao',990,'granted',$4,'solo',1,3,$4)",space,key,id(),paid)
        await q.run("INSERT INTO solo_quotes VALUES($1,1,'month',990,30,100)",key)
        await q.run("INSERT INTO receipts VALUES('hupijiao',$1,$2,$3,990,$4)",id(),id(),key,paid)
        await q.run('INSERT INTO periods(space,ordered,starts,ends) VALUES($1,$2,$3,$4)',space,key,began,began+30*day)
      }
    })
  }
  const result=await read({start:date(start-10*day),channel:'douyin'})
  assert.deepEqual([result.total.due,result.total.renewed,result.total.renewRate],[3,2,66.67])
  assert.equal(result.days[0].renewRate,66.67)
  assert.equal(result.days[1].renewRate,null)
})
test('只计完整传输，排除分段、截断和脏行，读取增量不重复',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'promo-')),file=join(dir,'completed.log')
  t.after(async()=>{await unlink(file);await rmdir(dir)})
  const get=downloadReader(file),key='2026-12-29 douyin'
  await appendFile(file,key+' 99 99 -\n'+key+' 1 1 99\n'+key+' 78 99 -\ninvalid\n'+key+' 99')
  assert.equal((await get()).get(key),1)
  await appendFile(file,' 99 99\n')
  const [a,b]=await Promise.all([get(),get()])
  for(const map of [a,b,await get()])assert.deepEqual([...map],[[key,2]])
})
