import {ark,rate as familyModel} from '../advisor.mjs'
import {check} from '../validation.mjs'
import {requestFor,decodeDraft} from './contracts.mjs'

export function fixtureProvider(respond,{timeout=3000}={}){
  check(typeof respond==='function',422)
  return Object.freeze({mode:'fixture',model:'offline-fixture',timeout,send:respond})
}

// Explicit operator provisioning only. No implicit key lookup or fallback to a family account.
export function arkAuthoring({enabled=false,approved=false,key}={}){
  if(enabled!==true||approved!==true||typeof key!=='string'||!key.trim())return null
  return Object.freeze({mode:'ark',model:familyModel.model,timeout:20000,send:ark(key)})
}

export function prepare(plan,spec,provider){
  const p=spec.rate?.price
  check(p&&provider&&provider.mode===spec.mode&&provider.model===p.model,403,'编题通道未获准')
  const payload=requestFor(plan,p)
  check(Buffer.byteLength(JSON.stringify(payload.messages))+512<=p.inputCap,429,'输入预算不足')
  return payload
}

// The wire reply is never persisted. Even a malformed draft may have consumed paid tokens.
export async function generate(provider,payload,plan){
  let timer
  try{
    const response=await Promise.race([
      provider.send(payload),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),provider.timeout)})
    ])
    const bill={id:response?.id,input:response?.usage?.prompt_tokens,output:response?.usage?.completion_tokens}
    const m=response?.choices?.[0]?.message
    if(response?.choices?.length!==1||!m||m.tool_calls||m.function_call||response.choices[0].finish_reason!=='stop')
      return {bill,error:'invalid_response'}
    try{return {bill,draft:decodeDraft(plan,m.content,provider.mode)}}
    catch{return {bill,error:'invalid_response'}}
  }catch{return {error:'unconfirmed'}}
  finally{clearTimeout(timer)}
}
