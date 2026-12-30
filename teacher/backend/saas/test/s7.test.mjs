import test from 'node:test'
import assert from 'node:assert/strict'
import {id} from '../db.mjs'
import {fingerprint} from '../cloud/rights.mjs'
import {mathGroup} from '../authoring/math.mjs'
import {stagePrivate} from '../authoring/intake.mjs'
import {openEditorial} from '../authoring/store.mjs'
import {criteria} from '../quality/review.mjs'
import {contentService} from '../../../bos/server/content.mjs'
import {appliedMath} from '../quality/applied.mjs'
import {validateCandidate} from '../quality/run.mjs'

test('S7 已登记数学句型只根据展示题干计算，数字、词义、格式和知识点不能偷换',()=>{
  const prompt='计算 (−11) − (−18)。'
  const c={grade:7,topic:'G7-M3',subject:'数学',revision:'lab'}
  const x={role:'diagnostic1',form:'negative',prompt,kind:'number',answer:'7',source:'SIM',difficulty:1,reason:'先换成加法。'}
  assert.equal(validateCandidate(c,x).state,'passed')
  assert.equal(validateCandidate(c,{...x,answer:'-7'}).state,'reject')
  assert.equal(validateCandidate(c,{...x,prompt:'计算 (−11) − (−9)。'}).state,'reject')
  assert.equal(validateCandidate({...c,topic:'G7-M4'},x).state,'reject')
  assert.equal(validateCandidate(c,{...x,prompt:prompt+'另求平方。'}).state,'manual')
  assert.equal(appliedMath('求方程 0x + 4 = 25 的解。').manual,true)
  assert.equal(appliedMath('求方程 4x + 4 = 25 的解。').manual,true)
  assert.equal(appliedMath('从 0.21 和 0.203 中选较小的一个。').value,'0.203')
  assert.equal(appliedMath('从 0.21 和 0.21 中选较小的一个。').manual,true)
})
test('S7 隔离入队、盲答、退回、接手、修订、重新盲审、禁止签发到家庭',async t=>{
  const db=await openEditorial()
  t.after(()=>db.close())
  const scope={domain:'intake-test',isolated:true,audiences:['mock']}
  const ctx=role=>({...scope,now:Date.now,actor:id(),can:r=>r===role})
  const editor=ctx('author'),robot=ctx('author'),review=ctx('review'),publisher=ctx('publish')
  const api=contentService(db,scope)
  const {teaching,...g}=mathGroup('G4-M1',71)
  const data={generation:1,actions:{[g.topic]:'合成目标'},groups:[g],teachings:{[g.topic]:teaching}}
  await assert.rejects(stagePrivate(db,review,data),{status:403})
  await assert.rejects(stagePrivate(db,{...editor,isolated:false},data),{status:403})
  assert.deepEqual((await stagePrivate(db,robot,data)).stages,{review:1})
  assert.deepEqual((await stagePrivate(db,robot,data)).stages,{review:1})
  const [b]=(await api(review,{action:'list'})).batches
  const ref={batch:b.id,proof:b.proof}
  const first=await api(review,{action:'detail',...ref})
  assert.ok(first.blind&&first.items.length===6&&first.items.every(x=>Object.keys(x).join(',')==='prompt'))
  const vote={action:'decide',checks:criteria,approve:true,note:'仅测试',request:id(),...ref}
  await assert.rejects(api(review,vote),{status:409})
  await api(review,{action:'blind',answers:g.items.map(x=>x.answer),request:id(),...ref})
  await api(review,{...vote,approve:false,note:'请改提示'})
  const claim={...ref,action:'takeReturn',request:id()}
  await assert.rejects(api({...review,can:()=>true},claim),{status:403})
  await api(editor,claim)
  await assert.rejects(api(ctx('author'),{...claim,request:id()}),{status:403})
  const changed=await api(editor,{action:'revise',request:id(),...ref,slot:1,note:'修订',hint:'请再想一下单位。',explanation:'先分清单位，再看份数。'})
  assert.equal(changed.stage,'review')
  assert.notEqual(changed.proof,b.proof)
  const version={batch:b.id,proof:changed.proof}
  assert.ok((await api(review,{action:'detail',...version})).blind)
  await api(review,{action:'blind',answers:g.items.map(x=>x.answer),request:id(),...version})
  assert.equal((await api(review,{...vote,request:id(),...version})).stage,'approved')
  assert.equal((await api(publisher,{action:'list'})).batches.length,0)
  await assert.rejects(api(publisher,{action:'publishPreview',...version,grant:{}}),{status:403})
  assert.equal((await stagePrivate(db,robot,data)).stages.approved,1)
  assert.equal((await db.tx(q=>q.one('SELECT count(*)::int AS n FROM editorial.manifest'))).n,0)
})
test('S7 二选一阅读盲答不接受不存在的选项',async t=>{
  const db=await openEditorial()
  t.after(()=>db.close())
  const domain='intake-reading',ctx={isolated:true,domain,actor:id(),can:r=>r==='author',now:Date.now}
  const items=['旗子在何处','明天什么活动','何时出发','谁到门口','为什么留言','谁打来了电话'].map((prompt,i)=>{
    const passage=prompt+'的依据在这里。',materialId=fingerprint(['passage',passage])
    const rev=fingerprint([materialId,'reading-v1'])
    return {role:['diagnostic1','diagnostic2','example','transfer','review1','review2'][i],
      prompt:prompt+'？',source:'仅模拟',passage,quote:passage,materialId,passageRev:rev,quoteRev:rev,
      hint:'先找原文。',form:'f'+i,sentence:1,difficulty:1,kind:'choice',options:['甲','乙'],answer:'A',
      evidence:[{basis:'依据甲',verdict:'support'},{basis:'排除乙',verdict:'exclude'}],reason:'仅作测试',level:'demo',rubric:'逐句看依据'}})
  const topic='G4-C1',data={generation:1,actions:{[topic]:'练习'},groups:[{topic,subject:'语文',grade:4,revision:'r1',items}],
    teachings:{[topic]:items.map(x=>({action:x.hint,mistake:'测试'}))}}
  await stagePrivate(db,ctx,data)
  const api=contentService(db,{domain,isolated:true}),review={...ctx,actor:id(),can:r=>r==='review'}
  const [b]=(await api(review,{action:'list'})).batches
  const cmd={action:'blind',batch:b.id,proof:b.proof,answers:Array(6).fill('C'),request:id()}
  await assert.rejects(api(review,cmd),{status:422})
  assert.equal((await api(review,{...cmd,answers:Array(6).fill('A')})).recorded,true)
})
