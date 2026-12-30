// The API worker receives an opaque, session-bound ticket. Only this service calls providers.
import {context} from './backend/saas/access.mjs'
import {id,token} from './backend/saas/db.mjs'
import {rate} from './backend/saas/advisor.mjs'
import {reserveSolo,verifiedTerm} from './backend/saas/solo/meter.mjs'
import {reservePersonal} from './backend/saas/solo/key-store.mjs'
import {billedReply} from './backend/saas/agent/paper-ai.mjs'
import {check} from './backend/saas/validation.mjs'

const endpoints=new Map([
  ['qwen','https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions'],
  ['doubao','https://ark.cn-beijing.volces.com/api/v3/chat/completions'],
  ['deepseek','https://api.deepseek.com/chat/completions'],
  ['openai','https://api.openai.com/v1/chat/completions']
])
async function personal({provider,model,key},body){
  const {thinking,...request}=body
  if(provider==='doubao')request.thinking=thinking
  if(provider==='qwen')request.enable_thinking=false
  const result=await fetch(endpoints.get(provider),{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(65000),
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({...request,model})
  })
  if(!result.ok){
    const message={
      400:'服务商不接受当前请求，请检查模型 ID 和模型支持的功能。',
      401:'个人 API Key 无效或已过期，请重新填写。',
      402:'个人模型账户余额不足，请到服务商核对余额。',
      403:'个人 Key 未获该模型的访问权限，请核对服务商和模型 ID。',
      404:'未找到所选模型，请检查服务商和模型 ID。',
      429:'个人模型请求过快或额度不足，请稍后再试或检查余额。'
    }[result.status]
    throw Object.assign(Error(message||'模型服务商暂时不可用，请稍后再试。'),{personalStatus:message?422:502})
  }
  return result.json()
}

export function models({db,profiles,official,sendPersonal=personal}){
  const sessions=new Map(),tickets=new Map()
  function forget(sid){
    tickets.delete(sessions.get(sid)?.ticket)
    sessions.delete(sid)
  }
  // An opaque revision pins device submissions to the exact model selected in this session.
  // Neither the API key nor the internal ticket is ever returned to the browser.
  function device(sid,c){
    const row=sessions.get(sid)
    if(!row||row.actor!==c.actor||row.stamp!==c.stamp||row.expires<=Date.now()||
       row.provider==='official'&&c.period?.sku!=='solo')return {revision:0}
    const {provider,model,revision}=row
    return {provider,model,revision,send:async payload=>{
      check(sessions.get(sid)===row&&row.expires>Date.now(),409,'模型已切换，请刷新页面。')
      return sendPersonal(row,payload)
    }}
  }
  const cleanup=setInterval(()=>{
    for(const [sid,row] of sessions)if(row.expires<=Date.now())forget(sid)
  },60000).unref()

  async function authorize(q,sid,stamp){
    const c=await context(q,sid,Date.now(),stamp,stamp===undefined)
    check(c.solo&&!c.heldSince&&!c.native_digest&&c.role==='student',403)
    const p=await profiles?.permissions(q,c)
    check(!p?.closing&&!p?.restricted,403,'账号限制中，暂不可使用工作台。')
    if(profiles&&c.grade!=null){
      const prior=await q.one('SELECT guardian_verifier,ai FROM learner_preferences WHERE space=$1 AND student=$2',c.space,c.actor)
      check(!prior?.guardian_verifier||prior.ai,403,'请先确认监护授权。')
    }
    if(c.period&&!await verifiedTerm(q,c))c.period=null
    return c
  }

  async function configure(sid,stamp,input){
    check(typeof stamp==='string',409)
    const c=await db.tx(q=>authorize(q,sid,stamp))
    const {provider}=input
    if(provider==='off'){forget(sid);return {ok:true}}
    check(input.confirmed===true,422,'请先确认使用方式。')
    let selection
    if(provider==='official'){
      check(official&&c.period?.sku==='solo',403,'请先开通官方服务。')
      selection={provider,model:rate.model}
    }else{
      check(endpoints.has(provider)&&typeof input.key==='string'&&/^[!-~]{8,512}$/.test(input.key)&&
        typeof input.model==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,120}$/.test(input.model),422,'请检查服务商、模型 ID 和密钥。')
      selection={provider,model:input.model,key:input.key}
      if(input.verify===true){
        const body={model:rate.model,messages:[{role:'user',content:'Reply OK'}],max_tokens:8,
          stream:false,thinking:{type:'disabled'}}
        const previous=sessions.get(sid)
        const job=await db.tx(async q=>{
          const current=await authorize(q,sid,stamp)
          return reservePersonal(q,{...current,personalKey:1},body,id(),512)
        })
        const reply=await billedReply(db,payload=>sendPersonal(selection,payload),job)
        check(reply?.choices?.[0]?.message,502,'未收到有效回复，请核对模型 ID。')
        await db.tx(q=>authorize(q,sid,stamp))
        check(previous===sessions.get(sid),409,'模型设置已改变，请刷新页面。')
      }
    }
    forget(sid)
    const ticket=token()
    sessions.set(sid,{...selection,revision:id(),ticket,actor:c.actor,stamp:c.stamp,expires:Date.now()+43200000})
    tickets.set(ticket,sid)
    return {ok:true}
  }

  async function identity(sid){
    if(!sid)return null
    try{
      const c=await db.tx(q=>authorize(q,sid))
      const row=sessions.get(sid)
      if(!row)return {actor:c.actor}
      if(row.stamp!==c.stamp||row.actor!==c.actor||row.expires<=Date.now()||
          row.provider==='official'&&c.period?.sku!=='solo'){
        forget(sid)
        return {actor:c.actor}
      }
      return {actor:c.actor,ticket:row.ticket,provider:row.provider,model:row.model}
    }catch(e){
      if(![401,403].includes(e.status))throw e
      forget(sid)
      return null
    }
  }

  async function complete(ticket,input){
    const sid=tickets.get(ticket),row=sessions.get(sid)
    check(row&&row.ticket===ticket&&row.expires>Date.now(),401,'会话或模型设置已过期。')
    check(input?.model==='ai-teacher'&&Array.isArray(input.messages)&&input.messages.length>0,422)
    // No arbitrary endpoints, extra headers, external images or provider-specific billing overrides.
    const messages=input.messages.map(m=>{
      check(['system','developer','assistant','user','tool'].includes(m?.role),422)
      let content=m.content
      if(Array.isArray(content))content=content.map(x=>{
        check(x?.type==='text'&&typeof x.text==='string',422,'当前工作台仅支持文本模型。')
        return x.text
      }).join('\n')
      check(typeof content==='string'||m.role==='assistant'&&m.tool_calls,422)
      return {role:m.role==='developer'?'system':m.role,content,tool_calls:m.tool_calls,tool_call_id:m.tool_call_id}
    })
    const requested=input.max_completion_tokens??input.max_tokens??4096
    check(Number.isSafeInteger(requested)&&requested>0,422)
    const body={model:rate.model,stream:false,thinking:{type:'disabled'},messages,
      max_tokens:Math.min(requested,7500),temperature:input.temperature,tools:input.tools,
      tool_choice:input.tool_choice,response_format:input.response_format,stop:input.stop}
    const size=Buffer.byteLength(JSON.stringify(body))+512
    const own=row.provider!=='official'
    const job=await db.tx(async q=>{
      const c=await authorize(q,sid,row.stamp)
      check(c.actor===row.actor&&sessions.get(sid)===row,401)
      if(own)c.personalKey=1
      else check(official&&c.period?.sku==='solo',403,'官方服务未开通或已到期。')
      return (own?reservePersonal:reserveSolo)(q,c,body,id(),size,{workspace:true})
    })
    const result=await billedReply(db,own?payload=>sendPersonal(row,payload):official,job)
    const choice=result?.choices?.[0]
    check(choice?.message,502,'未收到有效回复，请检查模型配置或稍后再试。')
    check((await identity(sid))?.ticket===ticket,403)
    return {id:'chatcmpl-'+job.ref,model:'ai-teacher',created:Math.floor(Date.now()/1000),
      object:'chat.completion',choices:[{index:0,finish_reason:choice.finish_reason||'stop',
        message:{role:'assistant',content:choice.message.content??null,tool_calls:choice.message.tool_calls}}],
      usage:{prompt_tokens:result.usage.prompt_tokens,completion_tokens:result.usage.completion_tokens,
        total_tokens:result.usage.prompt_tokens+result.usage.completion_tokens}}
  }
  const username=actor=>db.tx(async q=>(await q.one('SELECT login FROM accounts WHERE id=$1',actor))?.login)
  return {identity,configure,complete,device,forget,username,close(){clearInterval(cleanup);sessions.clear();tickets.clear()}}
}

// Preserve the gateway's settlement-before-delivery guarantee for streaming clients.
export function sendCompletion(res,result,stream){
  if(!stream){
    res.writeHead(200,{'Content-Type':'application/json'})
    return res.end(JSON.stringify(result))
  }
  res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'})
  const {choices,usage,...info}=result
  const {message,finish_reason}=choices[0]
  const chunk=(delta,finish=null)=>res.write('data: '+JSON.stringify({...info,object:'chat.completion.chunk',
    choices:[{index:0,delta,finish_reason:finish}],...(finish?{usage}:{})})+'\n\n')
  chunk({...message,tool_calls:message.tool_calls?.map((t,index)=>({...t,index}))})
  chunk({},finish_reason)
  res.end('data: [DONE]\n\n')
}
