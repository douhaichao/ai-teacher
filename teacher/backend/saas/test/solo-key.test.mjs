import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setup,packet} from './solo-fixture.mjs'
import {secretFor} from '../solo/key-store.mjs'
import {riskPolicy} from '../solo/meter.mjs'
import {id,day} from '../db.mjs'

const question=()=>({text:'英语时间介词 in 和 at 怎么区分？',request:id(),version:0})
const key=()=>randomBytes(24).toString('hex')
const update=(a,action,revision,secret)=>a.call('agentModel',{action,confirmed:true,revision,...(secret?{key:secret}:{})})
const quiz={id:1,subject:'英语',skill:'时间介词',stem:'The music lesson begins ___ 8:15 a.m. tomorrow.',correct:'at',wrong1:'in',wrong2:'on',ref:1}
const verdict={id:1,unique:true,complete:true,novel:true,gradeFit:true,sameSkill:true,confidence:'high',pick:'at',calc:'',why:'具体钟点前应当使用介词 at。'}
const scan={no:'1',subject:'英语',point:'third',prompt:'She __ home.',answer:'go',key:'goes',skill:'动词',why:'注意第三人称。',proof:'老师画叉',signal:'cross',visibility:'legible'}
const single=item=>packet(JSON.stringify({items:[item]}))
async function lab(t){
  const personal=[],replies=[],master=randomBytes(32)
  const provider=secret=>async body=>{
    if(secret.startsWith('deny-'))throw Error(secret)
    if(body.max_tokens===8){
      assert.equal(body.messages.length,1)
      assert.equal(body.messages[0].content,'只回复 OK')
      return packet('OK')
    }
    personal.push([secret,body])
    const answer=await replies.shift()
    if(answer===false)throw Error(secret)
    return answer??packet('先看具体时刻。')
  }
  const s=await setup(t,false,null,{master,provider})
  const stats=()=>s.app.db.tx(q=>riskPolicy(q,{action:'status'},s.now()))
  return {...s,stats,personal,give:(...r)=>replies.push(...r)}
}

test('个人密钥 · 未购卡可学习、切年级、识别、组卷、验题、答题、错题本，不占官方用量',async t=>{
  const {user,calls,app,give,personal,stats}=await lab(t)
  const a=await user(),k=key()
  const receipt=await update(a,'save',0,k)
  assert.equal(receipt.hint,k.slice(-4))
  assert.equal(receipt.mode,'personal')
  await a.renew()
  const state=await a.state()
  assert.equal(state.period,null)
  assert.equal(state.agent.enabled,true)
  assert.ok(!JSON.stringify([receipt,state]).includes(k))
  const raw=await app.db.tx(q=>q.one('SELECT * FROM solo_model_access'))
  assert.ok(!JSON.stringify(raw).includes(k))
  await a.call('setGrade',{previous:7,grade:8})
  await a.call('setGrade',{previous:8,grade:7})
  await a.call('agentSend',question())
  give(single(scan))
  const photo=await a.call('agentScan',{source:'She go home.',request:id(),confirmed:true})
  assert.equal(photo.records.length,1)
  const plan=await a.call('agentSheetDay')
  give(single(quiz),single(verdict))
  const r=await a.call('agentSheetQuiz',{grade:7,today:plan.today,request:id(),prompt:'只考今天英语，一道题'})
  assert.equal(r.count,1)
  assert.equal(r.item.fromChat,true)
  const wrong=r.item.prompt.match(/([ABC])\. in$/m)[1]
  await a.call('agentSheetAnswer',{sheet:r.sheet,version:r.version,index:0,request:id(),value:wrong})
  assert.ok((await a.call('agentNotebook')).tracks.length>=1)
  assert.equal(personal.length,4)
  assert.ok(personal.every(([secret,b])=>secret===k&&!JSON.stringify(b).includes(k)))
  assert.equal(calls.length,0)
  assert.equal((await stats()).calls,0)
  assert.equal((await app.db.tx(q=>q.one('SELECT count(*)::int AS n FROM solo_personal_calls WHERE tokens IS NOT NULL'))).n,4)
  assert.ok(!(await a.state()).orders.some(o=>o.status==='granted'))
})

test('个人密钥 · 两个账号隔离，切换、失败与删除不改官方账单，过期后允许自带',async t=>{
  const {user,calls,give,stats,personal,advance}=await lab(t)
  const a=await user(),b=await user('other'),ka=key(),kb=key()
  await a.pay()
  await update(a,'save',0,ka)
  assert.equal((await b.state()).modelAccess.configured,false)
  await assert.rejects(b.call('agentSend',question()),{status:403})
  await update(b,'save',0,kb)
  await Promise.all([a.call('agentSend',question()),b.call('agentSend',question())])
  assert.deepEqual(new Set(personal.map(x=>x[0])),new Set([ka,kb]))
  assert.equal((await stats()).calls,0)
  give(false)
  await assert.rejects(a.call('agentSend',question()),e=>e.status===502&&!e.message.includes(ka))
  assert.equal(calls.length,0)
  await update(a,'official',1)
  await a.call('agentSend',question())
  assert.equal(calls.length,1)
  assert.equal((await stats()).calls,1)
  await update(a,'personal',2)
  await a.call('agentSend',question())
  assert.equal((await a.state()).aiBalance.calls,1)
  advance(31*day)
  await a.renew()
  assert.equal((await a.state()).period,null)
  await a.call('agentSend',question())
  await update(a,'remove',3)
  assert.equal((await a.state()).modelAccess.configured,false)
  await assert.rejects(a.call('agentSend',question()),{status:403})
  assert.equal(calls.length,1)
})

test('个人密钥 · 拒绝伪造字段、旧版本、错误 Key 与跨账号密文替换，不向官方回退',async t=>{
  const {user,app,solo,calls}=await lab(t)
  const a=await user(),b=await user('other')
  const k=key()
  await update(a,'save',0,k)
  await update(b,'save',0,key())
  await assert.rejects(update(a,'save',0,key()),{status:409})
  await assert.rejects(update(a,'save',1,'deny-'+k),e=>e.status===422&&!e.message.includes(k))
  await assert.rejects(a.call('agentModel',{key:k,action:'save',revision:1,confirmed:true,baseUrl:'https://example.invalid/'}),{status:422})
  await assert.rejects(a.call('agentModel',{action:'remove',revision:1}),{status:422})
  await assert.rejects(solo.run('agentSend',question(),{...a.ref(),modelRevision:'0'}),{status:409})
  const sa=await a.state(),sb=await b.state()
  assert.equal(sa.modelAccess.hint,k.slice(-4))
  await app.db.tx(q=>q.run('UPDATE solo_model_access SET encrypted=(SELECT encrypted FROM solo_model_access WHERE student=$1) WHERE student=$2',sb.actor,sa.actor))
  await assert.rejects(a.call('agentSend',question()),{status:502})
  assert.equal(calls.length,0)
})
test('个人密钥 · 调用期间更换设置丢弃旧响应，运营停用后不可调用',async t=>{
  const {user,personal,app,give,calls}=await lab(t)
  const a=await user(),gate=Promise.withResolvers()
  await update(a,'save',0,key())
  give(gate.promise)
  const first=a.call('agentSend',question())
  for(let i=0;i<500&&!personal.length;i++)await new Promise(r=>setTimeout(r,5))
  assert.equal(personal.length,1)
  await assert.rejects(a.call('agentSend',question()),{status:429})
  await update(a,'save',1,key())
  gate.resolve(packet('stale'))
  await assert.rejects(first,{status:409})
  await app.db.tx(q=>q.run('UPDATE solo_policy SET enabled=false'))
  await assert.rejects(a.call('agentSend',question()),{status:429})
  assert.equal(personal.length,1)
  assert.equal(calls.length,0)
})
test('个人密钥 · 桌面重启沿用主密钥，公网无配置不自动生成',async t=>{
  const tmp=await mkdtemp(join(tmpdir(),'dt-key-test-'))
  t.after(()=>rm(tmp,{recursive:true,force:true}))
  const desktop={dir:join(tmp,'pg'),desktop:true,configured:null}
  const master=await secretFor(desktop)
  assert.equal(master.length,32)
  assert.deepEqual(await secretFor(desktop),master)
  assert.equal(await secretFor({...desktop,desktop:false}),null)
  await assert.rejects(secretFor({configured:'short'}))
})

test('个人密钥 · 注册自带模式不生成订单，跨天变式题只走个人模型，切回官方再购买',async t=>{
  const {user,app,advance,calls,personal,give}=await lab(t)
  const a=await user('myark',{modelPlan:'personal'})
  assert.equal((await a.state()).orders.length,0)
  assert.equal((await app.call('signupOptions')).keySetup,true)
  await assert.rejects(a.call('agentSend',question()),{status:403})
  await update(a,'save',0,key())
  give(single({...scan,skill:'时间介词',prompt:'It starts ___ Friday.',answer:'at',key:'on',why:'具体日期用 on。',point:'other'}))
  await a.call('agentScan',{source:'It starts ___ Friday.',confirmed:true,request:id()})
  advance(day);await a.renew()
  give(single({id:1,stem:'She has her piano lesson ___ nine in the evening.',correct:'at',wrong1:'on',wrong2:'in'}),single(verdict))
  const plan=await a.call('agentSheetPlan')
  assert.equal(plan.checkedCount,1)
  assert.equal(personal.length,3)
  assert.equal(calls.length,0)
  await update(a,'official',1)
  assert.equal((await a.state()).orders.length,0)
  await a.call('order',{request:id(),sku:'solo',quantity:1,amount:990})
  await a.pay()
  await a.call('agentSend',question())
  assert.equal(calls.length,1)
})
test('个人密钥 · 未启用密钥存储时拒绝保存和跳过购买，仍可按原流程下单',async t=>{
  const {user,app}=await setup(t)
  assert.equal((await app.call('signupOptions')).keySetup,false)
  await assert.rejects(user('noStore',{modelPlan:'personal'}),{status:503})
  const a=await user('noStore')
  await assert.rejects(update(a,'save',0,key()),{status:503})
  assert.equal((await a.state()).orders[0].amount,990)
})

test('个人密钥 · 真实方舟适配器路径固定，拦截网络核对鉴权头与请求体边界',async t=>{
  const seen=[],k=key()
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    seen.push({url,opts})
    return {ok:true,json:async()=>packet('OK')}
  })
  const {user,calls}=await setup(t,false,null,{master:randomBytes(32)})
  const a=await user('direct',{modelPlan:'personal'})
  await update(a,'save',0,k)
  await a.call('agentSend',question())
  assert.equal(seen.length,2)
  for(const {url,opts} of seen){
    assert.equal(url,'https://ark.cn-beijing.volces.com/api/v3/chat/completions')
    assert.equal(opts.redirect,'error')
    assert.equal(opts.headers.Authorization,'Bearer '+k)
    assert.ok(!opts.body.includes(k)&&!opts.body.includes('通州区'))
  }
  assert.equal(calls.length,0)
})
test('个人密钥 · 纯自带模式不开通官方订单、不允许虚假购买',async t=>{
  const {user}=await setup(t,true,null,{send:null,master:randomBytes(32),provider:()=>async()=>packet('OK')})
  const a=await user()
  assert.equal((await a.state()).orders.length,0)
  await assert.rejects(a.call('order',{request:id(),sku:'solo',amount:990}),{status:503})
  await update(a,'save',0,key())
  await assert.rejects(update(a,'official',1),{status:503})
  await a.call('agentSend',question())
  assert.equal((await a.state()).modelAccess.mode,'personal')
})
