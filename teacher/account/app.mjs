import {themeControl} from '/appearance.mjs'
import {yuan} from '/catalog.mjs'
import {switcher,keyFields,bindKeyFields,readKey,selectModel,confirmLabel,previewCard,bindPreview} from './flow.mjs'

const $=id=>document.getElementById(id)
const dates=value=>new Date(Number(value)).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})
const plans={month:'月卡',year:'年卡',trial:'试用'}
const names={pending:'待付款',paid:'已支付',granted:'已开通',closed:'已关闭',refunded:'已退款'}
let status,account,stamp='',timer,busy=false

async function call(path,data){
  const response=await fetch(path,{cache:'no-store',...(data?{
    method:'POST',headers:{'Content-Type':'application/json','X-Session-Stamp':stamp},
    body:JSON.stringify(data)}:{})})
  const result=await response.json()
  if(!response.ok)throw Object.assign(Error(result.error||'请求未完成，请刷新重试。'),{status:response.status})
  return result
}
async function run(button,action){
  if(busy)return
  busy=true
  const output=$('payment').open?$('paymentError'):$('message')
  output.textContent=''
  if(button)button.disabled=true
  try{await action()}catch(e){
    output.textContent=e instanceof TypeError?'连接失败，请检查网络后重试。':e.message
    output.scrollIntoView({block:'nearest'})
    if(e.status===401&&account)location.reload()
  }finally{if(button)button.disabled=false;busy=false}
}
function button(title,action){
  const control=document.createElement('button')
  control.className='soft'
  control.textContent=title
  control.onclick=()=>run(control,action)
  return control
}
function notify(){
  try{localStorage.setItem('deeptutor.authBoundary',crypto.randomUUID())}catch{}
}
function notifySession(){
  notify()
  if('BroadcastChannel' in window){
    const bus=new BroadcastChannel('island-session')
    bus.postMessage('switch')
    bus.close()
  }else try{localStorage.setItem('dt-session-change',crypto.randomUUID())}catch{}
}
$('appearance').innerHTML=themeControl()
$('logout').onclick=()=>run($('logout'),async()=>{
  await call('/api/auth/logout',{})
  notifySession()
  location.replace('/')
})
$('credentials').onsubmit=e=>{
  e.preventDefault()
  run(e.submitter,async()=>{
    const {newLogin,newPassword,proof,confirm}=Object.fromEntries(new FormData(e.target))
    if(newPassword!==confirm)throw Error('两次输入的密码不一致。')
    await call('/v1/agentPrivacy',{action:'credentials',previousLogin:account.login,newLogin,newPassword,proof})
    notifySession()
    location.reload()
  })
}
async function use(data){
  if(data.key)$('message').textContent='正在验证个人 Key 和模型，请稍候…'
  await selectModel(data,stamp)
  const desk=new URLSearchParams(location.search).get('from')==='desk'
  location.assign(data.provider==='off'?'/account':desk?'/':'/chat')
}
const form=$('personal')
$('keyFields').innerHTML=keyFields()
form.onsubmit=e=>{
  e.preventDefault()
  run(e.submitter,()=>use(readKey(form)))
}
$('activate').onclick=()=>run($('activate'),()=>use({provider:'official'}))
$('clear').onclick=()=>run($('clear'),()=>use({provider:'off'}))
const payment=$('payment')
payment.querySelector('.close').onclick=()=>payment.close()
payment.onclose=()=>{
  clearInterval(timer)
  $('receipt').replaceChildren()
  $('paymentError').textContent=''
}
function openPayment(title,html){
  $('paymentTitle').textContent=title
  $('receipt').innerHTML=html
  if(!payment.open)payment.showModal()
}
function paymentSuccess(amount){
  clearInterval(timer)
  openPayment('支付成功',`<div class="payqr">
    <div class="preview-done">✓</div>
    <strong>订阅已开通</strong><p>已支付 ¥${yuan(amount)}，不自动续费。</p>
    <button id="paidActivate" class="primary wide">使用官方豆包</button></div>`)
  payment.onclose=()=>location.reload()
  $('paidActivate').onclick=()=>run($('paidActivate'),()=>use({provider:'official'}))
}
function resumeButton(order,amount){
  return button('继续微信付款 ¥'+yuan(amount),async()=>{
    const {status}=await call('/v1/paymentStatus',{order})
    if(status==='granted')return paymentSuccess(amount)
    if(status!=='pending')return location.reload()
    await checkout(order,amount)
  })
}
async function checkout(order,amount){
  const result=await call('/v1/checkout',{order})
  if(result.amount!==amount)throw Error('订单金额已变化，请刷新后核对。')
  openPayment('微信扫码付款',`<div class="payqr">
    <strong>¥${yuan(result.amount)}</strong>
    <img id="qr" width="216" height="216" alt="微信付款二维码" referrerpolicy="no-referrer">
    <p id="paymentNote" role="status">请使用微信扫码，付款成功后自动开通。</p>
    <button id="verify" class="primary wide">我已付款，查询结果</button>
  </div>`)
  const qr=$('qr'),note=$('paymentNote')
  qr.src=result.qr
  async function verify(){
    const receipt=await call('/v1/paymentStatus',{order})
    if(!payment.open||!qr.isConnected)return
    if(receipt.status==='granted')return paymentSuccess(amount)
    if(receipt.status==='paid'){
      qr.hidden=true
      note.textContent='付款已确认，正在开通，请勿重复付款。'
      return
    }
    if(Date.now()>=result.expires||receipt.status!=='pending'){
      clearInterval(timer)
      qr.hidden=true
      note.textContent='付款码已失效，请先查询结果。如未付款，可关闭后重新获取。'
    }else note.textContent='尚未收到付款确认，请勿重复付款。'
  }
  $('verify').onclick=()=>run($('verify'),verify)
  timer=setInterval(()=>run(null,verify),4000)
}
function choose(mode){
  const personal=mode==='personal'
  form.hidden=!personal
  $('official').hidden=personal
  if(!personal)form.elements.key.value=''
  for(const b of $('modelSwitch').querySelectorAll('button')){
    b.setAttribute('aria-pressed',String(b.dataset.value===mode))
  }
}
function showPlans(){
  const list=$('plans')
  list.replaceChildren()
  const pending=account.orders.find(o=>o.status==='paid'||o.status==='pending')
  if(pending?.status==='paid'){
    list.append('已付款，正在开通，请勿重复付款。',button('刷新状态',()=>location.reload()))
    return
  }
  if(pending&&status.checkout){
    list.append(resumeButton(pending.id,pending.amount))
    if(pending.kind!=='hupijiao')list.append(button('取消订单',async()=>{
      await call('/v1/cancelOrder',{order:pending.id});location.reload()
    }))
    return
  }
  if(!status.preview&&!status.checkout)return
  const offers=account.offers.filter(o=>['month','year'].includes(o.plan))
  if(!offers.length){list.textContent='当前暂无在售套餐。';return}
  let selected=offers.find(o=>o.plan==='month')||offers[0],requestId
  const grid=document.createElement('div')
  grid.className='plan-grid'
  grid.setAttribute('role','radiogroup')
  grid.setAttribute('aria-label','订阅套餐')
  const confirm=button(confirmLabel(selected,status.preview),async()=>{
    const item=selected
    if(status.preview){
      openPayment('付款码预览 · 不收款',previewCard(item))
      bindPreview(payment,item,()=>payment.close())
      return
    }
    if(!status.checkout)return
    requestId??=crypto.randomUUID()
    for(const input of grid.querySelectorAll('input'))input.disabled=true
    try{
      const {id}=await call('/v1/order',{sku:'solo',quantity:1,request:requestId,
        plan:item.plan,amount:item.amount,revision:item.revision})
      list.replaceChildren(resumeButton(id,item.amount))
      await checkout(id,item.amount)
    }catch(e){
      list.replaceChildren(button('刷新订单状态',()=>location.reload()))
      throw e
    }
  })
  confirm.className='primary wide'
  for(const item of offers){
    const card=document.createElement('label')
    card.className='plan-card'
    card.innerHTML=`<input type="radio" name="plan" value="${item.plan}">
      <span class="plan-name">${plans[item.plan]}<small>${Number(item.days)} 天</small></span>
      <strong><i>¥</i>${yuan(item.amount)}</strong>`
    const radio=card.querySelector('input')
    radio.checked=item===selected
    radio.onchange=()=>{
      selected=item
      confirm.textContent=confirmLabel(item,status.preview)
    }
    grid.append(card)
  }
  list.append(grid,confirm)
}
function show(){
  $('credentials').elements.newLogin.value=account.login
  $('settings').hidden=$('logout').hidden=false
  $('username').textContent=account.login+' · '+(status.provider==='official'?'正在使用官方豆包':status.provider?'个人模型 '+status.model:'尚未选择模型')
  $('clear').hidden=$('enter').hidden=!status.provider
  bindKeyFields(form,status)
  const initial=location.hash==='#personal'||location.hash==='#official'?location.hash.slice(1)
    :status.provider&&status.provider!=='official'?'personal':'official'
  $('modelSwitch').innerHTML=switcher(initial)
  $('modelSwitch').onclick=e=>{
    const b=e.target.closest('[data-action=modelPanel]')
    if(!b||busy)return
    const mode=b.dataset.value
    history.replaceState(null,'',location.pathname+location.search+'#'+mode)
    choose(mode)
  }
  choose(initial)
  $('membership').textContent=account.period?'本期至 '+dates(account.period.ends)+'（北京时间） · 今日剩余 '+account.aiBalance.day+'%':account.official?'订阅后直接使用豆包，无需自己申请或填写 Key。':'本站尚未配置官方豆包，请使用自己的模型。'
  $('activate').hidden=!account.period||!account.official
  showPlans()
  $('terms').textContent=status.preview?'本机仅预览支付流程，不会产生订单或开通权益。':status.checkout?'一次购买，不自动续费。续订从已有权益到期后开始，每日及每期均有用量上限。':'当前未开放官方订阅。'
  $('orders').textContent=account.orders.length?'':'还没有订单。'
  for(const order of account.orders){
    const line=document.createElement('p')
    line.textContent=[dates(order.created),plans[order.plan],'¥'+yuan(order.amount),order.kind==='sandbox'?'历史模拟单，不计入权益':names[order.status]||order.status].join(' · ')
    $('orders').append(line)
  }
}
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
window.addEventListener('storage',e=>{if(e.key==='deeptutor.authBoundary')location.reload()})
await run(null,async()=>{
  status=await call('/account/status')
  try{account=await call('/v1/state',{})}
  catch(e){
    if(e.status!==401)throw e
    location.replace('/?next=/account')
    return
  }
  stamp=account.stamp
  show()
  if(location.hash==='#personal')form.elements.provider.focus({preventScroll:true})
})
