import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setup,response} from './sheet-fixture.mjs'
import {id} from '../db.mjs'
import {classify,scopeOf} from '../agent/scan.mjs'
import {languageItems} from '../agent/review-material.mjs'
import {pointOf} from '../agent/transfer-bank.mjs'
import {replay} from '../agent/transfer.mjs'
const record=(point='third',prompt='He __ home every day.')=>({no:'1',point,prompt,skill:'动词',signal:'cross',clear:true,answer:'go',key:'goes',why:'第三人称单数。',proof:'老师打叉。',example:'He goes home every day.'})
const data=(kid,subject='英语')=>({request:id(),student:kid.actor,grade:kid.grade,confirmed:true,subject,source:'我写了 go，老师批错，He __ home every day.'})
const allow=(s,kid=s.a,scans=true)=>s.call(s.f.parent,'agentSettings',{student:kid.actor,enabled:true,trust:false,ai:false,scans})
const model=items=>async()=>response(items)
async function open(s,who=s.a){
  const p=await s.act('Plan',{},who)
  assert.ok(p.daily.ticket)
  const v=await s.act('Preview',p.daily,who)
  assert.equal(v.answer,undefined)
  return s.act('Start',{key:v.key,ticket:v.ticket,request:id()},who)
}
async function answer(s,r,wrong=false){
  const q=languageItems.find(x=>x.prompt===r.item.prompt)
  assert.ok(q)
  return s.act(r.formal?'Finish':'Answer',s.write(r,{confirm:true,value:wrong?(q.answer==='A'?'B':'A'):q.answer}))
}
test('实卷 · 语言练习和复测隔离，分类不跨科，无批注、模糊、作文和答案矛盾待复核',()=>{
  assert.equal(languageItems.length,63)
  assert.equal(new Set(languageItems.map(x=>x.prompt)).size,63)
  for(const q of languageItems)assert.ok(pointOf(q)&&q.why&&q.prompt.includes(q.answer+'. '))
  assert.ok(!scopeOf(4,'数学').balance)
  const read=(v,sub='英语')=>classify([v],sub,7,'text')[0]
  assert.equal(read({...record(),clear:false}).status,'pending')
  assert.equal(read({...record(),signal:'compare'}).status,'pending')
  assert.equal(read({...record(),answer:'goes'}).status,'pending')
  assert.equal(read({...record(),point:'writeZh'},'语文').status,'pending')
  assert.equal(read(record(),'数学').unknown,true)
  assert.equal(read({...record(),prompt:'12×13=',answer:'155',key:'156',signal:'compare'},'数学').status,'miss')
})
test('实卷 · 每人授权、预览确认、家长代传、重复防扣费、三科错题和原题隐私',async t=>{
  let calls=0
  const s=await setup(t,{send:async body=>{
    calls++
    assert.ok(!JSON.stringify(body).includes(s.a.actor))
    return response([record(),{...record('past','Yesterday I __.'),clear:false},record('other','Other item')])
  }})
  const {call,a,b,f}=s,req=data(a)
  await assert.rejects(call(a,'agentScan',req),{status:403})
  await allow(s)
  await assert.rejects(call(b,'agentScan',req),{status:403})
  await assert.rejects(call(a,'agentScan',{...req,confirmed:false}),{status:422})
  await assert.rejects(call(f.other.parent,'agentScan',req),{status:403})
  const scan=await call(f.parent,'agentScan',req)
  assert.equal(scan.records.length,3)
  assert.ok((await call(a,'agentScan',{...req,request:id()})).reused)
  assert.equal(calls,1)
  const v=await call(a,'agentNotebook')
  assert.equal(v.entries.length,3)
  assert.equal(v.summary.pending,1)
  assert.equal(v.tracks.length,2)
  assert.equal((await call(b,'agentNotebook')).entries.length,0)
  assert.equal((await call(f.parent,'agentNotebook',{student:a.actor,subject:'数学'})).entries.length,0)
  await call(f.parent,'agentRuling',{student:a.actor,request:id(),ref:req.request,part:'scan',index:0,revision:0,verdict:'pass',reason:'识别错误'})
  assert.equal((await call(a,'agentNotebook')).tracks.length,1)
  await allow(s,a,false)
  await assert.rejects(call(a,'agentScan',req),{status:403})
})
test('实卷 · 真实错因跨科小卷，三天阈值、七天复测、重复提交和一次性学习豆',async t=>{
  const s=await setup(t,{send:async body=>model([JSON.parse(body.messages[1].content[0].text).科目==='英语'?record():
    {...record('evidenceZh','哪句话支持作者的判断？'),answer:'甲',key:'乙',skill:'找依据'}])()})
  const {f,a,act,call,write}=s
  await allow(s)
  await f.app.db.tx(q=>q.run('UPDATE family_mastery_rule SET goal=3'))
  await call(a,'agentScan',data(a))
  await call(a,'agentScan',data(a,'语文'))
  await f.app.db.tx(q=>q.run('UPDATE family_mastery_rule SET goal=2'))
  for(let i=1;i<=3;i++){
    await f.advance(f.day)
    let r=await open(s)
    assert.equal(r.count,2)
    r=await answer(s,r)
    assert.equal(r.index,1)
    assert.equal((await answer(s,r)).score,20)
    const book=await call(a,'agentNotebook')
    assert.ok(book.tracks.every(x=>x.streak===i&&x.goal===3))
    assert.equal((await act('Plan')).daily.ticket,undefined)
  }
  await f.advance(7*f.day)
  const x=await open(s)
  assert.ok(x.formal)
  await assert.rejects(call(a,'agentScan',data(a)),{status:423})
  const value=languageItems.find(v=>v.prompt===x.item.prompt).answer
  const cmd=write(x,{value,confirm:true})
  await act('Finish',cmd);await act('Finish',cmd)
  const v=await call(a,'agentNotebook')
  assert.equal(v.tracks.filter(x=>x.awarded).length,1)
  assert.equal((await f.ledger()).balance,1)
  assert.ok((await a.state()).wallets.some(x=>x.product==='mastery'&&x.delta===1))
  await f.advance(f.day)
  await answer(s,await open(s),true)
  assert.equal((await f.ledger()).balance,1)
  assert.equal((await call(a,'agentNotebook')).tracks.find(x=>x.phase==='practice').goal,2)
})
test('实卷 · 未获授权不扣费，撤销期间在途响应不入本，原图不入库',async t=>{
  const wait=Promise.withResolvers(),sent=Promise.withResolvers()
  const s=await setup(t,{send:async()=>{sent.resolve();await wait.promise;return response([record()])}})
  await allow(s)
  const scan=s.call(s.a,'agentScan',data(s.a))
  await sent.promise
  try{await allow(s,s.a,false)}finally{wait.resolve()}
  await assert.rejects(scan,{status:403})
  assert.equal((await s.call(s.a,'agentNotebook')).entries.length,0)
  assert.equal((await s.f.ledger()).charges,1)
})

test('实卷 · BOS 仅本机运营人员能读写掌握天数，拒绝越界和过期版本',async t=>{
  const {mkdtemp,writeFile,unlink,rmdir}=await import('node:fs/promises')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const {makeOperator}=await import('../../../bos/server/auth.mjs')
  const {createBos}=await import('../../../bos/server/index.mjs')
  const {f}=await setup(t)
  const dir=await mkdtemp(join(tmpdir(),'goal-')),file=join(dir,'ops.json'),password=id()
  await writeFile(file,JSON.stringify({enabled:true,operators:[await makeOperator('admin',password,true)]}))
  const bos=await createBos({db:f.app.db,file,localTutor:true,mastery:true,now:f.now})
  try{
    const sid=await bos.signIn({login:'admin',password})
    let stamp=''
    const go=(route,b,status=200,session=sid)=>bos.handle({sid:session,req:{method:'POST',headers:{host:'localhost',origin:'http://localhost','content-type':'application/json','x-session-stamp':stamp}},
      res:{},p:'/bos/api/'+route,body:async()=>b,json:(s,v)=>({s,v})}).then(({s,v})=>{assert.equal(s,status,JSON.stringify(v));return v})
    const a=await go('access',{})
    stamp=a.stamp
    assert.equal(a.mastery,true)
    await go('mastery',{action:'status'},403,f.parent.sid)
    const v=await go('mastery',{action:'status'})
    assert.equal(v.goal,2)
    const b={action:'update',goal:4,revision:v.revision,confirmed:true}
    await go('mastery',{...b,goal:6},422)
    assert.equal((await go('mastery',b)).goal,4)
    await go('mastery',b,409)
    assert.equal((await go('mastery',{action:'status'})).goal,4)
  }finally{await bos.close();await unlink(file);await rmdir(dir)}
})

test('实卷 · 拍照答对不能证明独立完成，日练不照抄上传的原题',()=>{
  const day=86400000,at=Date.UTC(2026,9,6,2)
  const first=languageItems.find(t=>t.point==='third')
  const miss={id:'source',part:'scan',status:'miss',code:'third',prompt:first.prompt,at,goal:2,fresh:true}
  const pass={...miss,id:'second',prompt:'A different example',status:'pass',at:at+day}
  const plan=replay({space:id(),actor:id(),grade:7,now:at+2*day},{rows:[miss,pass],seen:new Set()})
  assert.equal(plan.tracks[0].streak,0)
  assert.equal(plan.offer.item.point,'third')
  assert.notEqual(plan.offer.item.prompt,first.prompt)
})

test('实卷 · 四则计算只认完整整数题，换数不照搬，答案可逆算，复测独立留题',async()=>{
  const {arithmetic,parallelCalculations}=await import('../agent/calculation.mjs')
  const {dailyPool}=await import('../agent/paper-plan.mjs')
  for(const exp of ['11÷0','3÷2','设 x=3','9+2=10','3+2×5','1.4×7','3×4米','4/7'])assert.equal(arithmetic(exp),null)
  for(const [prompt,key,point] of [['17+28=',45,'intAdd'],['16−9',7,'intSub'],['12×13=',156,'intMul'],['48÷6=',8,'intDiv']]){
    const [v]=classify([{...record('other',prompt),answer:String(key+1),key:String(key),signal:'compare'}],'数学',3,'photo')
    assert.equal(v.status,'miss')
    assert.equal(v.code,point)
    const available=parallelCalculations(point,new Set(),prompt)
    assert.ok(available.filter(x=>!x.reserved).length>=5&&available.filter(x=>x.reserved).length>=2)
    assert.equal(new Set(available.map(x=>x.shape)).size,available.length)
    for(const x of available){
      assert.notEqual(arithmetic(x.prompt).identity,arithmetic(prompt).identity)
      assert.equal(arithmetic(x.prompt).key,x.answer)
    }
    for(const phase of ['waiting','retest','mastered']){
      assert.equal(dailyPool([{pool:available}],{tracks:[{code:point,phase}]},true)[0].pool.length,0)
    }
  }
})

test('拍题 · 混合学科无批注也能核对，空白只提示，坐标必须在本页内',()=>{
  const fields={...record(),visibility:'legible',kind:'objective',verdict:'wrong',signal:'compare',confidence:'high',subject:'英语',box:[.1,.11,.8,.2]}
  const classifyPage=v=>classify(v,'自动',7,'photo')
  const v=classifyPage([fields,{...fields,prompt:'12×13=___',answer:'155',key:'156',subject:'数学',point:'other',box:[0,0,1800,33]},
    {...fields,prompt:'3x-5=10',answer:'',key:'5',why:'x=5',point:'balance',subject:'数学',signal:'blank'},
    {...fields,subject:'语文',prompt:'阅读理解',point:'mainZh',kind:'open'}])
  assert.deepEqual(v.map(t=>t.status),['miss','miss','guide','pending'])
  assert.deepEqual(v[0].box,[100,110,800,200])
  assert.equal(v[1].box,null)
  assert.equal(v[1].code,'intMul')
  assert.equal(v[2].key,'')
  assert.ok(!v[2].why.includes('x=5'))
  assert.equal(classifyPage([{...fields,confidence:'low'}])[0].status,'pending')
  assert.equal(classifyPage([{...fields,visibility:'blurred'}])[0].status,'pending')
  assert.equal(classifyPage([{...fields,subject:'其他'}])[0].status,'pending')
  assert.equal(classifyPage([{...fields,verdict:'right',answer:'goes'}])[0].status,'pass')
  assert.equal(classifyPage(Array.from({length:23},(_,i)=>({...fields,prompt:'Text '+i}))).length,20)
})
test('拍题 · 登录学籍决定归属，按题收错，疑问不扣分，跨人引用和授权撤回被拒绝',async t=>{
  const s=await setup(t,{send:async body=>{
    const meta=JSON.parse(body.messages[1].content[0].text)
    assert.equal(meta.年级,7)
    assert.ok(meta.考点表['英语'].third&&meta.考点表['数学'].balance)
    return response([{...record(),subject:'英语'},{...record('balance','x + 3 = 4'),subject:'数学',signal:'blank',answer:''}])
  }})
  await allow(s);await allow(s,s.b)
  const cmd={request:id(),confirmed:true,source:'mixed homework'}
  const v=await s.call(s.a,'agentScan',cmd)
  assert.deepEqual(v.records.map(r=>r.status),['miss','guide'])
  const book=await s.call(s.a,'agentNotebook')
  assert.equal(book.entries.length,1)
  assert.equal(book.summary.pending,0)
  assert.equal(book.tracks[0].subject,'英语')
  const ref={request:id(),scan:v.request,index:1,chat:'',text:'第一步？'}
  await assert.rejects(s.call(s.b,'agentSend',ref),{status:403})
  await assert.rejects(s.call(s.a,'agentScan',{...cmd,grade:4}),{status:403})
  await allow(s,s.a,false)
  await assert.rejects(s.call(s.a,'agentSend',ref),{status:403})
})

test('拍题 · 同一会话直接追问原卷不同科目，保留原答，空题不报结果',async t=>{
  const seen=[]
  const s=await setup(t,{native:async b=>{seen.push(b);return {chat:'scanpractice',turn:id(),status:'running'}},
    send:model([{...record(),subject:'英语'},{...record('balance','3x - 5 = 10'),subject:'数学',signal:'blank',answer:'',key:'5',why:'x=5'}])})
  await allow(s)
  const {request:scan}=await s.call(s.a,'agentScan',{request:id(),confirmed:true,source:'mixed exercise'})
  const ask=(index,chat='')=>s.call(s.a,'agentSend',{chat,scan,index,text:'我应该怎样想？',request:id(),version:0})
  const first=await ask(0)
  assert.match(seen.at(-1).text,/He __ home/)
  assert.match(seen.at(-1).guide,/英语专科家庭教师/)
  assert.match(seen.at(-1).guide,/学生作答":"go"/)
  assert.doesNotMatch(seen.at(-1).guide,/本题未作答/)
  await ask(1,first.chat)
  assert.match(seen.at(-1).guide,/数学专科家庭教师/)
  assert.match(seen.at(-1).guide,/本题未作答/)
  assert.doesNotMatch(seen.at(-1).guide,/x=5/)
})
