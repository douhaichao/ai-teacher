import {test} from 'node:test'
import assert from 'node:assert/strict'
import {id} from '../db.mjs'
import {scenario} from './transfer-fixture.mjs'
import {clusters,pointOf,variants,matched} from '../agent/transfer-bank.mjs'
import {bank} from '../agent/math-bank.mjs'
import {report,replay} from '../agent/transfer.mjs'
import {firstWriting} from '../study/reading-recall.mjs'

test('R3 · 八种评分任务、未见题耗尽不算通过，近五次重复失分优先',()=>{
  assert.equal(variants.length,48)
  const all=bank.concat(variants)
  assert.equal(new Set(all.map(t=>t.prompt)).size,all.length)
  for(const t of all)assert.equal(clusters[pointOf(t)][0],t.skill)
  for(const code of Object.keys(clusters)){
    const rows=matched(code,new Set())
    assert.ok(rows.filter(t=>t.reserved).length>=2)
    assert.ok(rows.filter(t=>!t.reserved).length>=4)
  }
  const day=86400000
  const row=(d,code,status='miss')=>({id:code+d,at:d*day,code,status,fresh:true})
  const rows=[row(0,'balance'),row(1,'locate'),row(2,'locate'),row(2,'balance','pass'),row(2,'balance','pass')]
  const run=(now,seen=new Set())=>replay({now:now*day},{rows,seen})
  assert.equal(run(3).offer.target.code,'locate')
  rows.push(row(3,'balance','pass'))
  const v=run(10,new Set(all.map(t=>t.shape)))
  assert.equal(v.offer,undefined)
  assert.equal(v.tracks[0].phase,'retest')
  assert.equal(report(v,10).summary.gap,1)
  assert.equal(report(v,10).summary.tested,0)
})
test('R3 · 七天换题独立检验、14 天停练、复发只重开一次',async t=>{
  const {path,notebook,parent,issue,act,write,call,a,b,submit,dates,f}=await scenario(t)
  const {code}=await path()
  const x=await issue('retest')
  await assert.rejects(act('Help',write(x)),{status:423})
  await assert.rejects(notebook(),{status:423})
  await assert.rejects(call(a,'agentHome'),{status:423})
  assert.ok(!(JSON.stringify(await parent())).includes(x.item.prompt))
  await submit(x)
  const v=await parent()
  assert.equal(v.tracks[0].phase,'mastered')
  assert.equal(v.summary.tested,1)
  assert.equal(v.summary.passed,1)
  assert.equal((await notebook(b)).entries.length,0)
  for(let i=1;i<=14;i++){
    await dates()
    const p=await act('Plan')
    assert.equal(p.daily.ticket,undefined)
    assert.equal((await notebook()).tracks[0].phase,'mastered')
  }
  await dates()
  const work=await f.assign(a)
  await f.act(a,work,'submit','-999')
  assert.equal((await notebook()).tracks[0].code,code)
  const again=await notebook()
  assert.equal(again.tracks.length,1)
  assert.equal(again.tracks[0].phase,'practice')
  assert.equal(again.tracks[0].streak,0)
  const task=await f.task(a,work)
  const value=Number(task.questions[0].prompt.match(/\d+/)[0])
  await f.act(a,work,'submit',String(value))
  await dates()
  assert.equal((await notebook()).tracks[0].phase,'practice')
  assert.equal((await act('Plan')).daily.review,'practice')
})
test('R3 · D12 补考，缺席不计错，复测失分从零开始',async t=>{
  const {path,dates,parent,submit,issue}=await scenario(t)
  await path()
  await dates(2)
  const v=await parent()
  assert.equal(v.summary.absent,1)
  assert.equal(v.summary.tested,0)
  await submit(await issue('retest'),{value:'-9999'})
  const u=await parent()
  assert.equal(u.summary.tested,1)
  assert.equal(u.summary.passed,0)
  assert.equal(u.tracks[0].streak,0)
  await dates()
  await issue()
})
test('R3 · 错题、跳过、待核、重放、异议改判、跨人跨年级与多余任务撤销',async t=>{
  const {act,create,call,f,a,b,issue,dates,write,notebook,parent}=await scenario(t)
  let x=await create('方程来两题')
  const cmd=write(x,{value:'-9999',work:'不确定如何移项'})
  x=await act('Answer',cmd)
  assert.equal(x.index,1)
  await act('Answer',cmd)
  await act('Answer',write(x,{skip:true}))
  const v=await notebook()
  assert.equal(v.entries.length,3)
  assert.equal(v.summary.pending,1)
  assert.equal(v.tracks.length,1)
  const e=v.entries.find(x=>x.status==='miss')
  const b1={ref:e.ref,index:0,part:'result',revision:0,reason:'请核对',request:id()}
  await assert.rejects(call(b,'agentDispute',b1),{status:404})
  await assert.rejects(call(a,'agentRuling',{...b1,verdict:'pass'}),{status:403})
  await assert.rejects(call(f.other.parent,'agentNotebook',{student:a.actor}),{status:403})
  await a.send('setGrade',{previous:7,grade:4})
  assert.equal((await notebook()).entries.length,0)
  await a.send('setGrade',{previous:4,grade:7})
  await dates()
  const open=await issue()
  await act('Pause',write(open))
  await call(a,'agentDispute',b1)
  await call(a,'agentDispute',b1)
  const decision={...b1,student:a.actor,request:id(),revision:1,verdict:'pass',reason:'同意等价解'}
  await call(f.parent,'agentRuling',decision)
  await call(f.parent,'agentRuling',decision)
  await assert.rejects(call(f.parent,'agentRuling',{...decision,request:id(),revision:0}),{status:409})
  await assert.rejects(act('View',{sheet:open.sheet}),{status:404})
  assert.equal((await act('View',{sheet:x.sheet})).score,10)
  assert.equal((await parent()).tracks.length,0)
  assert.equal((await parent()).summary.pending,1)
  assert.equal((await f.app.db.tx(q=>q.all('SELECT revision FROM family_rulings'))).length,2)
})
test('R3 · 主观题按点复核，不让未判的第二点变成错误',()=>{
  const w={points:[{},{}],rounds:[{result:'needs_review',items:[{hit:true},{hit:false}]}]}
  assert.equal(firstWriting({writing:w}),null)
  w.rulings={0:{verdict:'pass'}}
  assert.deepEqual(firstWriting({writing:w}).items.map(x=>x.hit),[true,undefined])
  w.rulings[1]={verdict:'miss'}
  assert.deepEqual(firstWriting({writing:w}).items.map(x=>x.hit),[true,false])
  assert.equal(firstWriting({writing:w,lesson_help:true}),null)
})

test('R3 · 首次换题后改判原错，回放历史不保留过时复测，也不丢原卷',async t=>{
  const {path,issue,submit,call,f,a,act,parent}=await scenario(t)
  const {q}=await path()
  const check=await issue('retest')
  await submit(check,{value:'-9999'})
  assert.equal((await parent()).summary.tested,1)
  await call(f.parent,'agentRuling',{student:a.actor,request:id(),ref:q.sheet,index:q.index,part:'result',
    revision:0,verdict:'pass',reason:'改判首答'})
  const v=await parent()
  assert.equal(v.tracks.length,0)
  assert.equal(v.summary.tested,0)
  assert.equal((await act('View',{sheet:check.sheet})).state,'done')
})
test('R3 · 对话题卡、已复核的阅读分项和原作业失分，独立来源不串人',async t=>{
  const {f,a,b,call,notebook,parent}=await scenario(t)
  const task=await f.assign(a)
  await f.act(a,task,'submit','-100')
  const request=id(),job=id(),chat='test-card'
  const {gradeShelf}=await import('../study/reading.mjs')
  const book=Array.from(gradeShelf(7).values()).find(t=>t.id.startsWith('zh-'))
  const writing={prompt:'观点是什么？依据是什么？',points:[{code:'main',key:'观点',quote:'甲'},{code:'evidence',key:'原文依据',quote:'乙'}],
    rounds:[{answer:'观点',result:'needs_review',items:[{hit:true},{hit:false}]}]}
  await call(a,'agentOpen')
  await f.app.db.tx(async q=>{
    const {space}=await q.one('SELECT space FROM members WHERE actor=$1',a.actor)
    const args=[space,a.actor,7]
    await q.run(`INSERT INTO family_tutor_calls(space,student,grade,request,fingerprint,created,state,sample)
      VALUES($1,$2,$3,$4,'sample',$5,'completed',true)`,...args,request,f.now())
    await q.run('INSERT INTO family_tutor_threads(space,student,grade,chat,card,updated) VALUES($1,$2,$3,$4,$5,$6)',
      ...args,chat,JSON.stringify({request,help:false,started:f.now()}),f.now())
    await q.run(`INSERT INTO reader_jobs(space,student,grade,job,creator,request,fingerprint,scheduled,book,edition,first_page,last_page,reached,
      created,updated,finished,submitted,quiz,answers,task,writing) VALUES($1,$2,$3,$4,$5,$6,'synthetic',1,$7,$8,1,1,1,
      $9,$9,$9,$9,'[]','[]',$10,$11)`,...args,job,f.parent.actor,id(),book.id,book.version,f.now(),task,JSON.stringify(writing))
  })
  for(const choice of [0,1])await call(a,'agentCard',{chat,request,choice})
  const entries=(await notebook()).entries
  assert.equal(entries.filter(x=>x.part==='card').length,1)
  assert.equal(entries.filter(x=>x.part==='task').length,1)
  assert.equal(entries.filter(x=>x.part==='reading'&&x.status==='pending').length,2)
  for(const [part,ref] of [['card',request],['reading',job]]){
    await call(f.parent,'agentRuling',{student:a.actor,part,ref,index:0,revision:0,verdict:'pass',reason:'按项认可',request:id()})
  }
  const v=await parent()
  assert.equal(v.tracks.length,1)
  assert.equal(v.tracks[0].code,'locate')
  assert.equal(v.summary.pending,1)
  assert.equal((await notebook(b)).entries.length,0)
})
test('R3 · 迟到的模型批改不能覆盖家长刚确认的失分点，复练要求写步骤',async t=>{
  const {response}=await import('./sheet-fixture.mjs')
  const wait=Promise.withResolvers(),called=Promise.withResolvers()
  const {f,a,call,create,submit,issue,dates,parent}=await scenario(t,{send:async()=>{
    called.resolve()
    await wait.promise
    return response([{n:0,score:2,evidence:'先计算',comment:'正确'}])
  }})
  const r=await create('方程一题')
  const end=submit(r,{work:'先计算'})
  await called.promise
  try{
    await call(f.parent,'agentRuling',{student:a.actor,part:'steps',ref:r.sheet,index:0,revision:0,verdict:'miss',reason:'缺少代入步骤',request:id()})
  }finally{wait.resolve()}
  const done=await end
  assert.equal(done.graded[0].steps.verdict,'miss')
  assert.equal(done.graded[0].process,undefined)
  assert.equal(done.score,10)
  const v=await parent()
  assert.ok(v.tracks[0].code.endsWith('.steps'))
  await dates()
  const follow=await issue()
  assert.ok(follow.showSteps)
  await assert.rejects(submit(follow),{status:422})
})
