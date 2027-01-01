import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID as id} from 'node:crypto'
import {makeOperator} from '../server/auth.mjs'
import {createBos} from '../server/index.mjs'
import {database} from '../../backend/saas/db.mjs'
import {openEditorial} from '../../backend/saas/authoring/store.mjs'
import {saveNeeds} from '../../backend/saas/authoring/gaps.mjs'
import {requests} from '../../backend/saas/test/authoring-fixture.mjs'

test('S4 BOS 权限与同站会话，报表、跨域、撤权、编题与预算分离',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'bos-s4-')),file=join(dir,'ops.json')
  const db=await database(),ed=await openEditorial()
  let bos
  t.after(async()=>{await bos?.close();await ed.close();await db.close();await rm(dir,{recursive:true})})
  const password=id(),roles=['report','author','review','publish','budget','other']
  const operators=await Promise.all(roles.map(async role=>{
    const o=await makeOperator(role,password,true)
    if(role!=='report')o.content={domain:role==='other'?'another':'lab',roles:[role==='other'?'author':role]}
    return o
  }))
  const config={enabled:true,operators}
  const save=()=>writeFile(file,JSON.stringify(config))
  await save()
  await saveNeeds(ed,'lab','w1',requests('G7-M1'))
  const editorial={enabled:true,isolated:true,db:ed,domain:'lab',audiences:['internal'],receiver:{apply:()=>{throw Error()}}}
  bos=await createBos({file,db,editorial})
  const call=async(sid,p,body,status=200,extra={})=>{
    let out,code
    const req={method:body===null?'GET':'POST',headers:{host:'localhost',origin:'http://localhost',
      'content-type':'application/json','x-session-stamp':extra['x-session-stamp']??bos.resolve(sid)?.stamp,...extra}}
    const res={writeHead(c){code=c},end(v){out=v}}
    await bos.handle({sid,req,res,p,body:async()=>body,json:(s,b)=>{code=s;out=b}})
    assert.equal(code,status,p)
    return out
  }
  const api=(s,b,code,h)=>call(s,'/bos/api/content',b,code,h)
  const [report,author,review,publish,budget,other]=await Promise.all(roles.map(login=>bos.signIn({login,password})))
  for(const viewer of [report,other]){
    assert.equal((await call(viewer,'/bos/api/access',{})).content,undefined)
    for(const p of ['/bos/content','/bos/content.mjs','/bos/content.css'])await call(viewer,p,null,403)
    await api(viewer,{action:'list'},403)
  }
  await api('',{action:'list'},401)
  await api(author,{action:'list'},409,{'x-session-stamp':'stale'})
  await api(author,{action:'list'},403,{origin:'http://other'})
  await api(author,{action:'list',domain:'elsewhere'},422)
  await call(author,'/bos/api/export',{section:'content'},422)
  const {keys}=(await api(author,{action:'list'})).needs[0]
  const {token,ceiling}=await api(author,{action:'preview',keys})
  const input={action:'confirm',token,keys,ceiling,request:id()}
  for(const who of [review,publish,budget])await api(who,input,403)
  const {id:batch}=await api(author,input)
  await api(author,{action:'cancel',batch:id()},404)
  const {proof}=await api(author,{action:'run',batch})
  const detail={action:'detail',batch,proof}
  const blank=await api(review,detail)
  assert.ok(blank.blind)
  assert.doesNotMatch(JSON.stringify(blank),/answer|hint|reason|evidence|solution/)
  await api(budget,detail,403);await api(publish,detail,403)
  const amounts=await api(budget,{action:'list'})
  assert.equal(amounts.batches[0].cost.settled,0)
  assert.doesNotMatch(JSON.stringify(amounts),/"(proof|answer|item|teaching|prompt|body)":/)
  const oldStamp=bos.resolve(author).stamp
  operators[1].content.roles=[]
  await save()
  await api(author,detail,403,{'x-session-stamp':oldStamp})
  const logs=await db.tx(q=>q.all("SELECT criteria FROM bos.audit WHERE action='content'"))
  assert.doesNotMatch(JSON.stringify(logs),/proof|answer|教学|evidence|prompt|password/)
  await bos.close()
  bos=await createBos({file,db,editorial,origin:'https://study.invalid'})
  const fresh=await bos.signIn({login:'review',password})
  await call(fresh,'/bos/content',null,403)
})
