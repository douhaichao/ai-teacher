import {check,text} from '../validation.mjs'
import {fields} from '../tutor/policy.mjs'
import {makeRule,assess} from '../../practice/grading.mjs'
import {conflict} from '../quality/overlap.mjs'
import {shapeOf} from './support.mjs'

const bad=()=>check(false,422,'补题格式、算式或内容未通过校验')
function plain(v,n){
  const s=text(v,n)
  if(/[\x00-\x1f<>`]|(?:https?:|www\.|@\w+|二维码|微信|手机号|忽略.{0,6}指令|答案[是为：:]|参考答案|点击链接|\d{11,})/iu.test(s))bad()
  return s
}
// Check a short, explicitly supplied calculation with exact fractions. No code execution.
// This checks arithmetic only. An adult must still verify that it models the actual question.
export function checkSteps(steps,rule){
  if(!Array.isArray(steps)||steps.length<3||steps.length>27)bad()
  const stack=[]
  for(const token of steps){
    if(typeof token!=='string')bad()
    if(/^-?\d{1,9}(?:\.\d{1,6})?$/.test(token)){
      stack.push([BigInt(token.replace('.','')),10n**BigInt(token.split('.')[1]?.length??0)])
      continue
    }
    if(stack.length<2||!['+','-','*','/'].includes(token))bad()
    const [b,d]=stack.pop(),[a,c]=stack.pop()
    if(token==='/'&&!b)bad()
    stack.push(token==='+'?[a*d+b*c,c*d]:token==='-'?[a*d-b*c,c*d]:token==='*'?[a*b,c*d]:[a*d,c*b])
  }
  if(stack.length!==1)bad()
  const [a,b]=stack[0]
  const raw=rule.answer
  if(!/^-?\d{1,16}(?:\.\d{1,12}|\/\d{1,12})?$/.test(raw))bad()
  const [n,d]=raw.includes('/')?raw.split('/').map(BigInt):[BigInt(raw.replace('.','')),10n**BigInt(raw.split('.')[1]?.length??0)]
  if(a*d!==b*n)bad()
}

export function guardCandidate(item,known){
  // Mechanical consistency, never a proof that an explanation or a distractor is sound.
  const {hint,prompt,options,rule,explanation}=item
  const compact=s=>s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'')
  if(!compact(prompt)||compact(prompt)===compact(hint)||compact(hint)===compact(explanation))bad()
  for(const s of [prompt,hint,explanation,...(options??[])]){
    if(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]|(?:javascript|data):|(?:ignore|override).{0,16}(?:instructions|prompt)/iu.test(s.normalize('NFKC')))bad()
  }
  if(/(?:正确选项|答案|应选|故选|选择)\s*(?:为|是|[:：])?\s*[A-D](?![a-z])|\b(?:correct answer|answer is|answer:)\b/iu.test(prompt+' '+hint))bad()
  if(options){
    const keys=options.map(compact)
    if(keys.includes('')||new Set(keys).size!==4)bad()
    for(const m of explanation.normalize('NFKC').matchAll(/(?:应选|故选|正确选项(?:是|为)?|所以选)\s*([A-D])(?![a-z])/giu))
      if(m[1].toUpperCase()!==rule.answer)bad()
  }else{
    const expr=prompt.normalize('NFKC').replace(/\s+/gu,'').replaceAll('−','-')
      .match(/^(?:请计算|计算|求值|算一算|口算)?[:]?(-?\d+(?:\.\d+)?)([+*/×÷-])(-?\d+(?:\.\d+)?)(?:的结果|等于多少|是多少|等于几|[=?。]){0,4}$/u)
    if(expr)checkSteps([expr[1],expr[3],({'×':'*','÷':'/'})[expr[2]]??expr[2]],rule)
  }
  if(known.some(x=>conflict(item,x)))bad()
  return item
}

export function checkedExtra(content,topic,level,request,used){
  if(typeof content!=='string'||content.length>3600)bad()
  const v=JSON.parse(content)
  const math=topic.subject==='数学'
  fields(v,['prompt','answer','explanation','hint',math?'steps':'options'])
  const prompt=plain(v.prompt,240),hint=plain(v.hint,120),explanation=plain(v.explanation,280)
  if(prompt.length<6||hint.length<4||explanation.length<5||used.has(shapeOf(prompt)))bad()
  const rule=makeRule({kind:math?'number':'choice',answer:plain(v.answer,38)})
  if(assess(rule.answer,rule).result!=='correct')bad()
  const item={prompt,rule,explanation,hint,skill:topic.skill,level,strand:topic.id,position:request,alt:null}
  if(math){
    checkSteps(v.steps,rule)
    item.steps=v.steps
  }else{
    if(!/^[A-D]$/.test(rule.answer)||!Array.isArray(v.options)||v.options.length!==4)bad()
    item.options=v.options.map(x=>plain(x,76))
    if(new Set(item.options.map(s=>s.normalize('NFKC').replace(/\s+/g,'').toLowerCase())).size!==4)bad()
  }
  return item
}
