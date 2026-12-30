import {assess,makeRule} from '../../practice/grading.mjs'
import {solveTopic} from '../study/math.mjs'
import {target} from './target.mjs'
import {fingerprint} from '../cloud/rights.mjs'

// Finite original examples for the isolated pilot. Not a production distribution grant.
export const examples=[
  [4,'4.36 中的 3 表示几个十分之一？只写数字。','3','十格长度相同，每格长 0.1 米。彩带盖住其中 7 格，彩带长多少米？只写小数。','0.7'],
  [4,'十格长度相同，每格长 0.1 米。彩带盖住其中 4 格，彩带长多少米？只写小数。','0.4','位值表里，个位是 5，十分位是 8，百分位是 2。写出这个小数。','5.82'],
  [7,'计算 |−9|。','9','数轴上点 P 的坐标是 −12，P 到原点有几个单位长度？','12'],
  [7,'数轴上点 P 的坐标是 −8，P 到原点有几个单位长度？','8','计算 |−13|。','13']
].map(([grade,prompt,answer,other,result])=>({grade,kind:'number',skill:target(grade).name,prompt,answer,repeat:{prompt:other,answer:result}}))
const text=s=>s.normalize('NFKC').replaceAll('−','-').replace(/\s+/gu,'')
// Accept a small grammar, solve the displayed text independently of the stored key.
function solve(prompt){
  const s=text(prompt)
  const extra=solveTopic(prompt)
  if(extra)return extra
  let m
  if((m=/^(\d)\.(\d)(\d)中的(\d)表示几个十分之一\?只写数字。$/.exec(s))){
    if(new Set(m.slice(1,4)).size!==3||m[4]!==m[2])return
    return [4,'decimal',m[2],[m[1],m[2],m[3]]]
  }
  if((m=/^位值表里,个位是(\d),十分位是(\d),百分位是([1-9])。写出这个小数。$/.exec(s))){
    const n=100*Number(m[1])+10*Number(m[2])+Number(m[3])
    return [4,'table',Math.trunc(n/100)+'.'+String(n%100).padStart(2,'0'),m.slice(1)]
  }
  if((m=/^十格长度相同,每格长0\.1米。彩带盖住其中([1-9])格,彩带长多少米\?只写小数。$/.exec(s))){
    return [4,'length','0.'+m[1],[m[1]]]
  }
  if((m=/^计算\|(-[1-9]\d?)\|。$/.exec(s)))return [7,'symbol',String(0-Number(m[1])),[m[1]]]
  if((m=/^数轴上点P的坐标是(-[1-9]\d?),P到原点有几个单位长度\?$/.exec(s))){
    const x=Number(m[1])
    return [7,'line',String(Math.max(x,0)-Math.min(x,0)),[m[1]]]
  }
}
function marks(s){
  const parsed=solve(s)
  const result=['text/'+text(s)]
  if(parsed)result.push([parsed[0],parsed[1],...parsed[3]].join('/'))
  return result
}
export function verifyPair(pair,used=new Set()){
  if(!pair?.repeat||pair.kind!=='number'||pair.skill!==target(pair.grade)?.name)return false
  const forms=new Set()
  for(const x of [pair,pair.repeat]){
    if(typeof x.prompt!=='string'||typeof x.answer!=='string')return false
    const a=solve(x.prompt)
    if(!a||a[0]!==pair.grade||a[2]!==x.answer||forms.has(a[1])||marks(x.prompt).some(k=>used.has(k)))return false
    if(assess(a[2],makeRule({kind:'number',answer:x.answer})).result!=='correct')return false
    forms.add(a[1])
  }
  return pair.answer!==pair.repeat.answer
}
export function proofOf(pair){
  if(!verifyPair(pair))throw Error('题对未通过独立验算')
  const detail=x=>{
    const [,form,verified,parameters]=solve(x.prompt)
    return {form,parameters,verified,mark:fingerprint(marks(x.prompt))}
  }
  return {release:'synthetic-v1',purpose:'isolated-tests',level:'one-step',skill:target(pair.grade).key,
    main:detail(pair),reserved:detail(pair.repeat)}
}
function representation(prompt){
  if(!prompt)return null
  return solve(prompt)?.[1]??(/数轴|原点|距离/.test(prompt)?'line':/\||绝对值/.test(prompt)?'symbol':
    /米|长度/.test(prompt)?'length':/位值表/.test(prompt)?'table':/十分位|十分之一/.test(prompt)?'decimal':null)
}
export function selectPair(grade,tasks,failedPrompt){
  const used=new Set()
  for(const t of tasks)for(const q of t.course.questions){
    for(const text of [q.prompt,q.alt?.prompt])if(text)for(const key of marks(text))used.add(key)
  }
  const previous=representation(failedPrompt)
  return examples.find(p=>p.grade===grade&&verifyPair(p,used)&&representation(p.prompt)!==previous)
}
