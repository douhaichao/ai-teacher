import {writeFileSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {validateGradeBank} from '../study/grade-bank.mjs'
export function supplyFixture(path,data){
  const {topics}=validateGradeBank(data)
  const rows=['L4M1','L4E1','L4C1'].map(id=>{
    const t=topics.get(id)
    const forms=t.subject==='数学'?['小船上原有 @ 人，又上来两人，现在船上几人？','园中两盆花，又移入 @ 盆，共有几盆？','书桌上还剩 @ 本书，借出过两本，原来有几本？']
      .map(prompt=>({prompt,why:'将两部分的数量相加。',steps:['@','2','+'],keys:['4','5','6']})):
      ['请从卡片中找出数字二','选出与一加一相等的数量','选出比三少一的数字'].map(p=>({
        prompt:t.skill+'，'+p+'。',options:['一','二','三','四'],correct:'二',why:'一加一得到二。'
      }))
    return {id,revision:t.revision,forms}
  })
  const pack={format:1,rows}
  const file=join(dirname(path),'supply.json')
  writeFileSync(file,JSON.stringify(pack))
  return {file,pack}
}
