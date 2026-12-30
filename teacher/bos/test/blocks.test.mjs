import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {database,id} from '../../backend/saas/db.mjs'
import {report} from '../metrics/report.mjs'
import {taskBuffer} from '../metrics/blocks.mjs'
import {calculator} from '../server/compute.mjs'
import {materialize} from '../server/store.mjs'
import {sampleLibrary,seed} from './pilot-sample.mjs'

test('A16 · 分批快照隔离并发复核，多个共享块与小库及独立线程口径一致',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'bos-check-'))
  const db=await database()
  t.after(async()=>{await db.close();await rm(dir,{recursive:true})})
  const sample=sampleLibrary(dir),at=Date.parse('2026-04-18T08:00:00+08:00')
  await seed(db,sample,at,1)
  const read=(valid)=>materialize(db,{pilotReports:true},null,null,at,sample.library.reporting(at),valid)
  const s=await read()
  await assert.rejects(read(()=>false),/invalidated/)
  const slice=db.readSlice
  let calls=0
  db.readSlice=async fn=>{
    if(++calls===2)await db.tx(async q=>{
      const a=await q.one(`SELECT * FROM assignments WHERE completed IS NOT NULL AND progress->'0'->>'trouble'='false' LIMIT 1`)
      await q.run('UPDATE assignments SET completed=NULL,progress=$2 WHERE id=$1',a.id,JSON.stringify({0:{trouble:true}}))
      // Same millisecond as the snapshot. The evidence watermark excludes this appeal.
      await q.run(`INSERT INTO evidence(space,student,task,question,request,fingerprint,id,entry,created)
        VALUES($1,$2,$3,0,$4,$5,$6,$7,$8)`,a.space,a.student,a.id,id(),id(),id(),JSON.stringify({action:'appeal',result:'needs_review'}),at)
    })
    return slice(fn)
  }
  const during=await read()
  assert.deepEqual(report(during,{},'overview').period,report(s,{},'overview').period)
  assert.equal(report(await read(),{},'overview').period.finished,5)
  const large={...s,tasks:Array.from({length:4201},(_,i)=>({...s.tasks[i%s.tasks.length],targeted:i%3===0,
    grade:i%2?4:7,subject:['数学','英语','语文'][i%3]}))}
  const b=taskBuffer()
  for(const task of large.tasks)b.add(task)
  const {tasks,...base}=large,packed={...base,...b.finish()}
  assert.equal(packed.packed.blocks.length,2)
  assert.doesNotMatch(JSON.stringify(packed.packed.dictionary),/私人答案|内部学生|测试题干|内部解析/)
  const compute=calculator()
  for(const [section,filters] of [['learning',{}],['reviews',{grade:4}],['overview',{}],['users',{}]]){
    const expected=report(large,filters,section)
    assert.deepEqual(report(packed,filters,section),expected)
    assert.deepEqual(await compute(packed,filters,section,()=>true),expected)
  }
  await assert.rejects(compute(packed,{},'learning',()=>false),{bosStatus:409})
})
