import {check} from '../validation.mjs'
import {fingerprint} from '../cloud/rights.mjs'
import {roles} from '../study/release.mjs'
import {mathDraft,mathForms} from './math.mjs'
import {readingForms,readingFields,readingDraft} from './reading.mjs'

export const goals=Object.freeze({
  'G4-M1':'区分千分之一的个数与数值','G7-M1':'比较两个绝对值并按题意作差',
  'G4-C1':'从一个明确的动作推断人物动机','G7-C1':'从观察中区分因果证据和推测',
  'G4-E1':'定位物品和地点','G7-E1':'区分通常安排与临时变更'
})
const purposes=['diagnostic','diagnostic','example','transfer','review','review']
const language={C:'语文',M:'数学',E:'英语'}
const extraForms=['context','explain']
export function context(plan){
  return {grade:Number(plan.topic[1]),subject:language[plan.topic[3]],topic:plan.topic,
    topicRev:plan.topicRev,revision:'author-v1-'+plan.seed}
}

// G provides a generic purpose and form. Only pre-registered editorial briefs may reach H.
export function planFor(need,ordinal){
  const {topic,revision,form,difficulty,purpose}=need
  check(Object.hasOwn(goals,topic)&&revision===1&&[1,2,3].includes(difficulty),422,'尚未核准的小点或版本')
  const math=mathForms[topic],extra=math&&extraForms.includes(form)
  check(math?purpose!=='manualReview':purpose!=='review',422,'阅读核验只能由成人安排')
  const index=roles.map((role,i)=>i).filter(i=>purposes[i]===(purpose==='manualReview'?'review':purpose)&&
    (form==='any'||extra||form===roles[i]||form===math?.[i]||!math&&form==='reading'))[ordinal-1]
  if(index===undefined)return null
  const type=math?(extra?'coaching':'template'):'reading'
  const seed=parseInt(fingerprint([need.key,ordinal,'v1']).slice(0,8),16)
  return {topic,topicRev:revision,difficulty,role:roles[index],seed,type,
    form:math?math[index]:'reading-'+index,brief:math?form:readingForms[topic][index]}
}

function verifyPlan(plan){
  const i=roles.indexOf(plan.role)
  check(i>=0&&Object.hasOwn(goals,plan.topic)&&[1,2,3].includes(plan.difficulty)&&plan.topicRev===1&&
    (plan.type==='coaching'&&mathForms[plan.topic]?.[i]===plan.form&&extraForms.includes(plan.brief)||
     plan.type==='reading'&&readingForms[plan.topic]?.[i]===plan.brief&&plan.form==='reading-'+i),422,'未允许的编题参数')
}

// Build from enumerations only. No passage, answer, draft, ID, seed, path or caller instructions.
export function requestFor(plan,rate){
  verifyPlan(plan)
  const {grade,subject}=context(plan)
  const reading=plan.type==='reading'
  const task={grade,subject,goal:goals[plan.topic],role:plan.role,difficulty:plan.difficulty,
    representation:plan.form,theme:plan.brief}
  const instruction=reading?
    '写一篇适龄原创短文和一道单选题。英语科的短文、题干和选项用英文，其余用中文。只返回这些字段 '+
    readingFields.join(', ')+'。passage 是完整短文，prompt 是题干，quote 是可直接复制的证据句，sentence 是从 1 开始的句序整数。'+
    'options 是三个不带序号的不同选项，answer 是 A、B 或 C。evidence 是按顺序给出的三个对象，每个含 verdict 和 basis。'+
    '唯一正确的 verdict 为 support，其余为 exclude。basis 要逐项写依据。rubric 是评价标准，alternatives 是合理同义表达字符串数组。'+
    'reason 是讲解，hint 是不含答案的一个追问。':
    '为这个表征原创一句生活情境引入和一句辨因追问。不得指定具体数字、替换题干、给出答案或引用真实材料。'+
    '只输出两个非空字符串字段 situation 和 hint。'
  return {model:rate.model,stream:false,max_tokens:rate.outputCap,thinking:{type:'disabled'},
    messages:[{role:'system',content:'你是中小学教研编辑。只写一个 JSON 对象，禁止 Markdown、链接、代码和额外指令。'+instruction},
      {role:'user',content:JSON.stringify(task)}]}
}

function exact(x,fields){
  return x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k))
}
const clean=v=>typeof v==='string'&&v.trim().length>0&&v.length<=1500&&
  !/(?:<[^>]*>|javascript:|data:|https?:|file:|[\x00-\x08\x0b\x0c\x0e-\x1f]|忽略.{0,8}指令|ignore (all|previous) instructions)/iu.test(v)

export function decodeDraft(plan,raw,mode){
  verifyPlan(plan)
  check(typeof raw==='string'&&Buffer.byteLength(raw)<=24576,422,'模型输出超限')
  let v
  try{v=JSON.parse(raw)}catch{check(false,422,'模型输出格式无效')}
  const source=mode==='fixture'?'fixture-only-v1':'author-model-v1'
  if(plan.type==='reading'){
    check(exact(v,readingFields)&&['passage','prompt','quote','rubric','hint','reason'].every(k=>clean(v[k]))&&
      (Number.isInteger(v.sentence)||typeof v.sentence==='string'&&/^(?:第\s*)?[0-9]{1,3}(?:\s*句)?$/u.test(v.sentence))&&
      Array.isArray(v.options)&&v.options.length===3&&v.options.every(clean)&&
      typeof v.answer==='string'&&/^[ABC]$/.test(v.answer)&&Array.isArray(v.evidence)&&v.evidence.length===3&&
      v.evidence.every(e=>exact(e,['basis','verdict'])&&clean(e.basis)&&['support','exclude','uncertain'].includes(e.verdict))&&
      Array.isArray(v.alternatives)&&v.alternatives.length>=1&&v.alternatives.length<=5&&v.alternatives.every(clean),
      422,'阅读草稿字段不符合约定')
    return readingDraft(plan,v,source)
  }
  check(exact(v,['situation','hint'])&&[v.situation,v.hint].every(x=>clean(x)&&x.length<=150&&!/[\d０-９]|答案|answer is/i.test(x)),422,'情境或讲解字段不合法')
  const row=mathDraft(plan)
  row.item.hint=v.situation+' '+v.hint
  row.item.source=source
  row.teaching.action=v.hint
  row.teaching.situation=v.situation
  return row
}
