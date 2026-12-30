import test from 'node:test'
import assert from 'node:assert/strict'
import {hash,id} from '../db.mjs'
import {fixture} from './tutor-fixture.mjs'
import {gradeShelf,reviewedQuiz} from '../study/reading.mjs'
import {profileFor,chooseReading} from '../study/reading-path.mjs'
import {guidePayload,guideReply,pageParts} from '../study/reading-scaffold.mjs'
import {addLocalChallenges} from '../study/challenge.mjs'
import {openPilot} from '../app.mjs'

const explanation={meaning:'学校收到了信。',focus:'收到是过去发生的动作。',try:'读一个小短语。'}
const reply=v=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(v)}}],usage:{prompt_tokens:144,completion_tokens:95}})
test('讲解仅发送当前页原句和选词，不接收自编文本或其他页；拒绝非法模型输出',()=>{
  for(let g=1;g<=9;g++)for(const book of gradeShelf(g).values())for(const page of book.pages){
    const lines=pageParts(page,book.lang)
    assert.equal(lines.join('').trim(),page.trim())
    assert.ok(lines.every(s=>s.trim().length>0&&s.trim().length<=320))
  }
  const book=gradeShelf(7).get('en-quietbus'),row={page:1,reached:1},q={page:1,part:0,word:'received'}
  const payload=guidePayload(book,row,q)
  assert.deepEqual(JSON.parse(payload.messages[1].content),{grade:7,line:pageParts(book.pages[0],'en')[0].trim(),word:'received'})
  for(const bad of [{part:-1},{page:2},{part:999},{word:'hello'},{word:'received extra'}])
    assert.throws(()=>guidePayload(book,row,{...q,...bad}))
  assert.throws(()=>guidePayload({...book,job:{teacher:{target:{mode:'retest'}}}},row,q))
  assert.throws(()=>guidePayload(book,{...row,quiz:[]},q))
  assert.throws(()=>guideReply(reply({...explanation,try:'点开 https://invalid.test'})))
  assert.throws(()=>guideReply(reply({...explanation,meaning:''})))
  assert.deepEqual(guideReply(reply(explanation)),explanation)
})
test('原文导读通过授权、指定页、年级、作业隔离和预算核算。未读的页和复测期间没有模型调用',async t=>{
  const requests=[],model={enabled:true,verifiedRates:true,spaces:new Set(),send:async p=>{requests.push(p);return reply(explanation)}}
  const f=await fixture(t,{study:{personalized:true,individual:true,model},grades:[7,7]})
  model.spaces.add(f.parent.space)
  for(const u of [f.parent,...f.kids])await f.app.db.tx(q=>q.run('UPDATE sessions SET native_digest=$1 WHERE actor=$2',hash(u.actor),u.actor))
  const [a,b]=f.kids,book=gradeShelf(7).get('en-quietbus')
  const ref={id:book.id,version:book.version}
  await f.parent.send('readingAssign',{...ref,student:a.actor,grade:7,request:id(),date:(await f.parent.state()).readWork.today,start:2,daily:2,through:false})
  ref.job=(await a.state()).readWork.jobs[0].job
  const explain=(member,patch={})=>member.send('readingExplain',{...ref,request:id(),page:1,part:0,confirmed:true,...patch})
  await assert.rejects(explain(a))
  const opened=await a.send('readingOpen',ref)
  assert.equal(opened.parts[0].join(''),book.pages[1])
  for(const patch of [{page:2},{confirmed:false},{line:'注入'},{word:'秘密'}])await assert.rejects(explain(a,patch))
  await assert.rejects(explain(b))
  await assert.rejects(explain(f.parent))
  assert.equal(requests.length,0)
  assert.deepEqual(await explain(a),{explanation})
  const args=JSON.parse(requests[0].messages[1].content)
  assert.equal(args.line,opened.parts[0][0].trim())
  assert.deepEqual(Object.keys(args),['grade','line','word'])
  await f.app.db.tx(async q=>{
    const u=await q.one("SELECT count(*) n FROM usage WHERE student=$1 AND cost>0",a.actor)
    assert.equal(Number(u.n),1)
    await q.run("UPDATE reader_jobs SET teacher=$1::jsonb WHERE job=$2",JSON.stringify({target:{mode:'retest',code:'main'}}),ref.job)
  })
  await assert.rejects(explain(a),/独立/)
  assert.equal(requests.length,1)
})
test('初一挑战整篇配四选一与双采分点，时间不足时按可用时长缩短，节选与专项不套用原题',()=>{
  const books=gradeShelf(7)
  for(const p of profileFor([],{actor:id(),grade:7})){
    const pick=seconds=>chooseReading({books,rows:[],free:[],profile:{...p,level:2},seconds})
    const {book,teacher}=pick(900)
    assert.ok(book.kind.includes('挑战'))
    assert.ok(book.size>(book.lang==='zh'?1250:450))
    assert.ok(pick(390).cost<=390)
    const pack=reviewedQuiz({...book,job:{teacher}})
    assert.ok(pack.quiz.every(q=>q.options.length===4&&book.pages[q.page-1].includes(q.quote)))
    assert.ok(pack.writing.points.every(p=>p.code&&book.pages[p.page-1].includes(p.quote)))
    assert.equal(reviewedQuiz({...book,pages:book.pages.slice(1)}),null)
    assert.equal(reviewedQuiz({...book,job:{teacher:{...teacher,target:{mode:'retest'}}}}),null)
  }
})
test('数学五组含独立复测与解析，数值检查，学生只见当前年级。家长可以布置同组',async t=>{
  const bank=new Map()
  addLocalChallenges(bank)
  const boat=(n,a,b)=>Math.min(...Array.from({length:10},(_,k)=>k*a+Math.max(0,Math.ceil((n-8*k)/5))*b))
  const keys=[[[390,108,boat(35,50,34)],[325,74,boat(41,52,34)]],[[2,-35,4.5],[1,-48,8]],[[31.6,3,7],[50,3,14]],[[24,10,14],[22.5,15,22]],[[9,5,18.75],[25,-12,36]]]
  for(const [i,p] of [...bank.values()].entries()){
    assert.deepEqual(p.questions.map(x=>Number(x.rule.answer)),keys[i][0])
    assert.deepEqual(p.questions.map(x=>Number(x.alt.rule.answer)),keys[i][1])
  }
  const app=await openPilot({study:{personalized:true,individual:true,localChallenges:true}})
  t.after(()=>app.close())
  const auth=()=>({login:'e'+id().slice(0,9),password:id(),consent:true})
  async function sign(action,body){
    const {sid}=await app.call(action,body)
    const state=()=>app.call('state',{},sid)
    const {stamp,actor}=await state()
    return {actor,state,send:(name,data)=>app.call(name,data,sid,stamp)}
  }
  const parent=await sign('register',{...auth(),kind:'family',label:'合成测试',quantity:1})
  await parent.send('simulate',{order:(await parent.state()).orders[0].id})
  const user=auth()
  await parent.send('createChild',{...user,name:'小读者',grade:7,request:id()})
  const k=await sign('login',user)
  const [pack]= (await k.state()).challengeMath
  const paper=await k.send('practiceOpen',{pack})
  assert.ok(paper.questions.every(q=>!q.answer&&!q.explanation&&!q.repeatAnswer))
  await assert.rejects(k.send('practiceOpen',{pack:'g8-challenge-1'}))
  const check=await k.send('practiceCheck',{pack,answers:['2','-35','4.5'],round:paper.round})
  assert.ok(check.results.every(x=>x.result==='correct'))
  await parent.send('practiceAssign',{pack,students:[k.actor],request:id()})
  assert.ok((await k.send('practiceOpen',{pack})).task)
})
