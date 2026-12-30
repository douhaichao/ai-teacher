import assert from 'node:assert/strict'
import {openPilot} from '../app.mjs'
import {soloTutor} from '../solo/tutor.mjs'
export const packet=(content,input=1234,output=234)=>({usage:{prompt_tokens:input,completion_tokens:output},choices:[{message:{content}}]})
const scan=JSON.stringify({items:[{no:'1',subject:'英语',point:'third',prompt:'She __ home.',answer:'go',key:'goes',skill:'动词',why:'注意第三人称。',proof:'老师画叉',signal:'cross',visibility:'legible'}]})
const register={kind:'family',grade:7,city:'北京',district:'通州区',label:'个人',consent:true,name:'小云',province:'北京市',school:'实验校',schoolConsent:true,photoConsent:true,password:'solo-test-123'}
export async function setup(t,online=false,provider,modelOptions={}){
  let ts=Date.UTC(2026,9,8,6),replies=[]
  const calls=[]
  const now=()=>ts
  const hooks={online,soloStore:true}
  const app=await openPilot({hooks,now,send:async()=>assert.fail('学习号不应进入旧版答疑接口')})
  t.after(()=>app.close())
  const send=async body=>{
    calls.push(body)
    if(provider)return provider(body)
    return replies.length?await replies.shift():packet(body.response_format?scan:'请先找主语。')
  }
  const solo=hooks.solo=await soloTutor(app,{now,send,...modelOptions})
  const user=async(login='solo1',extra={})=>{
    let {sid}=await app.call('register',{login,...register,...extra})
    let stamp=(await app.call('state',{},sid)).stamp
    const state=()=>app.call('state',{},sid)
    const call=(k,b={})=>k.startsWith('agent')?solo.run(k,b,{sid,stamp}):app.call(k,b,sid,stamp)
    const pay=async()=>call('simulate',{order:(await state()).orders.find(o=>o.status==='pending').id})
    async function renew(){sid=(await app.call('login',{login,password:register.password})).sid;stamp=(await state()).stamp}
    return {state,call,pay,renew,ref:()=>({sid,stamp})}
  }
  const advance=n=>{ts+=n}
  return {app,solo,user,calls,advance,replies,now}
}
