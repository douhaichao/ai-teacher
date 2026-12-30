import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fixture} from './tutor-fixture.mjs'
import {mathGroup} from '../authoring/math.mjs'
import {content} from '../learning.mjs'
import {inspectGroup} from '../study/release.mjs'
import {id,day} from '../db.mjs'
import {cardOf,stepBranch} from '../study/cards.mjs'
import {replay,personalizedPlan} from '../study/personalized.mjs'
import {followRows} from '../../../frontend/web/follow.mjs'
import {setupStudy} from '../study/index.mjs'

const groups=[4,7].map(n=>mathGroup('G'+n+'-M1',47))
function extra(grade,n,i,j){
  const {items}=mathGroup('G'+grade+'-M1',90+n)
  const part=x=>({prompt:x.prompt,answer:x.answer,explanation:x.reason})
  return {grade,...content({id:'g'+grade+'-math-'+n,title:'独立练习 '+n,subject:'数学',questions:[
    {...part(items[i]),kind:'number',skill:grade===4?'小数位值':'绝对值',repeat:part(items[j])}
  ]},true)}
}
async function lab(t,disk=false,model=null){
  const path=mkdtempSync(join(tmpdir(),'s5-study-'))
  const study={model,personalized:true,release:join(path,'release.json')}
  t.after(()=>rmSync(path,{recursive:true,force:true}))
  const f=await fixture(t,{study,enabled:false,disk,second:true,extras:[4,7].flatMap(g=>[extra(g,4,0,4),extra(g,5,2,4),extra(g,6,1,5)])})
  model?.spaces.add(f.parent.space)
  const grants=groups.map(g=>({...g,approvedHash:inspectGroup(g).watermark,state:'active',license:'SYNTHETIC TEST ONLY',
    reviewer:'TEST',publisher:'TEST',from:0,until:null,spaces:[f.parent.space]}))
  writeFileSync(study.release,JSON.stringify({generation:1,groups:grants}))
  const packet=async(k,key)=>({id:key,index:0,repeat:false,previous:(await f.task(k,key)).progress[0]?.event??null})
  const answer=(grade,n,i)=>mathGroup('G'+grade+'-M1',90+n).items[i].answer
  return {f,packet,answer,study}
}
test('S5 两名学生分步追问、只换一个动作、订正、一次短迁移，七天新题核验与家长反馈',async t=>{
  const {f,packet,answer}=await lab(t)
  const initial=await f.ledger()
  for(const [pos,k] of f.kids.entries()){
    const key=await f.assign(k,4),grade=k.grade
    const report=async()=>(await f.report(k)).follow
    const target=async()=>(await k.send('followToday')).focus
    await f.act(k,key,'submit','888')
    assert.equal((await target()).strengthen,false)
    assert.equal((await target()).mode,'check')
    assert.equal((await f.report(k)).plan.focus.preview,undefined)
    const b=await packet(k,key),h=await k.send('stepHint',b)
    assert.equal(h.card.code,'G'+grade+'-M1')
    assert.ok(!h.card.correct&&!h.card.answer)
    await assert.rejects(f.other.kids[0].send('coachReply',{...b,choice:1}))
    const first=await k.send('coachReply',{...b,choice:-1})
    assert.equal(first.visual,pos?'line':'grid')
    assert.equal(first.canChange,true)
    const alt=await k.send('coachChange',b)
    assert.equal(alt.action,pos?'ordered-columns':'place-table')
    assert.deepEqual(await k.send('coachChange',b),alt)
    assert.ok(!alt.canChange)
    await f.act(k,key,'submit',answer(grade,4,0))
    assert.equal((await target()).mode,'wait')
    await assert.rejects(k.send('coachChange',b),{status:409})
    const post=await packet(k,key),transfer=groups[pos].items[3]
    assert.deepEqual(await k.send('coachTransfer',post),{prompt:transfer.prompt})
    const done=await k.send('coachTransfer',{...post,answer:transfer.answer})
    assert.equal(done.result,'correct')
    assert.deepEqual(await k.send('coachTransfer',post),done)
    const v=await report()
    assert.match(v.insight.parts[1][1],pos?/先后顺序/:/数位表/)
    assert.match(v.insight.parts[3][1],/仍需/)
    assert.match(v.insight.parts[4][1],/起独立复测/)
    assert.ok(v.insight.parts.length>=5)
    assert.ok(followRows(v).some(r=>r[0]==='订正'&&r[1]==='提示后订正'))
    if(!pos)assert.equal((await f.report(f.kids[1])).follow.insight,undefined)
    await f.advance(7*day-1000)
    assert.equal((await f.task(k,key)).questions[0].repeat,undefined)
    await assert.rejects(k.send('coachTransfer',post),{status:409})
    await f.advance(1000)
    const due=await target()
    assert.equal(due.mode,'due')
    assert.equal(due.actionable,true)
    const q=(await f.task(k,key)).questions[0]
    assert.ok(q.repeat&&q.repeat!==q.prompt&&!q.repeatAnswer&&q.round)
    await f.act(k,key,'submit',answer(grade,4,4),true)
    assert.equal(await target(),null)
    const finish=await report()
    assert.equal(finish.first.pass,1)
    assert.match(finish.insight.parts.at(-1)[1],/未见题已独立通过/)
    assert.equal((await f.ledger()).balance-initial.balance,20*(pos+1))
  }
})
test('S5 两题证据影响下一份小卷，过期计划自动撤销，隔离、暂停与撤权',async t=>{
  const {f,answer}=await lab(t)
  const [k]=f.kids,student=k.actor
  const preview=()=>f.parent.send('paperPreview',{student})
  await f.parent.send('paperSettings',{student,mode:'confirm',grade:4,revision:null,confirmed:true,subjects:['数学'],minutes:15})
  for(const n of [4,5,6]){
    const {version,options}=await f.parent.send('lessonOverview',{student})
    const o=options.find(x=>x.pack==='g4-math-'+n)
    await f.parent.send('lessonConfirm',{subject:'数学',key:o.key,student,version,confirmed:true})
  }
  const {version,lessons}=await k.send('lessonOverview')
  await k.send('lessonChoose',{version,selected:lessons.map(x=>x.id)})
  const keys=[]
  for(const [n,i] of [[4,0],[5,2]]){
    const key=await f.assign(k,n)
    keys.push(key)
    await f.advance(1000)
    await f.act(k,key,'submit','999')
    await f.advance(1000)
    await f.act(k,key,'submit',answer(4,n,i))
  }
  const active=await preview()
  assert.equal(active.items[0]?.priority,1,JSON.stringify(active.skipped))
  assert.equal((await k.send('followToday')).focus.strengthen,true)
  const report=await f.report(k)
  assert.ok(report.plan.focus.preview,JSON.stringify(report.plan.focus))
  const token=report.plan.focus.preview.token
  await f.parent.send('studyPreference',{student,paused:true})
  assert.equal((await k.send('followToday')).focus,null)
  await f.parent.send('studyPreference',{student,paused:false})
  f.update(x=>x.pack==='g4-math-4'?{...x,state:'history'}:x)
  assert.equal((await f.task(k,keys[0])).historyOnly,true)
  assert.equal((await k.send('followToday')).focus.strengthen,false)
  f.update(x=>x.pack==='g4-math-4'?{...x,state:'revoked'}:x)
  assert.equal((await k.send('followToday')).focus.strengthen,false)
  assert.equal((await preview()).items[0].priority,2)
  await assert.rejects(f.parent.send('paperConfirm',{student,version:active.version,request:id(),confirmed:true}),{status:409})
  await assert.rejects(f.parent.send('assignFocus',{student,days:30,token,confirmed:true}),{status:409})
  assert.equal((await f.ledger()).balance,40)
})
test('S5 当日连错停下，次日换一步，成人改判后旧提示不可写回',async t=>{
  const {f,packet}=await lab(t)
  const [k]=f.kids,key=await f.assign(k,4)
  await f.act(k,key,'submit','999')
  const b=await packet(k,key)
  await k.send('stepHint',b)
  await k.send('coachReply',{...b,choice:-1})
  await f.advance(2000)
  await f.act(k,key,'submit','998')
  assert.equal((await k.send('followToday')).focus.mode,'stop')
  const again=await packet(k,key)
  assert.equal((await k.send('stepHint',again)).card,undefined)
  await f.advance(day)
  assert.ok((await k.send('stepHint',again)).card)
  const next=await k.send('coachReply',{...again,choice:-1})
  assert.equal(next.action,'place-table')
  await f.act(k,key,'appeal')
  await assert.rejects(k.send('coachReply',{...again,choice:-1}),{status:409})
  assert.ok((await f.report(k)).follow.exceptions[0].review)
  await f.act(k,key,'decide','incorrect')
  assert.equal((await k.send('followToday')).focus.strengthen,false)
})

test('S5 工作日连续答错只停当日。重复、改判、待定、受助、自练、旧学段和旧复测不累计',()=>{
  const now=Date.UTC(2026,10,19,5)
  const task=(n,extra={},age=0)=>{
    const id='t'+n,at=now-age
    const e={at,action:'submit',answer:'不应进入报告',event:id,result:'incorrect',...extra}
    return {id,created:at,grade_snapshot:4,subject:'数学',questions:[{prompt:'式子'+n,skill:'乘法',history:[e]}],
      progress:{0:{...e,trouble:true}}}
  }
  const first=task(1,{},day),second=task(2)
  const plan=rows=>personalizedPlan(rows,4,now)
  assert.equal(plan([first,second]).focus.strengthen,true)
  assert.equal(plan([first,second]).focus.actionable,true)
  for(const ignored of [task(1),task(3,{assisted:true}),{...task(4),practiceOnly:true},task(5,{},31*day),
    {...task(6),grade_snapshot:7},task(7,{repeat:true}),task(8,{result:'needs_review'}),task(9,{action:'help'})]){
    const s=plan([first,ignored])
    assert.equal(s.focus.strengthen,false)
    assert.doesNotMatch(JSON.stringify(s),/不应进入报告/)
  }
  assert.equal(personalizedPlan([first,second],4,now,[],now-500).focus.strengthen,false)
  const e={event:'revise',at:now,action:'decide',result:'correct'}
  second.questions[0].history.push(e)
  second.progress[0]=e
  assert.equal(plan([first,second]).focus.strengthen,false)
  const a=task(11,{teaching:'number-line',response:'supports',assisted:true})
  assert.equal([...replay([a],4,now).values()][0].counter,true)
  assert.equal(setupStudy({personalized:true},null,null,true).personalized,false)
})
test('S5 四个阅读点双路径、摘句和解释不替代评分、无卡可退出',()=>{
  for(const grade of [4,7])for(const subject of ['语文','英语']){
    const english=subject==='英语',passage=english?grade===4?'The cup is near the door.':'I usually cook. This week I read.':'同学先把画纸铺平，再压住纸角。'
    const prompt=english?grade===4?'Where is the cup?':'What do I do this week?':'动作的目的是什么？'
    const card=cardOf({grade_snapshot:grade,course:{subject,passage,questions:[{prompt}]}},0)
    assert.equal(card.code,'G'+grade+'-'+(english?'E1':'C1'))
    const uncertain=stepBranch(card,-1,null,null,passage)
    assert.equal(uncertain.canChange,true)
    assert.ok(stepBranch(card,-1,null,null,passage,uncertain.action).changed)
    if(!english)assert.ok(!stepBranch(card,0,'未出现','自行推测',passage).counter)
    assert.equal(stepBranch(card,card.correct,passage,'说明这个动作有目的',passage).counter,true)
    assert.ok(!('answer' in uncertain))
  }
  assert.equal(cardOf({grade_snapshot:7,course:{subject:'英语',questions:[{prompt:'Where?'}]}},0),undefined)
})
test('S5 两道不同正式首错后只发一个全新专项。双端确认与重启关闭开关不动在途题、学习豆',async t=>{
  const {f,answer,study}=await lab(t,true)
  const k=f.kids[0],student=k.actor
  for(const [n,i] of [[4,0],[5,2]]){
    const {options,version}=await f.parent.send('lessonOverview',{student})
    const key=options.find(o=>o.pack==='g4-math-'+n).key
    await f.parent.send('lessonConfirm',{version,key,student,subject:'数学',confirmed:true})
    const task=await f.assign(k,n)
    await f.advance(1000)
    await f.act(k,task,'submit','888')
    await f.act(k,task,'submit',answer(4,n,i))
  }
  const {preview}= (await f.report(k)).plan.focus
  const send=()=>f.parent.send('assignFocus',{student,days:30,token:preview.token,confirmed:true})
  const [a,b]=await Promise.all([send(),send()])
  assert.equal(a.id,b.id)
  const old=await f.task(k,a.id),ledger=await f.ledger()
  assert.equal(old.questions[0].prompt,preview.prompt)
  assert.ok(!old.questions[0].repeat&&!old.questions[0].answer)
  assert.equal(ledger.balance,40)
  study.personalized=false
  await f.restart(false)
  assert.deepEqual((await f.task(k,a.id)).questions,old.questions)
  assert.deepEqual(await f.ledger(),ledger)
  study.personalized=true
  await f.restart(false)
  assert.deepEqual((await f.task(k,a.id)).questions,old.questions)
  assert.deepEqual(await f.ledger(),ledger)
})

test('S5 辨因问题的反证即时可见，首错改判后从家庭建议里移除，不改变原判计分',async t=>{
  const {f,packet}=await lab(t)
  const [k]=f.kids,key=await f.assign(k,4)
  await f.act(k,key,'submit','999')
  const b=await packet(k,key)
  await k.send('stepHint',b)
  await k.send('coachReply',{...b,choice:0})
  assert.match((await k.send('followToday')).focus.why,/小问题答对/)
  assert.match((await f.report(k)).follow.insight.parts[1][1],/撤回/)
  assert.equal((await f.ledger()).balance,0)
  await f.act(k,key,'appeal')
  await f.act(k,key,'decide','correct')
  assert.equal((await k.send('followToday')).focus,null)
  assert.equal((await f.report(k)).follow.insight,undefined)
})

test('S5 在途随堂卷跨开关重启可续答，复用确认请求与结算只产生一次奖励',async t=>{
  const {f,answer,study}=await lab(t,true)
  const [k]=f.kids,student=k.actor
  await f.parent.send('paperSettings',{student,mode:'confirm',grade:4,revision:null,confirmed:true,subjects:['数学'],minutes:15})
  const info=await f.parent.send('lessonOverview',{student})
  const key=info.options.find(x=>x.pack==='g4-math-4').key
  const lesson=await f.parent.send('lessonConfirm',{student,key,version:info.version,subject:'数学',confirmed:true})
  await k.send('lessonChoose',{version:(await k.send('lessonOverview')).version,selected:[lesson.id]})
  const preview=await f.parent.send('paperPreview',{student})
  const request={student,confirmed:true,request:id(),version:preview.version}
  const paper=await f.parent.send('paperConfirm',request)
  const first=(await k.state()).tasks[0]
  assert.equal(first.paper.id,paper.id)
  await f.act(k,first.id,'submit','999')
  study.personalized=false
  await f.restart(false)
  assert.equal((await f.parent.send('paperConfirm',request)).id,paper.id)
  assert.equal((await f.task(k,first.id)).progress[0].result,'incorrect')
  await f.act(k,first.id,'submit',answer(4,4,0))
  assert.equal((await f.ledger()).balance,20)
  study.personalized=true
  await f.restart(false)
  assert.equal((await f.task(k,first.id)).paper.id,paper.id)
  assert.equal((await f.ledger()).balance,20)
})

async function assistedLab(t,send,timeoutMs){
  const model={enabled:true,verifiedRates:true,spaces:new Set(),send,timeoutMs}
  const {f,packet,answer,study}=await lab(t,false,model)
  const policy=async(k,on)=>{
    const student=k.actor,{policy}=await f.parent.send('paperPreview',{student})
    await f.parent.send('paperSettings',{student,grade:k.grade,mode:'single',revision:policy.revision,confirmed:true,subjects:[],model:on?['数学']:[],minutes:15})
  }
  async function begin(k){
    await policy(k,true)
    const key=await f.assign(k,4)
    await f.act(k,key,'submit','888')
    const b=await packet(k,key)
    await k.send('stepHint',b)
    assert.ok((await k.send('coachReply',{...b,choice:-1})).suggest)
    return {key,b,ask:()=>k.send('coachSuggest',{...b,request:id()}),correct:()=>f.act(k,key,'submit',answer(k.grade,4,0))}
  }
  return {f,policy,begin,study}
}
function selected(input,extra={}){
  const {card,hypothesis,actions}=JSON.parse(input.messages[1].content)
  return {usage:{prompt_tokens:100,completion_tokens:20},choices:[{message:{content:JSON.stringify({card,hypothesis,action:actions[1],variant:null,...extra})}}]}
}
test('S6 双年级授权模型只选卡，重放不扣费，七日周报隔离和移窗',async t=>{
  const calls=[]
  const {f,begin}=await assistedLab(t,async input=>{calls.push(input);return selected(input)})
  for(const k of f.kids){
    const {ask,b,correct}=await begin(k)
    const s=await ask()
    assert.equal(s.path,'model')
    assert.equal(s.reply.action,k.grade===4?'place-table':'ordered-columns')
    assert.equal((await k.send('stepHint',b)).reply.byModel,true)
    assert.equal((await ask()).path,'local')
    assert.deepEqual(Object.keys(JSON.parse(calls.at(-1).messages[1].content)).sort(),['actions','card','context','hypothesis'])
    await correct()
    const v=(await f.report(k)).follow
    assert.equal(v.service.cost,600)
    assert.equal(v.service.input,100)
    assert.equal(v.service.local,0)
    assert.equal(v.week.subjects[1].corrected,1)
    assert.equal(v.week.subjects[1].assisted,1)
    assert.ok(v.week.next)
    assert.ok(followRows(v).flat().includes('学习周报'))
    assert.ok(v.week.subjects.length>=2)
  }
  assert.equal(calls.length,2)
  await f.advance(7*day)
  const v=(await f.report(f.kids[0])).follow
  assert.equal(v.week.subjects[1].attempted,0)
  assert.equal(v.week.review.due,1)
})
test('S6 撤销授权时废弃在途选卡，异常字段退回本地且保留真实用量',async t=>{
  let release,notify
  const entered=new Promise(r=>notify=r)
  const {f,begin,policy}=await assistedLab(t,async input=>{
    if(JSON.parse(input.messages[1].content).card==='G7-M1')return selected(input,{text:'free'})
    notify();return new Promise(r=>release=()=>r(selected(input)))
  })
  const [a,b]=f.kids
  const x=await begin(a),pending=x.ask()
  await entered
  await policy(a,false)
  release()
  assert.equal((await pending).path,'local')
  assert.equal((await a.send('stepHint',x.b)).reply.byModel,undefined)
  const y=await begin(b)
  assert.equal((await y.ask()).path,'local')
  await y.correct()
  const v=(await f.report(b)).follow.service
  assert.equal(v.fallback,1);assert.equal(v.local,0);assert.equal(v.cost,600)
  assert.equal((await f.report(a)).follow.service.cost,600)
})
test('S6 超时先记预留，迟到只结算不改讲法',async t=>{
  let late
  const {f,begin}=await assistedLab(t,input=>new Promise(r=>late=()=>r(selected(input))),5)
  const k=f.kids[0],x=await begin(k)
  assert.equal((await x.ask()).path,'local')
  const service=async()=>(await f.report(k)).follow.service
  assert.equal((await service()).pending,4800)
  late();await new Promise(r=>setImmediate(r))
  assert.equal((await service()).cost,600)
  assert.equal((await k.send('stepHint',x.b)).reply.byModel,undefined)
})

test('S6 四个阅读点只发送类别，跨科共用每日限额，阅读不自动复测',async t=>{
  const calls=[],model={enabled:true,spaces:new Set(),verifiedRates:true,send:async input=>{
    calls.push(input);return selected(input)
  }}
  const extras=[4,7].flatMap(grade=>['cn','en'].map(code=>{
    const en=code==='en'
    return {grade,...content({id:'g'+grade+'-'+code+'-9',subject:en?'英语':'语文',title:'测试阅读',
      passage:en?(grade===7?'We usually walk. This week we take a bus.':'My pencil is on my desk.'):'春雨落下，明明把花盆搬进屋。',
      questions:[{kind:'choice',skill:'合成阅读',prompt:en?(grade===7?'How do we travel this week?':'Where is the pencil?'):'为什么搬花盆？',
        answer:'B',options:['甲','乙','丙','丁'],explanation:'模拟讲解依据'}]},true)}
  }))
  extras.push(extra(4,4,0,4),extra(7,4,0,4))
  const f=await fixture(t,{extras,study:{model,personalized:true}})
  model.spaces.add(f.parent.space)
  for(const k of f.kids){
    const grade=k.grade
    await f.parent.send('paperSettings',{student:k.actor,mode:'single',grade,minutes:15,subjects:[],confirmed:true,model:['语文','英语','数学'],revision:null})
    for(const code of ['cn','en','math']){
      const {pack,revision}=f.grants.find(x=>x.pack==='g'+grade+'-'+code+(code==='math'?'-4':'-9'))
      const key=(await f.parent.send('practiceAssign',{students:[k.actor],request:id(),pack,revision,confirmed:true})).results[0].id
      const b={id:key,index:0,repeat:false,previous:null}
      await k.send('stepHint',b)
      const r=await k.send('coachReply',{...b,choice:-1,quote:'不应外传的摘录',link:'不应外传的解释'})
      assert.ok(r.suggest)
      const picked=await k.send('coachSuggest',{...b,request:id()})
      if(code==='math'){assert.equal(picked.path,'local');continue}
      assert.ok(picked.reply.byModel)
      assert.equal(picked.reply.action,code==='cn'?(grade===4?'intent-pair':'fact-pair'):(grade===4?'place-pair':'week-pair'))
      await f.act(k,key,'submit','A')
      await f.act(k,key,'submit','B')
    }
    const v=(await f.report(k)).follow
    assert.equal(v.service.calls,2)
    assert.equal(v.week.next,null)
    assert.deepEqual(v.week.subjects.map(x=>x.corrected),[1,0,1])
  }
  assert.equal(calls.length,4)
  assert.doesNotMatch(JSON.stringify(calls),/花盆|不应外传|pencil|bus|模拟|student|家庭/)
  await f.advance(7*day)
  for(const k of f.kids)assert.equal((await f.report(k)).follow.week.review.due,0)
})
test('S6 运营撤卡中止在途结果，停用后只保留通用提示',async t=>{
  let stop,entered
  const wait=new Promise(r=>entered=r)
  const model={enabled:true,spaces:new Set(),verifiedRates:true,send:input=>new Promise(r=>{stop=()=>r(selected(input));entered()})}
  const blockedCards=new Set()
  const f=await fixture(t,{study:{model,blockedCards,personalized:true},extras:[extra(4,4,0,4)]})
  const k=f.kids[0]
  model.spaces.add(f.parent.space)
  await f.parent.send('paperSettings',{student:k.actor,mode:'single',grade:4,minutes:15,subjects:[],confirmed:true,model:['数学'],revision:null})
  const key=await f.assign(k,4),b={id:key,index:0,repeat:false,previous:null}
  await k.send('stepHint',b)
  await k.send('coachReply',{...b,choice:-1})
  const pending=k.send('coachSuggest',{...b,request:id()})
  await wait
  blockedCards.add('G4-M1')
  stop()
  assert.equal((await pending).path,'local')
  const r=await k.send('stepHint',b)
  assert.ok(!r.card&&!r.reply)
  assert.equal((await f.report(k)).follow.service.cost,600)
})
