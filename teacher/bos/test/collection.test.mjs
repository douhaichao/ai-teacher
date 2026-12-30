import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {makeOperator} from '../server/auth.mjs'
import {createBos} from '../server/index.mjs'
import {materialize,install,onlyUsers} from '../server/store.mjs'
import {report} from '../metrics/report.mjs'
import {openPilot} from '../../backend/saas/app.mjs'
import {id} from '../../backend/saas/db.mjs'
import {content} from '../../backend/saas/learning.mjs'
test('注册和学生建号后真实提交，复查轮次幂等，正式作业优先，重算不改学习记录',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'bos-collect-')),file=join(dir,'auth.json')
  const password=id()
  const cfg={enabled:true,practice:true,operators:[await makeOperator('operator',password)]}
  await writeFile(file,JSON.stringify(cfg))
  const pack='g4-math-1'
  const item={grade:4,id:pack,title:'演算',subject:'数学',questions:[{kind:'number',prompt:'10+7',answer:'17',explanation:'十加七。',skill:'加法',repeat:{prompt:'12+7',answer:'19',explanation:'十二加七。'}}]}
  const packs=new Map([[pack,{grade:4,...content(item,true)}]]),hooks={}
  const app=await openPilot({library:{packs},hooks})
  t.after(async()=>{await app.close();await unlink(file);await rmdir(dir)})
  hooks.bos=await createBos({file,db:app.db,packs})
  const parent={login:'local-parent',password:id(),kind:'family',label:'隔离测试',consent:true}
  const child={login:'local-student',password:id(),name:'测试',grade:4,consent:true,request:id()}
  const session=async sid=>{
    const s=await app.call('state',{},sid)
    return {s,call:(op,b)=>app.call(op,b,sid,s.stamp)}
  }
  const a=await session((await app.call('register',parent)).sid)
  await a.call('simulate',{order:a.s.orders[0].id})
  const {actor}=await a.call('createChild',child)
  await a.call('createChild',child)
  const b=await session((await app.call('login',child)).sid)
  const {round}=await b.call('practiceOpen',{pack})
  assert.ok(round)
  for(const answer of ['1','17','17'])await b.call('practiceCheck',{pack,answers:[answer],round})
  await b.call('practiceOpen',{pack})
  const task=(await a.call('practiceAssign',{request:id(),pack,students:[actor]})).results[0].id
  assert.deepEqual(await b.call('practiceOpen',{pack}),{task})
  await b.call('submit',{request:id(),id:task,index:0,answer:'11',repeat:false})
  const previous=(await b.call('state')).tasks.find(x=>x.id===task).progress[0].event
  await b.call('submit',{request:id(),id:task,index:0,answer:'17',repeat:false,previous})
  await install(app.db,cfg,Date.now())
  const data=await materialize(app.db,cfg,packs,null,Date.now())
  assert.equal(data.events.length,1);assert.equal(data.events[0].score,0)
  const r=report(data,{},'overview')
  assert.equal(r.growth.today,2)
  assert.equal(r.growth.channels.created,1)
  assert.deepEqual([r.period.published,r.period.active,r.period.first,r.period.retry,r.period.wrong,r.period.corrected],[1,1,1,1,1,1])
  assert.doesNotMatch(JSON.stringify(r),/十加七|local-student|local-parent/)
  const partial=report(await onlyUsers(app.db,cfg,Date.now()),{},'overview')
  assert.equal(partial.users.total,2);assert.equal(partial.unavailable,true)
  assert.equal(partial.period,undefined)
  for(const flag of ['practice','legacy','island']){
    const off=await materialize(app.db,{...cfg,practice:true,legacy:true,island:true,[flag]:false},packs,dir,Date.now())
    assert.equal(off.coverage[flag],'off')
    assert.equal(report(off,{},'overview').period.corrected,1)
    if(flag==='practice')assert.equal(off.events.length,0)
  }
  const saved=await app.db.tx(q=>q.one('SELECT count(*) n FROM bos.birth'))
  await assert.rejects(app.db.tx(async q=>{await q.run('DELETE FROM bos.birth'); throw Error('rollback')}))
  assert.deepEqual(await app.db.tx(q=>q.one('SELECT count(*) n FROM bos.birth')),saved)
  const sid=await hooks.bos.signIn({login:'operator',password},'')
  const query=async (input={})=>{
    let result
    const req={method:'POST',headers:{origin:'http://localhost',host:'localhost','content-type':'application/json','x-session-stamp':hooks.bos.resolve(sid).stamp}}
    await hooks.bos.handle({req,res:{},sid,p:'/bos/api/overview',body:async()=>input,json:(status,data)=>{result={status,data}}})
    return result
  }
  const snapshot=await query()
  assert.equal(snapshot.status,200)
  await app.db.tx(q=>q.run('ALTER TABLE bos.checks RENAME TO disabled_checks'))
  const stale=await query({refresh:true})
  assert.equal(stale.data.status,'stale')
  assert.equal(stale.data.snapshotId,snapshot.data.snapshotId)
  hooks.bos.reset()
  const partialResponse=await query()
  assert.equal(partialResponse.data.status,'partial');assert.equal(partialResponse.data.users.total,2)
  assert.equal(partialResponse.data.period,undefined)
  await app.db.tx(q=>q.run('ALTER TABLE bos.disabled_checks RENAME TO checks'))
  assert.equal((await query({refresh:true})).data.status,'ready')
  await app.db.tx(q=>q.run('ALTER TABLE bos.audit RENAME TO disabled_audit'))
  assert.equal((await query()).status,503)
  await assert.rejects(hooks.bos.signIn({login:'operator',password:id()},''),{status:401})
  assert.ok((await b.call('state')).tasks.length)
  await app.db.tx(q=>q.run('ALTER TABLE bos.disabled_audit RENAME TO audit'))
})
