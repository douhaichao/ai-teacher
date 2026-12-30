import test from 'node:test'
import assert from 'node:assert/strict'
import {available,lab,now,rule} from './c2-fixture.mjs'
import {familyStorage} from '../storage/index.mjs'
import {virtualBucket} from './c2-files-fixture.mjs'
import {transactions,dispatch,integer} from '../storage/mysql.mjs'
import {learning,project,dailySummary,dayNumber} from '../storage/learning.mjs'
const job=(id,student='s1')=>({student,id,subject:'数学',title:'合成练习',question:'2+5',solution:'7',request:'assign-'+id})
const denied=p=>assert.rejects(p,{code:'NotAvailable'})
test('C2 scoped MySQL repositories and command recovery',{skip:!available},async t=>lab(async({store,pool,root,seeds,service,connect,options})=>{
  const {parent,s1,s2,teacher,s3}=seeds
  const day=dayNumber(now)
  const one=async(sql,...args)=>(await root.execute(sql,args))[0][0]
  const assign=id=>service.assign(parent,job(id))
  await t.test('T10 pinned connections, readonly boundary, stale epoch, exact units and limits',async()=>{
    const same=await store.write(async q=>{
      const first=await q.one('SELECT CONNECTION_ID() AS n')
      return first.n===(await q.one('SELECT CONNECTION_ID() AS n')).n
    })
    assert.equal(same,true)
    await assert.rejects(store.read(q=>q.run('UPDATE command_receipt SET result=NULL')))
    await assert.rejects(transactions(pool,{...options,generation:2}).write(()=>{}),{code:'StaleWriter'})
    await assert.rejects(transactions(pool,{...options,timeout:130}).read(q=>q.one('SELECT SLEEP(1)')),{code:'TimedOut'})
    assert.equal(integer('9223372036854775807'),'9223372036854775807')
    for(const v of [9007199254740992,'9223372036854775808',-2.3,'01'])assert.throws(()=>integer(v))
    await assert.rejects(store.write(q=>q.run("INSERT INTO access_session VALUES ('a','b',0,'family','s1',1)")))
  })
  await t.test('T11 owners, school, two children, cross environment, suspended seats and stale session',async()=>{
    await assign('A')
    await service.assign(parent,job('B','s2'))
    await service.assign(teacher,job('A','s3'))
    assert.equal(await service.count(parent),'2')
    assert.equal(await service.count(s1),'1')
    assert.equal((await service.exportRows(teacher))[0].student,'s3')
    assert.equal((await service.detail(parent,'s1','A')).solution,'7')
    assert.equal('solution' in await service.detail(s1,'s1','A'),false)
    assert.equal((await service.list(s3)).length,1)
    for(const bad of [null,{}, {...s1,role:'owner'}, {...s1,space:'school'}, {...s1,stamp:s2.stamp}]){
      await denied(service.list(bad))
    }
    for(const bad of [s2,teacher,s3]){
      await denied(service.detail(bad,'s1','A'))
      await denied(service.list(bad,{student:'s1'}))
      await denied(service.history(bad,'s1'))
      await denied(service.count(bad,{student:'s1'}))
      await denied(service.exportRows(bad,{student:'s1'}))
      await denied(service.assign(bad,job('C')))
      await denied(service.report(bad,'s1',day))
    }
    await denied(service.exportRows(s1))
    await denied(learning((await connect('service','live')).store,rule).list(parent))
    const bound=await familyStorage({db:store,objects:virtualBucket(store).transport,authorize:()=>false,grade:rule})(s1)
    assert.equal(await bound.count(),'1')
    assert.equal(bound.repair,undefined)
    await root.query("UPDATE access_seat SET held=1 WHERE actor_id='s1'")
    await denied(bound.list())
    await denied(service.detail(s1,'s1','A'))
    await denied(service.detail(parent,'s1','A'))
    assert.equal(await service.count(parent),'1')
    await root.query("UPDATE access_seat SET held=0 WHERE actor_id='s1'")
    const first=(await service.list(parent,{limit:1}))[0]
    assert.equal((await service.list(parent,{limit:1,after:first}))[0].id,'B')
  })
  await t.test('T10 twenty requests, a single grade, ledger reward and post-commit notification',async()=>{
    const body={student:'s1',id:'A',answer:'7',request:'answer',version:1}
    const results=await Promise.all(Array.from({length:20},()=>service.submit(s1,body)))
    assert.ok(results.every(r=>r.result==='correct'&&r.version===2))
    await assert.rejects(service.submit(s1,{...body,answer:'2'}),{code:'RequestReused'})
    await assert.rejects(service.submit(s1,{...body,request:'again'}),{code:'StaleTask'})
    assert.equal((await service.history(s1,'s1')).length,1)
    assert.equal((await service.report(parent,'s1',day)).beans,'20')
    const worker=(await connect('worker')).store
    await assert.rejects(worker.read(q=>q.one('SELECT * FROM lesson_task')))
    assert.throws(()=>learning(worker,rule))
    const deliveries=[]
    const run=()=>dispatch(worker,async m=>{deliveries.push(m.idempotencyKey);return true})
    await Promise.all([run(),run()])
    assert.equal(deliveries.length,1)
    const paid=await Promise.allSettled([1,2].map(n=>service.spend(s1,{request:'buy-'+n,amount:'15'})))
    assert.equal(paid.filter(p=>p.status==='fulfilled').length,1)
    assert.equal((await service.report(s1,'s1',day)).beans,'5')
  })
  await t.test('T10 rollback discards effects and an unknown delivery goes to review without auto-resend',async()=>{
    const c={space:'family',actor:'parent'}
    const worker=(await connect('worker')).store
    const create=(key,fail)=>store.command(()=>c,key,['demo'],async(q,x,enqueue)=>{
      await enqueue('mock_action',{count:1})
      if(fail)throw Error('rollback')
      return {accepted:true}
    })
    await assert.rejects(create('ignored',true))
    let calls=0
    const send=async()=>{calls++;throw Error('acknowledgement lost')}
    assert.equal(await dispatch(worker,send),'idle')
    await create('queued',false)
    assert.equal(await dispatch(worker,send),'review')
    await create('queued',false)
    assert.equal(await dispatch(worker,send),'idle')
    assert.equal(calls,1)
  })
  await t.test('T10 lost COMMIT reply queries same receipt without executing twice',async()=>{
    let calls=0
    const proxy={getConnection:async()=>{
      const c=await pool.getConnection()
      if(!calls++){
        const commit=c.commit.bind(c)
        c.commit=async()=>{await commit();throw Error('socket closed after commit')}
      }
      return c
    }}
    const uncertain=learning(transactions(proxy,options),rule)
    const body=job('C')
    const result=await uncertain.assign(parent,body)
    assert.deepEqual(result,await service.assign(parent,body))
    assert.equal(calls,2)
    const start=await one("SELECT COUNT(*) AS n FROM lesson_task WHERE task_id='C'")
    assert.equal(+start.n,1)
  })
  await t.test('T10 real InnoDB deadlock triggers bounded retry only for receipt-protected transactions',async()=>{
    let unlock
    const wait=new Promise(r=>{unlock=r})
    const c={space:'family',actor:'parent'}
    let attempts=0
    const race=(a,b)=>store.command(()=>c,'race-'+a,[a,b],async q=>{
      await q.one('SELECT task_id FROM lesson_task WHERE space_id=? AND student=? AND task_id=? FOR UPDATE','family','s1',a)
      if(++attempts===2)unlock()
      await wait
      await q.one('SELECT task_id FROM lesson_task WHERE space_id=? AND student=? AND task_id=? FOR UPDATE','family','s1',b)
      return {a,b}
    })
    await Promise.all([race('A','C'),race('C','A')])
    assert.equal(attempts,3)
  })
  await t.test('T12 generated partial uniqueness, unknown and zero, DB-level BOS isolation',async()=>{
    await service.observation(parent,{id:'x',student:'s1',request:'ox',minutes:null})
    await assert.rejects(service.observation(parent,{id:'y',student:'s1',request:'oy',minutes:0}),{code:'Conflict'})
    await denied(service.observation(s1,{id:'z',student:'s1',request:'oz',minutes:0}))
    await service.observation(parent,{id:'x',student:'s2',request:'oy',minutes:0})
    const [records]=await root.query('SELECT minutes FROM tutor_observation ORDER BY student')
    assert.deepEqual(records.map(r=>r.minutes),[null,0])
    const reporter=(await connect('report')).store,projector=(await connect('projector')).store
    await assert.rejects(projector.read(q=>q.one('SELECT entry FROM learning_event')))
    await assert.rejects(projector.read(q=>q.one('SELECT solution FROM lesson_task')))
    await project(projector,day)
    assert.deepEqual(await dailySummary(reporter,day),{suppressed:true})
    await assert.rejects(reporter.read(q=>q.one('SELECT * FROM learning_event')))
    await assert.rejects(reporter.read(q=>q.one('SELECT * FROM file_object')))
    await assert.rejects(store.read(q=>q.one('SELECT * FROM bos_daily')))
    const row=await one('SELECT students,completed,samples,correct FROM bos_daily')
    assert.deepEqual(Object.values(row).map(Number),[1,1,1,1])
    await root.query("UPDATE access_seat SET member_rev=2 WHERE actor_id='s1'")
    await denied(service.detail(s1,'s1','A'))
  })
}))
