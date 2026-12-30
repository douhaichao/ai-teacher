import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {id,hash} from '../db.mjs'
import {rate} from '../advisor.mjs'
import {publicPilot,cardOn} from '../study/rollout.mjs'
import {setupStudy,enableStudy} from '../study/index.mjs'
import {importCandidates,inspectCandidates,inventoryRows} from '../authoring/import.mjs'
import {openEditorial} from '../authoring/store.mjs'
import {mathGroup} from '../authoring/math.mjs'
import {newReviews} from '../../../bos/metrics/report.mjs'
import {taskBuffer,unpack} from '../../../bos/metrics/blocks.mjs'
import {csv} from '../../../bos/server/csv.mjs'
import {resources} from '../study/outcomes.mjs'

test('S6 逐批启用、缺签退回、到期关闭、单独关卡与关模型',t=>{
  const dir=mkdtempSync(join(tmpdir(),'s6-gate-'))
  t.after(()=>rmSync(dir,{force:true,recursive:true}))
  const space=id(),other=id()
  const env={DT_S6_PILOT:'on',DT_S6_SIGNOFF:join(dir,'approval.json'),DT_COACH_SPACES:space,DT_COACH_KEY:'SIMULATION ONLY',
    DT_COACH_RATE:rate.version}
  const signoff={phase:'math',spaces:[space],from:10,until:20,content:'TEST',review:'TEST',devices:'TEST',budget:'TEST',rollback:'TEST',privacy:'TEST'}
  const open=patch=>{
    const text=JSON.stringify({...signoff,...patch})
    writeFileSync(env.DT_S6_SIGNOFF,text)
    env.DT_S6_DIGEST=hash(text)
    return publicPilot(env,11)
  }
  const ctx=(study,roster=space,now=11)=>{
    const c={grade:4,period:{},space:roster,kind:'family',now}
    enableStudy(c,setupStudy(study,null,null,true))
    return c
  }
  assert.equal(publicPilot(env,11),null)
  assert.equal(open({devices:''}),null)
  const math=open({})
  assert.equal(ctx(math,other).study,undefined)
  assert.equal(ctx(math,space,20).study,undefined)
  assert.equal(cardOn(ctx(math),'G4-M1'),true)
  assert.equal(cardOn(ctx(math),'G4-E1'),false)
  assert.equal(ctx(math).study.allowModel,false)
  assert.equal(ctx(math).study.periodic,false)
  assert.equal(ctx(open({model:true})).study.allowModel,false)
  const permit={phase:'subjects',model:true,trial:'TEST',finance:'TEST',approval:'TEST'}
  const group=ctx(open(permit))
  assert.ok(group.study.allowModel&&cardOn(group,'G4-E1'))
  env.DT_COACH_BLOCK_CARDS='G4-E1'
  env.DT_COACH_RATE='unverified'
  assert.equal(cardOn(ctx(open(permit)),'G4-E1'),false)
  assert.equal(ctx(open(permit)).study.allowModel,false)
  assert.equal(open({phase:'expanded'}),null)
  assert.ok(open({phase:'expanded',expansion:'TEST'}))
  writeFileSync(env.DT_S6_SIGNOFF,'{}')
  assert.equal(publicPilot(env,11),null)
})
test('S6 私有候选导入可重放，拒绝同代异文、越权字段和无效位置，绝不自动授权',async t=>{
  const db=await openEditorial()
  t.after(()=>db.close())
  const group=n=>{const {teaching,...g}=mathGroup('G4-M1',n);return g}
  const a=group(44),put=g=>importCandidates(db,{generation:1,groups:[g]})
  assert.equal((await put(a)).positions,6)
  assert.ok((await put(a)).replayed)
  await assert.rejects(put(group(45)),{status:409})
  await assert.rejects(put({...a,reviewer:'self'}),{status:422})
  assert.throws(()=>inspectCandidates([{...a,items:a.items.slice(1,3)}]))
  const rows=await inventoryRows(db,'private',{session:{kind:'family',period:{},owner:true}})
  assert.ok(rows.length===6&&rows.every(x=>x.stage==='draft'&&!x.authorized))
  assert.equal(inspectCandidates([{...a,items:a.items.slice(0,2)}]).rows.length,2)
})
test('S6 P27 四条路径、分母、补集、待核及超预留在压缩快照与导出中保持一致',()=>{
  const w={from:0,to:100},f={grade:null,subject:'',scope:'all'},rows=[],samples=[]
  for(const [i,state] of ['pass','pass','pass','fail','assisted','assisted','absent','absent','absent','missing','pending','pending','legacy'].entries())
    for(let j=0;j<5;j++){
      const student=id(),path=['model','local','fallback','none'][i%4]
      const x={source:1,due:10,first:true,state,path,mixed:i===3,difficulty:2}
      rows.push({student,scope:'family',grade:4,subject:'数学',edition:'current',created:1,submits:[],questions:[{skill:'数位',fresh:[x],rounds:[]}]})
      if(i<2)samples.push({student,at:3,kind:i?'fallback':'model',cost:i?null:600,reserved:4800,tokens:i?null:{input:100,output:20}})
    }
  const build=(a,b)=>{
    const buf=taskBuffer()
    for(const t of a)buf.add(t)
    // Cross the real packing boundary without adding any eligible reviews.
    for(let i=0;i<4096;i++)buf.add({student:i,scope:'school',grade:7,subject:'数学',created:0,submits:[],questions:[]})
    return newReviews(unpack(buf.finish().packed),b,w,f,false)
  }
  const v=build(rows,samples)
  assert.equal(v.byPath.length,4)
  assert.deepEqual([v.first.pass,v.first.started,v.first.due,v.first.independent,v.first.pending,v.first.legacy],[15,30,50,20,10,5])
  assert.equal(v.byPath.reduce((n,x)=>n+x.mixed,0),5)
  assert.equal(v.byPath.reduce((n,x)=>n+x.all.pass,0),15)
  assert.equal(v.service.settled,3000)
  assert.equal(v.service.pending,24000)
  assert.equal(v.service.cost,null)
  assert.equal(v.service.input,500)
  assert.equal(v.service.unknown,5)
  const dump=fresh=>csv({fresh,filters:f,asOf:100,section:'reviews',snapshotId:id()}).toString()
  assert.match(dump(v),/AI 选卡/)
  assert.match(dump(v),/0.0003000/)
  assert.equal(build(rows,samples.slice(1)).service,null)
  const small=build(rows.slice(1),samples)
  assert.equal(small.status,'protected')
  assert.doesNotMatch(dump(small),/AI 选卡|0.0003000|数位/)
  assert.equal(resources([{kind:'model',at:1,cost:4999,reserved:4800}],0,10).overrun,1)
})
