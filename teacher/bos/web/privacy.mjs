const $=s=>document.querySelector(s),work=$('#work')
const theme='deeptutor-appearance',root=document.documentElement
try{root.dataset.appearance=localStorage.getItem(theme)==='dark'?'dark':'light'}catch{}
$('#theme').onclick=()=>{root.dataset.appearance=root.dataset.appearance==='dark'?'light':'dark';try{localStorage.setItem(theme,root.dataset.appearance)}catch{}}
const roles={support:'客服',finance:'财务',technical:'技术运维',privacy:'隐私负责人'}
const kinds={close:'注销',guardian:'监护核验',restrict:'限制使用',delete:'删除资料',appeal:'异议与投诉',correct:'更正',withdraw:'撤回',copy:'资料副本'}
const actions={lookup:'核对账号',queue:'查看队列',apply:'提交审批',approve:'通过',deny:'拒绝',redeem:'领取',disposal:'更新处置',order:'核对订单',status:'运行情况'}
const dt=t=>new Date(Number(t)).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const say=s=>{$('#feedback').textContent=s}
const card=(title,text)=>'<section class="card"><h2>'+title+'</h2>'+text+'</section>'
const list=(rows,line)=>rows.length?rows.map(line).join(''):'<p>暂无记录</p>'
const row=(left,right='')=>'<div class="line"><div>'+left+'</div><div class="actions">'+right+'</div></div>'
const btn=(a,t,val='',main=false)=>'<button type="button" data-do="'+a+'" data-value="'+esc(val)+'" class="'+(main?'primary':'')+'">'+t+'</button>'
let offset=0,stamp='',role='',version=0,busy=false,timer
const clear=()=>{clearTimeout(timer);const el=$('output');if(el)el.replaceChildren()}
const leave=()=>{version++;clear();work.replaceChildren();location.replace('/')}
async function request(body={},path='casework'){
  const res=await fetch('/bos/api/'+path,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','X-Session-Stamp':stamp},body:JSON.stringify(body)})
  if(res.status===401)leave()
  if(!res.ok)throw Error(({403:'没有此权限，请核对岗位或申请人。',409:'工单状态已变化或授权过期，请刷新核对。',422:'请填写完整编号和用途。',429:'操作过于频繁，请稍后再试。'})[res.status]||'暂时无法处理，请稍后再试。')
  return res.json()
}
function search(finance){
  return card(finance?'核对一笔订单':'按工单核对学习号',
    '<p>'+(finance?'仅显示金额、支付、对账和退款状态。':'请先受理申请。此处只查办理中的工单，默认遮盖账号。不展示对话、照片或密钥。')+'</p>'+
    '<form id="find" class="strip"><label>'+(finance?'订单号':'工单号')+'<input autocomplete="off" required minlength="36" maxlength="36" name="ref" placeholder="粘贴完整编号"></label>'+
    '<label>用途<select name="purpose" required><option value="">请选择</option>'+
    (finance?'<option value="reconcile">订单对账</option><option value="dispute">处理退款</option>':'<option value="identity">核验账号</option><option value="fulfil">交付资料副本</option>')+
    '</select></label><button class="primary">查询</button></form><output aria-live="polite"></output>')
}
function inbox(x){
  return card('待办工单 · '+x.items.length+' 条',
    '<p>核实工单号和身份后再处理。删除和注销均需用户再次确认。</p>'+
    list(x.items,t=>row('<b>'+esc(kinds[t.kind])+' · '+({open:'待受理',handling:'办理中',verified:'待本人确认'})[t.status]+'</b><small class="mono">'+esc(t.id)+'</small><small>'+dt(t.updated)+'</small>',
      t.status==='open'?btn('handling','受理',t.id):t.status==='verified'?'等待本人操作':
      btn('fill','填入编号',t.id)+(['close','delete'].includes(t.kind)?btn('verified','核验通过',t.id):btn('resolved','办结',t.id))+btn('declined','退回',t.id)))+
    (x.offset?btn('prev','上一页'):'')+(x.more?btn('next','下一页'):''))
}
function approvals(q){
  return card('敏感访问审批','<p>申请保留 24 小时，须由另一位隐私负责人审批。通过后 10 分钟内限本人领取一次，工单结束或服务重启即失效。</p>'+
    list(q.grants,g=>row('<b>'+(g.field_scope==='export'?'加密档案副本':'核验完整登录名')+' · '+(g.state==='approved'?'已批准':'待审批')+'</b>'+
      '<small class="mono">'+esc(g.ticket)+'</small><small>'+(g.mine?'我的申请':'申请人 '+esc(g.requester))+' · 到期 '+dt(g.expires)+'</small>',
      g.mine?(g.state==='approved'?btn(g.field_scope,'领取一次',g.id,true):'等待他人审批'):
      g.state==='pending'?btn('approve','批准',g.id)+btn('deny','拒绝',g.id):'已批准')))
}
function follow(q){
  const names={pending:'待核对服务方',sent:'已通知，待回执',ack:'已收到回执',na:'无需通知'}
  return card('删除后的跟进','<p>仅在核实后记录处置。请通过约定渠道通知服务方，保留回执。到期后核对备份轮换和保留例外。</p>'+
    list(q.disposals,d=>row('<b>'+names[d.processor]+'</b><small class="mono">'+esc(d.ticket)+'</small><small>在线清理 '+dt(d.erased)+' · '+(d.retired?'备份已核对':'备份复核日 '+dt(d.review_at))+'</small>',
    (d.processor==='pending'?btn('sent','已通知',d.ticket)+btn('na','无需通知',d.ticket):d.processor==='sent'?btn('ack','已收到回执',d.ticket):'')+
    (!d.retired&&Date.now()>=Number(d.review_at)?btn('retired','已核实轮换',d.ticket):''))))+
    card('访问审计','<details><summary>近期拒绝与失败 · '+q.denied.length+' 条</summary>'+
      list(q.denied,x=>row(esc(x.action)+' · HTTP '+x.status+'<small>'+esc(x.actor||'未登录')+'</small>',dt(x.created)))+
      '</details><details><summary>近期工作台操作 · '+q.audit.length+' 条</summary>'+
      list(q.audit,x=>row(esc(actions[x.action]||x.action)+' · '+esc(x.purpose)+'<small>操作人 '+esc(x.operator_id)+'<br>'+esc(x.ticket)+'</small>',dt(x.at_ms)))+'</details>')
}
function health(x){
  const c=x.sweep.counts
  return card('自动清理与服务状态','<p>每小时运行，上次完成于 '+dt(x.sweep.ran)+'（北京时间）</p>'+
    row('过期登录会话 / 设备',c.sessions+' / '+c.devices)+row('清理失败识别记录 / 失效审批',c.scans+' / '+c.grants)+
    row('近 24 小时官方个人号调用 / 待核对',x.usage.calls+' / '+x.usage.pending)+
    row('近 24 小时后台平均处理耗时',x.latency==null?'暂无记录':x.latency+' ms')+
    row('近 24 小时运营请求',x.codes.map(c=>'HTTP '+c.status+' × '+c.total).join('，')||'暂无请求'))
}
async function load(){
  const prev=$('#find')?Object.fromEntries(new FormData($('#find'))):{}
  const v=++version
  clear()
  const x=await request({},'access')
  if(!x.caseRole||stamp&&stamp!==x.stamp)return leave()
  stamp=x.stamp;role=x.caseRole
  $('#back').hidden=!x.reports
  $('#role').textContent=roles[role]+' · 北京时间'
  const tickets=role==='privacy'?await request({action:'list',offset},'privacyCases'):null
  const q=['privacy','support'].includes(role)?await request({action:'queue'}):null
  const status=['privacy','technical'].includes(role)?await request({action:'status'}):null
  if(v!==version)return
  work.innerHTML=(role==='technical'?'':search(role==='finance'))+(tickets?inbox(tickets):'')+(q?approvals(q):'')+(q?.disposals?follow(q):'')+(status?health(status):'')
  for(const [k,val] of Object.entries(prev))if($('#find'))$('#find').elements[k].value=val
}
function show(html,ttl=60000){
  clear();$('output').innerHTML=html
  timer=setTimeout(clear,Math.max(0,ttl))
}
async function locked(fn){
  if(busy)return
  busy=true;say('')
  try{await fn()}catch(e){clear();say(e.message)}finally{busy=false}
}
work.onsubmit=e=>{
  e.preventDefault()
  locked(async()=>{
    const {ref,purpose}=Object.fromEntries(new FormData(e.target)),v=version
    clear()
    const x=await request(role==='finance'?{action:'order',order:ref,purpose}:{action:'lookup',ticket:ref,purpose})
    if(v!==version||document.hidden)return
    if(x.order){
      const o=x.order
      show(row(esc(o.id),'¥'+(o.amount/100).toFixed(2))+'<p>'+esc(o.status)+' · '+(o.reconciled?'有回执':'无回执')+' · '+(o.refunded?'已退款':'未退款')+'</p>')
    }else{
      const apply=purpose==='identity'&&['copy','guardian','correct'].includes(x.kind)?btn('applyLogin','申请核验完整登录名',ref):
        x.kind==='copy'&&purpose==='fulfil'?btn('applyExport','申请加密档案副本',ref):''
      show(row('<b>'+esc(x.masked)+' · '+kinds[x.kind]+'</b><small>'+(x.paid?'月卡生效':'无生效月卡')+' · AI '+(x.ai?'开':'关')+' · 拍题'+(x.photo?'开':'关')+' '+esc(x.edition)+'</small>',apply))
    }
  })
}
work.oninput=e=>{if(e.target.closest('form'))clear()}
// The file contains ciphertext only. The separately delivered 256-bit secret never enters a URL or local storage.
function download({iv,body}){
  const html=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>个人学习档案</title><style>body{font:17px/1.7 system-ui;margin:6vw;max-width:720px}input,button{padding:12px;font:inherit}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style>
  <h1>个人学习档案</h1><p>在本机输入单独收到的解密口令，内容仅在此页面显示。</p>
  <input id="secret" type="password" autocomplete="off" aria-label="解密口令"><button id="read">解密</button><pre id="view"></pre>
  <script>const bytes=x=>Uint8Array.from(atob(x),v=>v.charCodeAt(0))
  document.querySelector('#read').onclick=async()=>{const field=document.querySelector('#secret'),v=document.querySelector('#view')
  try{const k=field.value.trim();field.value='';if(!/^[a-f0-9]{64}$/.test(k))throw Error()
  const key=await crypto.subtle.importKey('raw',Uint8Array.from(k.match(/../g),x=>parseInt(x,16)),'AES-GCM',false,['decrypt'])
  v.textContent=JSON.stringify(JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes('${iv}')},key,bytes('${body}')))),null,2)}
  catch{v.textContent='口令不正确或文件不完整，请重新核对。'}}<\/script>`
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([html],{type:'text/html'}));a.download='个人学习档案.html';a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),15000)
}
work.onclick=e=>{
  const b=e.target.closest('[data-do]')
  if(!b)return
  const {do:a,value}=b.dataset
  locked(async()=>{
    if(a==='fill'){
      clear()
      const f=$('#find')
      f.elements.ref.value=value;f.elements.purpose.value='';f.elements.purpose.focus();return
    }
    if(['prev','next'].includes(a)){offset+=a==='next'?60:-60;return load()}
    if(['handling','resolved','verified','declined'].includes(a)){
      if(!confirm((a==='handling'?'受理后可按工单核对账号。':'请先核验身份、监护关系和实际办理结果。')+'确认'+b.textContent+'？'))return
      await request({ticket:value,previous:a==='handling'?'open':'handling',action:a,confirmed:true},'privacyCases')
      await load();say('已更新工单。');return
    }
    const msg=a==='applyExport'||a==='approve'?'请确认已核验本人或监护人身份及用途。档案副本仅含登录名、学习档案和授权摘要，下载后文件不自动过期。':
      ['sent','na','retired','ack'].includes(a)?'仅记录已在线下完成的核对，不会自动发信或删除备份。':'请核对工单和用途。'
    if(!confirm(msg+'确认'+b.textContent+'？'))return
    const v=version
    if(a==='identity'||a==='export'){
      const key=a==='export'?Array.from(crypto.getRandomValues(new Uint8Array(32)),k=>k.toString(16).padStart(2,'0')).join(''):null
      const x=await request({action:'redeem',grant:value,confirmed:true,...(key?{key}:{})})
      if(v!==version||document.hidden)return
      b.disabled=true
      if(key)download(x.encrypted)
      show(key?'<b>请在 60 秒内单独交付解密口令，勿与文件同发</b><p class="mono">'+key+'</p>':'完整登录名 · '+esc(x.login),key?60000:x.expires-Date.now())
      $('output').scrollIntoView({block:'nearest'})
      return
    }
    const params=a.startsWith('apply')?{action:'apply',ticket:value,scope:a==='applyLogin'?'identity':'export',purpose:a==='applyLogin'?'identity':'fulfil'}:
      ['approve','deny'].includes(a)?{action:a,grant:value}:{action:'disposal',ticket:value,step:a}
    await request({...params,confirmed:true});await load();say('已更新，请核对下方记录。')
  })
}
$('#reload').onclick=()=>locked(load)
$('#exit').onclick=async()=>{try{await request({},'logout')}finally{leave()}}
document.addEventListener('visibilitychange',()=>{if(document.hidden){clear()}else if(!busy&&!work.childElementCount)locked(load)})
window.addEventListener('pagehide',()=>{clear();work.replaceChildren()})
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
locked(load)
