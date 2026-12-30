import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture} from './tutor-fixture.mjs'
import {id} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'
import {classroom} from '../classroom/store.mjs'
import {streamArk} from '../classroom/ark.mjs'
import {kokoro,sentences,localVoices,qwenExample} from '../classroom/voices.mjs'
const question=(q='3+4',cloud=false)=>({subject:'math',request:id(),question:q,cloud})
const until=async fn=>{
  for(let i=0;i<80;i++){const x=await fn();if(x.status!=='streaming')return x;await delay(20)}
  assert.fail('expected terminal status')
}
async function demo(t,provider,voice){
  const f=await fixture(t,{study:{},second:true})
  const service=await classroom(f.app,{provider,voice,clock:f.now})
  const as=k=>(key,b={})=>service.call('talk'+key,b,k)
  return {...f,service,a:as(f.kids[0]),b:as(f.kids[1]),p:as(f.parent),otherKid:as(f.other.kids[0])}
}
test('G 本人可检索、续问、改名和删除，同名、跨家庭和家长不可串读',async t=>{
  const {a,b,p,otherKid,ledger}=await demo(t)
  const before=await ledger()
  const q=question(),first=await a('Send',q)
  assert.deepEqual(await a('Send',q),first)
  await assert.rejects(a('Send',{...q,question:'2+3'}),{status:409})
  const second=await a('Send',{...question('12×6'),thread:first.thread})
  assert.match((await a('Read',first)).text,/7/)
  assert.match((await a('Read',second)).text,/72/)
  const {turns,thread}=await a('History',first)
  assert.equal(turns.length,2)
  assert.equal((await a('List',{saved:true})).items.length,0)
  for(let i=0;i<2;i++)await a('Save',{request:first.request,saved:true})
  assert.equal((await a('List',{saved:true})).items.length,1)
  assert.deepEqual(await a('Practice',first),{grade:4,subject:'数学'})
  await assert.rejects(b('Save',{request:first.request,saved:true}),{status:404})
  await assert.rejects(b('Practice',first),{status:404})
  assert.equal((await a('List',{term:'12×6'})).items.length,1)
  for(const who of [b,otherKid,p])for(const key of ['Read','History','Rename','Delete'])
    await assert.rejects(who(key,{...first,title:'bad',version:thread.version}))
  await a('Rename',{...thread,title:'计算题'})
  await assert.rejects(a('Delete',thread),{status:409})
  await a('Delete',(await a('List')).items[0])
  assert.equal((await a('List')).items.length,0)
  await assert.rejects(a('Read',first),{status:404})
  assert.deepEqual(await ledger(),before)
})
test('G 云许可、同一轮请求幂等、断点续读、跨会话隔离、汇总费用',async t=>{
  const calls=[]
  const {a,b,p,kids,ledger,other}=await demo(t,async function* (messages){
    calls.push(messages)
    yield {text:'先想想'};yield {text:'这一题。'};yield {usage:{prompt_tokens:30,completion_tokens:8}}
  })
  const kid=kids[0],q=question('我想学小数',true)
  await assert.rejects(a('Send',q),{status:403})
  await assert.rejects(p('Consent',{student:other.kids[0].actor,enabled:true}))
  await p('Consent',{student:kid.actor,enabled:true})
  assert.equal((await b('Home')).cloud,false)
  const [r,r2]=await Promise.all([a('Send',q),a('Send',q)])
  assert.deepEqual(r2,r)
  const read=await until(()=>a('Read',r));assert.equal(read.status,'completed')
  assert.equal((await a('Read',{...r,after:3})).text,'这一题。')
  const next=await a('Send',{...question('再举例',true),thread:r.thread})
  await until(()=>a('Read',next))
  const fresh=await a('Send',question('换一个问题',true))
  await until(()=>a('Read',fresh))
  assert.deepEqual(calls.map(c=>c.length),[2,4,2])
  assert.equal((await ledger()).charges,3)
  assert.equal((await kid.state()).budget,null)
  await p('Consent',{student:kid.actor,enabled:false})
  await assert.rejects(a('Send',question('停用',true)),{status:403})
})
test('G 停止只结算一次，未知用量继续预占，原对话不静默重发',async t=>{
  const {a,p,kids,parent}=await demo(t,async function*(_,signal){
    yield {text:'第一步'}
    await delay(2000,null,{signal})
    yield {text:'不会发出'}
  })
  await p('Consent',{student:kids[0].actor,enabled:true})
  const r=await a('Send',question('问老师',true))
  for(let i=0;i<50&&!(await a('Read',r)).text;i++)await delay(20)
  assert.equal((await a('Stop',r)).status,'stopped')
  await delay(60)
  assert.equal((await a('Read',r)).text,'第一步')
  assert.equal((await parent.state()).budget.pending,1)
  await assert.rejects(a('Send',{...question('再问',true),thread:r.thread}),{status:409})
})
test('K 音色按人、科目保存，音频只能合成固定试听或本人回复',async t=>{
  const calls=[],voice={enabled:true,async speak(cmd){calls.push(cmd);return 'sample'}}
  const {a,b,otherKid}=await demo(t,null,voice)
  const pref={subject:'math',sid:102,speed:1.2}
  await a('Voice',pref)
  assert.equal((await a('Home')).voices.math.sid,102)
  assert.equal((await b('Home')).voices.math.sid,58)
  await assert.rejects(a('Voice',{...pref,sid:103}),{status:422})
  await assert.rejects(a('Voice',{...pref,subject:'english'}))
  const first=await a('Send',question()),cmd={...first,...pref,index:0,text:'客户端任意输入'}
  await a('Audio',{...cmd,preview:true});await a('Audio',cmd)
  assert.match(calls[1].text,/7/);assert.ok(calls.every(x=>!x.text.includes('任意输入')))
  for(const who of [b,otherKid])await assert.rejects(who('Audio',cmd))
  assert.match(sentences('0.40 和 |-3| 与 1/2','math').join(''),/0点四零 和 负3的绝对值 与 2分之1/)
})
test('K 千问预听和 Kokoro 实时答疑独立保存，重播和取消只限当前账号',async t=>{
  const log=[]
  let began
  const started=new Promise(resolve=>{began=resolve})
  const voice={enabled:true,qwen:true,async speak(cmd,check,signal){
    await check()
    log.push(cmd)
    if(cmd.sid===74){
      began()
      return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('canceled')),{once:true}))
    }
    return 'fixed'
  }}
  const {a,b,p}=await demo(t,null,voice)
  const pref={subject:'math',engine:'qwen3',sid:'serena',speed:1.2}
  assert.equal((await a('Home')).qwen,true)
  await a('Voice',pref)
  assert.equal((await a('Home')).voices.math.sid,'serena')
  assert.equal((await b('Home')).voices.math.sid,58)
  assert.equal((await a('Home')).voices.chinese.sid,12)
  for(const sid of ['ryan','../bad',58])await assert.rejects(a('Voice',{...pref,sid}),{status:422})
  await assert.rejects(a('Voice',{...pref,subject:'english'}),{status:422})
  const cmd={...pref,index:0,text:'禁止任意合成',...await a('Send',question())}
  assert.equal((await a('Audio',{...cmd,preview:true})).playbackRate,1.2)
  assert.equal(log[0].text,qwenExample('math'))
  assert.equal(log[0].preview,true)
  await a('Audio',cmd)
  assert.match(log[1].text,/7/)
  assert.equal(log[1].sid,58)
  assert.equal(log[1].engine,undefined)
  await a('Audio',{...cmd,speed:0.8})
  assert.equal(log.length,2)
  for(const who of [b,p])await assert.rejects(who('Audio',cmd))
  const playId=id()
  const updated=await a('Voice',{subject:'math',sid:74,speed:0.8})
  assert.equal(updated.fixed.math.sid,'serena')
  assert.equal(updated.live.math.sid,74)
  const reading=assert.rejects(a('Audio',{...cmd,sid:'dylan',playId}),/canceled/)
  await started
  await b('Cancel',{playId})
  await a('Cancel',{playId})
  await reading
  await a('Voice',{subject:'math',sid:58,speed:1})
  assert.deepEqual((await a('Home')).voices.math,{sid:58,speed:1})
  voice.qwen=false
  await assert.rejects(a('Voice',pref),{status:503})
})
test('K 千问预生成 WAV 样本有七种不同的声音', {skip:!process.env.DT_CHECK_QWEN}, async t=>{
  const v=localVoices()
  t.after(()=>v.close())
  assert.ok(v.qwen)
  const heard=new Set()
  for(const sid of ['serena','vivian','uncle_fu','dylan','eric','ryan','aiden']){
    const wav=Buffer.from(await v.speak({engine:'qwen3',sid,preview:true}),'base64')
    assert.equal(wav.toString('ascii',0,4),'RIFF')
    assert.equal(wav.readUInt32LE(24),24000)
    assert.ok(wav.length>12000)
    heard.add(wav.subarray(18000,22000).toString('base64'))
  }
  assert.equal(heard.size,7)
})
test('K 英语跟读使用本人偏好，拒绝篡改例句和越权朗读',async t=>{
  const clips=[]
  const {b,kids,parent}=await demo(t,null,{enabled:true,qwen:true,async speak(cmd){clips.push(cmd);return 'sample'}})
  const student=kids[1].actor
  async function setAudio(audio){
    const {policy}=await parent.send('paperPreview',{student})
    await parent.send('paperSettings',{student,grade:7,mode:'single',confirmed:true,minutes:15,subjects:[],audio,words:true,revision:policy.revision})
  }
  await setAudio(true)
  const {today,index,entry}=await kids[1].send('coachWords')
  await b('Voice',{subject:'english',sid:2,speed:0.8})
  await b('Word',{today,index,text:'拒绝朗读客户指定内容'})
  assert.deepEqual(clips,[{text:entry.word+'. '+entry.sentence,sid:'aiden',engine:'qwen3',speed:1,count:1}])
  await b('Voice',{subject:'english',engine:'qwen3',sid:'ryan',speed:1.2})
  assert.equal((await b('Word',{today,index})).playbackRate,1.2)
  assert.equal(clips[1].text,entry.word+'. '+entry.sentence)
  assert.equal(clips[1].sid,'ryan')
  await setAudio(false)
  await assert.rejects(b('Word',{today,index}))
  assert.equal(clips.length,2)
})
test('G/K 随题提示先记帮助，提示音频仅本人可取，回到原题仍可作答',async t=>{
  const {a,b,kids,assign,task,act}=await demo(t,null,{enabled:true,async speak(){return 'sample'}})
  const key=await assign(kids[0])
  const hint=await a('Step',{id:key,index:0,repeat:false,request:id(),previous:null})
  const cmd={hintId:hint.hintId,index:0,subject:'math',sid:3,speed:1}
  assert.equal((await a('Audio',cmd)).audio,'sample')
  await assert.rejects(b('Audio',cmd),{status:404})
  await act(kids[0],key,'submit','1')
  assert.equal((await task(kids[0],key)).progress[0].assisted,true)
})
test('G/K 同一孩子换设备进入独立测评，历史、续问、朗读立即不可用',async t=>{
  const {a,kids,parent,now}=await demo(t)
  const student=kids[0].actor
  const view=await parent.send('lessonOverview',{student})
  const row=view.options.find(x=>x.pack==='g4-math-2')
  const lesson=await parent.send('lessonConfirm',{student,version:view.version,subject:row.subject,key:row.key,confirmed:true,term:'下册',unit:'第一单元',edition:'测试版'})
  const body={kind:'week',student,term:'下册',lessons:[lesson.id],start:localDay(now()),spacing:1,minutes:30}
  const v=await parent.send('periodicBlueprint',body)
  const r=await parent.send('periodicPublish',{...body,confirmed:true,request:id(),version:v.version,acceptGaps:true,dates:v.segments.map(x=>x.day)})
  const convo=await a('Send',question())
  await kids[0].send('periodicOpen',r)
  for(const key of ['List','Home','Read','Send','Audio','History'])await assert.rejects(a(key,convo),{status:423})
})
test('G 模拟方舟 SSE 多字节跨包、用量与不完整响应',async()=>{
  const bytes=Buffer.from('data: {"choices":[{"delta":{"content":"明白"}}]}\n\ndata: {"usage":{"prompt_tokens":8,"completion_tokens":1}}\n\ndata: [DONE]\n')
  const open=streamArk('synthetic',async()=>({ok:true,body:Array.from(bytes,v=>Uint8Array.of(v))}))
  const chunks=await Array.fromAsync(open([],new AbortController().signal))
  assert.equal(chunks[0].text,'明白');assert.equal(chunks[1].usage.prompt_tokens,8)
  await assert.rejects(Array.fromAsync(streamArk('synthetic',async()=>({ok:true,body:[]}))([],new AbortController().signal)))
})
test('K 本地 Kokoro 中英文真实音频及不同音色', {skip:!process.env.DT_CHECK_KOKORO}, async t=>{
  const k=kokoro()
  t.after(()=>k.close())
  assert.ok(k.enabled)
  const heard=new Set()
  for(const sid of [3,12,58,102,0,2]){
    const wav=Buffer.from(await k.speak({sid,speed:1,text:sid<3?'Read a book with me.':'小数点后有几位？'}),'base64')
    assert.equal(wav.toString('ascii',0,4),'RIFF')
    assert.equal(wav.readUInt32LE(24),24000)
    assert.ok(wav.length>12000)
    heard.add(wav.subarray(10000,12500).toString('base64'))
  }
  assert.equal(heard.size,6)
})
