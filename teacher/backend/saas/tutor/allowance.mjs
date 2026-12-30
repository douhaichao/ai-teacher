import {rate,reserveUsage} from '../advisor.mjs'
import {check} from '../validation.mjs'
import {localDay} from './policy.mjs'

export const limits={input:800,output:160,daily:2,ms:5000}
export async function reserveTeaching(q,c,request,target,evidence){
  check(c.study.allowModel&&c.kind==='family'&&!c.owner)
  const today=localDay(c.now)
  const calls=await q.all('SELECT target FROM study.model_calls WHERE space=$1 AND student=$2 AND local_day=$3',c.space,c.actor,today)
  check(calls.length<limits.daily&&!calls.some(v=>v.target===target),429,'今天改用本地讲解')
  await reserveUsage(q,c,request,{student:c.actor,evidence},limits.input*rate.input+limits.output*rate.output,'coaching')
  await q.run("INSERT INTO study.model_calls VALUES($1,$2,$3,$4,$5,'reserved',$6)",c.space,c.actor,request,today,target,c.now)
}
