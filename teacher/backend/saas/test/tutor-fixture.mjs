// Disposable fixtures only. No real content, accounts, credentials or model requests.
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {id,day} from '../db.mjs'
import {openPilot} from '../app.mjs'
import {content} from '../learning.mjs'
import {buildPilot,fingerprint} from '../cloud/rights.mjs'
import {loadPilotCatalog} from '../cloud/pilot-catalog.mjs'
const examples=JSON.parse(readFileSync(new URL('../../openspec/changes/add-public-ai-tutor/fixtures/pilot-cases.json',import.meta.url)))
export const example=key=>examples.cases.find(x=>x.id===key)
export const origin=Date.parse(example('F13').input.correctedAt)
export function makeLibrary(dir,extras=[]){
  const packs=[4,7].flatMap(grade=>[1,2,3].map(i=>{
    const digit=i===3?1:i
    const sample=grade===4?{skill:'小数位值',prompt:'在 4.'+digit+'5 中，十分位上的数字是多少？',answer:String(digit),
      repeat:{prompt:'用小数写出 '+(5+digit)+' 个十分之一。',answer:'0.'+(5+digit)}}:
      {skill:'绝对值',prompt:'求 |−'+(digit+5)+'|。',answer:String(digit+5),
        repeat:{prompt:'负'+(digit+8)+'到零的距离是多少？',answer:String(digit+8)}}
    const question={...sample,kind:'number',explanation:'仅用于测试的原题说明',repeat:{...sample.repeat,explanation:'仅用于测试的备用说明'}}
    return {grade,...content({id:'g'+grade+'-math-'+i,title:'合成题组 '+i,subject:'数学',questions:[question]},true)}
  }))
  packs.push(...extras)
  const grants=packs.map(p=>({pack:p.pack,revision:fingerprint(p),audience:'paid-families',spaces:[],purpose:'family-practice',evidence:'mock',from:0,until:null,state:'active'}))
  const {version,bundle}=buildPilot(packs,grants)
  let generation=0
  const update=(transform=x=>x,enabled=true)=>writeFileSync(join(dir,'policy.json'),JSON.stringify({format:1,enabled,version,grants:grants.map(transform),generation:++generation}))
  writeFileSync(join(dir,version+'.json'),JSON.stringify(bundle))
  update()
  return {library:loadPilotCatalog(dir),update,grants,version}
}
export async function fixture(t,{enabled=true,second=false,disk=false,auto=false,study=null,extras=[],grades=[4,7]}={}){
  const dir=mkdtempSync(join(tmpdir(),'dt-tutor-'))
  const catalog=makeLibrary(dir,extras)
  const tutor={spaces:new Set(),auto,materials:'synthetic-v1',cards:'synthetic-v1'}
  let now=origin,app
  const options={study,library:catalog.library,dir:disk?join(dir,'pg'):undefined,now:()=>now}
  const restart=async(on=enabled)=>{
    await app?.close();app=null
    app=await openPilot({...options,tutor:on?tutor:null})
  }
  t.after(async()=>{await app?.close();rmSync(dir,{recursive:true,force:true})})
  await restart()
  const credentials=()=>({login:'t'+id().slice(0,9),password:id(),consent:true})
  async function sign(action,data){
    const {sid}=await app.call(action,data)
    const state=()=>app.call('state',{},sid)
    const {actor,space,stamp,grade}=await state()
    return {sid,stamp,actor,space,grade,state,send:(action,b={})=>app.call(action,b,sid,stamp)}
  }
  async function family(grades){
    const user=credentials()
    const parent=await sign('register',{...user,kind:'family',label:'合成测试',quantity:grades.length})
    await parent.send('simulate',{order:(await parent.state()).orders[0].id})
    const kids=[]
    for(const grade of grades){
      const child=credentials()
      await parent.send('createChild',{...child,name:'同名',grade,request:id()})
      kids.push({...await sign('login',child),login:()=>sign('login',child)})
    }
    tutor.spaces.add(parent.space)
    const assign=async(kid,n=1)=>{
      const pack='g'+kid.grade+'-math-'+n
      const {revision}=catalog.grants.find(g=>g.pack===pack)
      const r=await parent.send('practiceAssign',{pack,revision,confirmed:true,students:[kid.actor],request:id()})
      return r.results[0].id
    }
    const report=kid=>parent.send('report',{student:kid.actor,days:30})
    const task=async(kid,key)=>(await kid.state()).tasks.find(x=>x.id===key)
    const act=async(kid,key,action,value,repeat=false)=>{
      const p=(await task(kid,key)).progress[0]
      const previous=(repeat?p?.retest:p)?.event??null
      return (action==='decide'?parent:kid).send(action,{id:key,index:0,previous,repeat,request:id(),
        ...(action==='submit'?{answer:value}:action==='decide'?{result:value,feedback:'测试复核'}:{feedback:'测试申请'})})
    }
    return {parent,kids,assign,report,task,act}
  }
  const a=await family(grades)
  const other=second?await family([4]):null
  async function advance(ms){
    now+=ms
    await app.db.tx(q=>q.run('UPDATE sessions SET expires=expires+$1',ms))
  }
  const ledger=()=>app.db.tx(q=>q.one(`SELECT (SELECT count(*)::int FROM assignments) tasks,(SELECT count(*)::int FROM evidence) events,
    (SELECT count(*)::int FROM beans) rewards,(SELECT coalesce(sum(delta),0)::int FROM beans) balance,
    (SELECT count(*)::int FROM usage) charges,(SELECT count(*)::int FROM orders) orders`))
  const pause=async()=>{await app?.close();app=null;return options.dir}
  return {...catalog,...a,other,tutor,restart,advance,pause,ledger,day,now:()=>now,get app(){return app}}
}
