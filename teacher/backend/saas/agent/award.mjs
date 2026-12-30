import {id} from '../db.mjs'
import {stock,pair} from './paper-plan.mjs'

// A bean is a one-time acknowledgement. Relearning or replay never pays it twice.
export async function credit(q,c,sheet){
  const {recall}=await stock(q,c)
  let paid=false
  for(const test of recall.checks.filter(x=>x.sheet===sheet&&x.pass)){
    if(await awardOnce(q,c,sheet,test))paid=true
  }
  return paid
}
async function awardOnce(q,c,sheet,test){
  const ref=id(),key=test.code.split('.')[0]
  const awarded=await q.one(`INSERT INTO family_mastery_award(space,student,grade,point,request,sheet)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING request`,...pair(c),c.grade,key,ref,sheet)
  if(!awarded)return false
  await q.run("INSERT INTO beans VALUES($1,$2,$3,'mastery',1,$4)",...pair(c),ref,c.now)
  return true
}
