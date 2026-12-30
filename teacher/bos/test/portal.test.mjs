import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises'
import {makeOperator} from '../server/auth.mjs'
import {createPortal} from '../../backend/saas/portal.mjs'
import {id} from '../../backend/saas/db.mjs'

test('运营入口、登录边界、快照、导出、权限回收和停用',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'bos-')),opsFile=join(dir,'ops.json')
  const pass=id(),admin={login:'operator',password:pass}
  const config={enabled:true,operators:[await makeOperator(admin.login,pass,true)]}
  const save=()=>writeFile(opsFile,JSON.stringify(config))
  await save()
  const portal=await createPortal({opsFile,study:{individual:true,personalized:true},library:{packs:new Map()}})
  t.after(async()=>{await portal.close();await unlink(opsFile);await rmdir(dir)})
  let cookie='',stamp=''
  async function call(path,data={},status=200,origin='http://localhost'){
    const req=Readable.from([Buffer.from(JSON.stringify(data))])
    req.method=data===null?'GET':'POST'
    req.headers={cookie,host:'localhost',origin,'content-type':'application/json','x-session-stamp':stamp}
    const res={setHeader(k,v){if(k==='Set-Cookie')cookie=v.map(x=>x.split(';')[0]).join('; ')},
      writeHead(code,h){this.status=code;this.h=h},end(out){this.body=out?.toString()}}
    await portal.handle(req,res,path)
    assert.equal(res.status,status,path+' '+res.body?.slice(0,55))
    if(res.h?.['Content-Type']?.startsWith('application/json')){
      const b=JSON.parse(res.body);if(b.stamp)stamp=b.stamp;return b
    }
    return res
  }
  const api=(k,...v)=>call('/bos/api/'+k,...v)
  assert.equal((await call('/bos',null,302)).h.Location,'/?next=%2Fbos')
  await api('overview',{},401);await call('/bos/secrets',null,404)
  await call('/v1/register',{...admin,consent:true},409)
  await call('/v1/register',{login:'private-name',password:id(),consent:true})
  await call('/bos',null,403);await api('access',{},403);await api('export',{},403)
  await call('/v1/login',{...admin,password:id()},401)
  assert.ok((await call('/v1/login',admin)).operations)
  await call('/v1/state',{},401)
  await call('/bos',null)
  await api('overview',{},409)
  await api('access',{},403,'http://other')
  await api('access')
  await api('reasonQuota',{action:'status'},403)
  await api('reasonQuota',{action:'update'},403)
  await api('tutorRelease',{action:'status'},403)
  await api('tutorRelease',{action:'update',stage:'live',scope:'all',confirmed:true,cloud:true,revision:null},403)
  await api('overview',{filters:{actor:id()}},422)
  const before=await api('overview')
  assert.equal(before.users.total,1);assert.equal(before.growth.today,1)
  assert.equal(before.growth.channels.register,1)
  const snapshotId=before.snapshotId
  for(const section of ['users','learning','reviews']){
    const b=await api(section,{snapshotId})
    assert.doesNotMatch(JSON.stringify(b),/private-name|native_id|password|answer":/)
  }
  const b={section:'overview',filters:before.filters,snapshotId}
  const download=(await api('export',b)).body
  assert.match(download,/累计账号/)
  assert.ok(download.includes('"用户规模","累计账号","'+before.users.total+'"'))
  assert.ok(download.includes('"用户增长","今日新增","'+before.growth.today+'"'))
  assert.doesNotMatch(download,/private-name|native_id|password|@/)
  await api('export',{...b,filters:{...b.filters,scope:'school'}},409)
  await api('overview',{refresh:true})
  await api('export',b,409)
  config.operators[0].export=false;await save()
  await api('access',{},403)
  await call('/v1/login',admin);assert.equal((await api('access')).export,false)
  await api('export',b,403)
  assert.equal((await api('overview')).users.total,1)
  await api('logout');await api('access',{},401)
  config.enabled=false;await save()
  await call('/bos',null,404);await api('access',{},404)
})
