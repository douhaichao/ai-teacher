import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import {fixture} from './tutor-fixture.mjs'
import {classroom} from '../classroom/store.mjs'
import {profiles} from '../classroom/lesson-audio.mjs'
import {audioKey} from '../classroom/audio-cache.mjs'
import {id} from '../db.mjs'
import {books,booksForGrade} from '../../ui/reader-books.mjs'
import {guides} from '../classroom/book-guides.mjs'
import {pictureText,shelfAudio} from '../classroom/shelf.mjs'

function story(pages){
  return '<a rel="license" href="https://creativecommons.org/licenses/by/4.0/"></a>'+
    '<h3><span><img alt="Written by"></span> Example</h3>'+
    '<h3><span><img alt="Translated by"></span> Reader</h3>'+
    Array.from({length:pages},(_,i)=>`<div class="column level2-txt def"><h3>Story page ${i+1}.</h3></div>`).join('')
}
function service(t,f){
  const calls=[],files=new Map(),network=[]
  const voice={paired:true,qwen:false,enabled:true,close(){},
    cache:{read:async c=>files.get(audioKey(c)),write:async(c,a)=>files.set(audioKey(c),a)},
    async speak(cmd){calls.push(cmd);return 'test-audio'}}
  return classroom(f.app,{voice,clock:f.now,bookRequest:async url=>{
    network.push(url)
    return new Response(story(books.find(b=>b.url===url).pages))
  }}).then(desk=>{
    t.after(()=>desk.close())
    const as=(kid,path,b={})=>desk.call('talk'+path,b,kid)
    return {calls,files,network,as,desk}
  })
}
async function get(fn){
  for(let i=0;i<100;i++){
    const x=await fn()
    if(!x.pending)return x
    await sleep(25)
  }
  assert.fail('Speech job not completed')
}
test('All nine grades offer two server teachers and licensed story text or an original guide',async()=>{
  assert.equal(books.filter(b=>b.guide).length,48)
  const f=profiles({fixed:{english:{sid:'ryan'}},live:{math:{sid:3}}},true)
  assert.deepEqual(f.fixed.chinese,f.live.math)
  assert.equal(f.live.math.sid,96)
  assert.equal(f.live.english.sid,1)
  for(const book of books){
    const clip=shelfAudio({asStudent:(auth,fn)=>fn(null,{grade:book.grade},null,f.fixed),
      queue:{request:async(cmd,check)=>{
        assert.ok(await check());assert.ok(cmd.text&&cmd.text.length<=160)
        assert.equal(cmd.sid,book.lang==='en'?1:96);return 'wav'
      }},request:async url=>{
        assert.equal(url,book.url)
        assert.equal(book.guide,false)
        return new Response(story(book.pages))
      }})
    const r=await clip({},{url:book.url,part:0})
    if(book.guide)assert.ok(guides.has(book.title))
    else assert.equal(r.author,'Example')
    assert.equal(r.guide,book.guide)
  }
  assert.throws(()=>pictureText({pages:1},story(1).replace('/by/','/by-nc/')))
  assert.throws(()=>pictureText({pages:4},story(1)))
})
test('Paired teacher rates stay per student and subject, with no custom voice or prompt injection',async t=>{
  const f=await fixture(t,{study:{},second:true})
  const {calls,as}=await service(t,f)
  const [a,b]=f.kids
  await as(a,'Voice',{subject:'math',sid:96,speed:0.8})
  assert.equal((await as(a,'Home')).fixed.math.speed,0.8)
  assert.equal((await as(a,'Home')).live.chinese.speed,1)
  assert.equal((await as(b,'Home')).live.math.speed,1)
  await assert.rejects(as(a,'Voice',{subject:'math',sid:1,speed:1}),{status:422})
  await assert.rejects(as(a,'Voice',{subject:'english',sid:1,speed:2}),{status:422})
  await as(a,'Audio',{subject:'english',preview:true,index:0,sid:96,speed:1,text:'Injected'})
  assert.equal(calls[0].sid,1)
  assert.ok(!calls[0].text.includes('Injected'))
  const sent=await as(a,'Send',{subject:'math',request:id(),question:'2+3',cloud:false})
  await as(a,'Audio',{subject:'math',index:0,request:sent.request,speed:1})
  assert.equal(calls[1].sid,96)
  assert.equal(calls[1].speed,0.8)
})
test('Daily word and reading use distinct approved voices, scope and recheck permission even on cache hits',async t=>{
  const f=await fixture(t,{study:{},second:true})
  const {calls,network,as}=await service(t,f),kid=f.kids[0],student=kid.actor
  async function allow(audio){
    const {policy}=await f.parent.send('paperPreview',{student})
    await f.parent.send('paperSettings',{student,grade:4,mode:'single',confirmed:true,minutes:15,subjects:[],audio,words:true,revision:policy.revision})
  }
  const ref={url:booksForGrade(4).find(b=>b.lang==='en').url,part:0,text:'Injected'}
  const listen=()=>as(kid,'Book',ref)
  await assert.rejects(listen(),{status:403})
  await allow(true)
  await assert.rejects(as(kid,'Book',{...ref,url:'https://example.invalid'}),{status:404})
  await assert.rejects(as(kid,'Book',{...ref,url:booksForGrade(7)[0].url}),{status:404})
  await assert.rejects(as(f.parent,'Book',ref),{status:403})
  assert.equal(network.length,0)
  const result=await get(listen)
  assert.equal(result.text,'Story page 1.')
  assert.equal(calls[0].sid,1)
  assert.equal(calls[0].engine,'kokoro')
  assert.deepEqual(network,[ref.url])
  await as(kid,'Voice',{subject:'english',sid:1,speed:0.8})
  assert.equal((await listen()).playbackRate,0.8)
  const count=calls.filter(c=>c.text==='Story page 1.').length
  assert.equal(count,1)
  const word=await kid.send('coachWords')
  const wordPlay=()=>as(kid,'Word',{index:word.index,today:word.today,text:'Injected'})
  assert.equal((await get(wordPlay)).playbackRate,0.8)
  const pronunciation=calls.find(c=>c.text===word.entry.word+'. '+word.entry.sentence)
  assert.equal(pronunciation.sid,1)
  const guide=booksForGrade(4).find(b=>b.guide)
  await get(()=>as(kid,'Book',{url:guide.url,part:0}))
  assert.ok(calls.some(c=>c.sid===96))
  assert.equal(network.length,1)
  await allow(false)
  await assert.rejects(listen(),{status:403})
  await assert.rejects(wordPlay())
  assert.equal(calls.filter(c=>c.text==='Story page 1.').length,1)
})
