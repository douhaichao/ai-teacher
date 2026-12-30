import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile,readdir} from 'node:fs/promises'
import {Readable} from 'node:stream'
import {createPortal} from '../portal.mjs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as pause} from 'node:timers/promises'
import {fixture} from './tutor-fixture.mjs'
import {classroom} from '../classroom/store.mjs'
import {diskAudio,audioKey} from '../classroom/audio-cache.mjs'
import {sentences} from '../classroom/voices.mjs'
import {audioQueue} from '../classroom/audio-queue.mjs'
import {content} from '../learning.mjs'
import {id} from '../db.mjs'

function audio(){
  const b=Buffer.alloc(4844,1)
  b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16)
  b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(24000,24);b.writeUInt32LE(48000,28)
  b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40)
  return b.toString('base64')
}
const tmp=async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dt-dual-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}
async function until(fn){
  for(let n=0;n<100;n++){const v=await fn();if(v)return v;await pause(25)}
  assert.fail('did not finish')
}
test('M5 统一网关在家长布置后自动预热，学生未播放也只合成题干',async t=>{
  const cache=diskAudio(await tmp(t)),calls=[],written=new Set()
  const write=cache.write
  cache.write=async(cmd,wav)=>{await write(cmd,wav);written.add(cmd.text)}
  const voice={cache,enabled:true,qwen:true,async speak(cmd){calls.push(cmd);return audio()},close(){}}
  const portal=await createPortal({study:{personalized:true,individual:true},classroomOptions:{voice,provider:null},library:{packs:new Map()}})
  t.after(()=>portal.close())
  const host='127.0.0.1'
  let cookie='',stamp=''
  const post=async(action,body={})=>{
    const req=Readable.from([Buffer.from(JSON.stringify(body))])
    req.method='POST'
    req.headers={host,origin:'http://'+host,cookie,'content-type':'application/json','x-session-stamp':stamp}
    const res={setHeader(k,v){if(k==='Set-Cookie')cookie=v.map(x=>x.split(';')[0]).join('; ')},
      writeHead(code){this.code=code},end(data){this.body=JSON.parse(data)}}
    await portal.handle(req,res,'/v1/'+action)
    assert.equal(res.code,200,action)
    if(res.body.stamp)stamp=res.body.stamp
    return res.body
  }
  const user=()=>({login:'test'+id().slice(0,6),password:id(),consent:true})
  await post('register',user())
  await post('simulate',{order:(await post('state')).orders[0].id})
  await post('createChild',{...user(),grade:4,name:'测试',request:id()})
  const student=(await post('state')).students[0].actor
  const {policy}=await post('paperPreview',{student})
  await post('paperSettings',{student,grade:4,mode:'single',confirmed:true,minutes:15,subjects:[],audio:true,words:false,revision:policy.revision})
  const {version,fieldwork}=await post('lessonOverview',{student})
  const expected=sentences(fieldwork.find(x=>x.code==='shadow1').prompt,'chinese','qwen3')
  await post('lessonFieldAssign',{version,student,code:'shadow1',confirmed:true})
  await until(()=>expected.every(line=>written.has(line)))
  assert.ok(expected.length&&calls.some(x=>x.text.includes('木棒')))
  assert.deepEqual(written,new Set(expected))
  assert.ok(calls.every(x=>x.engine==='qwen3'&&!x.text.includes('提醒孩子')))
})
test('M5 预热只读固定观察题干，重复点播不发豆，关闭或撤回立即失效',async t=>{
  const {f,kid,student,clip,calls,policy,desk}=await setup(t,{personalized:true,individual:true})
  const {version}=await f.parent.send('lessonOverview',{student})
  const r=await f.parent.send('lessonFieldAssign',{student,version,code:'shadow1',confirmed:true})
  const before=await f.ledger()
  await desk.observe('lessonFieldAssign',r,{},f.parent)
  await until(()=>calls.some(x=>x.text.includes('木棒')))
  const req={kind:'field',field:r.field,text:'学生私有作品'}
  const x=await until(async()=>{const y=await clip(req);return y.audio&&y})
  for(let i=0;i<x.count;i++)await until(async()=>(await clip({...req,part:i})).audio===audio())
  const n=calls.length
  assert.equal((await clip(req)).audio,audio())
  assert.equal(n,calls.length)
  assert.ok(calls.every(v=>v.engine==='qwen3'&&!v.text.includes('私有')))
  for(const k of [f.kids[1],f.other.kids[0],f.parent])await assert.rejects(clip(req,k))
  await policy(false)
  await assert.rejects(clip(req))
  assert.ok((await kid.send('lessonOverview')).fieldwork[0].prompt)
  await policy(true)
  await f.parent.send('lessonFieldWithdraw',{version,student,id:r.field})
  await assert.rejects(clip(req))
  assert.deepEqual(await f.ledger(),before)
})
test('K2 持久化、跨引擎抢占、去重、损坏缓存、内容和学生隔离',async t=>{
  const dir=await tmp(t),cache=diskAudio(dir)
  const cmd={scope:'person',sid:'vivian',text:'声音测试'}
  let n=0,interrupted=false
  const queue=audioQueue({cache,qwen:true,speak:async(cmd,guard,signal)=>{
    if(!cmd.engine)return 'live'
    if(++n===1)await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>{interrupted=true;reject(Error())}))
    return audio()
  }},{quiet:10})
  t.after(()=>queue.close())
  await queue.warm([cmd,cmd],async()=>true)
  await until(()=>n===1)
  assert.equal(await queue.speakLive({}), 'live')
  await until(()=>queue.size===0)
  assert.equal(n,2)
  assert.equal(interrupted,true)
  assert.equal(await diskAudio(dir).read(cmd),audio())
  for(const k of ['text','scope','sid'])assert.equal(await cache.read({...cmd,[k]:'another'}),null)
  assert.deepEqual(await readdir(dir),[audioKey(cmd)+'.wav'])
  await writeFile(join(dir,audioKey(cmd)+'.wav'),'broken')
  assert.equal(await cache.read(cmd),null)
  await queue.warm([cmd],async()=>true)
  await until(()=>queue.size===0)
  assert.equal(await cache.read(cmd),audio())
  await diskAudio(dir,16).trim()
  assert.equal(await cache.read(cmd),null)
})
const passage='春雨落在花瓣上。'
const extras=[{grade:4,...content({id:'g4-cn-9',subject:'语文',title:'花园',
  passage,questions:[{kind:'choice',prompt:'雨落在哪里？',skill:'细节',answer:'B',options:['草','花瓣','窗户','小路'],explanation:'原文说雨落在花瓣上。'}]},true)}]
async function setup(t,study={}){
  const f=await fixture(t,{study,extras,second:true}),dir=await tmp(t)
  const calls=[],kid=f.kids[0],student=kid.actor
  const voice={cache:diskAudio(dir),enabled:true,qwen:true,async speak(cmd){calls.push(cmd);return audio()},close(){}}
  const desk=await classroom(f.app,{voice,clock:f.now})
  t.after(()=>desk.close())
  const as=(k,action,b)=>desk.call('talk'+action,b,k)
  const clip=(b,k=kid)=>as(k,'Clip',{index:0,part:0,...b})
  async function policy(audio){
    const {policy}=await f.parent.send('paperPreview',{student})
    await f.parent.send('paperSettings',{student,grade:4,mode:'single',confirmed:true,minutes:15,subjects:[],audio,words:true,revision:policy.revision})
  }
  await policy(true)
  return {f,voice,desk,clip,kid,student,policy,calls,as}
}
test('K2 登录预热听写与解析，限本人和年级，答对后放行，已缓存也受撤权限制',async t=>{
  const {f,kid,student,desk,calls,clip,policy,as}=await setup(t)
  const key=await f.assign(kid)
  const d=(await f.parent.send('assign',{subject:'语文',students:[student],request:id(),title:'听写',
    questions:[{kind:'dictate',prompt:'请先听词语',skill:'词语',answer:'清晨；不要读出说明'}]})).results[0].id
  const before=await f.ledger()
  await desk.observe('assign',{results:[{student,id:d}]},{},f.parent)
  await until(()=>calls.some(x=>x.text==='清晨。'))
  const state=await kid.state()
  await desk.observe('state',state,{},kid)
  assert.equal(state.lessonAudio,true)
  await until(()=>calls.length>=2)
  assert.deepEqual(await f.ledger(),before)
  assert.ok(calls.every(x=>x.engine==='qwen3'&&!x.text.includes('说明；')&&!x.text.includes('不要读出')))
  assert.ok(calls.some(x=>x.text==='清晨。'&&x.sid==='vivian'))
  const req={id:d,kind:'dictation',text:'不要信任输入',sid:'ryan'}
  const delivered=await until(async()=>{const x=await clip(req);return x.audio&&x})
  assert.deepEqual(Object.keys(delivered).sort(),['audio','count','playbackRate'])
  await assert.rejects(clip({...req,kind:'explanation'}))
  for(const k of [f.kids[1],f.other.kids[0],f.parent])await assert.rejects(clip(req,k))
  const exp={id:key,kind:'explanation'}
  await assert.rejects(clip(exp),{status:404})
  await f.act(kid,key,'submit','1')
  await until(async()=>(await clip(exp)).audio===audio())
  assert.equal(calls.length,2)
  const prev=calls.length
  await clip(req)
  assert.equal(prev,calls.length)
  await f.act(kid,d,'submit','清晨；订正说明')
  assert.match((await f.task(kid,d)).progress[0].reason,/字形与参考一致/)
  const settings=await as(kid,'Voice',{subject:'chinese',sid:'serena',engine:'qwen3',speed:1.2})
  assert.equal(settings.live.chinese.sid,12)
  assert.equal((await clip(req)).pending,true)
  await until(async()=>(await clip(req)).playbackRate===1.2)
  assert.equal(calls.at(-1).sid,'serena')
  const english=(await f.parent.send('assign',{subject:'英语',students:[student],request:id(),title:'问路',
    questions:[{kind:'word',prompt:'Where is the ____? 请填入地点',skill:'地点词汇',answer:'library'}]})).results[0].id
  await desk.observe('assign',{results:[{student,id:english}]},{},f.parent)
  await until(async()=>(await clip({id:english,kind:'english'})).audio)
  assert.equal(calls.at(-1).sid,'aiden')
  assert.ok(!calls.at(-1).text.includes('library'))
  await policy(false)
  await assert.rejects(clip(req),{status:403})
  await assert.rejects(clip(exp),{status:403})
})
test('K2 自主阅读和固定讲解按练习轮次授权，错误答案和撤回的题组不可播放',async t=>{
  const {f,desk,kid,calls,clip}=await setup(t)
  const pack='g4-cn-9',revision=f.grants.find(x=>x.pack===pack).revision
  const open=await kid.send('practiceOpen',{pack,revision})
  const ref={pack,revision,round:open.round}
  await desk.observe('practiceOpen',open,ref,kid)
  await until(()=>calls.length>=2)
  assert.ok(calls.some(x=>x.text===passage))
  await until(async()=>(await clip({...ref,kind:'passage'})).audio)
  const exp={...ref,kind:'explanation'}
  for(const answer of ['A','B']){
    const r=await kid.send('practiceCheck',{...ref,answers:[answer]})
    await desk.observe('practiceCheck',r,ref,kid)
    if(answer==='A')await assert.rejects(clip(exp))
    else await until(async()=>(await clip(exp)).audio)
  }
  assert.equal(calls.length,2)
  await assert.rejects(clip({...exp,round:id()}))
  f.update(x=>x,false)
  await assert.rejects(clip(exp))
})
test('K2 单词提前准备，换词或关闭后缓存也不能越权',async t=>{
  const {desk,kid,as,policy,calls}=await setup(t)
  const word=await kid.send('coachWords')
  await desk.observe('coachWords',word,{},kid)
  await until(()=>calls.length===word.remaining)
  assert.equal(calls[0].sid,'aiden')
  const ref={index:word.index,today:word.today}
  await until(async()=>(await as(kid,'Word',ref)).audio)
  const next=await kid.send('coachWordDone',ref)
  await assert.rejects(as(kid,'Word',ref))
  assert.ok((await as(kid,'Word',{index:next.index,today:next.today})).audio)
  await policy(false)
  await assert.rejects(as(kid,'Word',{index:next.index,today:next.today}))
})
