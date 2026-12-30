// A private recipe is bound to one immutable grade topic. Every substitution must pass
// before a parent can inspect the batch. No executable content comes from a recipe.
import {readFileSync,statSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {hash} from '../db.mjs'
import {check} from '../validation.mjs'
import {checkedExtra} from './supplement-check.mjs'
import {shapeOf} from './support.mjs'
import {conflict} from '../quality/overlap.mjs'
const digest=v=>hash(JSON.stringify(v))
const requireValid=(v,id)=>{if(!v)throw Error('变式未通过检查 '+id)}
const norm=s=>s.normalize('NFKC').trim().replace(/\s+/g,'').toLowerCase()
function proof(input){
  // Reduce only these two local comparison operations and exact integer roots.
  // The remaining RPN is always evaluated separately by the fraction checker.
  const stack=[]
  for(const s of input){
    if(['min','max'].includes(s)){
      const b=stack.pop(),a=stack.pop()
      if(!Number.isFinite(+a)||!Number.isFinite(+b))throw Error('invalid comparison')
      stack.push(String(s==='min'?Math.min(+a,+b):Math.max(+a,+b)))
    }else if(s==='sqrt'){
      const [a,x,m,b,y,n,op]=stack.splice(-7)
      const z=Math.sqrt(+a*+x+(op==='+'?1:-1)*+b*+y)
      if(a!==x||b!==y||m!=='*'||n!=='*'||!['+','-'].includes(op)||!Number.isSafeInteger(z))throw Error('invalid root')
      stack.push(String(z))
    }else stack.push(s)
  }
  return stack.length===1?[...stack,'0','+']:stack
}
function render(t,f,i,j,offset){
  const key='local-'+t.id+'-'+i,fill=s=>s.replaceAll('@',String(j+2))
  const v={prompt:fill(f.prompt),explanation:fill(f.why),hint:t.hint}
  if(t.subject==='数学'){
    requireValid(f.steps.every(x=>typeof x==='string'&&/^(?:-?[\d@]+(?:\.[\d@]+)?|[+*/-]|sqrt|min|max)$/.test(x)),t.id)
    v.answer=f.keys[j]
    v.steps=proof(f.steps.map(fill))
  }else{
    requireValid(f.options.length===4&&f.options.includes(f.correct)&&new Set(f.options.map(norm)).size===4,t.id)
    v.options=f.options.slice(offset).concat(f.options.slice(0,offset))
    v.answer='ABCD'[v.options.indexOf(f.correct)]
  }
  const x=checkedExtra(JSON.stringify(v),t,i+1,key,new Set())
  return {...x,source:'local'}
}
export function validateSupply(raw,bank){
  requireValid(raw.format===1&&Array.isArray(raw.rows)&&raw.rows.length<=500,'目录')
  const output=new Map(),shapes=new Set()
  for(const t of bank.topics.values())for(const x of [...t.items,t.checks?.probe,t.checks?.repair,t.verification?.example])
    if(x)shapes.add(shapeOf(x.prompt))
  for(const {id,revision,forms} of raw.rows){
    const t=bank.topics.get(id)
    requireValid(t&&!t.verification&&!output.has(id)&&revision===t.revision&&forms.length===3,id)
    const frames=[]
    const groups=forms.map((f,i)=>{
      const length=t.subject==='数学'?(f.prompt.includes('@')?3:1):4
      if(t.subject==='数学')requireValid(f.keys.length===length&&f.steps.length<=27,id)
      const options=[]
      for(let j=0;j<length;j++){
        const x=render(t,f,i,t.subject==='数学'?j:0,j)
        requireValid(!shapes.has(shapeOf(x.prompt))&&![...t.items,...frames].some(y=>conflict(x,y)),id+'/'+i)
        options.push(x)
      }
      for(const x of options)shapes.add(shapeOf(x.prompt))
      frames.push(options[0])
      return options
    })
    output.set(id,{revision:digest(['supply-1',id,revision,forms]),groups})
  }
  return output
}
export function readSupply(path){
  const file=path&&join(dirname(path),'supply.json')
  let stamp,cache
  return bank=>{
    try{
      const s=statSync(file)
      if(!s.isFile()||s.size>2000000)throw Error('file')
      const tag=[bank.version,s.ino,s.ctimeMs,s.mtimeMs,s.size].join('/')
      if(tag!==stamp){
        const data=JSON.parse(readFileSync(file,'utf8'))
        const topics=validateSupply(data,bank)
        cache={topics,version:digest([...topics.values()].map(x=>x.revision))}
        stamp=tag
      }
      return cache
    }catch(e){
      stamp=cache=null
      return {topics:new Map(),version:null,invalid:e.code!=='ENOENT'}
    }
  }
}
export function supplyFor(scope,t,c,m){
  const source=scope.supply.topics.get(t.id)
  if(!source)return null
  const binding=digest([c.space,m.actor,m.grade,scope.policy.epoch,source.revision])
  const items=source.groups.map((g,i)=>g[parseInt(digest([binding,i]).slice(0,8),16)%g.length])
  const old=scope.policy.supply?.[t.id]
  return {binding,items,grant:old?.grant,enabled:!!old&&old.binding===binding&&old.grant===scope.policy.grants?.[t.id]}
}
export function bindSupply(before,t,grant,item,inspected){
  if(item.supply===false)return
  if(before?.enabled&&before.grant===grant)return {binding:before.binding,grant}
  if(item.supply===undefined)return
  check(before&&item.supply===true&&inspected,409,'请重新审看当前版本的变式题')
  return {binding:before.binding,grant}
}
