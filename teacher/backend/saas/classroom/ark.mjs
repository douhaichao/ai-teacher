import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {ark,rate} from '../advisor.mjs'

const base='https://ark.cn-beijing.volces.com/api/v3'
// Only reuse the active, explicitly configured mini profile from this local Family installation.
export async function localProvider(home,{supplement=false}={}){
  if(!home)return null
  try{
    const data=JSON.parse((await readFile(join(home,'data/user/settings/model_catalog.json'),'utf8')).replace(/^\uFEFF/,''))
    const llm=data.services.llm
    const profile=llm.profiles.find(p=>p.id===llm.active_profile_id)
    if(profile?.base_url!==base||!profile.models.some(m=>m.id===llm.active_model_id&&m.model===rate.model)||
       typeof profile.api_key!=='string'||!profile.api_key.trim())return null
    return supplement?ark(profile.api_key.trim()):streamArk(profile.api_key)
  }catch{return null}
}
export function streamArk(key,transport=fetch){
  return async function* (messages,signal){
    const response=await transport(base+'/chat/completions',{
      method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},redirect:'error',
      signal:AbortSignal.any([signal,AbortSignal.timeout(50000)]),
      body:JSON.stringify({model:rate.model,messages,max_tokens:640,thinking:{type:'disabled'},stream:true,stream_options:{include_usage:true}})
    })
    if(!response.ok||!response.body)throw Error('provider')
    let pending='',done=false
    const decoder=new TextDecoder()
    for await(const bytes of response.body){
      pending+=decoder.decode(bytes,{stream:true})
      if(pending.length>131072)throw Error('bad frame')
      const lines=pending.split('\n')
      pending=lines.pop()
      for(const line of lines){
        if(!line.startsWith('data:'))continue
        const payload=line.slice(5).trim()
        if(payload==='[DONE]'){done=true;break}
        const row=JSON.parse(payload)
        if(row.error)throw Error('provider')
        if(row.choices?.[0]?.delta?.content)yield {text:row.choices[0].delta.content}
        if(row.usage)yield {usage:row.usage}
      }
      if(done)break
    }
    if(!done)throw Error('incomplete')
  }
}
