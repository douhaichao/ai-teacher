// Offline editorial check. A check never grants distribution or approves on someone's behalf.
import {readFileSync} from 'node:fs'
import {coverage} from './coverage.mjs'
import {inspectGroup} from './release.mjs'
import {validateGroup} from '../quality/run.mjs'
import {check} from '../validation.mjs'
const [path]=process.argv.slice(2)
check(path,422,'请提供私有题组草稿 JSON 路径')
const {groups}=JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))
check(Array.isArray(groups)&&groups.length&&new Set(groups.map(g=>g.topic)).size===groups.length,422,'请核对题组编号')
if(process.argv.includes('--quality')){
  const report=groups.map(g=>{
    const {state,proof,findings,next,canPublish}=validateGroup(g)
    return {topic:g.topic,state,proof,findings,next,canPublish}
  })
  console.log(JSON.stringify(report,null,2))
  if(report.some(r=>r.state!=='passed'))process.exitCode=1
}else{
const results=groups.map(group=>{
  try{
    const {items,topic,watermark}=inspectGroup(group)
    return {topic,check:'passed',watermark,reviewed:!!group.reviewer&&group.approvedHash===watermark,
      positions:items.map(({role,form})=>({role,form,checked:true}))}
  }catch(e){
    return {topic:group?.topic,check:'rejected',reason:e.status?e.message:'结构不完整'}
  }
})
const checked=results.filter(x=>x.check==='passed')
const counts=rows=>coverage(rows.map(r=>({topic:r.topic,items:r.positions})))
console.log(JSON.stringify({results,technical:counts(checked),editorial:counts(checked.filter(x=>x.reviewed))},null,2))
if(results.some(r=>r.check!=='passed'))process.exitCode=1

}
