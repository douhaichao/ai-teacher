import {fixture} from './tutor-fixture.mjs'
import {agents} from '../agent/local.mjs'
import {hash,id} from '../db.mjs'
import {variants} from '../agent/transfer-bank.mjs'
import {bank} from '../agent/math-bank.mjs'
export const response=items=>({choices:[{message:{content:JSON.stringify({items})}}],usage:{prompt_tokens:180,completion_tokens:65}})
export const demoFill=()=>response([{shape:'walk',a:3,b:10,c:2,answer:5},{shape:'walk',a:7,b:9,c:3,answer:1},{shape:'cover',a:4,b:7,c:2,answer:1}])
export async function setup(t,provider={}){
  const f=await fixture(t,{second:true,disk:true,grades:[7,4],study:{personalized:true,individual:true}})
  const [a,b]=f.kids
  const login=x=>({sid:x.sid,dt:x.actor,stamp:x.stamp})
  await f.app.db.tx(async q=>{
    for(const x of [a,b,f.parent,f.other.parent,...f.other.kids]){
      await q.run('UPDATE sessions SET native_digest=$1 WHERE actor=$2',hash(x.actor),x.actor)
      await q.run('UPDATE accounts SET native_id=$1,native_admin=$3 WHERE id=$2','native-'+x.actor,x.actor,!x.grade)
    }
  })
  let calls=0
  const ai={quota:{read:async()=>({revision:1,mode:'family',dailyFen:null,cycleFen:null})},send:async body=>{
    calls++
    const data=JSON.parse(body.messages[1].content)
    return Array.isArray(data)?response(data.map(x=>({score:1,n:x.n,comment:'检查最后一步。',evidence:x.思路}))):demoFill()
  },...provider}
  const svc=await agents(f.app,provider.native??(async b=>b.action==='list'?{history:[]}:{}),f.now,ai)
  const call=(who,key,body={})=>svc.run(key,body,login(who))
  const act=(key,body={},who=a)=>call(who,'agentSheet'+key,body)
  const grant=(who,allow=true)=>call(f.parent,'agentSettings',{student:who.actor,enabled:true,trust:false,ai:allow})
  await grant(a);await grant(b)
  const create=async(text='来三题',who=a)=>{
    const p=await act('Preview',{text},who)
    if(!p.ok)throw Error('Insufficient stock: '+p.available)
    return act('Start',{text,key:p.key,request:id()},who)
  }
  const write=(r,extra={})=>({sheet:r.sheet,index:r.index,version:r.version,request:id(),...extra})
  const solution=r=>bank.concat(variants).find(t=>t.prompt===r.item.prompt)
  const complete=async(r,who=a)=>{
    while(r.state==='open')r=await act('Answer',write(r,{value:String(solution(r).answer)}),who)
    return r
  }
  return {svc,f,a,b,act,grant,call,write,solution,complete,create,calls:()=>calls}
}
