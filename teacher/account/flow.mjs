import {yuan} from '/catalog.mjs'

const defaults={doubao:'doubao-seed-2-0-mini-260428',qwen:'qwen-plus',deepseek:'deepseek-chat',openai:'gpt-4o-mini'}
const labels={month:'月卡',year:'年卡',trial:'试用'}
const icons={
  official:'M12 3l2.5 7L21 12l-6.5 2L12 21l-2.5-7L3 12l6.5-2L12 3ZM19 2v4m-2-2h4',
  personal:'M14 13a6 6 0 1 0-3-3L3 18v3h4v-3h3v-2l4-3Zm3-6h.01'
}

export function switcher(view){
  const item=(mode,title,note)=>`<button type="button" data-action="modelPanel" data-value="${mode}"
      aria-pressed="${mode===view}" class="model-option">
    <svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8" aria-hidden="true"><path d="${icons[mode]}"/></svg>
    <span>${title}<small>${note}</small></span><i aria-hidden="true"></i>
  </button>`
  return `<div class="model-switcher" role="group" aria-label="选择模型使用方式">
    ${item('official','官方订阅','使用豆包，免配置')}
    ${item('personal','自带 API Key','无需订阅，按用量付费')}
  </div>`
}

export function keyFields(){
  return `<p class="key-explain">验证会发送一次简短请求，验证及使用费用由模型服务商收取。</p>
        <label>模型服务商<select name="provider">
          <option value="doubao">豆包 · 火山方舟</option>
          <option value="qwen">通义千问 · 阿里云百炼</option>
          <option value="deepseek">DeepSeek</option>
          <option value="openai">OpenAI</option>
        </select></label>
        <details id="ark" class="ark-help">
          <summary>如何获取火山方舟 API Key？</summary>
          <ol>
            <li><a href="https://console.volcengine.com/auth/signup" target="_blank" rel="noopener noreferrer">注册火山引擎</a>，已有账号可直接<a href="https://ark.volcengine.com/region:cn-beijing/overview" target="_blank" rel="noopener noreferrer">打开方舟控制台 ↗</a>。</li>
            <li>在北京地域<a href="https://ark.volcengine.com/region:cn-beijing/openManagement" target="_blank" rel="noopener noreferrer">开通豆包模型 ↗</a>，复制要用的模型 ID 或推理接入点 ID（ep- 开头）。</li>
            <li>在同一项目下<a href="https://ark.volcengine.com/region:cn-beijing/apiKey" target="_blank" rel="noopener noreferrer">创建 API Key ↗</a>，确认它有权访问该模型，回到这里填写并验证。</li>
          </ol>
        </details>
        <label>模型 ID 或接入点 ID<input name="model" maxlength="121" required autocomplete="off" spellcheck="false"></label>
        <label>API Key<input type="password" name="key" required minlength="8" spellcheck="false" maxlength="512" autocomplete="off" placeholder="粘贴服务商提供的 Key"></label>
        <p>提问会发送给所选服务商。Key 仅在当前会话中暂存，最长 12 小时，退出或服务重启后需重填。</p>`
}

export function bindKeyFields(form,current){
  const {provider,model,key}=form.elements
  const update=()=>{
    key.value=''
    model.value=defaults[provider.value]
    form.querySelector('#ark').hidden=provider.value!=='doubao'
  }
  if(Object.hasOwn(defaults,current?.provider))provider.value=current.provider
  update()
  if(provider.value===current?.provider&&current.model)model.value=current.model
  provider.onchange=update
}
export function readKey(form){
  const {provider,model,key}=form.elements
  const values={provider:provider.value,model:model.value.trim(),key:key.value.trim()}
  key.value=''
  if(!values.key||!values.model)throw Error('请填写模型 ID 和 API Key。')
  return values
}

export async function selectModel(data,stamp){
  const response=await fetch('/account/model',{method:'POST',cache:'no-store',
    headers:{'Content-Type':'application/json','X-Session-Stamp':stamp},
    body:JSON.stringify({...data,confirmed:true,verify:!!data.key})})
  const result=await response.json()
  if(!response.ok)throw Object.assign(Error(result.error||'模型切换失败，请重试。'),{status:response.status})
  try{
    localStorage.setItem('deeptutor.authBoundary',crypto.randomUUID())
    localStorage.setItem('teacher.modelChanged',crypto.randomUUID())
  }catch{}
}

export function confirmLabel(offer,preview){
  return (preview?'确认并预览付款码':'确认并微信支付')+' ¥'+yuan(offer.amount)
}

// This QR only contains a plain-text preview notice. It cannot be used to pay or grant access.
export function previewCard(offer){
  return `<div class="payqr local-qr">
    <strong>¥${yuan(offer.amount)}</strong>
    <p>${labels[offer.plan]} · ${Number(offer.days)} 天</p>
    <img src="/account/preview.svg" width="208" height="208" alt="仅供本机预览的二维码，无收款功能">
    <p role="status">本机预览码，无需扫码。不会下单、扣款或开通权益。</p>
    <button type="button" data-preview-end class="primary full">预览支付完成页</button>
  </div>`
}
export function bindPreview(dialog,offer,close){
  const card=dialog.querySelector('.local-qr')
  card.querySelector('[data-preview-end]').onclick=()=>{
    card.innerHTML=`<div class="preview-done">✓</div><strong>支付完成页预览</strong>
      <p>${labels[offer.plan]} · ${Number(offer.days)} 天 · ¥${yuan(offer.amount)}</p>
      <p>仅演示流程，没有实际扣款或发放权益。正式支付以商户到账确认为准。</p>
      <button type="button" class="primary full">返回服务设置</button>`
    card.querySelector('button').onclick=close
    card.querySelector('button').focus()
  }
}
