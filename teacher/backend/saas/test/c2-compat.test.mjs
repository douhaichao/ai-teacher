import test from 'node:test'
import assert from 'node:assert/strict'
import {lab,available,now} from './c2-fixture.mjs'
import {fixture} from './tutor-fixture.mjs'
import {originalView} from '../storage/legacy.mjs'
import {dayNumber} from '../storage/learning.mjs'
import {id} from '../db.mjs'

test('C2 T12 PGlite RLS and MySQL on the same isolated homework history',{skip:!available},async t=>{
  const f=await fixture(t,{enabled:false})
  const kid=f.kids[0],other=f.kids[1],parent=f.parent
  const task=await f.assign(kid,1)
  await f.act(kid,task,'submit','9')
  await f.act(kid,task,'submit','1')
  await f.assign(kid,2)
  const pg=f.app.db
  const {space,actor}=kid
  // Only the test fixture is edited. Create a Beijing midnight boundary,
  // missing and empty arrays, null and zero costs and equal timestamps.
  const input=await pg.tx(async q=>{
    const p=[space,actor]
    await q.run('UPDATE assignments SET created=$3 WHERE space=$1 AND student=$2',...p,now)
    await q.run(`UPDATE evidence SET entry=entry||jsonb_build_object('tags',jsonb_build_array()),created=$3 WHERE space=$1 AND student=$2 AND entry->>'result'='incorrect'`,...p,now)
    await q.run("UPDATE evidence SET created=$3 WHERE space=$1 AND student=$2 AND entry->>'result'='correct'",...p,now+1)
    await q.run('UPDATE beans SET created=$3 WHERE space=$1 AND student=$2',...p,now+1)
    const order=await q.one('SELECT id FROM orders WHERE space=$1',space)
    for(const cost of [null,0,2000000000,2000000000])
      await q.run('INSERT INTO usage(space,student,request,purpose,ordered,evidence,reserved,cost,created) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',...p,id(),'demo',order.id,id(),2000000000,cost,now)
    const rows=table=>q.all('SELECT * FROM '+table+' WHERE space=$1 AND student=$2',...p)
    return {tasks:await rows('assignments'),events:await rows('evidence'),beans:await rows('beans'),usage:await rows('usage')}
  })
  const view=(s,d)=>originalView(pg,s,actor,d,f.now())
  await assert.rejects(view(other,dayNumber(now)))
  await lab(async({root,service,family,seeds})=>{
    await family(space,{[actor]:'student',[other.actor]:'student',[parent.actor]:'owner'})
    for(const row of input.tasks)await root.execute("INSERT INTO lesson_task VALUES(?,?,?,?,?,'数学','合成','题干','答案',1)",
      [space,actor,row.id,String(row.created),row.completed==null?null:String(row.completed)])
    for(const e of input.events){
      const raw=JSON.stringify(e.entry)
      await root.execute("INSERT INTO learning_event(space_id,student,task_id,event_id,entry,source_text,created,seq) VALUES(?,?,?,?,?,?,?,?)",[space,actor,e.task,e.id,raw,raw,String(e.created),String(e.seq)])
    }
    for(const r of input.beans)await root.execute("INSERT INTO bean_entry VALUES(?,?,?,?,?)",[space,actor,r.request,r.delta,String(r.created)])
    for(const r of input.usage)await root.execute("INSERT INTO model_usage VALUES(?,?,?,?,?,?)",[space,actor,r.request,r.reserved,r.cost,String(r.created)])
    const day=dayNumber(now)
    assert.equal(dayNumber(now+1),day+1)
    await assert.rejects(service.report(seeds[other.actor],actor,day))
    for(const user of [kid,parent])for(const d of [day-1,day,day+1]){
      const expected=await view(user,d),auth=seeds[user.actor]
      const tasks=(await service.list(auth,{student:actor})).map(({id,created,completed})=>({id,created,completed}))
      const history=await service.history(auth,actor)
      const report=await service.report(auth,actor,d)
      assert.deepEqual({tasks,history,report},expected)
    }
    const before=await view(kid,day)
    assert.equal(before.history.length,2)
    assert.equal(before.report.cost,'4000000000')
    await root.execute('INSERT INTO model_usage VALUES (?,?,?,?,?,?)',[space,actor,id(),'9007199254740993','9007199254740993',String(now)])
    assert.equal((await service.report(seeds[actor],actor,day)).cost,'9007203254740993')
    assert.deepEqual(await view(kid,day),before)
  })
})
