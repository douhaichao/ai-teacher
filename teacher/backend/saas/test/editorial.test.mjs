import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID as id} from 'node:crypto'
import {openEditorial} from '../authoring/store.mjs'
import {fixtureProvider} from '../authoring/provider.mjs'
import {configureBudget} from '../authoring/budget.mjs'
import {fixtureRate,fixtureReply,requests} from './authoring-fixture.mjs'
import {saveNeeds} from '../authoring/gaps.mjs'
import {contentService,unitCost} from '../../../bos/server/content.mjs'
import {criteria} from '../quality/review.mjs'
import {reader,dispatch} from '../quality/publish.mjs'
import {database} from '../db.mjs'
import {editionReceiver} from '../study/edition-events.mjs'

const reject=(p,status)=>assert.rejects(p,{status})
const writer=role=>({actor:id(),can:k=>k===role,now:Date.now})
async function setup(t,change=v=>v){
  const db=await openEditorial()
  t.after(()=>db.close())
  const family=await database()
  t.after(()=>family.close())
  const receiver=await editionReceiver(family)
  await configureBudget(db,{budgetAdmin:true},'fixture',1,fixtureRate())
  const author=writer('author'),reviewer=writer('review'),publisher=writer('publish')
  const base={domain:'lab',isolated:true,audiences:['pilot'],receiver,provider:fixtureProvider(p=>fixtureReply(p,change))}
  const call=contentService(db,base)
  const exec=(who,action,x={})=>call(who,{action,...x})
  const get=async(topic='G4-M1')=>{
    const needs=await saveNeeds(db,'lab','w1',requests(topic))
    const keys=needs.map(x=>x.key)
    const {token,ceiling}=await exec(author,'preview',{keys})
    const {id:batch}=await exec(author,'confirm',{request:id(),keys,token,ceiling})
    const result=await exec(author,'run',{batch})
    const ref={batch,proof:result.proof}
    const doc=result.proof&&await exec(author,'detail',ref)
    const answers=doc?.items.map(x=>x.item.answer)
    return {ref,doc,answers,result}
  }
  const vote=async (ref,answers)=>{
    await exec(reviewer,'blind',{...ref,answers,request:id()})
    return exec(reviewer,'decide',{...ref,request:id(),approve:true,note:'核对通过',checks:criteria})
  }
  const grant={audience:'pilot',purpose:'practice',from:Date.now()-10000,until:Date.now()+86400000,history:true,evidence:'lab-permit'}
  const preview=async ref=>{
    const {generation,token}=await exec(publisher,'publishPreview',{...ref,grant})
    return {...ref,generation,token,request:id(),grant}
  }
  return {db,base,author,reviewer,publisher,exec,get,vote,grant,preview,receiver,family}
}

test('H4 一次局部返工后全量复验，冻结初稿，不重复发送，逐项成本计量',async t=>{
  let n=0
  const {db,get,exec,author}=await setup(t,v=>({...v,sentence:n++%2?'第 2 句':1}))
  const {ref,doc}=await get('G4-C1')
  assert.equal(doc.stage,'review')
  const versions=await db.tx(q=>q.all('SELECT * FROM editorial.candidate WHERE batch=$1 ORDER BY slot,revision',ref.batch))
  assert.equal(versions.length,12)
  for(let i=0;i<12;i+=2){
    const [a,b]=versions.slice(i)
    assert.equal(a.body.item.sentence,i%4?'第 2 句':1);assert.equal(b.body.item.sentence,2)
    assert.deepEqual(a.checks.codes,[i%4?'quote_index_format':'quote_index'])
    assert.equal(a.checks.action,'fix_quote')
    assert.equal(b.checks.parent,a.digest)
    assert.equal(b.checks.state,'checked')
  }
  const s=(await exec(author,'list')).batches[0]
  assert.equal(s.cost.attempts.length,6);assert.equal(s.cost.perNew,null)
  assert.equal(unitCost(1500,3,0),500);assert.equal(unitCost(1500,3,1),null)
  assert.equal(doc.report.evidence.length,6)
})

test('H4 多解不返工，连续同码停止，越权与原件字段拒绝',async t=>{
  const {get,exec,author,reviewer}=await setup(t,v=>({...v,evidence:v.evidence.map(e=>({...e,verdict:'support'}))}))
  const {ref}=await get('G4-E1')
  const s=(await exec(author,'list')).batches[0]
  assert.equal(s.stop,'repeated_multiple_or_uncertain')
  assert.equal(s.cost.attempts.length,2)
  assert.equal(s.slots.filter(x=>x.state==='isolated').length,2)
  await reject(exec(reviewer,'detail',ref),409)
  await reject(exec(author,'list',{actor:id()}),422)
  await reject(exec(writer('report'),'list'),403)
})

test('I3/I4 先盲答后核对，审核与发布冲突、退回、新版和规则变更阻止旧审批',async t=>{
  const {get,exec,reviewer,author,publisher,grant,vote,base}=await setup(t)
  const {ref,answers}=await get()
  const before=await exec(reviewer,'detail',ref)
  assert.equal(before.blind,true)
  assert.doesNotMatch(JSON.stringify(before),/"answer"|"hint"|"proofs"|"reason"|"evidence"/)
  const dual={...author,can:()=>true}
  await reject(exec(dual,'blind',{...ref,request:id(),answers}),403)
  await reject(exec(publisher,'detail',ref),403)
  await reject(exec(reviewer,'decide',{...ref,request:id(),approve:true,checks:criteria,note:'跳过'}),409)
  await exec(reviewer,'blind',{...ref,request:id(),answers:answers.map(()=> '999')})
  await reject(exec(reviewer,'decide',{...ref,request:id(),approve:true,checks:criteria,note:'跳过'}),409)
  await exec(reviewer,'decide',{...ref,request:id(),approve:false,checks:[],note:'提示需要更明确'})
  const v=await exec(author,'revise',{...ref,slot:1,hint:'确定数位后再计算。',explanation:'看清数位与份数的关系。',note:'已调整说明',request:id()})
  const newer={...ref,proof:v.proof}
  assert.notEqual(ref.proof,v.proof)
  await reject(exec(reviewer,'detail',ref),409)
  assert.equal((await exec(reviewer,'detail',newer)).blind,true)
  await vote(newer,answers)
  for(const a of [reviewer,author])await reject(exec({...a,can:()=>true},'publishPreview',{...newer,grant}),403)
  await reject(exec(publisher,'publishPreview',{...newer,grant:{...grant,audience:'external'}}),422)
  base.rules=9
  await reject(exec(publisher,'publishPreview',{...newer,grant}),409)
  const changed=await exec(author,'revise',{...newer,note:'按新规则重验',request:id()})
  assert.equal(changed.stage,'review')
  await reject(exec(publisher,'publishPreview',{...newer,grant}),409)
})

import {fixture} from './tutor-fixture.mjs'
import {uploadSample} from './page-fixture.mjs'
import {pageResolver} from '../quality/publish.mjs'
import {recalculate} from '../quality/math.mjs'
test('M4 从上传原页到候选、独立验算、盲审签收、指定家庭确认、发题与两级撤回',async t=>{
  const {db,base,get,exec,vote,grant,preview,publisher,reviewer}=await setup(t)
  const resolve=pageResolver(db,{...base,now:Date.now},'pilot')
  const f=await fixture(t,{enabled:false,study:{individual:true,personalized:true,pageResolver:resolve}})
  const [kid,sibling]=f.kids,student=kid.actor
  // A generated page stands in for the source, never a real family PDF.
  const {ref,doc}=await get('G4-M1')
  const prompt=doc.items[0].item.prompt
  const independent=doc.items.map(x=>recalculate(x.item.prompt).value)
  const {id:file}=await uploadSample(f,prompt)
  const parent=(action,args={})=>f.parent.send(action,{student,...args})
  const page=await f.parent.send('lessonPage',{id:file,page:1})
  const line=page.options[0]
  assert.equal(line.value,prompt)
  const {id:lesson}=await parent('lessonConfirm',{source:file,page:1,subject:'数学',skill:'小数单位',
    version:(await parent('lessonOverview')).version,confirmed:true})
  const {version}=await parent('lessonOverview')
  const row={id:lesson,version,confirmed:true}
  await parent('lessonShare',{...row,rights:true,checked:true,line:line.number,stamp:line.stamp})
  const token=(await parent('lessonOverview')).clips[lesson]
  const request={...row,token}
  const candidate=await parent('lessonCandidate',request)
  assert.equal(candidate.status,'pending',candidate.note)
  const issue={...request,ticket:candidate.ticket}
  assert.ok(!('answer' in candidate)&&!('solved' in candidate))
  await reject(parent('lessonAssignClip',issue),403)
  await vote(ref,independent)
  grant.evidence='m4-'+candidate.ticket
  await exec(publisher,'publish',await preview(ref))
  assert.equal((await parent('lessonCandidate',request)).status,'approved')
  await reject(parent('lessonAssignClip',{...issue,confirmed:false}),403)
  await reject(parent('lessonAssignClip',{...issue,ticket:'wrong'}),409)
  await assert.rejects(kid.send('lessonAssignClip',issue))
  const [first,second]=await Promise.all([parent('lessonAssignClip',issue),parent('lessonAssignClip',issue)])
  assert.equal(first.id,second.id)
  const task=await f.task(kid,first.id)
  assert.equal(task.questions[0].prompt,prompt)
  assert.ok(!task.questions[0].answer&&!task.questions[0].rule&&!task.pageProof)
  assert.equal((await sibling.state()).tasks.length,0)
  await f.act(kid,first.id,'submit',independent[0])
  const ledger=await f.ledger()
  assert.equal(ledger.rewards,1)
  await exec(reviewer,'freeze',{...ref,request:id(),generation:1,note:'撤回示范题授权',hide:true})
  await assert.rejects(parent('lessonAssignClip',issue))
  assert.equal((await parent('lessonCandidate',request)).status,'pending')
  await parent('lessonRevoke',request)
  await assert.rejects(kid.send('lessonExcerpt',request))
  await assert.rejects(parent('lessonAssignClip',issue))
  await f.parent.send('lessonRemoveFile',{id:file,confirmed:true})
  assert.equal((await f.task(kid,first.id)).progress[0].result,'correct')
  assert.deepEqual(await f.ledger(),ledger)
})

test('I4 隔离发布读回、事务故障、并发、冻结和防复活，撤回重算不动奖励',async t=>{
  const {get,vote,exec,publisher,reviewer,author,base,preview,db,family,receiver}=await setup(t)
  const {ref,answers}=await get('G7-E1')
  await vote(ref,answers)
  const form=await preview(ref)
  base.beforeSwitch=()=>{throw Error('simulated stop')}
  await assert.rejects(exec(publisher,'publish',form),/simulated stop/)
  assert.equal((await exec(publisher,'list')).generation,0)
  delete base.beforeSwitch
  const [a,b]=await Promise.all([exec(publisher,'publish',form),exec(publisher,'publish',form)])
  assert.deepEqual(a,b)
  assert.equal(a.generation,1);assert.equal(a.applied,true)
  assert.equal((await exec(author,'list')).batches[0].cost.perNew,4500)
  await reject(exec(publisher,'publish',{...form,request:id()}),409)
  const access=reader(db,{...base,now:Date.now},async overrides=>({proof:ref.proof,slot:1,entitled:true,
    audience:'pilot',purpose:'practice',...await receiver.watermark('lab'),...overrides}))
  const item=await access({})
  assert.deepEqual(Object.keys(item).sort(),['options','passage','prompt'])
  await reject(access({audience:'private'}),403)
  await reject(access({entitled:false}),403)
  await reject(access({slot:5,reviewAuthorized:true}),403)
  const reward=id(),key=id()
  await receiver.record({domain:'lab',ref:key,proof:ref.proof,assisted:false,incorrect:true,reward})
  assert.equal((await receiver.stats('lab')).due,1)
  const freeze={...ref,request:id(),generation:1,note:'讲解需复核',hide:true}
  const apply=receiver.apply
  receiver.apply=async e=>{await apply(e);throw Error('ack lost')}
  const stopped=await exec(reviewer,'freeze',freeze)
  assert.equal(stopped.applied,false)
  await reject(access({}),403)
  receiver.apply=apply
  await exec(publisher,'sync')
  assert.equal((await receiver.stats('lab')).weak,0)
  assert.equal((await receiver.correct('lab',key,false)).completed,0)
  assert.equal((await receiver.correct('lab',key,false)).completed,0)
  assert.deepEqual(await family.tx(q=>q.all('SELECT reward,incorrect FROM edition.fact')),[{reward,incorrect:true}])
  const withdrawn=await exec(publisher,'withdraw',{...freeze,generation:2,request:id()})
  assert.equal(withdrawn.generation,3)
  const replay=await exec(publisher,'restore',{request:id(),generation:3,note:'重发可用版本'})
  assert.equal(replay.generation,4);assert.equal(replay.count,0)
  await reject(access({history:true,seen:true,originalGeneration:1}),403)
  await dispatch(db,{domain:'lab',now:Date.now},apply)
  assert.equal((await family.tx(q=>q.all('SELECT * FROM edition.applied'))).length,4)
})

test('H4.2 修正句序后仍与前篇重复，隔离二稿且没有第三次调用',async t=>{
  let first
  const {db,get}=await setup(t,v=>first?{...first,sentence:1}:first=v)
  const {ref}=await get('G7-C1')
  const rows=await db.tx(q=>q.all('SELECT revision,checks FROM editorial.candidate WHERE batch=$1 AND slot=2 ORDER BY revision',ref.batch))
  assert.equal(rows.length,2)
  assert.equal(rows[1].checks.action,'quarantine')
  assert.ok(rows[1].checks.codes.includes('shared_material'))
  assert.equal((await db.tx(q=>q.all('SELECT * FROM editorial.attempt WHERE batch=$1 AND slot=2',ref.batch))).length,1)
})

test('I4.3 重发可用分片、授权时限、历史只读、过期令牌与同代篡改',async t=>{
  const {db,base,exec,get,vote,preview,publisher,receiver}=await setup(t)
  const {ref,answers}=await get()
  await vote(ref,answers)
  const input=await preview(ref)
  const out=await exec(publisher,'publish',input)
  assert.equal(out.applied,true)
  const old=await receiver.watermark('lab')
  const now=Date.now()
  let at=now
  const access=reader(db,{...base,now:()=>at},async overrides=>({proof:ref.proof,slot:1,entitled:true,
    audience:'pilot',purpose:'practice',...await receiver.watermark('lab'),...overrides}))
  await access({})
  await reject(access({digest:'changed'}),409)
  const restored=await exec(publisher,'restore',{generation:1,note:'重建',request:id()})
  assert.equal(restored.count,1)
  await reject(access(old),409)
  await access({})
  const revoke={...ref,generation:2,note:'停止新分发',request:id(),hide:false}
  await reject(exec(publisher,'withdraw',{...revoke,generation:1}),409)
  await exec(publisher,'withdraw',revoke)
  await reject(access({}),403)
  const history={history:true,originalGeneration:1,seen:true}
  await reject(access({...history,seen:false}),403)
  await access(history)
  at=input.grant.until
  await reject(access(history),403)
  at=now
  await db.tx(q=>q.run("UPDATE editorial.fragment SET payload='{}' WHERE proof=$1",ref.proof))
  await reject(access(history),409)
})

test('I3.3 讲解、选项顺序、材料与规则的变动均使验题凭据失效',async t=>{
  const {db,get,exec,reviewer}=await setup(t)
  const {ref,answers,doc}=await get('G4-E1')
  for(const fn of [d=>d.item.reason+='改动',d=>d.item.options.reverse(),d=>d.item.passage+=' Edited.',d=>d.teaching.action='另一个讲法']){
    const data=structuredClone(doc.items)
    fn(data[0])
    await db.tx(q=>q.run('UPDATE editorial.run SET drafts=$1 WHERE proof=$2',JSON.stringify(data),ref.proof))
    await reject(exec(reviewer,'blind',{...ref,request:id(),answers}),409)
  }
})

test('I3 人工修改提示泄露答案即隔离，原审批不能续用，重新核验后方可送审',async t=>{
  const {get,vote,exec,author,reviewer,publisher,grant}=await setup(t)
  const {ref,doc,answers}=await get()
  await vote(ref,answers)
  const change={...ref,slot:1,explanation:doc.items[0].item.reason,hint:'答案是 5。',note:'测试泄露',request:id()}
  const bad=await exec(author,'revise',change)
  assert.equal(bad.stage,'blocked')
  const blocked={...ref,proof:bad.proof}
  await reject(exec(reviewer,'blind',{...blocked,answers,request:id()}),409)
  await reject(exec(publisher,'publishPreview',{...ref,grant}),409)
  await reject(exec(publisher,'publishPreview',{...blocked,grant}),409)
  const fixed=await exec(author,'revise',{...change,...blocked,hint:'请检查数位。',request:id()})
  assert.equal(fixed.stage,'review')
  const row=await exec(author,'detail',{...ref,proof:fixed.proof})
  assert.equal(row.history.length,3)
  assert.equal(row.report.passed,true)
})

test('I4 不同题组争用同代签发，旧预览被拒绝后可以重新核验；超出时效停读',async t=>{
  const {get,vote,exec,publisher,preview,base}=await setup(t)
  const a=await get('G7-M1')
  await vote(a.ref,a.answers)
  const first=await preview(a.ref)
  const b=await get('G4-M1')
  await vote(b.ref,b.answers)
  const second=await preview(b.ref)
  const results=await Promise.allSettled([first,second].map(p=>exec(publisher,'publish',p)))
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
  const index=results.findIndex(x=>x.status==='rejected')
  assert.equal(results[index].reason.status,409)
  const newForm=await preview([a.ref,b.ref][index])
  const next=await exec(publisher,'publish',newForm)
  assert.equal(next.count,2)
  const disabled={...publisher,now:()=>newForm.grant.until+100}
  const s=await exec(disabled,'list')
  assert.equal(s.batches.filter(x=>x.stage==='inactive').length,2)
})

import {samples} from './quality-holdout.mjs'
test('S5 I.1.8 新增 60 份隔离样本，内容机验与六项真实权限流程，人工盲答独立留空',async t=>{
  const rows=samples()
  assert.equal(rows.length,60)
  assert.equal(new Set(rows.map(x=>x.id)).size,60)
  assert.equal(rows.filter(x=>x.valid).length,20)
  for(const x of rows)assert.equal(x.state==='passed',x.valid,JSON.stringify(x))
  assert.equal(rows.filter(x=>x.state==='integration').length,6)
  const {exec,get,publisher,reviewer,author,vote,grant,preview,db,base,receiver}=await setup(t)
  const {ref,answers}=await get('G7-M1')
  await reject(exec({...author,can:()=>true},'blind',{...ref,answers,request:id()}),403)
  await reject(exec(reviewer,'decide',{...ref,request:id(),approve:true,note:'未答',checks:criteria}),409)
  await vote(ref,answers)
  await reject(exec({...reviewer,can:()=>true},'publishPreview',{...ref,grant}),403)
  await reject(exec(publisher,'publishPreview',{...ref,grant:{...grant,audience:'another'}}),422)
  await reject(exec(publisher,'publishPreview',{...ref,grant:{...grant,until:Date.now()-1}}),422)
  const form=await preview(ref)
  await exec(publisher,'publish',form)
  const read=reader(db,{...base,now:Date.now},async()=>({proof:ref.proof,slot:1,entitled:true,
    audience:'pilot',purpose:'practice',...await receiver.watermark('lab')}))
  assert.ok((await read({})).prompt)
  await exec(publisher,'withdraw',{...ref,request:id(),note:'隔离样本撤回',hide:true,generation:1})
  await reject(read({}),403)
})
