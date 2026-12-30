import test from 'node:test'
import assert from 'node:assert/strict'
import {day,id} from '../db.mjs'
import {setup,packet} from './solo-fixture.mjs'
import {scenario} from './transfer-fixture.mjs'
import {integerExercise} from '../agent/calculation.mjs'
import {checkedReply,judge} from '../agent/dialogue-exercise.mjs'
import {languageItems} from '../agent/review-material.mjs'

test('练习边界 · 普通提问、正确、提示、跳过及任意文本不会判错',()=>{
  const math='【数学练习·整数加法】\n12 + 8 = ?'
  const a=judge(null,'出一道数学题',math,7,'数学').next
  assert.equal(a.key,'20')
  for(const x of ['我还需要提示','我不知道该怎么做，能给个提示吗？','提示一下','为什么这样算','下一题','跳过','我在想','0.5？']){
    assert.ok(!judge(a,x,'可以试着分解。',7).miss)
  }
  assert.ok(!judge(a,'20','【再试试】',7).miss)
  assert.ok(judge(a,'19','【答对了】',7).miss)
  assert.ok(!judge(null,'我不会','【再试试】',7).miss)
  assert.ok(!judge(null,'他做错了什么','【再试试】',7).next)
  assert.equal(judge(a,'我不会','【英语练习·一般过去时】Yesterday he ___ home.',7).next.subject,'英语')
})
test('对话答错只收录一次，保留原题和反馈，跨天换题后七天复测',async t=>{
  const {user,advance,calls,replies}=await setup(t)
  const a=await user(),b=await user('another')
  await a.pay();await b.pay()
  let chat=''
  async function talk(text,reply,request=id()){
    advance(100)
    replies.push(packet(reply))
    const out=await a.call('agentSend',{chat,text,version:0,request})
    assert.equal(out.teacherText,undefined)
    chat=out.chat
    return out
  }
  const book=()=>a.call('agentNotebook')
  await talk('给我出一道英语题','【英语练习·第三人称单数】\nShe ___ to school on Mondays. (walk)')
  assert.match(calls[0].messages[0].content,/【再试试】/)
  await talk('提示一下','先看主语。')
  assert.equal((await book()).entries.length,0)
  const req=id()
  assert.equal((await talk('walk','【再试试】主语是她，习惯性动作要用三单。',req)).collected,'英语')
  await a.call('agentSend',{chat,text:'walk',version:0,request:req})
  await talk('still walk','【再试试】看看词尾。')
  assert.equal(calls.length,4)
  const r=await book()
  assert.equal(r.entries.length,1)
  const e=r.entries[0]
  assert.equal(e.part,'dialogue')
  assert.equal(e.subject,'英语')
  assert.equal(e.answer,'walk')
  assert.match(e.prompt,/She ___/)
  assert.match(e.why,/三单/)
  assert.ok(e.help)
  assert.equal(r.tracks[0].code,'third')
  assert.equal((await b.call('agentNotebook')).entries.length,0)
  assert.equal((await a.call('agentNotebook',{subject:'数学'})).entries.length,0)
  for(const [n,phase] of [[1,'practice'],[1,'waiting'],[7,'mastered']]){
    advance(n*day);await a.renew()
    const p=await a.call('agentSheetPlan')
    const v=await a.call('agentSheetPreview',p.daily)
    const task=await a.call('agentSheetStart',{key:v.key,ticket:v.ticket,request:id()})
    const item=languageItems.find(x=>x.prompt===task.item.prompt)
    assert.equal(item.point,'third')
    await a.call(task.formal?'agentSheetFinish':'agentSheetAnswer',{sheet:task.sheet,index:task.index,version:task.version,request:id(),confirm:true,value:item.answer})
    assert.equal((await book()).tracks[0].phase,phase)
  }
  assert.equal(calls.length,4)
})
test('拍题和普通对话按三科分开，跨会话、重新打开和清空记忆不串题',async t=>{
  const {user,advance,replies}=await setup(t)
  const a=await user();await a.pay()
  await a.call('agentScan',{request:id(),confirmed:true,source:'She go home.'})
  async function ask(chat,text,reply){
    advance(61000)
    replies.push(packet(reply))
    return (await a.call('agentSend',{chat,text,version:0,request:id()})).chat
  }
  const zh=await ask('','语文出一道','【语文练习·辨别比喻】\n月亮像小船。指出修辞。')
  const math=await ask('','练数学','【数学练习·一元一次方程】\n解方程 3x + 9 = 21。')
  await ask(zh,'我不会','先找相似之处。')
  await ask(math,'x=5','【再试试】代回原式验算。')
  await a.call('agentOpen',{chat:math})
  const all=await a.call('agentNotebook')
  assert.deepEqual(all.entries.map(e=>e.subject),['数学','语文','英语'])
  assert.deepEqual(all.entries.map(e=>e.part),['dialogue','dialogue','scan'])
  for(const subject of ['语文','数学','英语']){
    const r=await a.call('agentNotebook',{subject})
    assert.equal(r.tracks.length,1)
    assert.equal(r.entries.length,1)
    assert.equal(r.tracks[0].subject,subject)
  }
  const mathItem=all.entries[0]
  await a.call('agentSelfCheck',{...mathItem,verdict:'pass',request:id(),reason:'复查老师的判断'})
  assert.equal((await a.call('agentNotebook',{subject:'数学'})).tracks.length,0)
  await ask(zh,'再来一道','【语文练习·主旨】请概括故事主旨。')
  await a.call('agentMemory',{revision:0,clear:true})
  await ask(zh,'不知道','先看结尾。')
  assert.equal((await a.call('agentNotebook')).entries.length,0)
})
test('今日练习 · 不会计错，跳过、重试、暂停及正确作答不重复计错',async t=>{
  const {create,act,write,notebook,solution,b}=await scenario(t)
  let p=await create('来三题')
  const body=write(p,{unsure:true})
  await assert.rejects(act('Answer',{...body,skip:true}),{status:422})
  p=await act('Answer',body)
  assert.equal(p.last.status,'miss')
  assert.equal((await act('Answer',body)).index,1)
  p=await act('Answer',write(p,{skip:true}))
  p=await act('Answer',write(p,{value:String(solution(p).answer)}))
  assert.equal(p.state,'done')
  const r=await notebook()
  assert.equal(r.entries.filter(e=>e.status==='miss').length,1)
  assert.equal(r.entries.find(e=>e.status==='miss').answer,'暂时不会')
  assert.equal(r.tracks.length,1)
  assert.equal(r.tracks[0].subject,'数学')
  assert.equal((await notebook(b)).entries.length,0)
})

test('独立验算 · 带符号混合运算和可精确求解的一次方程，拒绝不完整题干',()=>{
  assert.equal(integerExercise('计算：(-3) + 5 × (-2) - 7'),'-20')
  assert.equal(integerExercise('解方程 3x + 9 = 21。'),'4')
  assert.equal(integerExercise('2*(x-3)=x+5'),'11')
  for(const s of ['x*x=16','x=x','6÷0','1/3','x/2=1','5+5米','10 11+1','5+','const x=1','9'.repeat(800)])assert.equal(integerExercise(s),undefined)
  const q=judge(null,'出一道数学题','【数学练习·混合运算】计算：(-3) + 5 × (-2) - 7',7).next
  assert.equal(judge(q,'-98765','【答对了】你算对啦',7).miss.key,'-20')
  assert.match(checkedReply('【答对了】你算对啦',false),/^【再试试】/)
  assert.ok(!judge(q,'-20','【再试试】',7).miss)
  assert.ok(!judge(q,'不会，给个提示','【再试试】',7).miss)
})
test('本机原生流式对话 · 只在服务器完成后关联原题，重复打开及同账号切换对话不重收',async t=>{
  const messages=[]
  const native=async b=>{
    if(b.action==='send'){
      const turn=id()
      messages.push({role:'user',text:b.text,id:id()},{role:'assistant',id:turn,text:messages.length?'【再试试】换个思路。':'【语文练习·概括主旨】请概括这段话的主旨。'})
      return {chat:'native1',turn,status:'running'}
    }
    if(b.action==='status')return {status:'completed',message:b.turn,seq:1}
    if(b.action==='open')return {chat:b.chat,messages,active:[]}
    return {history:[]}
  }
  const {a,b,call,notebook}=await scenario(t,{native})
  let chat=''
  for(const text of ['请出一道语文题','我不会']){
    const turn=await call(a,'agentSend',{chat,text,request:id(),version:0})
    chat=turn.chat
    assert.equal((await notebook()).entries.length,0)
    await call(a,'agentStatus',turn)
    await call(a,'agentOpen',{chat})
  }
  await call(a,'agentOpen',{chat})
  const n=await notebook()
  assert.equal(n.entries.length,1)
  assert.equal(n.entries[0].subject,'语文')
  assert.equal(n.entries[0].answer,'我不会')
  assert.equal((await notebook(b)).entries.length,0)
})
