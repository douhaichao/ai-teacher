import test from 'node:test'
import assert from 'node:assert/strict'
import {setup} from './solo-fixture.mjs'
import {id} from '../db.mjs'
import {examGuide,selectMode,teachingGuide,unitNumber} from '../agent/teaching-mode.mjs'
import {quizJob} from '../agent/quiz-items.mjs'

test('Six teaching modes use separate instructions, private profile filtering and verified ranges',async()=>{
  const q={one:async sql=>sql.includes('learner_preferences')?{province:'北京市',school:'测试学校-不外发'}:{city:'北京',district:'通州区'}}
  const c={solo:true,permissions:{},now:Date.UTC(2026,11,28,23),grade:7}
  for(const mode of ['daily','mid','final','reading','echo','poem']){
    const prompt=await teachingGuide(q,c,selectMode({mode,level:'挑战',course:'英语',unit:3}))
    assert.match(prompt,/7年级，12月，上学期第18周/)
    assert.match(prompt,/第 3 单元/)
    assert.match(prompt,/水位/)
    assert.doesNotMatch(prompt,/测试学校|北京|通州/)
    assert.ok(prompt.includes(({daily:'反例',mid:'前半学期',final:'全册',reading:'340–420',echo:'意群',poem:'意象'})[mode]))
  }
  for(const stage of ['daily','mid','final']){
    const job=quizJob({cal:{stage},sources:[],prior:[],blocked:[],grade:7,subject:'数学',count:3,prompt:''})
    assert.ok(job.messages[0].content.includes(examGuide(stage,7)))
  }
  for(const b of [{mode:'root'},{mode:'daily',level:'root'},{mode:'echo',sheet:'s'},{mode:'reading',course:'数学'}])
    assert.throws(()=>selectMode(b),{status:422})
  for(const x of ['2',-1,NaN,31,1.5])assert.throws(()=>unitNumber(x),{status:422})
})

test('Mode persists in its thread. Clear mode on normal chat. Never share wallets or headers.',async t=>{
  const {app,user,calls}=await setup(t)
  const a=await user(),b=await user('solo2')
  await a.pay();await b.pay()
  const input={text:'来一篇关于校园的阅读理解',version:0,request:id(),mode:'reading',course:'语文',level:'挑战'}
  const {chat}=await a.call('agentSend',input)
  const r=await a.call('agentOpen',{chat})
  assert.equal(r.teaching.mode,'reading')
  assert.match(calls[0].messages[0].content,/1100–1400/)
  assert.doesNotMatch(JSON.stringify(calls[0]),/通州|北京|solo1/)
  await assert.rejects(a.call('agentSend',{...input,level:'标准'}),{status:409})
  await assert.rejects(b.call('agentOpen',{chat}))
  await a.call('agentSend',{chat,text:'怎么做减法？',version:r.version,request:id()})
  assert.equal((await a.call('agentOpen',{chat})).teaching,null)
  const {space,actor}=await a.state()
  for(let i=0;i<3;i++)await app.db.tx(q=>q.run("INSERT INTO beans(space,student,request,product,delta,created) VALUES($1,$2,$3,'reward',20,$4)",space,actor,id(),Date.now()))
  for(const product of ['meal','hut']){
    const data={product,request:id()}
    await a.call('agentPet',data)
    assert.equal((await a.call('agentPet',data)).replayed,true)
  }
  assert.equal((await a.state()).wallets.reduce((sum,v)=>sum+v.delta,0),10)
  assert.deepEqual((await b.state()).wallets,[])
  await assert.rejects(b.call('agentPet',{student:actor,product:'meal',request:id()}),{status:409})
})

test('The end of the passage survives four follow-up answers, and a new text starts fresh',async t=>{
  const {user,advance,calls}=await setup(t,false,()=>({usage:{prompt_tokens:1200,completion_tokens:200},choices:[{message:{content:'上文'.repeat(440)+'结尾的关键证据'}}]}))
  const a=await user()
  await a.pay()
  const ask=async(chat,text)=>{
    advance(65000)
    return a.call('agentSend',{request:id(),version:0,chat,text,mode:'reading',course:'语文'})
  }
  const {chat}=await ask('','请生成一篇校园记叙文')
  for(let i=1;i<=4;i++)await ask(chat,'第'+i+'题，我认为作者想表达不舍。')
  const messages=calls.at(-1).messages
  assert.ok(messages.some(r=>r.content.endsWith('结尾的关键证据')))
  await ask(chat,'再给一篇关于城市发展的文章')
  assert.equal(calls.at(-1).messages.length,2)
})
