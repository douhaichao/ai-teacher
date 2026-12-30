import test from 'node:test'
import assert from 'node:assert/strict'
import {lab,available} from './c2-fixture.mjs'
import {virtualBucket,png,data} from './c2-files-fixture.mjs'
const unavailable=p=>assert.rejects(p,{code:'NotAvailable'})
test('C2 private OSS contract with actual DB and offline SDK double',{skip:!available},async t=>lab(async({store,root,seeds})=>{
  const {state,start,files}=virtualBucket(store)
  const {parent,s1,s2,s3,teacher}=seeds
  const count=async table=>+(await root.query('SELECT COUNT(*) AS n FROM '+table))[0][0].n
  let first,next
  await t.test('T13 source policy and sensitive kinds before any object IO',async()=>{
    for(const kind of ['recording','credentials','weights','__proto__'])await assert.rejects(files.upload(parent,data(png,{purpose:kind}),png))
    await unavailable(files.upload(parent,data(png,{source:'no-rights'}),png))
    await unavailable(files.upload(s1,data(),png))
    await assert.rejects(files.upload(parent,data(png,{name:'private.key'}),png))
    assert.equal(state.puts,0)
    assert.equal(await count('file_object'),0)
  })
  await t.test('T13 interrupted part, resume from DB, provider loses PUT acknowledgement',async()=>{
    state.interrupt=2
    await assert.rejects(files.upload(parent,data(),png),{code:'ObjectUnavailable'})
    assert.equal(state.items.size,1)
    assert.equal(await count('file_ref'),0)
    assert.equal((await files.review(parent))[0].state,'pending')
    state.lost=3
    await assert.rejects(start().upload(parent,data(),png),{code:'ObjectUnavailable'})
    assert.equal(state.items.size,2)
    first={...await start().upload(parent,data(),png),page:3}
    assert.equal(state.puts,4)
    assert.equal(state.items.size,3)
    assert.equal(await count('file_ref'),1)
    for(const k of state.items.keys())assert.match(k,/^deeptutor\/local\/attachments\/[a-f0-9]{64}\/[a-f0-9]{64}$/)
    assert.ok(state.headers.every(h=>h['x-oss-forbid-overwrite']==='true'&&h['x-oss-object-acl']==='private'))
    const downloaded=await files.download(parent,first)
    assert.deepEqual(downloaded.bytes,png)
    assert.deepEqual(Object.keys(downloaded).sort(),['bytes','cacheControl','media'])
    await assert.rejects(files.upload(parent,data(png,{name:'other.png'}),png),{code:'FileConflict'})
  })
  await t.test('T13 sibling, cross-household, page restrictions, revoke during read, no regrant on replay',async()=>{
    await unavailable(files.share(parent,first,'s3'))
    for(const actor of [s1,s2,s3,teacher])await unavailable(files.download(actor,first))
    await files.share(parent,first,'s1')
    await files.share(parent,first,'s2')
    await unavailable(files.download(s1,{...first,page:4}))
    await unavailable(files.download(s1,{...first,page:undefined}))
    state.onRead=async()=>{state.onRead=null;await files.revoke(parent,first,'s1')}
    await unavailable(files.download(s1,first))
    await unavailable(files.share(parent,first,'s1'))
    await unavailable(files.download(s1,first))
    await unavailable(files.revoke(teacher,first,'s2'))
    assert.deepEqual((await start().download(s2,first)).bytes,png)
    state.permit=false
    await unavailable(files.download(s2,first))
    state.permit=true
    state.acl='public-read'
    await unavailable(files.download(s2,first))
    state.acl='private'
    state.versioning='Suspended'
    await unavailable(files.download(s2,first))
    state.versioning='Enabled'
    state.objectAcl='public-read'
    await unavailable(files.download(s2,first))
    state.objectAcl='private'
  })
  await t.test('T14 version pin, old revision, repair from verified original, keep grants and head',async()=>{
    const changed=Buffer.concat([png,Buffer.from('edition2')])
    next={...await files.upload(parent,data(changed,{version:'v2',prior:first.revision}),changed),page:3}
    const [k,versions]=[...state.items][0]
    versions.set('later',Buffer.from('different bytes'))
    assert.deepEqual((await files.download(s2,first)).bytes,png)
    state.items.delete(k)
    await assert.rejects(files.download(parent,first),{code:'ObjectMissing'})
    await unavailable(files.download(s2,first))
    await assert.rejects(files.repair(parent,first,changed),{code:'ObjectCorrupt'})
    await start().repair(parent,first,png)
    await unavailable(files.download(s1,first))
    assert.deepEqual((await files.download(s2,first)).bytes,png)
    assert.deepEqual((await files.download(parent,next)).bytes,changed)
    assert.equal((await root.query("SELECT revision FROM file_head"))[0][0].revision,next.revision)
    assert.equal(await count('file_repair'),1)
    await unavailable(files.download(s2,next))
  })
  await t.test('T13/T14 after PUT but before DB commit, no duplicate object or new permissions',async()=>{
    const b=Buffer.from('%PDF-original')
    const doc=data(b,{source:'original',name:'原件.pdf',page:null,purpose:'original'})
    const before=state.puts
    await root.query("CREATE TRIGGER test_reject BEFORE UPDATE ON file_part FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='fail closed'")
    try{await assert.rejects(files.upload(parent,doc,b),{code:'StorageUnavailable'})}
    finally{await root.query('DROP TRIGGER test_reject')}
    const pending=(await files.review(parent)).find(x=>x.state==='pending')
    assert.ok(pending.unlinked)
    await unavailable(files.download(parent,pending))
    const original=await start().upload(parent,doc,b)
    assert.equal(state.puts,before+1)
    await unavailable(files.share(parent,original,'s2'))
    assert.deepEqual((await files.download(parent,original)).bytes,b)
    assert.equal((await files.review(teacher)).length,0)
  })
  await t.test('T13 corrupt byte stream quarantines new object, no destructive cleanup',async()=>{
    state.bad=true
    const countBefore=state.items.size
    await assert.rejects(files.upload(parent,data(png,{source:'bad'}),png),{code:'ObjectCorrupt'})
    state.bad=false
    const f=(await files.review(parent)).find(v=>v.state==='quarantine')
    assert.ok(f.unlinked)
    await unavailable(files.download(parent,{...f,page:3}))
    assert.equal(state.items.size,countBefore+1)
  })
}))
