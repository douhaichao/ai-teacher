import {fail} from './store.mjs'
export function text(x,max=300,optional=false){
 if(typeof x!=='string'||x.length>max||(!optional&&!x.trim()))fail(422,'请检查必填内容与长度')
 return x.trim()
}
export function option(value,allowed){
 if(!allowed.includes(value))fail(422,'请选择有效选项')
 return value
}
const norm=x=>x.normalize('NFKC').replaceAll('−','-').trim()
// Only a bounded literal is accepted. No expression parser, rounding or float coercion.
function numeric(raw){
 const m=/^([+-]?)(\d{1,16})(?:\.(\d{1,12})|\/(\d{1,12}))?$/.exec(raw)
 if(!m)return
 const den=m[4]?BigInt(m[4]):10n**BigInt(m[3]?.length||0)
 if(!den)return
 const n=BigInt(m[2]+(m[3]||''))*(m[1]==='-'?-1n:1n)
 return {n,den,places:m[4]?null:m[3]?.length||0,fraction:!!m[4]}
}
function check(input,r){
 let value=norm(input)
 if(r.unit){
  if(!value.endsWith(r.unit))return {problem:'请核对题目要求的单位'}
  value=value.slice(0,-r.unit.length).trim()
 }
 if(r.kind==='choice')return /^[A-D]$/i.test(value)?{letter:value.toUpperCase()}:{problem:'请只写 A、B、C 或 D'}
 const n=numeric(value)
 if(!n)return {problem:'数字或符号还需要确认'}
 if(r.kind==='integer'&&(n.places!==0||n.fraction))return {problem:'题目要求填写整数'}
 if(r.kind==='decimal'&&n.fraction)return {problem:'题目要求填写小数'}
 if(r.places!==null&&n.places!==r.places)return {problem:'请按要求保留 '+r.places+' 位小数'}
 return n
}
export function makeRule(input){
 const kind=option(input.kind,['manual','integer','decimal','number','choice'])
 const unit=norm(text(input.unit??'',12,true))
 const places=input.places??null
 if(unit&&(!/^[\p{L}%°²³0-9/]+$/u.test(unit)||/^[0-9/]/.test(unit)||['choice','manual'].includes(kind)))fail(422,'请检查单位')
 if(places!==null&&(kind!=='decimal'||!Number.isInteger(places)||places<0||places>12))fail(422,'小数位数设置有误')
 const rule={kind,unit,places,answer:text(input.answer??'',300,kind==='manual')}
 if(kind!=='manual'&&check(rule.answer,rule).problem)fail(422,'参考答案不符合指定的数字格式、精度或单位')
 return rule
}
export function assess(input,rule){
 const review=reason=>({result:'needs_review',reason})
 if(rule.kind==='manual')return review('需要家长查看解题过程')
 const actual=check(input,rule)
 if(actual.problem)return review(actual.problem)
 const ref=check(rule.answer,rule)
 if(ref.problem)return review('请复核评分依据')
 const ok=rule.kind==='choice'?actual.letter===ref.letter:actual.n*ref.den===ref.n*actual.den
 return {result:ok?'correct':'incorrect',reason:ok?'符合已核对的答案':'与已核对的答案不符'}
}
