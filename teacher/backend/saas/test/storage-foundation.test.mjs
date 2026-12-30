import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {plan,review,stage,labTable} from '../migration/batch.mjs'
import {readiness,estimate,assertLocation} from '../migration/cloud-check.mjs'
import {checkObjects,compare} from '../migration/compare.mjs'
import {schema,installLab,domains} from '../migration/schema.mjs'
import {connection} from '../cloud/settings.mjs'
import mysql from 'mysql2/promise'

const bytes=Buffer.from('study')
const file={sha256:createHash('sha256').update(bytes).digest('hex'),version:'v1',bytes:bytes.length}
const doc={environment:'local',source:'portal',version:'app-1',records:[
  {entity:'account',key:'k',scope:'home',data:{name:'不输出',native_id:'i-1'}},
  {entity:'account',key:'s',scope:'home',data:{name:'不输出',native_id:'i-2'}},
  {entity:'account',key:'k',scope:'other',data:{name:'不输出',native_id:'i-3'}},
  {entity:'order',key:'o',scope:'home',actor:'k',data:{amount:1990,currency:'CNY',status:'paid'}},
  {entity:'bean',key:'b',scope:'home',actor:'s',data:{delta:2}},
  {entity:'file',key:'f',scope:'home',actor:'s',data:{},file,access:['k','s']},
  {entity:'assignment',key:'a',scope:'home',actor:'s',data:{status:'pending'},refs:[{entity:'file',key:'f'}]}
]}
function change(edit){
  const tmp=structuredClone(doc)
  edit(tmp.records)
  return tmp
}
test('T03 stable source IDs never merge between environments, families, namespaces or name collisions',async()=>{
  const local=plan(doc)
  assert.deepEqual(await stage(null,null,doc),local.summary)
  assert.deepEqual(plan(change(x=>x.reverse())),local)
  const ids=[local,plan({...doc,environment:'live'})].flatMap(s=>s.entries.map(x=>x.target))
  assert.equal(new Set(ids).size,14)
  assert.ok(!ids.includes(plan({...doc,source:'native',records:[doc.records[0]]}).entries[0].target))
  for(const [fn,code] of [
    [x=>x[3].actor='nobody','UnmappedIdentity'],
    [x=>x[4].scope='other','UnmappedIdentity'],
    [x=>x[5].access.push('nobody'),'OrphanGrant'],
    [x=>x[2].data.native_id='i-1','AmbiguousBinding']
  ]){
    const invalid=change(fn)
    assert.throws(()=>plan(invalid))
    const queue=review(invalid)
    assert.ok(queue.some(x=>x.code===code))
    assert.doesNotMatch(JSON.stringify(queue),/nobody|home|i-1|不输出/)
  }
})
test('T07 reject unknown sources, extra fields, lost precision, secrets, missing files, orphans and non-lab targets',async()=>{
  for(const fn of [x=>x[1].data.token='s',x=>x[0].data.recording='r',x=>x[3].data.amount=1.234,
    x=>x[0].password='p',x=>x[6].refs[0].key='absent',x=>x.push(x[0]),x=>delete x[5].file,
    x=>x[5].file.bytes=-2,x=>x[0].entity='unknown'])assert.throws(()=>plan(change(fn)))
  for(const src of ['constructor','anything',['portal']])assert.throws(()=>plan({...doc,source:src}))
  assert.throws(()=>labTable('dt_c1_local','tenant'),/LabOnly/)
  await assert.rejects(installLab(null,'dt_c1',''),/LabOnly/)
  assert.throws(()=>schema('migration','other'))
  for(const domain of domains)assert.ok(schema(domain).ddl.every(x=>x.startsWith('CREATE TABLE ')&&!/DROP|TRUNCATE/.test(x)))
})
test('T05 requires validated TLS, private HTTPS, isolated permissions, version retention, cost and recovery proof',async t=>{
  const ok={db:{verified:true,tls:'TLSv1.2',version:'8.0.46',charset:'utf8mb4'},
    oss:{acl:'private',https:true,versioning:'Enabled',lifecycle:'none'},network:'private-verified',backup:'restored',quota:'confirmed',rights:'isolated'}
  assert.deepEqual(readiness(ok),[])
  for(const k of Object.keys(ok))assert.ok(readiness({...ok,[k]:undefined}).length)
  for(const db of [{verified:false},{tls:'TLSv1.1'},{tls:''},{version:'5.7.38'},{charset:'utf8'}])
    assert.ok(readiness({...ok,db:{...ok.db,...db}}).length)
  for(const oss of [{acl:'public-read'},{versioning:'Suspended'},{lifecycle:'unknown'},{https:false}])
    assert.ok(readiness({...ok,oss:{...ok.oss,...oss}}).length)
  const base={sql:{user:'dummy',password:'dummy',port:3306,database:'synthetic',host:'fake.mysql.rds.aliyuncs.com'}}
  const options=[]
  t.mock.method(mysql,'createConnection',async opt=>{options.push(opt);throw Error('untrusted')})
  await assert.rejects(connection({...base,sql:{...base.sql,host:'example.com'}}),/BadMysqlConfig/)
  await assert.rejects(connection({...base,ca:'file-does-not-exist.pem'}),/ENOENT/)
  await assert.rejects(connection(base),/untrusted/)
  assert.equal(options.length,1)
  assert.deepEqual(options[0].ssl,{rejectUnauthorized:true,verifyIdentity:true,minVersion:'TLSv1.2'})
  assert.equal(options[0].flags,'-LOCAL_FILES')
})
test('T05 deny unauthorized tenant, environment and encoded path. Unknown rates are never zero',()=>{
  const check=path=>assertLocation('local',path,{domain:'media',tenant:'t1'})
  check('deeptutor/local/media/t1/obj')
  for(const q of ['live/media/t1/o','local/backup/t1/o','local/media/t2/o','local/media/t1/../o','local/media/t1/%2F','local/media/t1/o?a'])
    assert.throws(()=>check('deeptutor/'+q))
  const size={assets:2**30,verified:12,restore:2**30,db:470,monthlyGB:1,requests:10005}
  assert.equal(estimate(size).monthly,null)
  assert.throws(()=>estimate({...size,verified:2**31}))
  const r=estimate({...size,rates:{dbPerMonth:1,ossGiBMonth:1,backupGiBMonth:1,egressGiB:1,per10k:1,restoreOnce:1}})
  assert.deepEqual([r.uploadBytes,r.oneOff,r.monthly],[2**30-12,2,6])
})
test('T09 independent comparison detects omissions, wrong child, money, ledger, ACL, digest, joins and extra rows',async()=>{
  assert.equal(compare(doc,change(x=>x.reverse())).equivalent,true)
  for(const [fn,reason] of [
    [x=>x.pop(),'missing'],[x=>x[3].actor='s','actor'],[x=>x[3].data.amount++,'ledger'],
    [x=>x[4].data.delta=-1,'aggregate'],[x=>x[5].file.sha256='0'.repeat(64),'object'],
    [x=>x[5].access.pop(),'access'],[x=>x[5].data.revoked=true,'access'],
    [x=>x[6].refs[0].key='absent','orphan'],[x=>x[3].actor='missing','unbound'],
    [x=>x.push({...x[3],key:'other'}),'unexpected'],[x=>x[3].data.amount=1.2,'invalid-unit']
  ]){
    const result=compare(doc,change(fn))
    assert.equal(result.equivalent,false)
    assert.ok(result.counts[reason],reason)
    assert.doesNotMatch(JSON.stringify(result),/home|不输出|1990|native_id/)
  }
  assert.throws(()=>compare({records:[]},{records:[]}))
  assert.deepEqual(await checkObjects(doc,async()=>bytes),{verified:1,failed:0})
  for(const body of [Buffer.from('wrong'),Buffer.from(''),null])assert.equal((await checkObjects(doc,async()=>body)).failed,1)
})
