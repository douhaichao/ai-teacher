import {assess} from '../../practice/grading.mjs'
import {hash} from '../db.mjs'
import {check} from '../validation.mjs'
import {shapeOf} from './support.mjs'

const line=(x,n)=>typeof x==='string'&&x.length>0&&x.length<=n&&x.trim()===x
function question(x,seen){
  check(x&&line(x.prompt,175)&&line(x.explain,150)&&Array.isArray(x.options)&&x.options.length===3&&
    x.options.every(s=>line(s,70))&&new Set(x.options.map(s=>s.normalize('NFKC').toLowerCase())).size===3&&
    [0,1,2].includes(x.key)&&!seen.has(shapeOf(x.prompt)),422,'检查题不完整或重复')
  seen.add(shapeOf(x.prompt))
  return {prompt:x.prompt,options:x.options,key:x.key,explain:x.explain}
}
export function linkSkills(raw,topics){
  const active=new Set(),done=new Set()
  const seen=new Set([...topics.values()].flatMap(t=>t.items.map(x=>shapeOf(x.prompt))))
  for(const v of raw){
    const t=topics.get(v.id),x=v.checks
    if(x===undefined)continue
    check(x&&line(x.focus,42)&&Array.isArray(x.parents)&&x.parents.length<=3&&new Set(x.parents).size===x.parents.length,422)
    for(const code of x.parents){
      const p=topics.get(code)
      check(p&&p.grade<=t.grade&&p.subject===t.subject&&p!==t,422,'请检查知识点依赖关系')
    }
    const cues=x.cues??[]
    check(Array.isArray(cues)&&cues.length<=t.items.length&&new Set(cues.map(v=>v.index)).size===cues.length,422)
    for(const cue of cues){
      check(Number.isInteger(cue.index)&&t.items[cue.index]&&line(cue.value,32)&&line(cue.tip,100)&&
        ['steps','condition','rule'].includes(cue.signal)&&assess(cue.value,t.items[cue.index].rule).result==='incorrect',422,'常见错法需要复核')
    }
    const spec={cues,focus:x.focus,parents:x.parents,probe:question(x.probe,seen),repair:question(x.repair,seen)}
    t.checks={...spec,signature:hash(JSON.stringify([spec,x.parents.map(k=>topics.get(k).revision)]))}
  }
  function visit(t){
    if(done.has(t.id))return
    check(!active.has(t.id),422,'知识点依赖不能成环')
    active.add(t.id)
    for(const k of t.checks?.parents??[])visit(topics.get(k))
    active.delete(t.id)
    done.add(t.id)
  }
  for(const t of topics.values())visit(t)
}
export const parentsOf=(t,bank)=>t.checks.parents.map(k=>{
  const parent=bank.topics.get(k)
  return {skill:parent.skill,grade:parent.grade}
})
