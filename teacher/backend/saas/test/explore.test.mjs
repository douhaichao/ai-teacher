import test from 'node:test'
import assert from 'node:assert/strict'
import {setup,packet} from './solo-fixture.mjs'
import {day,id} from '../db.mjs'
import {dailyMix} from '../agent/quiz-mix.mjs'
import {quizJob,screenQuiz,quizItems} from '../agent/quiz-items.mjs'

const question=(skill,stem,correct,wrong1,wrong2)=>({subject:'英语',skill,stem,correct,wrong1,wrong2,ref:0})
const time=question('时间介词','The library closes ___ 6:30 p.m. on school days.','at','on','in')
const there=question('存在句主谓一致','There ___ two maps on the wall of our classroom.','are','is','am')
const basic=question('不定冠词','Look! A bird has built ___ nest outside my window.','a','an','the')
const compar=question('形容词比较级','This blue bag is much ___ than that red one.','heavier','heavy','heaviest')
const pronoun=question('物主代词','My coat is on the chair. Is that one ___?','yours','your','you')
const now=question('现在进行时','Listen! Kate ___ the piano in the next room.','is playing','play','are playing')
const review=(pick,id)=>({id,pick,why:'从句子中的语法线索可以判断正确的搭配。',unique:true,gradeFit:true,novel:true,complete:true,sameSkill:true,confidence:'high',calc:''})
const batch=items=>packet(JSON.stringify({items}))
const items=(...qs)=>qs.map((q,i)=>({...q,id:i+1}))
async function generate(f,a,...questions){
  const p=await a.call('agentSheetDay')
  f.replies.push(batch(items(...questions)),batch(questions.map((t,i)=>review(t.correct,i+1))))
  return a.call('agentSheetQuiz',{request:id(),grade:7,today:p.today,subject:'英语',stage:'daily'})
}
const answer=(a,p,value,request=id())=>a.call('agentSheetAnswer',{sheet:p.sheet,version:p.version,index:p.index,request,...(typeof value==='object'?value:{value:p.item.prompt.split('\n').find(x=>x.slice(3)===value)[0]})})
const context=(tracks=[],more={},rows=[])=>{
  const ctx={cal:{stage:'daily',term:'上学期'},prior:[],sources:[],blocked:[],request:id(),prompt:'',grade:7,subject:'英语',count:3,...more}
  return {...ctx,mix:dailyMix(ctx,{tracks,rows})}
}
const track=(name,misses=1,extra={})=>({subject:'英语',code:name,name,misses,phase:'practice',...extra})
test('随堂搭配 · 只抽可练的弱项，保留探索名额，严格范围与阶段考试独立',()=>{
  const tracks=[track('过去时',9,{pending:true}),track('比例',8,{subject:'数学'}),track('名词复数',7,{phase:'mastered'}),
    track('将来时',6,{phase:'waiting'}),track('从句',5,{phase:'retest'}),track('动词',4,{code:'a.steps'}),track('冠词'),track('介词',3),track('代词',2)]
  const make=opts=>context(tracks,opts)
  const plan=JSON.parse(quizJob(make()).messages[1].content)
  assert.deepEqual(plan.任务.slice(0,2).map(t=>t.指定考点),['介词','代词'])
  assert.match(plan.任务[2].重点,/新方向/)
  assert.equal(plan.任务.length,4)
  for(const count of [2,3,4,5])for(const n of [0,1,2,5]){
    const {slots,explore}=context(tracks.slice(-n||tracks.length),{count}).mix
    assert.ok(explore>=1&&explore<=2)
    assert.equal(slots.slice(0,count).filter(t=>t.role==='explore').length,explore)
  }
  assert.equal(make({prompt:'只考英语'}).mix.explore,1)
  for(const opt of [{count:1},{cal:{stage:'final'}},{cal:{stage:'mid'}},{cal:{stage:'daily',todayOnly:true}},{prompt:'只考时间介词'}])assert.equal(make(opt).mix,null)
})
test('随堂搭配 · 已见题、别名、对话来源、错配弱项不能冒充新方向，候补也必须独立验题',()=>{
  const ctx=context([track('时间介词',3,{code:'orig'}),track('现在进行时',1,{phase:'waiting'})],
    {sources:[{id:1,text:'形容词比较级的用法'}]},[{subject:'英语',name:'物主代词'}])
  for(const q of [time,{...time,skill:'时间介词的用法'},{...time,skill:'英语时间介词辨析'},pronoun,compar,now,{...basic,ref:1}]){
    assert.equal(screenQuiz(ctx,items(there,q)).length,0,q.skill)
  }
  const two=context([track(time.skill),track(there.skill)])
  const rows=screenQuiz(two,items(time,there,basic,compar))
  const verdicts=rows.map(({target,key,options})=>review(options['ABC'.indexOf(key)],target.id))
  assert.equal(rows.length,4)
  verdicts[2].novel=false
  assert.deepEqual(quizItems(two,rows,verdicts).map(t=>t.title),[time.skill,there.skill,compar.skill])
  verdicts[3].sameSkill=false
  assert.deepEqual(quizItems(two,rows,verdicts).map(t=>t.quizRole),['review','review'])
  const dup=screenQuiz(context(),items(there,time,{...time,stem:'Dad will visit us ___ Friday this week.',correct:'on',wrong2:'at'},compar))
  const out=quizItems(context(),dup,dup.map(({target,key,options})=>review(options['ABC'.indexOf(key)],target.id)))
  assert.deepEqual(out.map(t=>t.title),[there.skill,time.skill,compar.skill])
})
test('语文新方向通过独立验题且无法由模型自选类型，试卷原文只在本地比对',()=>{
  const ctx=context([track('人物描写',2,{subject:'语文'})],{subject:'语文'})
  const q={id:2,subject:'语文',skill:'转折关系',ref:0,stem:'小河虽然已经解冻，岸边却还堆着残雪。两个分句有什么关系？',correct:'转折',wrong1:'递进',wrong2:'因果'}
  assert.ok(!quizJob(ctx).messages[1].content.includes('残雪'))
  assert.equal(screenQuiz(ctx,[{...q,quizRole:'review'}]).length,0)
  assert.equal(screenQuiz({...ctx,seenPrompts:[q.stem]},[q]).length,0)
  const rows=screenQuiz(ctx,[q])
  assert.equal(quizItems(ctx,rows,[review('转折',1)])[0].quizRole,'explore')
  assert.equal(quizItems(ctx,rows,[{...review('转折',1),gradeFit:false}]).length,0)
})
test('无拍照起步 · 新题答错与不会各入本一次，隔天同考点换题，独立两天通过后暂停至复测',async t=>{
  const f=await setup(t),a=await f.user(),b=await f.user('solo2')
  await a.pay();await b.pay()
  let p=await generate(f,a,basic,time,there)
  assert.deepEqual(p.quiz.mix,{review:0,explore:2})
  assert.equal(p.item.quizRole,'warmup')
  p=await answer(a,p,basic.correct)
  assert.equal(p.item.quizRole,'explore')
  assert.ok(!p.item.answer&&!p.item.why)
  const first=p,request=id()
  p=await answer(a,p,time.wrong1,request)
  assert.equal((await answer(a,first,time.wrong1,request)).index,p.index)
  assert.equal(p.last.status,'miss')
  await assert.rejects(answer(a,p,{skip:true,unsure:true}),{status:422})
  p=await answer(a,p,{unsure:true})
  assert.equal(p.score,10)
  const book=()=>a.call('agentNotebook')
  const initial=await book()
  assert.equal(initial.entries.length,2)
  assert.ok(initial.entries.every(e=>e.status==='miss'&&e.quizRole==='explore'))
  assert.ok(initial.entries.some(e=>e.answer==='暂时不会'))
  assert.equal((await b.call('agentNotebook')).entries.length,0)
  const order=initial.tracks.map(t=>t.code).sort()
  const variants=[
    [question(time.skill,'Our class trip starts ___ Monday morning.','on','at','in'),question(there.skill,'There ___ a red kite over the hill.','is','are','am'),pronoun],
    [question(time.skill,'Please be back ___ noon for the school lunch.','at','on','in'),question(there.skill,'Look at the garden! There ___ six tiny birds by the gate.','are','is','be'),compar]
  ]
  for(const qs of variants){
    f.advance(day);await a.renew()
    // The order of equally frequent misses is determined by the saved history.
    const fields=(await book()).tracks.map(t=>t.name)
    const list=qs.slice(0,2).sort((x,y)=>fields.indexOf(x.skill)-fields.indexOf(y.skill)).concat(qs[2])
    p=await generate(f,a,...list)
    assert.deepEqual(p.quiz.mix,{review:2,explore:1})
    for(const q of list)p=await answer(a,p,q.correct)
    assert.equal(p.score,30)
  }
  const later=await book()
  const overview=await a.call('agentNotebook',{overview:true})
  assert.deepEqual(overview,{grade:7,completed:3,practice:0,waiting:2,due:0,mastered:0})
  assert.deepEqual(later.tracks.map(s=>s.code).sort(),order)
  assert.ok(later.tracks.every(t=>t.phase==='waiting'&&t.streak===2&&t.due===later.today+7))
  assert.equal(f.calls.length,6)
  f.advance(7*day);await a.renew()
  assert.ok((await book()).tracks.every(t=>t.phase==='retest'))
  assert.deepEqual(await a.call('agentNotebook',{overview:true}),{...overview,completed:0,waiting:0,due:2})
})
test('拍题弱项用原考点编号，另留两道新题，单纯跳过不记错',async t=>{
  const f=await setup(t),a=await f.user()
  await a.pay()
  await a.call('agentScan',{request:id(),confirmed:true,source:'She go home.'})
  f.advance(day);await a.renew()
  const third=question('一般现在时 · 第三人称单数','Every evening our neighbour ___ a long walk with her dog.','takes','take','taking')
  let p=await generate(f,a,third,time,basic)
  assert.deepEqual(p.quiz.mix,{review:1,explore:2})
  assert.doesNotMatch(JSON.stringify(f.calls.slice(1)),/She __ home|She go home|solo1/)
  p=await answer(a,p,third.correct)
  p=await answer(a,p,{skip:true})
  assert.equal(p.last.status,'skip')
  await answer(a,p,basic.correct)
  const book=await a.call('agentNotebook')
  assert.deepEqual(book.tracks.map(t=>[t.code,t.streak]),[['third',1]])
})
