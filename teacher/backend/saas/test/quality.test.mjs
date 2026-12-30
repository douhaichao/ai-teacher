import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {roles} from '../study/release.mjs'
import {validateCandidate,validateGroup} from '../quality/run.mjs'
import {conflict,combinationFindings,studentProjection,projectionMatches} from '../quality/overlap.mjs'

const cases=JSON.parse(readFileSync(new URL('../../openspec/content-intelligence/cases.json',import.meta.url)))
const scenario=id=>cases.find(r=>r.scenario===id)
const context=(grade,subject='数学')=>({grade,subject,topic:'G'+grade+'-'+({数学:'M',语文:'C',英语:'E'})[subject]+'1',revision:'r1'})
const row=(prompt,answer,form,role='diagnostic1')=>({role,prompt,answer,form,difficulty:1,reason:'按题意确定所求量',source:'synthetic'})
const samples={
  4:[['在 1.235 中，数字 5 表示多少个千分之一？','5','thousandths'],
    ['位值表中，十分位是 2，百分位是 6，千分位是 9，其余位为 0。写出这个小数。','0.269','placeTable'],
    ['把 1 平均分成 1000 份，取其中 7 份。用小数表示。','0.007','split'],
    ['量尺每小格 0.001 米，从 0.420 米处向右移动 2 格，读数为多少米？只写小数。','0.422','ruler'],
    ['一袋米重 0.137 千克，相当于多少个 0.001 千克？','137','mass'],
    ['2 个十分之一与 9 个千分之一合起来是多少？写成小数。','0.209','pieces']],
  7:[['计算|-3|-|8|。','-5','difference'],
    ['点A和B的坐标分别为-9和4。A到原点的距离比B到原点的距离多多少个单位？','5','axis'],
    ['若a=-6,b=10,求|b|-|a|。','4','substitute'],
    ['甲在起点以西12米，乙在起点以东5米。两人到起点的距离相差多少米？只写数字。','7','direction'],
    ['潜水员在海拔-8米处，无人机在海拔2米处。两者到海平面的距离相差多少米？只写数字。','6','depth'],
    ['两次气温为-2℃和9℃。第一次与0℃的温差减去第二次与0℃的温差是多少摄氏度？只写数字。','-7','temperature']]
}
const group=grade=>({...context(grade),items:samples[grade].map((v,i)=>row(...v,roles[i]))})
const has=(r,code)=>assert.ok(r.findings.some(f=>f.code===code),JSON.stringify(r.findings))
test('I1 两个点十二种语法独立计算，逐项篡改答案，不可自动签发',()=>{
  for(const grade of [4,7]){
    const g=group(grade),r=validateGroup(g)
    assert.equal(r.state,'passed',JSON.stringify(r.findings))
    assert.equal(r.canPublish,false)
    for(const x of g.items){
      const y=validateCandidate(g,{...x,answer:'11111'})
      has(y,'answer_mismatch')
      assert.equal(y.evidence.value,x.answer)
    }
  }
  const {input,expected}=scenario('I1.2')
  const r=validateCandidate(context(7),row(input.prompt,String(input.supplied),'difference'))
  assert.equal(Number(r.evidence.value),expected.computed)
  assert.equal(r.state,'reject')
})
test('I1.1 数值正确但单位、精度、格式、约分或量纲不符合题意',()=>{
  const c=context(7),x=group(7).items[5],run=changes=>validateCandidate(c,{...x,...changes})
  has(run({unit:'米'}),'unit_mismatch')
  assert.equal(run({unit:'℃'}).state,'passed')
  const prompt=x.prompt+'保留2位小数。'
  has(run({prompt}),'precision')
  assert.equal(run({prompt,answer:'-7.00'}).state,'passed')
  const a=group(7).items[0]
  const fraction={...a,prompt:a.prompt+'用最简分数表示。'}
  has(validateCandidate(c,{...fraction,answer:'-10/2'}),'not_reduced')
  assert.equal(validateCandidate(c,{...fraction,answer:'-5/1'}).state,'passed')
  has(run({answer:'-7/0'}),'invalid_numeric_answer')
  has(run({answer:'-7/1'}),'answer_format')
  has(run({prompt:'计算 3÷0。'}),'zero_divisor')
  has(run({prompt:'甲有 6 千克，乙有 3 米，合计多少？'}),'incompatible_dimension')
  has(run({prompt:x.prompt.replace('-2','-999999999999999')}),'quantity_limit')
})
test('I1.3 来源、结构、超长、脚本、未知语法，缺证明不能默认为正确',()=>{
  const c=context(7),x=group(7).items[0]
  for(const patch of [{source:''},{prompt:'x'.repeat(1501)},{hint:'<script>bad</script>'},{role:'owner'},
    {publisher:'fake'},{answer:{value:'2'}},{places:-1},{kind:'unknown'},{evidence:[{basis:'<img>',verdict:'support'}]}])
    assert.equal(validateCandidate(c,{...x,...patch}).state,'reject')
  assert.equal(validateCandidate(c,{...x,prompt:'某个数平方等于4，这个数是多少？'}).state,'manual')
  assert.equal(validateCandidate(c,{...x,prompt:'计算 1/2。'}).state,'manual')
  has(validateGroup({...group(4),items:[]}), 'six_positions_required')
})
test('I3.3 变更来源、提示、验题凭据或跨角色题对重新校验',()=>{
  const g=group(4),{proof}=validateGroup(g)
  for(const field of ['reason','source','hint']){
    const copy=structuredClone(g)
    copy.items[0][field]='调整过的字段'
    has(validateGroup(copy,proof),'proof_changed')
  }
  has(validateGroup(g,'old-verifier'),'proof_changed')
  g.items[4]={...g.items[0],role:'review1',prompt:g.items[0].prompt.replace('1.235','2.435')}
  has(validateGroup(g),'incompatible_pair')
  assert.equal(validateGroup(g).state,'reject')
})

function reading(grade,subject){
  const en=subject==='英语'
  const passage=en?'He usually walks. This week he takes a bus.':'她忘了带伞。小雨把自己的伞递给了朋友。'
  return {...row(en?'How does he travel this week?':'小雨做了什么？','B','reading'),kind:'choice',
    passage,materialId:'text1',passageRev:'r1',quoteRev:'r1',sentence:2,quote:en?'This week he takes a bus.':'小雨把自己的伞递给了朋友。',
    rubric:'从限定语和动作定位原文',level:'grade'+grade,options:en?['walks','takes a bus']:['独自回家','把伞递给朋友'],
    evidence:[{verdict:'exclude',basis:'没有对应所问的条件'},{verdict:'support',basis:'第二句有明确证据'}]}
}
test('I2 四个阅读点的证据、索引、双正确和错误选项',()=>{
  for(const grade of [4,7])for(const subject of ['语文','英语']){
    const c=context(grade,subject),x=reading(grade,subject)
    const run=changes=>validateCandidate(c,{...x,...changes})
    assert.equal(run({}).state,'passed')
    assert.equal(run({}).evidence.autoGrade,false)
    has(run({passageRev:'r2'}),'evidence_stale')
    has(run({quote:'原文没有'}),'evidence_stale')
    assert.equal(run({sentence:1}).state,'repair')
    has(run({options:['YES',' yes ']}),'duplicate_option')
    has(run({answer:'A'}),'key_contradiction')
    has(run({evidence:x.evidence.slice(0,1)}),'choice_incomplete')
    assert.equal(run({evidence:x.evidence.map(e=>({...e,verdict:'support'}))}).state,'manual')
    has(run({quote:''}),'invalid_field')
    const {proof}=run({})
    for(const patch of [{rubric:'新标准'},{options:[...x.options].reverse()},{passage:x.passage+'变化'}])
      has(validateCandidate(c,{...x,...patch},{expected:proof}),'proof_changed')
  }
})
test('I2.2～I2.3 时间冲突、人物指代、口语听写诗词等异答只转人工',()=>{
  const e=reading(7,'英语'),c=reading(4,'语文')
  has(validateCandidate(context(7,'英语'),{...e,prompt:scenario('I2.2').input.stem}),'ambiguous_time')
  has(validateCandidate(context(4,'语文'),{...c,passage:c.passage+'小芳和小红走了。',prompt:'她做了什么？'}),'ambiguous_actor')
  for(const kind of ['poetry','dictation','oral','open']){
    const r=validateCandidate(context(4,'语文'),{...c,kind,alternatives:['借伞给同伴']})
    assert.equal(r.state,'manual');assert.equal(r.evidence.autoGrade,false)
  }
})
test('I3.1～I3.2 同形、同篇、同机制与泄题检查，未交卷投影仅返回白名单字段',()=>{
  const first=group(7).items[0],reserved=group(7).items[4],r=reading(7,'英语')
  assert.ok(conflict(first,{...first,prompt:'计算|-8|-|9|。'}))
  assert.ok(conflict({...first,prompt:'小芳有5个球'},{...first,prompt:'小明有3个球'}))
  assert.ok(conflict({...first,mechanism:'one'},{...reserved,mechanism:'one'}))
  assert.ok(conflict(r,{...r,options:[...r.options].reverse()}))
  assert.equal(conflict(r,{prompt:'另一个问题',passage:r.quote}),'shared_material')
  for(const key of ['prompt','reason','hint']){
    const result=combinationFindings([{...first,[key]:'提示 '+reserved.prompt},reserved])
    has({findings:result},'answer_leak')
  }
  const display=studentProjection(r)
  assert.deepEqual(Object.keys(display),['prompt','passage','options'])
  for(const field of ['answer','cache','rule','explanation','ariaLabel','export']){
    const leaked={...display,[field]:{answer:r.answer}}
    assert.equal(projectionMatches(r,leaked),false)
    has(validateCandidate(context(7,'英语'),r,{projection:leaked}),'projection_leak')
  }
})
