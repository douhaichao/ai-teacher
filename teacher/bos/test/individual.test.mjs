import test from 'node:test'
import assert from 'node:assert/strict'
import {setup} from '../../backend/saas/test/solo-fixture.mjs'
import {install,materialize,onlyUsers} from '../server/store.mjs'
import {report} from '../metrics/report.mjs'
import {csv} from '../server/csv.mjs'
import {date,day} from '../metrics/model.mjs'
import {sample} from './individual-fixture.mjs'

test('个人总览 · 支付去重、按支付时点及历史报价计收，跨期退款按退款日，忽略模拟、赠送、未付、金额不符及演示账号',async t=>{
  const {app,now}=await setup(t,true),db=app.db,at=now(),settings={individual:true}
  await install(db,{},at)
  const {a,b,c}=await db.tx(q=>sample(q,at))
  const snapshot=await materialize(db,settings,new Map(),null,at)
  const r=report(snapshot,{},'overview'),p=r.receipts
  assert.deepEqual(r.users,{total:5,current:5,entitled:3})
  assert.equal(r.growth.today,1)
  assert.equal(r.growth.added,4)
  assert.deepEqual(r.activity,{active:5,turns:5})
  assert.deepEqual([p.orders,p.buyers,p.grossFen,p.refunds,p.refundFen,p.netFen],[3,2,10900,1,780,10120])
  assert.deepEqual(p.plans.map(x=>x.netFen),[10,210,9900])
  assert.deepEqual(p.days.map(x=>x.netFen),[0,0,0,0,0,1000,9120])
  const today=report(snapshot,{start:date(at),scope:'school'},'overview')
  assert.equal(today.filters.scope,'all')
  assert.equal(today.receipts.orders,1)
  assert.equal(today.receipts.netFen,9120)
  const old=date(at-8*day)
  assert.equal(report(snapshot,{start:old,end:old},'overview').receipts.netFen,780)
  assert.equal(report(snapshot,{},'users').receipts,undefined)
  const text=csv(r)
  assert.match(text,/101\.20/)
  assert.match(text,/0\.10/)
  assert.doesNotMatch(text+JSON.stringify(r),/家长|老师|家庭|机构|teacher|parent|private|login|txn|actor|buyer":/)
  for(const user of [a,b,c])assert.ok(!text.includes(user.actor)&&!JSON.stringify(r).includes(user.space))
  const partial=await onlyUsers(db,{...settings,excluded:[b.space]},at)
  const other=report(partial,{start:date(at)},'overview')
  assert.equal(other.activity,null)
  assert.equal(other.users.total,4)
  assert.equal(other.receipts.netFen,-780)
  assert.ok(csv(other).includes('"-7.80"'))
  assert.equal(other.receipts.buyers,0)
  assert.equal(other.receipts.refunds,1)
})

import {Readable} from 'node:stream'
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomBytes} from 'node:crypto'
import {createPortal} from '../../backend/saas/portal.mjs'
import {id} from '../../backend/saas/db.mjs'
import {makeOperator} from '../server/auth.mjs'

test('收款权限 · 管理员与普通报表账号共用缓存，接口和导出逐次检查',async t=>{
  const temp=await mkdtemp(join(tmpdir(),'individual-bos-')),opsFile=join(temp,'ops.json')
  const password=id(),operators=await Promise.all(['admin','reader'].map(login=>makeOperator(login,password,true)))
  await writeFile(opsFile,JSON.stringify({enabled:true,operators}))
  const portal=await createPortal({opsFile,solo:{master:randomBytes(32),send:async()=>assert.fail('unexpected model request')},library:{packs:new Map()}})
  t.after(async()=>{await portal.close();await unlink(opsFile);await rmdir(temp)})
  async function client(login){
    let cookie='',stamp=''
    async function call(path,data={}){
      const req=Readable.from([Buffer.from(JSON.stringify(data))])
      req.method='POST'
      req.headers={cookie,host:'localhost',origin:'http://localhost','content-type':'application/json','x-session-stamp':stamp}
      const res={setHeader(k,v){if(k==='Set-Cookie')cookie=v.map(x=>x.split(';')[0]).join('; ')},
        writeHead(code){this.status=code},end(out){this.body=out?.toString()}}
      await portal.handle(req,res,path==='login'?'/v1/login':'/bos/api/'+path)
      assert.equal(res.status,200,path)
      return path==='export'?res.body:JSON.parse(res.body)
    }
    await call('login',{login,password})
    stamp=(await call('access')).stamp
    return call
  }
  const admin=await client('admin'),read=await client('reader')
  const first=await admin('overview')
  assert.equal(first.receipts.grossFen,0)
  const {section,snapshotId,filters}=first
  const limited=await read('overview',{snapshotId,filters})
  assert.ok(limited.individual)
  assert.equal(limited.receipts,undefined)
  assert.doesNotMatch(await read('export',{section,snapshotId,filters}),/净收款|付款笔数|老师|家长/)
  assert.equal((await admin('overview',{snapshotId,filters})).receipts.orders,0)
  assert.match(await admin('export',{section,snapshotId,filters}),/净收款/)
})
