import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtemp,writeFile,mkdir,unlink,rmdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {hash} from '../../backend/saas/db.mjs'
import {filters,midnight,counts,population,day,summarizeQuestion} from '../metrics/model.mjs'
import {report} from '../metrics/report.mjs'
import {otherSources} from '../server/local.mjs'
import {quote} from '../server/csv.mjs'

const today='2026-12-10',at=midnight(today)+10000
const daily={start:today,end:today}
const rows=(n,fn)=>Array.from({length:n},(_,i)=>fn(i))
const fixture=()=>({id:'sample',at,started:at-3*day,pop:{people:[],roles:[],valid:new Map()},tasks:[],events:[],since:{},coverage:{}})
const task=(student,grade=4)=>({student,grade,scope:'family',subject:'数学',created:at,submits:[],questions:[]})
test('开户存量去重、跨空间计数、撤销及验证',()=>{
  const spaces=[{id:1,kind:'family'},{id:2,kind:'school'},{id:3,kind:'school'},{id:4,kind:'family',demo:true}]
  const members=rows(11,i=>({actor:i,space:1,role:i===0?'owner':'student',joined:1,created:i<8?null:at,channel:'created',initial:'student'}))
  members.push({...members[0],space:2},{...members[0],space:3,actor:99},{...members[0],space:4,actor:98})
  members[1].held_since=at;members[2].revoked=at
  const pop=population(spaces,members,{schools:[2]},at)
  assert.deepEqual(counts(pop,'all'),{total:11,unknown:8,unconfirmed:1,family:1,school:1,held:1,parent:1,teacher:1,student:9,current:10})
  const r=report({...fixture(),pop},daily,'users')
  assert.equal(r.growth.today,3);assert.equal(r.growth.added,3);assert.equal(r.growth.previous,0)
})
test('北京时间、日期合法性与 CSV 防护',()=>{
  for(const f of [{start:'2026-02-29'},{end:'2026-12-11'},{start:'2026-01-01'},{grade:10},{scope:'me'},{subject:'科学'}])
    assert.throws(()=>filters(f,at),{bosStatus:422})
  assert.ok(quote('  =SUM(2)').startsWith('"\''))
  assert.equal(quote('a"b'),'"a""b"')
})
test('跨日作业进度与首答、订正、申诉重算、复测',()=>{
  const s=fixture(),[a,b,c,d]=s.tasks=[task(1),task(2),task(3),task(2)]
  d.created-=day;d.completed=a.completed=at
  for(const t of [a,b,d])t.submits.push([at,'first'])
  const p=()=>report(s,daily,'overview').period
  const v=p()
  assert.deepEqual([v.published,v.started,v.finished,v.actual,v.active],[3,2,1,2,2])
  const answers=rows(10,i=>[{action:i===9?'help':'submit',at,event:i,result:i<6?'correct':'incorrect'}])
  for(const i of [6,7])answers[i].push({action:'submit',event:11,at,result:'correct'})
  function recompute(){a.questions=answers.map(e=>summarizeQuestion({submits:[]},'计算',false,{},e,at))}
  recompute()
  assert.deepEqual([p().right,p().answered,p().corrected,p().wrong,p().helped],[6,9,2,3,1])
  answers[8].push({action:'appeal',event:12,at,result:'needs_review'});recompute()
  assert.equal(p().pending,1)
  answers[8].push({action:'decide',event:13,at,result:'correct'});recompute()
  assert.deepEqual([p().right,p().wrong,p().pending],[7,2,0])
  for(let i=0;i<5;i++){
    const e=[{action:'submit',event:0,at:at-7*day,result:'correct'}]
    if(i<4)e.push({action:'submit',event:1,repeat:true,assisted:i===3,at,result:i===2?'incorrect':'correct'})
    b.questions.push(summarizeQuestion(b,'计算',true,{trouble:true},e,at))
  }
  assert.deepEqual([p().joined,p().due,p().verified,p().independent],[4,5,2,3])
})
test('小组及互补抑制、同一人跨来源去重',()=>{
  const s=fixture()
  s.tasks=rows(6,i=>({...task(i,i?4:7),submits:[[at,'first']]}))
  s.coverage.practice='ready'
  s.events=rows(6,i=>({student:i,source:'practice',scope:'family',grade:7,at,count:1}))
  assert.equal(report(s,daily,'learning').grades,null)
  assert.equal(report(s,daily,'learning').combined,6)
  for(const grade of [4,7])assert.equal(report(s,{...daily,grade},'learning').protected,true)
})
test('原版练习只取有效判定，星芽岛同日归档去重，附加来源独立关闭',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'bos-src-')),file=join(dir,'practice.sqlite')
  const folder=join(dir,'island'),star=join(folder,hash('dt-island:key-4')+'.json')
  await mkdir(folder)
  await writeFile(star,JSON.stringify({days:[{date:today,learned:2}],today:{date:today,done:[1,2,3]}}))
  t.after(async()=>{await unlink(file);await unlink(star);await rmdir(folder);await rmdir(dir)})
  const db=new DatabaseSync(file)
  db.exec(`CREATE TABLE assignments(id,learner,grade);INSERT INTO assignments VALUES(1,'key',4),(2,'other',4);
    CREATE TABLE slots(id,assignment);INSERT INTO slots VALUES(1,1),(2,2);
    CREATE TABLE attempts(id,slot,answer,created);INSERT INTO attempts VALUES(1,1,'private',8),(2,2,'hidden',9);
    CREATE TABLE decisions(seq,attempt,result);INSERT INTO decisions VALUES(1,1,'incorrect'),(2,1,'correct')`)
  db.close()
  const ids=new Map([['key','student']])
  const r=await otherSources(dir,ids,{legacy:true,island:true})
  assert.equal(r.coverage.legacy,'partial');assert.equal(r.events.length,2)
  assert.equal(r.events[0].score,1);assert.equal(r.events[1].count,3)
  assert.doesNotMatch(JSON.stringify(r),/hidden|private/)
  assert.equal((await otherSources(dir,ids,{legacy:false,island:true})).events.length,1)
})
test('A02 六账户、两家庭、两机构与多重关系变动',()=>{
  const spaces=['family','family','school','school','school','family','school'].map((kind,id)=>({kind,id,demo:id>4}))
  const roles=[[0,2,3],[1,4],[0,2,5],[0,5],[99],[97],[98]]
  const members=roles.flatMap((list,space)=>list.map((actor,i)=>({actor,space,role:i?'student':'owner',joined:at})))
  const read=()=>counts(population(spaces,members,{schools:[2,3]},at),'all')
  assert.deepEqual(read(),{total:6,current:6,family:2,school:2,parent:2,teacher:1,student:4,held:0,unknown:6,unconfirmed:1})
  const m=(actor,space)=>members.find(r=>r.actor===actor&&r.space===space)
  m(2,2).revoked=at;m(2,0).held_since=at
  assert.equal(read().held,1);assert.equal(read().student,4)
  m(2,0).revoked=at
  assert.equal(read().student,3);assert.equal(read().total,6);assert.equal(read().current,5)
  m(0,2).revoked=at;assert.equal(read().teacher,1)
  m(0,3).revoked=at;assert.equal(read().teacher,0);assert.equal(read().parent,2)
})
test('A06 当日边界和相同时段，A11 四人与十六人不能做互补推断',()=>{
  const s=fixture()
  s.pop.people=[midnight(today)-1,midnight(today),at-day,at-day+1].map(created=>({created,channel:'other',initial:'unknown'}))
  const u=report(s,daily,'users')
  assert.deepEqual([u.growth.added,u.growth.previous],[1,1])
  s.tasks=rows(20,i=>({...task(i,i<4?4:7),submits:[[at,'first'],[at-day,'retry']]}))
  const r=report(s,{},'learning')
  assert.equal(r.period.active,20);assert.equal(r.grades,null)
  for(const grade of [4,7])assert.ok(report(s,{grade},'reviews').protected)
})
