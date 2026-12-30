import test from 'node:test'
import assert from 'node:assert/strict'
import {available,lab} from './c2-fixture.mjs'
import {png,virtualBucket} from './c2-files-fixture.mjs'
import {sha} from '../storage/oss.mjs'
import {restoreArchive,planArchive,reconcile} from '../storage/archive.mjs'
test('C2 T14 recover PDF revisions, inline SQL bytes, excerpt, WAV, references and orphan evidence',{skip:!available},async()=>lab(async({store,seeds})=>{
  const {parent,s1,s2,teacher}=seeds
  const {files,start,state}=virtualBucket(store)
  const cache=new Map(),entries=[]
  function add(source,version,purpose,body,extra={}){
    entries.push({source,version,purpose,name:'合成资料',bytes:body.length,sha256:sha(body),approved:true,...extra})
    cache.set(source+version,body)
  }
  const wav=Buffer.concat([Buffer.from('RIFF0000WAVEfmt '),Buffer.alloc(1024)])
  add('book','1','original',Buffer.from('%PDF-old'))
  add('book','2','original',Buffer.from('%PDF-new'),{previous:'1'})
  add('db','1','embedded',Buffer.from('%PDF-embedded'))
  add('clip','1','excerpt',png,{page:3,recipients:['s1']})
  add('tts','1','lesson_audio',wav,{generated:true,recipients:['s1','s2']})
  add('pack','1','pack',Buffer.from('{"private":true}'))
  add('message','1','attachment',Buffer.from('exercise'))
  const plan=await restoreArchive(files,parent,entries)
  assert.equal(state.puts,0)
  for(const e of [{...entries[4],generated:false},{...entries[0],approved:false},{...entries[0],recipients:['s2']},
    {...entries[0],purpose:'recording'},{...entries[0],path:'invalid'}])assert.throws(()=>planArchive([e]))
  assert.throws(()=>planArchive(entries.slice(1)),/VersionChain/)
  const opts={action:'restore',snapshot:plan.snapshot,load:async({source,version})=>cache.get(source+version)}
  await assert.rejects(restoreArchive(files,parent,entries,{...opts,snapshot:'wrong'}))
  const bad=await restoreArchive(files,parent,entries,{...opts,load:async e=>e.source==='db'?Buffer.from('bad'):opts.load(e)})
  assert.deepEqual(bad,{complete:false,verified:2,blockedAt:2,retainSource:true})
  const result=await restoreArchive(start(),parent,entries,opts)
  assert.deepEqual(result,{complete:true,verified:7,retainSource:true})
  const count=state.puts
  await restoreArchive(start(),parent,entries,opts)
  assert.equal(state.puts,count)
  const audio=await files.locate(s1,entries[4])
  await files.revoke(parent,audio,'s1')
  const replay=await restoreArchive(start(),parent,entries,opts)
  assert.equal(replay.complete,false)
  await assert.rejects(files.locate(s1,entries[4]))
  cache.clear()
  const cold=start()
  assert.deepEqual((await cold.download(s2,await cold.locate(s2,entries[4]))).bytes,wav)
  assert.equal((await cold.download(parent,await cold.locate(parent,entries[0]))).bytes.toString(),'%PDF-old')
  assert.equal((await cold.download(parent,await cold.locate(parent,entries[1]))).bytes.toString(),'%PDF-new')
  await assert.rejects(cold.locate(s1,entries[0]))
  const all=[...state.items.keys()]
  assert.equal((await reconcile(store,parent,all)).requiresReview,false)
  const orphan=all[0].slice(0,-64)+'f'.repeat(64)
  const report=await reconcile(store,parent,[orphan,...all.slice(1)])
  assert.deepEqual(report.differences.map(d=>d.kind),['missing','orphan'])
  assert.ok(!JSON.stringify(report).includes('deeptutor/'))
  await assert.rejects(reconcile(store,teacher,all))
  await assert.rejects(reconcile(store,s1,all))
  assert.equal(state.items.size,all.length)
}))
