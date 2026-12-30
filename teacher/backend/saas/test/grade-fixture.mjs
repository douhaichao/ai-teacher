// Synthetic tasks only. No family content in the test suite.
import {writeFileSync} from 'node:fs'
export function gradeFixture(path,reasoning=false){
  const topics=[]
  for(let grade=1;grade<=9;grade++)for(const code of 'MCE')for(const n of [1,2,3]){
    const id='L'+grade+code+n,skill=reasoning&&id==='L4M2'?'求平均数':({M:'算术',C:'用字',E:'词形'})[code]+grade+'-'+n
    const items=Array.from('甲乙丙丁戊己',(tag,i)=>({
      prompt:'模拟'+String.fromCharCode(64+grade)+code+'一二三'[n-1]+tag+'，'+(code==='M'?'一加一等于几？':'选出数字二。'),
      answer:code==='M'?'2':'B',explanation:'一加一等于二。',
      ...(code==='M'?{}:{options:['一','二','三','四']})}))
    const reference=code==='M'?{book:'book-'+'a'.repeat(16),sha:'a'.repeat(64),edition:'体验版',term:'上册',unit:'第二单元',page:12}:null
    const label='示例'+'一二三四五六七八九'[grade-1]+code+'甲乙丙'[n-1]
    const checks={focus:'辨认数量关系',parents:n===1?[]:['L'+grade+code+'1'],
      probe:{prompt:label+'，三颗糖拿走一颗，用什么运算？',options:['加法','减法','乘法'],key:1,explain:'拿走一部分，求剩余，用减法。'},
      repair:{prompt:label+'，五颗豆子用掉三颗，还剩多少？',options:['两颗','八颗','十五颗'],key:0,explain:'用五减去三，剩下两颗。'}}
    topics.push({id,skill,items,reference,checks,levels:'123123',hint:'先判断题意，再独立作答。'})
  }
  const bank={version:1,topics}
  writeFileSync(path,JSON.stringify(bank))
  return bank
}
