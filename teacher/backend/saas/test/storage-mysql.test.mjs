import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {laboratory,binary} from '../migration/lab.mjs'
import {plan,stage,readStage} from '../migration/batch.mjs'
import {control} from '../migration/ownership.mjs'
import {compare} from '../migration/compare.mjs'

const available=process.platform==='win32'&&existsSync(binary)
test('C1 disposable MySQL 8, named pipe only',{skip:!available},async t=>laboratory(async({db,install,table,connect,restricted,badTLS})=>{
  const local=table('local'), live=table('live'), area=table('migration')
  await t.test('T05 TLS pipe with lab MySQL certificate rejects an untrusted CA and a mismatched host',async()=>{
    assert.equal(await badTLS(false),'issuer')
    assert.equal(await badTLS(true),'hostname')
  })
  await t.test('T06 reinstall, enforce every role boundary, membership, grade and owner',async()=>{
    await install()
    const roles={local:'tenant',live:'tenant',migration:'migration_run',catalog:'release_index',editorial:'review_event',ops:'rule_revision'}
    for(const [domain,own] of Object.entries(roles)){
      const actor=await restricted(domain)
      try{
        const name=table(domain)
        await actor.query('SELECT * FROM '+name+'.'+own)
        for(const [other,tab] of Object.entries(roles)){
          if(domain!==other)await assert.rejects(actor.query('SELECT * FROM '+table(other)+'.'+tab),{errno:1142})
        }
        for(const tab of ['mysql.user',name+'.writer_epoch',name+'.change_journal'])await assert.rejects(actor.query('SELECT * FROM '+tab),{errno:1142})
        if(domain==='local'){
          await actor.query("INSERT INTO "+name+".tenant VALUES ('a','1'),('b','2')")
          const insert="INSERT INTO "+name+".member(space_id,actor_id,role_code,inactive,grade) VALUES "
          await actor.query(insert+"('a','1','owner',0,NULL),('b','1','owner',0,NULL)")
          await assert.rejects(actor.query(insert+"('a','2','owner',0,NULL)"),{errno:1062})
          await assert.rejects(actor.query(insert+"('a','2','student',0,10)"),{errno:3819})
          await assert.rejects(actor.query(insert+"('c','2','student',0,4)"),{errno:1452})
        }
      }finally{actor.destroy()}
    }
  })
  await t.test('T07 crash after page, resume, rerun, reject altered snapshot or data',async()=>{
    const doc={environment:'local',source:'portal',version:'v1',records:[
      {scope:'a',entity:'account',key:'1',data:{name:'匿名 🐱'}},
      {scope:'b',entity:'account',key:'1',data:{name:'匿名 🐱'}},
      {scope:'a',entity:'order',key:'o',actor:'1',data:{amount:1990,currency:'CNY'}},
      {scope:'a',entity:'receipt',key:'r',actor:'1',refs:[{entity:'order',key:'o'}],data:{amount:1990}}
    ]}
    const options={origin:'local',batch:'b1',snapshot:plan(doc).summary.snapshot,chunk:1,action:'stage'}
    const m=await restricted('migration')
    try{
      await assert.rejects(stage(m,area,doc,{...options,afterPage(){throw Error('interrupted')}}),/interrupted/)
      const [[r]]=await db.query('SELECT pos,kind FROM '+area+'.import_issue')
      assert.equal(+r.pos,1)
      assert.equal(r.kind,'ReplayRequired')
      await assert.rejects(readStage(m,area,'b1'),/Incomplete/)
      await assert.rejects(stage(m,area,doc,options),/NeedsReview/)
      await assert.rejects(stage(m,area,doc,{...options,origin:'live'}),/Confirmation/)
      const other={...doc,version:'v2'}
      await assert.rejects(stage(m,area,other,{...options,snapshot:plan(other).summary.snapshot}),/SnapshotChanged/)
      const resume={...options,action:'resume'}
      const result=await stage(m,area,doc,resume)
      assert.deepEqual(result,{state:'staged',checkpoint:4})
      assert.deepEqual(await stage(m,area,doc,options),result)
      assert.equal(compare(doc,await readStage(m,area,'b1')).equivalent,true)
      await db.query("UPDATE "+area+".import_row SET body=JSON_SET(body,'$.data.x',1) WHERE pos=2")
      await assert.rejects(readStage(m,area,'b1'),/CorruptStage/)
      await assert.rejects(stage(m,area,doc,options),/CorruptStage/)
    }finally{m.destroy()}
  })
  await t.test('T08 single writer, race, stale job, rollback after new changes, revoke and delete',async()=>{
    const link=await connect()
    try{
      const a=control(db,local),b=control(link,local)
      let token={writer:'source',generation:1}
      const first={key:'account',request:'a',op:'upsert',before:null,data:{beans:20}}
      const created=await a.put(token,first)
      assert.deepEqual(await b.put(token,first),created)
      await assert.rejects(a.put(token,{...first,data:{beans:30}}),/RequestReused/)
      const race=await Promise.allSettled([a,b].map((c,i)=>c.put(token,{...first,request:'r'+i,before:created.proof,data:{beans:30+i}})))
      assert.equal(race.filter(v=>v.status==='fulfilled').length,1)
      assert.equal(race.find(v=>v.status==='rejected').reason.code,'Divergence')
      const latest=race.find(v=>v.status==='fulfilled').value
      const stopped=await a.freeze(token)
      await assert.rejects(b.put(token,first),/StaleEpoch/)
      await assert.rejects(b.put(stopped,first),/Frozen/)
      await assert.rejects(b.replay({...stopped,cutoff:'0'}),/NotFrozen/)
      assert.equal(await a.replay(stopped,1),1)
      await assert.rejects(b.handoff(stopped,'target'),/MissingEvents/)
      token=await a.cancel(stopped)
      assert.equal(token.writer,'source')
      const file=await a.put(token,{...first,key:'f',request:'f'})
      const freeze=await b.freeze(token)
      assert.equal(await a.replay(freeze),2)
      assert.equal(await a.replay(freeze),0)
      const target=await b.handoff(freeze,'target')
      await assert.rejects(a.put(token,first),/StaleEpoch/)
      await a.put(target,{key:'account',request:'rr',op:'revoke',before:latest.proof})
      await b.put(target,{key:'f',request:'dd',op:'delete',before:file.proof})
      const reverse=await b.freeze(target)
      await assert.rejects(a.handoff(reverse,'source'),/MissingEvents/)
      assert.equal(await a.replay(reverse),2)
      assert.equal(await b.replay(reverse),0)
      const back=await a.handoff(reverse,'source')
      assert.equal(back.writer,'source')
      const [rows]=await db.query('SELECT payload FROM '+local+'.replica')
      assert.deepEqual(rows.map(x=>x.payload.op).sort(),['delete','delete','revoke','revoke'])
      const end=await b.freeze(back)
      await db.query("UPDATE "+local+".replica SET payload=JSON_OBJECT() WHERE side='target'")
      await assert.rejects(a.handoff(end,'target'),/Divergence/)
      assert.equal((await control(db,live).put({generation:1,writer:'source'},first)).seq,'1')
    }finally{link.destroy()}
  })
  await t.test('T08 twenty simultaneous submissions share a single receipt',async()=>{
    const clients=[]
    try{
      for(let i=0;i<20;i++)clients.push(await connect())
      const owners=clients.map(c=>control(c,live))
      const command={key:'one-payment',request:'dedup',op:'upsert',before:null,data:{amount:1990}}
      const token={writer:'source',generation:1}
      const receipts=await Promise.all(owners.map(o=>o.put(token,command)))
      assert.equal(receipts.length,20)
      assert.equal(new Set(receipts.map(x=>x.seq)).size,1)
      const [[v]]=await db.query("SELECT COUNT(*) AS n FROM "+live+".change_journal WHERE JSON_EXTRACT(payload,'$.data.amount')=1990")
      assert.equal(+v.n,1)
    }finally{clients.forEach(c=>c.destroy())}
  })
  await t.test('T06 refuses unexpected schema changes',async()=>{
    await install()
    await db.query('GRANT SELECT ON '+local+'.writer_epoch TO r_'+local)
    await assert.rejects(install(),/SchemaDrift/)
    await db.query('REVOKE SELECT ON '+local+'.writer_epoch FROM r_'+local)
    await install()
    await db.query('ALTER TABLE '+local+'.tenant ADD extra INT')
    await assert.rejects(install(),/SchemaDrift/)
  })
}))
