import test from 'node:test'
import assert from 'node:assert/strict'
import {config,decodeSettings,diagnostic} from '../cloud/settings.mjs'
import {allowPrivateBucket,storeOnce,retrieve} from '../cloud/objects.mjs'
import {digest,sha,objectKey} from '../cloud/catalogue.mjs'
import {encode,decode,ensureSchema} from '../cloud/mysql.mjs'
import {serveLibrary} from '../cloud/runtime.mjs'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'

test('private bucket only, environment selection and bounded diagnostics',async()=>{
  const env={DT_OSS_PRIVATE_BUCKET:'sample-private',DT_OSS_REGION:'oss-cn-beijing',DT_OSS_ID:'x',DT_OSS_SECRET:'y',DT_MYSQL_PUBLIC:'outside',DT_MYSQL_PRIVATE:'inside'}
  assert.equal(config(env).sql.host,'outside')
  const prod=config({...env,DT_CLOUD_ENV:'prod'})
  assert.equal(prod.sql.host,'inside')
  assert.equal(prod.oss.endpoint,'https://oss-cn-beijing-internal.aliyuncs.com')
  assert.throws(()=>decodeSettings(Buffer.from('桶：example\n公共读')),{code:'InvalidPrivateBucket'})
  await assert.rejects(allowPrivateBucket({getBucketACL:async()=>({acl:'public-read'})},'any'),{code:'BucketNotPrivate'})
  assert.equal(diagnostic({message:'sensitive',code:'invalid data with spaces'}),'CloudError')
})
test('uploads require private ACL and correct digest, retries reuse only verified files',async()=>{
  const src=fileURLToPath(import.meta.url)
  const buf=await readFile(src),file={sha256:sha(buf),ext:'txt',size:buf.length}
  let stored=false,count=0
  const client={
    head:async key=>{
      assert.equal(key,objectKey(file))
      if(!stored)throw {status:404}
      return {meta:{sha256:file.sha256},res:{headers:{'content-length':buf.length}}}
    },
    put:async(key,b,args)=>{
      assert.deepEqual(b,buf)
      assert.equal(args.headers['x-oss-object-acl'],'private')
      assert.equal(args.headers['x-oss-forbid-overwrite'],'true')
      stored=true;count++
    },getACL:async()=>({acl:'private'})
  }
  assert.equal(await storeOnce(client,{src,file}),'stored')
  assert.equal(await storeOnce(client,{src,file}),'existing')
  assert.equal(count,1)
  client.getACL=async()=>({acl:'public-read'})
  await assert.rejects(storeOnce(client,{src,file}),{code:'ObjectNotPrivate'})
  await assert.rejects(retrieve({get:async()=>({content:Buffer.from('different')})},file),{code:'AssetMismatch'})
})
test('MySQL rows reconstruct the release including answer rules and variants',async()=>{
  const file={sha256:'a'.repeat(64),ext:'pdf',size:100}
  const meta={id:'exam-1111111111111111',title:'月考',grade:'四年级'}
  const rule={kind:'number',answer:'8',places:null,unit:''}
  const pack={pack:'g4-math-1',title:'小测',grade:4,subject:'数学',questions:[
    {skill:'计算',prompt:'4 + 4',rule,explanation:'和为 8',alt:{prompt:'2 × 4',rule,explanation:'积为 8'}}]}
  const b={format:1,packs:[pack],materials:[{type:'paper',meta,pdf:file,text:null,attribution:''}]}
  const {items,packs,questions}=encode(b,digest(b))
  const rows=(data,cols)=>data.map(values=>Object.fromEntries(cols.split(' ').map((c,i)=>[c,values[i]])))
  const args=[rows(items,'v item_no item_id category grade_label subject_name title pdf_key text_key metadata'),
    rows(packs,'v pack_no pack_id grade_no subject_name title passage'),
    rows(questions,'v pack_no question_no is_retest skill prompt choices answer_rule explanation')]
  assert.deepEqual(decode(...args),b)
  args[0][0].pdf_key='unrelated'
  assert.throws(()=>decode(...args),{code:'InvalidMetadata'})
  await assert.rejects(ensureSchema({query:async()=>[[{name:'dtl_v1_material',marker:'different'}]]}),{code:'TableNameCollision'})
  let calls=0
  const rt=serveLibrary(b,'mysql',async()=>{calls++;return Buffer.from('ok')})
  assert.deepEqual(rt.papers.list(),[meta])
  assert.deepEqual(rt.books(),[])
  await assert.rejects(rt.books(meta.id,'pdf'),{status:404})
  await assert.rejects(rt.papers.read('missing'),{status:404})
  assert.equal(calls,0)
  assert.equal((await rt.papers.read(meta.id)).toString(),'ok')
  assert.equal(calls,1)
})
