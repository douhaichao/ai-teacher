import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {database,day,id} from '../../backend/saas/db.mjs'
import {date} from '../metrics/model.mjs'
import {report} from '../metrics/report.mjs'
import {materialize} from '../server/store.mjs'
import {csv} from '../server/csv.mjs'
import {sampleLibrary,seed} from './pilot-sample.mjs'

const at=Date.parse('2026-04-18T08:00:00+08:00')
const clock=n=>date(at-n*day)
const single=n=>({start:clock(n),end:clock(n)})
async function fixture(t,scale){
  const dir=mkdtempSync(join(tmpdir(),'dt-ops-test-'))
  const sample=sampleLibrary(dir)
  const db=await database()
  t.after(async()=>{await db.close();rmSync(dir,{recursive:true,force:true})})
  await seed(db,sample,at,scale)
  const read=(pilotReports=true)=>materialize(db,{pilotReports},null,null,at,sample.library.reporting(at))
  return {...sample,db,read}
}
for(const scale of [1,5])test('A13 · 发布、首答、复测归属与独立学生，倍数 '+scale,async t=>{
  const {read,version,current,old}=await fixture(t,scale)
  const s=await read(),r=report(s,{},'reviews'),p=r.period
  assert.equal(r.metricVersion,2)
  assert.deepEqual([p.published,p.started,p.finished,p.actual,p.wrong,p.corrected,p.due,p.joined,p.assisted,p.independent,p.verified,p.passingStudents],
    [10,8,6,6,5,4,5,4,1,3,2,2].map(n=>n*scale))
  const c=r.catalog
  assert.equal(c.version,version)
  assert.equal(c.gaps.length,0)
  assert.deepEqual([c.groups,c.questions,c.variants,c.used],[28,28,10,1])
  assert.equal(c.cohorts.length,1)
  assert.equal(c.rows.find(g=>g.subject==='数学'&&g.grade===4).used,1)
  assert.deepEqual(r.grades.map(x=>x.key),[4])
  const oldRow=r.skills.find(g=>g.key==='整数加法'),newRow=r.skills.find(g=>g.key==='小数加法')
  assert.deepEqual([oldRow.due,oldRow.joined,oldRow.assisted,oldRow.independent,oldRow.verified],[5,4,1,3,2].map(n=>n*scale))
  assert.equal(newRow.wrong,5*scale);assert.equal(newRow.corrected,4*scale)
  const body=csv(r)
  for(const [title,value,num,den] of [['开始率','80.0%',8,10],['完成率','60.0%',6,10],['订正率','80.0%',4,5],['参与率','80.0%',4,5],['独立复测通过率','66.7%',2,3]]){
    assert.ok(body.includes(['正式作业',title,value,num*scale,den*scale].map(v=>'"'+v+'"').join(',')),title)
  }
  assert.ok(body.includes(version)&&body.includes('Asia/Shanghai'))
  for(const raw of [body,JSON.stringify(r),JSON.stringify(s.tasks.map(x=>x.questions))]){
    assert.doesNotMatch(raw,/私人答案|内部学生|内部模拟|测试题干|内部解析|备用 2|sim-|g4-math-/)
    assert.ok(!raw.includes(current.revision))
  }
  const on=n=>report(s,single(n),'learning')
  assert.equal(on(5).period.finished,6*scale);assert.equal(on(5).period.actual,0)
  assert.equal(on(3).period.actual,6*scale);assert.equal(on(3).period.published,0)
  assert.equal(on(3).period.due,5*scale);assert.equal(on(1).period.due,0)
  assert.equal(on(10).catalog.used,0)
  assert.equal(on(10).catalog.cohorts[0].version,old.catalogVersion)
  assert.equal(on(10).catalog.cohorts[0].kind,'historical')
  if(scale===1)assert.equal(on(0).protected,true) // One outstanding decision.
  else assert.ok(csv(on(0)).includes('"完成率","—","0","0"'))
  assert.ok(csv(report(s,{subject:'英语'},'learning')).includes('"完成率","—","0","0"'))
  const full=report(s,{start:clock(12)},'learning')
  assert.equal(full.catalog.cohorts.length,2)
  assert.equal(full.catalog.used,1)
  assert.ok(csv(full).includes(old.catalogVersion))
  const no=report(s,{scope:'school'},'learning')
  assert.equal(no.catalog.groups,0);assert.equal(no.catalog.used,0)
  const filtered=report(s,{grade:4,subject:'数学'},'learning')
  assert.equal(filtered.catalog.groups,2);assert.equal(filtered.catalog.used,1)
  assert.equal(filtered.period.published,10*scale)
  assert.equal(report(await read(false),{},'learning').catalog,undefined)
})
test('A13 · 授权、历史版本、专项练习、失效与未知来源独立计数',async t=>{
  const {read,update,grants,db,current}=await fixture(t,1)
  const load=async()=>report(await read(),{},'reviews')
  await db.tx(q=>q.run("UPDATE bundles SET content=content||'{\"targetRef\":\"test\"}'::jsonb WHERE content->>'revision'=$1",current.revision))
  const focus=await load()
  assert.equal(focus.catalog.used,0);assert.equal(focus.catalog.cohorts[0].kind,'focus')
  const restricted=grants.map(g=>g.state==='history'?{...g,state:'revoked'}:g.revision===current.revision?{...g,audience:'spaces',spaces:[id()]}:g)
  update(restricted)
  const next=await load()
  assert.deepEqual(next.skills.map(g=>g.key),['未记录'])
  assert.equal(next.catalog.groups,27)
  assert.equal(next.catalog.gaps.length,0) // A second pack still covers this grade.
  update(grants.map(g=>g.pack==='g1-en-1'?{...g,state:'revoked'}:g))
  const gap=await load()
  assert.deepEqual(gap.catalog.gaps,[{grade:1,subject:'英语'}])
  assert.match(csv(gap),/1 年级 英语","未覆盖/)
  assert.match(csv(gap),/26 \/ 27/)
  assert.doesNotMatch(csv(next),/整数加法|小数加法/)
  update(grants,false)
  assert.deepEqual((await load()).catalog,{source:'disabled'})
  update(grants)
  await db.tx(q=>q.run("UPDATE bundles SET content=content-'catalogVersion'"))
  assert.deepEqual((await load()).skills.map(g=>g.key),['未记录'])
})
test('A14 · 4/16 人筛选和互补保护涵盖使用量、考点和导出',async t=>{
  const {read}=await fixture(t,2)
  const s=await read(),current=s.tasks.filter(x=>x.created===at-5*day)
  for(const x of current.slice(0,4))x.targeted=true
  const masked=report(s,{},'learning')
  assert.equal(masked.catalog.used,null);assert.equal(masked.catalog.cohorts,null)
  assert.ok(masked.catalog.rows.every(x=>x.used===null))
  for(const x of current.slice(0,4)){
    x.grade=7
    for(const q of x.questions)q.skill='受保护的罕见考点'
  }
  for(const grade of [4,7]){
    const r=report(s,{grade},'reviews')
    assert.equal(r.protected,true)
    assert.equal(r.period,undefined);assert.equal(r.catalog.used,null)
    assert.doesNotMatch(csv(r),/罕见考点|小数加法|"首错"|独立通过学生/)
  }
  const all=report(s,{},'reviews')
  assert.equal(all.period.published,20)
  assert.equal(all.skills,null);assert.equal(all.grades,null)
  assert.doesNotMatch(csv(all),/罕见考点|小数加法/)
})


test('A14 · 超时、只读、撤回、失效、审计中断无导出文件',async t=>{
  const {createBos}=await import('../server/index.mjs')
  const {makeOperator}=await import('../server/auth.mjs')
  const {writeFileSync}=await import('node:fs')
  const sample=await fixture(t,1)
  const temp=mkdtempSync(join(tmpdir(),'bos-config-')),file=join(temp,'config.json')
  t.after(()=>rmSync(temp,{recursive:true,force:true}))
  const key=id(),admin=await makeOperator('exporter',key,true),reader=await makeOperator('reader',id())
  const save=()=>writeFileSync(file,JSON.stringify({enabled:true,pilotReports:true,operators:[admin,reader]}))
  save()
  let now=at
  const bos=await createBos({file,db:sample.db,now:()=>now,catalog:sample.library.reporting})
  const sign=async()=>bos.signIn({login:'exporter',password:key},'')
  let sid=await sign(),stamp=bos.resolve(sid).stamp
  async function call(route,input={},expected=200){
    let status,payload,streamed=false
    const req={method:'POST',headers:{origin:'http://localhost',host:'localhost','content-type':'application/json','x-session-stamp':stamp}}
    const res={writeHead(code){status=code;streamed=true},end(data){payload=data}}
    await bos.handle({req,res,sid,p:'/bos/api/'+route,body:async()=>input,json:(code,data)=>{status=code;payload=data}})
    assert.equal(status,expected)
    assert.equal(streamed,expected===200&&route==='export')
    return payload
  }
  const ticket=async()=>{
    const {snapshotId,filters}=await call('learning')
    return {section:'learning',snapshotId,filters}
  }
  const first=await ticket()
  assert.match(await call('export',first),/题组使用率/)
  now+=300000
  await call('export',first,409)
  const second=await ticket()
  const limited=sample.grants.map(g=>({...g,until:now+100}))
  sample.update(limited)
  await call('export',second,409)
  const expiring=await ticket()
  now+=100
  await call('export',expiring,409)
  sample.update()
  const fileRequest=await ticket()
  await sample.db.tx(q=>q.run('ALTER TABLE bos.audit RENAME TO blocked'))
  await call('export',fileRequest,503)
  await sample.db.tx(q=>q.run('ALTER TABLE bos.blocked RENAME TO audit'))
  admin.export=false;save()
  await call('export',fileRequest,403)
  sid=await sign();stamp=bos.resolve(sid).stamp
  const readOnly=await ticket()
  await call('export',readOnly,403)
  admin.revoked=true;save()
  await call('learning',{},403)
  const history=await sample.db.tx(q=>q.all("SELECT status,criteria FROM bos.audit WHERE action='export'"))
  assert.equal(history.filter(h=>h.status===200).length,1)
  assert.ok(history.some(h=>h.status===403))
  assert.doesNotMatch(JSON.stringify(history),/单元|内部模拟|私人答案|题干|小数加法/)
})


test('A15 · 订正日独立归组，首次复测不被后续结果替换，保护少量样本与互补组',async t=>{
  const {read,update,grants}=await fixture(t,5)
  const s=await read()
  const query=(filters={},data=s)=>report(data,filters,'reviews')
  const recent=query()
  assert.deepEqual(recent.observation,{status:'ready',corrected:20,upcoming:20,next:date(at+4*day),missing:0,
    absent:0,help:0,disputed:0,assisted:0,failed:0,passed:0,due:0,joined:0,independent:0})
  assert.equal(recent.period.due,25)
  assert.ok(csv(recent).includes('"首次独立通过率","—","0","0"'))
  const old=query(single(10)),m=old.observation
  assert.deepEqual([m.corrected,m.due,m.joined,m.independent,m.failed,m.assisted,m.passed,m.absent,m.next],[25,25,20,15,5,5,10,5,null])
  assert.match(csv(old),/"首次独立通过率","66.7%","10","15"/)
  const merged=structuredClone(s.tasks)
  for(const task of merged)for(const q of task.questions){
    const slot=q.rounds[0]
    if(slot&&!slot.pending&&!slot.joined)q.fresh=[{source:q.correctedAt,due:q.correctedAt+7*day,first:true,state:'covered'}]
  }
  const review=query(single(10),{...s,tasks:merged})
  assert.equal(review.observation.covered,5)
  assert.equal(review.observation.absent,0)
  assert.equal(review.observation.due,20)
  assert.match(csv(review),/同类已覆盖/)
  assert.equal(query({start:clock(20)}).observation.corrected,45)
  assert.equal(query({subject:'英语'}).observation,undefined)
  assert.equal(query({scope:'school'}).observation,undefined)
  assert.equal(query(single(6)).observation.status,'empty')
  const grade4=s.tasks.filter(t=>t.created===at-10*day)
  for(const t of grade4)t.questions[0].rounds.push({due:at,joined:true,independent:true,pass:true})
  assert.deepEqual(query(single(10)).observation,m)
  for(const t of grade4.slice(0,4))t.grade=7
  for(const grade of [null,4,7]){
    const cut=query({...single(10),grade})
    assert.ok(cut.protected||cut.observation.status==='protected')
    assert.doesNotMatch(csv(cut),/首次独立通过率|下一批到期日/)
  }
  update(grants.map(g=>g.state==='history'?{...g,state:'revoked'}:g))
  assert.equal(query(single(10),await read()).observation.status,'empty')
  update(grants,false)
  assert.equal(query({},await read()).observation,undefined)
})
test('A15 · 复测满七天边界、缺变式、求助与待判分别统计',async t=>{
  const {read}=await fixture(t,5)
  const s=await read(),f={start:clock(15)}
  const full=s.tasks.filter(t=>t.created===at-5*day&&t.questions[0]?.fixed)
  assert.equal(full.length,20)
  s.tasks=full
  for(const [index,t] of full.entries()){
    const q=t.questions[0]
    q.correctedAt=at-7*day
    if(index<5)q.correctedAt++
    else if(index<10)q.missing=true
    else q.rounds=[{due:at,pending:true,joined:index>=15}]
  }
  const m=report(s,f,'reviews').observation
  assert.deepEqual([m.corrected,m.upcoming,m.missing,m.due,m.help,m.disputed,m.joined,m.independent],[20,5,5,10,5,5,5,0])
  const projected=JSON.stringify(m)
  assert.doesNotMatch(projected,/学生|skill|revision|answer|at":|student|actor|task/)
})
