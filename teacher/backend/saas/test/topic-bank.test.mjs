import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fixture,makeLibrary} from './tutor-fixture.mjs'
import {mappedLessonScope} from '../study/index.mjs'
import {openEditorial} from '../authoring/store.mjs'
import {confirmedTopics,saveMap,loadMap} from '../authoring/topics.mjs'
import {importPilot,importGroups,importReferences,inventoryRows} from '../authoring/import.mjs'
import {summarize} from '../authoring/inventory.mjs'
import {inspectPilotSnapshot} from '../cloud/pilot-catalog.mjs'
import {gapFor,saveNeeds,buildNeeds,topicStatus} from '../authoring/gaps.mjs'
import {stockGapReport} from '../../../bos/metrics/report.mjs'
import {roles} from '../study/release.mjs'
import {allocatePool,comparePool,completeSet,shadowPool} from '../study/pool.mjs'
import {marker} from '../study/support.mjs'
import {id,scoped} from '../db.mjs'

const setup=async t=>{
  const db=await openEditorial()
  t.after(()=>db.close())
  return db
}
const tmp=t=>{
  const dir=mkdtempSync(join(tmpdir(),'stock-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}
const topic={topic:'G4-M1',rev:1,grade:4,subject:'数学',action:'辨别份数'}
const member={actor:'guest',grade:4}
const item=(prompt,more={})=>({grade:4,role:'practice',prompt,subject:'数学',reviewed:true,allowed:true,confirmed:true,...more})
const scope={grade:4,purpose:'daily',active:true}

test('G1 教材同名、版本待核、跨册确认、版本冲突、前置图与拆分历史',async t=>{
  const db=await setup(t)
  const map={rev:1,topics:[topic],alignments:['上册','下册','全册'].map((term,i)=>({
    id:'m'+i,topic:'G4-M1',topicRev:1,bookRev:'b'+i,unit:'第一单元',lesson:'数位',term,
    publisher:'示例',edition:'示例版',state:i===2?'pending':'confirmed'}))}
  const revision=await saveMap(db,'class',map)
  assert.equal(await saveMap(db,'class',map),revision)
  const record=await loadMap(db,'class')
  const confirmed=map.alignments.map((a,i)=>({id:'c'+i,epoch:'e1',target:'G4-M1@1',bookRev:a.bookRev,mapping:a.id}))
  const selection={domain:'class',epoch:'e1',grade:4,revision,selected:confirmed.map(c=>c.id),confirmed,term:'下册',bookRev:'b1'}
  const pick=more=>confirmedTopics(record,{...selection,...more})
  assert.deepEqual(pick({}).map(r=>r.mode),['下册'])
  assert.equal(pick({term:'全册',bookRev:'b2'}).length,0)
  assert.equal(pick({cross:{confirmed:true,revision,mappings:['m0']}}).length,2)
  const special=pick({term:'专项',confirmed:[{...confirmed[2],special:true}]})
  assert.equal(special[0].pending,true)
  for(const changes of [{epoch:'e2'},{grade:7},{domain:'other'},{revision:'stale'},{selected:[]}])
    assert.deepEqual(pick(changes),[])
  const current={version:'v1',selected:['c1'],lessons:[{id:'c1',revision:'l1',
    detail:{topic:'G4-M1',term:'下册',unit:'第一单元',edition:'示例版',lesson:'数位'}}]}
  const binding={...selection,actor:member.actor,mapRevision:revision,scopeVersion:'v1',
    lessons:[{...confirmed[1],revision:'l1'}]}
  assert.equal(mappedLessonScope(record,current,member,binding).length,1)
  for(const changed of [{version:'v2'},{selected:[]},{lessons:[{...current.lessons[0],revision:'l2'}]}])
    assert.deepEqual(mappedLessonScope(record,{...current,...changed},member,binding),[])
  assert.deepEqual(mappedLessonScope(record,current,{...member,actor:'other'},binding),[])
  const a={...topic,topic:'G4-M2',supersedes:['G4-M1@1']},b={...a,topic:'G4-M3'}
  for(const topics of [[{...topic,action:'改写'}],[{...a,requires:['G4-M3']},{...b,requires:['G4-M2']}],
    [{...a,requires:['unknown']}],[{...a,domain:'other'}],[{...b,supersedes:['G4-M1@2']}]])
    await assert.rejects(saveMap(db,'class',{rev:2,topics}))
  await saveMap(db,'class',{rev:2,topics:[a,b]})
  assert.equal((await loadMap(db,'class',1)).digest,revision)
  assert.deepEqual(confirmedTopics(await loadMap(db,'class'),selection),[])
  await saveMap(db,'class',{rev:3,topics:[{...a,topic:'G4-M4',supersedes:['G4-M2@1','G4-M3@1']}]})
  assert.equal((await loadMap(db,'class',2)).graph.topics.length,2)
  await assert.rejects(db.revertEmpty(),{status:409})
})
test('G2 空迁移可回退，导入只读、幂等、故障原子恢复，权利与空间隔离',async t=>{
  const db=await setup(t),dir=tmp(t)
  const {update}=makeLibrary(dir)
  const session={now:Date.now(),kind:'family',grade:4,role:'student',space:id(),period:true}
  const inspect=()=>inventoryRows(db,'pilot',{session,dir})
  const path=join(dir,'policy.json'),initial=readFileSync(path)
  const s=summarize(inspectPilotSnapshot(dir))
  assert.deepEqual(s.total,{groups:6,questions:6,pairs:6,same:0,mapped:0})
  assert.equal(s.unmapped.length,6)
  assert.equal(s.grades.length,9)
  assert.equal((await importPilot(db,dir)).positions,12)
  assert.equal((await importPilot(db,dir)).replayed,true)
  assert.deepEqual(readFileSync(path),initial)
  // Two fixture packs are identical except for pack IDs. Do not inflate usable depth.
  const used=await inspect()
  assert.ok(used.length<12&&used.some(x=>x.authorized))
  assert.ok(!used.some(r=>r.grade===7&&r.authorized))
  assert.doesNotMatch(JSON.stringify(s),/prompt|answer|passage|explanation|spaces/)
  update(g=>({...g,state:'revoked'}))
  assert.ok((await inspect()).every(r=>!r.authorized))
  await importPilot(db,dir)
  assert.equal((await inspect()).length,0)
  writeFileSync(path,initial)
  await assert.rejects(importPilot(db,dir),{status:409})
  const book={grade:4,subject:'数学',edition:'测试版',key:'sample'}
  const stage=books=>importReferences(db,{books,domain:'owner',generation:1})
  await assert.rejects(stage([book,book]))
  assert.deepEqual(await inventoryRows(db,'owner'),[])
  await stage([book])
  assert.equal((await inventoryRows(db,'owner'))[0].stage,'reference')
  assert.deepEqual(await inventoryRows(db,'other'),[])
  const empty=await setup(t)
  await empty.revertEmpty()
  assert.equal((await empty.tx(q=>q.one("SELECT to_regclass('editorial.item') AS name"))).name,null)
})
test('G2.1 六个不同位置必须能同时匹配，后备题不挤占，不跨用途凑数',()=>{
  const rows=['填空','选择','图示','换算','度量','拼图'].map((v,i)=>item(v,{form:v,topic:'G4-M1',role:roles[i],id:v}))
  const pool=[...rows,item('延伸',{id:'a',form:'延伸',role:'review1',topic:'G4-M1'}),item('候选',{role:'review1',reviewed:false})]
  assert.equal(completeSet(pool).complete,true)
  assert.equal(completeSet([...rows.slice(0,5),{...rows[3],role:'review2'}]).complete,false)
  assert.equal(completeSet(rows.map(x=>x.role==='example'?{...x,allowed:false}:x)).complete,false)
  assert.equal(completeSet(rows.map(x=>x.role==='diagnostic2'?{...x,topic:'G4-M2'}:x)).complete,false)
  const multi=rows.map((x,i)=>i===0?{...x,roles:['diagnostic1','transfer']}:i===3?{...x,role:'diagnostic1'}:x)
  assert.equal(completeSet(multi).selection.transfer,'填空')
  const summary=topicStatus(pool.map(x=>({...x,mapped:true})),{...scope,purpose:'review'},new Map())
  assert.deepEqual([summary.free,summary.complete,summary.positions.review1],[3,true,2])
})
test('G3.1 双端争用、未展示取消、已展示恢复、历史保留与家庭隔离',async t=>{
  const f=await fixture(t,{study:{},second:true}),[a,b]=f.kids
  const initial=await f.ledger()
  let version='v1',epoch='e',active=true,entries=[item('选择一种办法',{passage:'合成文章'})]
  const book=(person,purpose='daily',request=id())=>{
    const c={...person,owner:false,period:true,now:f.now()}
    const live=async()=>({student:c.actor,space:c.space,grade:c.grade,version,epoch,entries,active})
    return (action,token)=>f.app.db.tx(q=>scoped(q,c,()=>allocatePool(q,c,
      {action,token,request,student:c.actor,purpose},live)))
  }
  const first=book(a),second=book(a,'periodic')
  const pv=await first('preview'),pv2=await second('preview')
  assert.equal(pv.count,1);assert.equal(pv2.count,1)
  assert.doesNotMatch(JSON.stringify(pv),/合成文章|prompt|answer|passage/)
  const attempts=await Promise.allSettled([first('confirm',pv.token),second('confirm',pv2.token)])
  assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(attempts.find(r=>r.status==='rejected').reason.status,409)
  const [winner,v]=attempts[0].status==='fulfilled'?[first,pv]:[second,pv2]
  assert.equal((await winner('confirm',v.token)).replayed,true)
  assert.equal((await book(a)('preview')).count,0)
  assert.equal((await book(f.other.kids[0])('preview')).count,1)
  assert.equal((await winner('release',v.token)).status,'released')
  const retry=book(a),old=await retry('preview')
  version='v2'
  await assert.rejects(retry('confirm',old.token),{status:409})
  const fresh=await retry('preview')
  await retry('confirm',fresh.token)
  active=false
  await assert.rejects(retry('display',fresh.token),{status:409})
  active=true;epoch='new'
  await assert.rejects(retry('display',fresh.token),{status:409})
  epoch='e'
  assert.equal((await retry('display',fresh.token)).status,'seen')
  assert.equal((await retry('display',fresh.token)).replayed,true)
  assert.equal((await retry('release',fresh.token)).status,'seen')
  entries=[item('换一个问题',{passage:'合成文章'})]
  assert.equal((await book(a)('preview')).count,0)
  assert.equal((await book(b)('preview')).count,0)
  assert.deepEqual(await f.ledger(),initial)
})
test('G3.2 四入口并行筛选可解释，未知曝光及阅读自动复测拒绝',async t=>{
  const feedback=[]
  const f=await fixture(t,{study:{stockObserver:v=>feedback.push(v)}})
  const [a]=f.kids
  const c={...a,period:true,now:f.now(),study:{stockObserver:v=>feedback.push(v)}}
  const seen=item('计算 1 加 3'),other=item('计算 2 加 5')
  await f.app.db.tx(q=>scoped(q,c,async()=>{
    await q.run("INSERT INTO study.stock VALUES($1,$2,$3,'practice',true,$4)",a.space,a.actor,marker(seen.prompt),c.now)
    for(const purpose of ['daily','periodic','review','single'])await shadowPool(q,c,a,purpose,[seen,other])
    const legacy=[]
    await shadowPool(q,{...c,studyPacks:new Map([['p',{grade:4,questions:[seen]}]]),
      study:{stockObserver:v=>legacy.push(v)}},a,'daily',[other])
    assert.equal(legacy[0].exclusions.seen,1)
  }))
  assert.equal(feedback.length,4)
  for(const f of feedback){
    assert.equal(f.old,2);assert.equal(f.eligible,0)
    assert.equal(f.exclusions.seen,2)
    assert.doesNotMatch(JSON.stringify(f),/计算|student|actor|prompt/)
  }
  const run=(patch,purpose='review')=>comparePool([item('模拟',{role:'review1',...patch})],{...scope,purpose}).exclusions
  assert.ok(run({subject:'英语'}).manual_reading)
  assert.ok(run({unknown:true}).unknown_exposure)
  assert.ok(run({role:'example'}).purpose)
  assert.ok(run({allowed:false}).rights)
  assert.ok(run({confirmed:false}).unconfirmed)
})
test('G4 用途缺口、去重更新、撤销、白名单和运营互补保护',async t=>{
  const db=await setup(t)
  const demand={topic:'G4-M1',domain:'pilot',window:'w1',form:'mass',revision:1,subject:'数学',difficulty:2,purpose:'review',
    learned:true,mapped:true,canAuthor:true,authorized:true,required:2,bound:0,free:1}
  assert.equal(gapFor(demand).missing,1)
  assert.equal(gapFor({...demand,bound:1}).missing,0)
  for(const patch of [{authorized:false},{learned:false},{mapped:false},{held:true},{pending:true},{unknown:true},{subject:'英语'}])
    assert.equal(gapFor({...demand,...patch}).author,false)
  const rows=Array.from({length:5},(_,i)=>({...demand,student:'child'+i,grade:4,reason:'content',privateAnswer:'secret'}))
  assert.equal(buildNeeds(rows.slice(0,4)).length,0)
  const save=rows=>saveNeeds(db,'pilot','w1',rows)
  const [n]=await save(rows)
  assert.equal(n.count,1)
  assert.doesNotMatch(JSON.stringify(n),/student|child|secret/)
  await save(rows)
  const size=()=>db.tx(q=>q.all('SELECT key FROM editorial.need'))
  assert.equal((await size()).length,1)
  await save([])
  assert.equal((await size()).length,0)
  assert.equal(stockGapReport(rows).status,'forbidden')
  assert.equal(stockGapReport(rows,{read:true}).rows[0].students,5)
  const small=rows.slice(0,4).map((r,i)=>({...r,student:'other'+i,grade:7}))
  assert.deepEqual(stockGapReport(rows.concat(small),{read:true,grade:4}),{status:'protected'})
})
