import {appliedMath} from './applied.mjs'
import {solveTopic} from '../study/math.mjs'
import {makeRule,assess} from '../../practice/grading.mjs'
import {verifyPair} from '../tutor/verify.mjs'
import {pairFor} from '../study/release.mjs'

const unitByForm={timer:'秒',payments:'元',weighing:'克',ruler:'米',axis:'单位',temperature:'℃',depth:'米',direction:'米'}
const count=new Set(['bottle','neighbor','scores','steps','translate','payments','opposites','weighing','mass','thousandths','axis','difference','substitute','temperature','depth','direction'])
const norm=s=>s.normalize('NFKC').replaceAll('−','-').replaceAll('°C','℃').replace(/\s+/gu,'')
function gcd(a,b){
  while(b)[a,b]=[b,a%b]
  return a<0n?-a:a
}

// Only the displayed stem goes into the solver. Grading and the proposed key are checked afterwards.
export function recalculate(prompt){
  const extended=appliedMath(prompt)
  if(extended)return extended
  const s=norm(prompt)
  if(/(?:[÷/]|除以)[+-]?0(?:\.0+)?(?:$|[^\d.])/.test(s))return {error:'zero_divisor'}
  if(/\d{10,}/.test(s))return {error:'quantity_limit'}
  const suffix=/保留([0-9]|1[0-2])位小数。$/.exec(s)
  const fractionSuffix='用最简分数表示。'
  const reduced=s.endsWith(fractionSuffix)
  const stem=suffix?s.slice(0,-suffix[0].length):reduced?s.slice(0,-fractionSuffix.length):s
  const parsed=solveTopic(stem)
  if(!parsed){
    const units=[...s.matchAll(/\d+(?:\.\d+)?(千克|千米|厘米|米|克|秒|℃)/gu)].map(m=>m[1])
    const dimension=u=>u==='℃'?'temperature':u==='秒'?'time':u.endsWith('米')?'length':'mass'
    if(new Set(units.map(dimension)).size>1&&/距离相差|共有|合计|相加|之差/u.test(s))return {error:'incompatible_dimension'}
    return null
  }
  const [grade,form,value,params]=parsed
  if(!/^-?\d+(?:\.\d+)?$/.test(value))return {error:'quantity_limit'}
  const places=suffix?Number(suffix[1]):null
  if(places!==null&&(value.split('.')[1]?.length??0)>places)return {error:'rounding_requires_review',manual:true}
  if(reduced&&/小数|只写数字/.test(stem))return {error:'conflicting_format'}
  return {grade,form,value,params,places,reduced,unit:unitByForm[form]??'',integer:count.has(form)}
}

export function mathCheck(c,x,add){
  const solved=recalculate(x.prompt)
  if(!solved){add('manual','unsupported_grammar','prompt');return}
  if(solved.error){add(solved.manual?'manual':'reject',solved.error,'prompt');return}
  const {grade,form,value,unit,places,integer,reduced}=solved
  if(grade!==c.grade||c.topic!==(solved.topic??'G'+grade+'-M1')||x.form!==form)add('reject','topic_or_form','form')
  if(x.unit!==undefined&&norm(x.unit)!==unit)add('reject','unit_mismatch','unit')
  if(x.places!==undefined&&x.places!==places||x.reduced!==undefined&&x.reduced!==reduced)
    add('reject','format_conflict','prompt')
  const key=x.answer.normalize('NFKC').replaceAll('−','-').trim()
  if(!/^[+-]?\d{1,16}(?:\.\d{1,12}|\/\d{1,12})?$/.test(key)||/\/0+$/.test(key)){
    add('reject','invalid_numeric_answer','answer');return solved
  }
  const rule=makeRule({kind:'number',answer:value})
  if(assess(key,rule).result!=='correct')add('reject','answer_mismatch','answer')
  if(reduced){
    const parts=key.split('/')
    if(parts.length!==2||gcd(...parts.map(BigInt))!==1n)add('reject','not_reduced','answer')
  }else if(places!==null){
    if(key.includes('/')||(key.split('.')[1]?.length??0)!==places)add('reject','precision','answer')
  }else if(key.includes('/')||integer&&key.includes('.'))add('reject','answer_format','answer')
  return solved
}

// Keep the existing formal pair check as an additional, independent compatibility requirement.
export function pairCompatible(c,a,b){
  if(!c.topic.endsWith('-M1')){
    // An editorial pair can enter human review only. The formal family release still checks its own whitelist.
    const x=appliedMath(a.prompt),y=appliedMath(b.prompt)
    return x?.topic===c.topic&&y?.topic===c.topic&&x.grade===c.grade&&x.form!==y.form&&a.difficulty===b.difficulty
  }
  return verifyPair(pairFor(c,a,b))
}
