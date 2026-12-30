import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {Readable} from 'node:stream'
import {createPortal} from '../portal.mjs'
import {signature,verify,site,reference} from '../live/payments.mjs'

test('公网支付 · 家长权限、真实金额、模拟禁用、签名时效、回调重放及增购',async t=>{
  const secret=randomBytes(32).toString('hex')
  const sign=(method,raw,at=Date.now())=>{
    const ts=String(Math.floor(at/1000))
    return {'x-dt-time':ts,'x-dt-signature':signature(secret,method,ts,raw)}
  }
  let charges=0
  const send=async(url,{body,headers})=>{
    assert.equal(url,'https://www.xiats.com/api/pay/deeptutor/create')
    verify(secret,'create',{'x-dt-signature':headers['X-DT-Signature'],'x-dt-time':headers['X-DT-Time']},body,Date.now())
    const {trade,amount}=JSON.parse(body)
    assert.equal(amount,charges++?1000:1990)
    const raw=JSON.stringify({trade,amount,qr:'https://api.xunhupay.com/mock.png'})
    return new Response(raw,{headers:sign('qr',raw)})
  }
  const portal=await createPortal({publicSite:{origin:site,secret,send},library:{packs:new Map()}})
  t.after(portal.close)
  let cookie='',stamp=''
  async function post(action,input={},expected=200,custom={}){
    const raw=JSON.stringify(input)
    const req=Readable.from([Buffer.from(raw)])
    req.method='POST';req.headers={host:'s.xiats.com',origin:site,cookie,'content-type':'application/json','x-session-stamp':stamp,...custom}
    const res={setHeader(k,v){if(k==='Set-Cookie'){assert.match(v[0],/; Secure/);cookie=v[0].split(';')[0]}},
      writeHead(code,h){this.status=code;this.headers=h},end(d){this.body=d}}
    await portal.handle(req,res,action==='paid'?'/internal/deeptutor/paid':'/v1/'+action)
    assert.equal(res.status,expected,action+' '+res.body.slice(0,60))
    if(action==='paid'&&expected===200)verify(secret,'ack',res.headers,res.body,Date.now())
    const out=JSON.parse(res.body)
    if(out.stamp)stamp=out.stamp
    return out
  }
  const parent={login:'payer01',password:randomUUID(),consent:true}
  await post('register',{...parent,login:'admin'},409)
  await post('register',parent)
  const s=await post('state'),order=s.orders[0].id
  assert.equal(s.orders[0].kind,'online')
  for(const k of ['simulate','refund','demo','setupGmail'])await post(k,{order},403)
  await post('checkout',{order},403,{origin:'http://s.xiats.com'})
  cookie='';stamp=''
  await post('register',{...parent,login:'payer02'});await post('state')
  await post('checkout',{order},404)
  await post('login',parent);await post('state')
  assert.equal((await post('checkout',{order,amount:1})).amount,1990)
  await post('checkout',{order});assert.equal(charges,1)
  await post('cancelOrder',{order},409)
  const good={status:'OD',trade:reference(order),event:'ev1',txn:'t1',amount:1990,currency:'CNY'}
  const sendPaid=(data,status=200,time)=>post('paid',data,status,sign('paid',JSON.stringify(data),time))
  await post('paid',good,403)
  await sendPaid(good,403,Date.now()-300000)
  await sendPaid({...good,status:'CD'},422)
  await sendPaid({...good,amount:1000},409)
  assert.equal((await post('paymentStatus',{order})).status,'pending')
  await Promise.all(Array.from({length:10},()=>sendPaid(good)))
  assert.equal((await post('paymentStatus',{order})).status,'granted')
  const granted=await post('state')
  assert.equal(granted.capacity.capacity,1)
  assert.equal(granted.period.ends-granted.period.starts,30*86400000)
  const extra=await post('order',{request:randomUUID(),sku:'extra',quantity:1})
  await post('checkout',{order:extra.id})
  const second={...good,trade:reference(extra.id),amount:1000,event:'ev2'}
  await sendPaid(second,409)
  for(let i=0;i<3;i++)await sendPaid({...second,txn:'t2'})
  assert.equal((await post('state')).capacity.capacity,2)
})
