import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openPilot} from '../../backend/saas/app.mjs'
import {id} from '../../backend/saas/db.mjs'
import {createBos} from '../server/index.mjs'
import {makeOperator} from '../server/auth.mjs'

test('A03/A14 · 八种身份逐页核对运营查询、导出、撤权与关停',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'bos-matrix-')),file=join(dir,'operator.json')
  const hooks={},app=await openPilot({library:{packs:new Map()},hooks})
  t.after(async()=>{await app.close();await rm(dir,{recursive:true})})
  const reader={login:'reader',password:id()},writer={login:'analyst',password:id()}
  const settings={enabled:true,pilotReports:true,operators:await Promise.all([reader,writer].map(({login,password},i)=>makeOperator(login,password,i===1)))}
  const save=()=>writeFile(file,JSON.stringify(settings))
  await save()
  const bos=hooks.bos=await createBos({file,db:app.db})
  const account=()=>({login:'u'+id().slice(0,9),password:id(),consent:true})
  async function create(kind='family'){
    const {sid}=await app.call('register',{...account(),kind,label:'验收'})
    return {sid,...await app.call('state',{},sid)}
  }
  const parent=await create(),school=await create('school'),native=await create()
  await app.db.tx(q=>q.run('UPDATE accounts SET native_admin=true,native_id=$2 WHERE id=$1',native.actor,id()))
  await app.call('simulate',{order:parent.orders[0].id},parent.sid,parent.stamp)
  const child=account()
  await app.call('createChild',{...child,grade:4,request:id(),name:'学生'},parent.sid,parent.stamp)
  const student=await app.call('login',child),demo=await app.call('demo')
  const pages={'overview':'/bos',users:'/bos/users',learning:'/bos/learning',reviews:'/bos/reviews'}
  async function request(sid,p,input,expected,stamp=''){
    const req={method:input===null?'GET':'POST',headers:{host:'localhost',origin:'http://localhost','content-type':'application/json','x-session-stamp':stamp}}
    let code,value
    const res={writeHead(status,headers){code=status;if(code===302)assert.equal(headers.Location,'/?next='+encodeURIComponent(p))},end(body){value=body}}
    await bos.handle({req,res,p,sid,body:async()=>input,json:(status,body)=>{code=status;value=body}})
    assert.equal(code,expected,p)
    if(expected>=400)assert.doesNotMatch(JSON.stringify(value),/snapshotId|累计账号|学生人数|actor|filters/)
    return value
  }
  for(const sid of ['',student.sid,parent.sid,school.sid,native.sid,demo.sid]){
    const denied=sid?403:401
    await request(sid,'/bos/api/access',{},denied)
    for(const [section,page] of Object.entries(pages)){
      await request(sid,page,null,sid?403:302)
      await request(sid,'/bos/api/'+section,{},denied)
      await request(sid,'/bos/api/export',{section},denied)
    }
  }
  for(const credentials of [reader,writer]){
    const sid=await bos.signIn(credentials,'')
    const {stamp}=await request(sid,'/bos/api/access',{},200)
    for(const [section,page] of Object.entries(pages)){
      await request(sid,page,null,200)
      const {snapshotId,filters}=await request(sid,'/bos/api/'+section,{},200,stamp)
      const data=await request(sid,'/bos/api/export',{section,snapshotId,filters},credentials===writer?200:403,stamp)
      if(credentials===writer)assert.doesNotMatch(data,/私人答案|native_id|password|验收/)
    }
    settings.operators.find(x=>x.name===credentials.login).revoked=true
    await save()
    await request(sid,'/bos/api/export',{section:'overview'},403,stamp)
  }
  settings.enabled=false
  await save()
  for(const [section,page] of Object.entries(pages)){
    await request('',page,null,404)
    await request('','/bos/api/'+section,{},404)
    await request('','/bos/api/export',{section},404)
  }
  assert.equal((await app.call('state',{},student.sid)).owner,false)
})
