/* View preference stays on this device. No household information is stored. */
const themeKey='deeptutor-appearance'
function paintTheme(value){
  const dark=value==='dark'
  document.documentElement.dataset.appearance=dark?'dark':'light'
  document.querySelectorAll('[data-theme-toggle]').forEach(el=>{
    el.title=dark?'切换到浅色模式':'切换到深色模式'
    el.setAttribute('aria-label',el.title)
    el.setAttribute('aria-pressed',String(dark))
  })
}
try{paintTheme(localStorage.getItem(themeKey))}catch{paintTheme('light')}
function themeControl(){
  const on=document.documentElement.dataset.appearance==='dark',label=on?'切换到浅色模式':'切换到深色模式'
  return `<button class="appearance" data-theme-toggle type="button" title="${label}" aria-label="${label}" aria-pressed="${on}">
    <svg class="night-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 14a9.3 9.3 0 0 1-11-11A9.4 9.4 0 1 0 21 14Z"/></svg>
    <svg class="day-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/></svg>
  </button>`
}
document.addEventListener('click',event=>{
  if(!event.target.closest('[data-theme-toggle]'))return
  const next=document.documentElement.dataset.appearance==='dark'?'light':'dark'
  paintTheme(next)
  try{localStorage.setItem(themeKey,next)}catch{}
})
window.addEventListener('storage',e=>{if(e.key===themeKey)paintTheme(e.newValue)})
const $=s=>document.querySelector(s),root=$('#app'),panel=$('#panel')
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icons={
  bank:'M3 8l9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  write:'M15 4l5 5 M4 20l5-1 12-12-5-5L4 14z M12 20h9',
  review:'M5 4h14v17H5z M9 3h6v3H9z M9 13l2 2 4-5',
  publish:'M3 9L21 3l-6 18-4-8z M11 13L21 3',
  report:'M3 20h18 M5 16v-5 M12 16V4 M19 16V8',
  refresh:'M20 6v5h-5 M20 11a8 8 0 1 0-2 6',
  shield:'M12 2L4 5v6q0 7 8 11 8-4 8-11V5z M9 11l2 2 4-4'
}
const icon=k=>`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[k]}"/></svg>`
const names={bank:'知识点库存',write:'编题批次',review:'教研复核',publish:'发布记录'}
const labels={syncing:'待同步',inactive:'未在许可期',review:'待盲答复核',approved:'待签发',returned:'已退回',active:'已发布',frozen:'已冻结',withdrawn:'已撤回',blocked:'已隔离',queued:'待执行',pending:'费用待核',cancelled:'已停止',publish:'签发',freeze:'紧急冻结',withdraw:'撤回',restore:'恢复可用清单'}
const roleName={diagnostic1:'诊断一',diagnostic2:'诊断二',example:'示例',transfer:'迁移',review1:'核验一',review2:'核验二'}
const modeName={private:'私有题库',template:'数学模板',fixture:'模拟模型'}
const noteNames={age:'适合目标年级',evidence:'证据充分且答案唯一',difficulty:'难度适当',time:'预计用时合理',explanation:'讲解与误区准确',leak:'提示未提前泄题',distractors:'干扰项或单位无误'}
const time=t=>new Date(Number(t)+28800000).toISOString().slice(5,16).replace('T',' ')
const money=n=>n==null?'—':'¥'+(Number(n)/1e7).toFixed(7).replace(/(\.\d\d.*?)0+$/,'$1')
const grade=g=>g===4?'四年级':'七年级'
const course=x=>grade(x.grade)+' · '+esc(x.subject)
const tag=k=>`<span class="badge ${esc(k)}">${esc(labels[k]||k)}</span>`
const btn=(act,label,id='',style='action')=>`<button type="button" class="${style}" data-op="${act}" data-id="${esc(id)}">${label}</button>`
const table=(heads,rows,empty='当前没有待处理记录')=>rows.length?
  `<div class="tablebox"><table><thead><tr>${heads.map(x=>'<th>'+x+'</th>').join('')}</tr></thead><tbody>${rows.map(row=>'<tr>'+row.map((x,i)=>'<td data-title="'+esc(heads[i])+'">'+x+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`:
  `<div class="blank">${icon('bank')}<b>${empty}</b></div>`
const card=(title,note,body,controls='')=>`<section class="card"><div class="cardtop"><div><h2>${title}</h2><small>${note}</small></div>${controls}</div>${body}</section>`
const request=()=>crypto.randomUUID()
let reviewSubject='',reviewGrade='',stamp='',state,tab='',filter='',busy=false,alive=true,handler,timer
const bus='BroadcastChannel' in window?new BroadcastChannel('island-session'):null
function clear(){alive=false;panel.close();panel.replaceChildren();root.replaceChildren();state=handler=null}
function leave(){clear();location.replace('/')}
if(bus)bus.onmessage=leave
addEventListener('pagehide',clear)
addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
function tell(message){
  const n=$('#notice')
  n.textContent=message;n.hidden=false;clearTimeout(timer);timer=setTimeout(()=>n.hidden=true,4000)
}
async function api(action,fields={}){
  const route=['access','logout'].includes(action)
  const res=await fetch('/bos/api/'+(route?action:'content'),{method:'POST',cache:'no-store',
    headers:{'Content-Type':'application/json','X-Session-Stamp':stamp},body:JSON.stringify(route?{}:{action,...fields})})
  if(!alive)throw Error()
  if(res.status===401)leave()
  if(!res.ok)throw Error(({403:'无权执行此操作，或通道尚未开启',404:'记录不存在',409:'版本或校验结果不符，请刷新。独立答案有分歧时请退回修订。',422:'请检查必填项、授权期限和确认项',429:'已达到限额，请稍后再试'})[res.status]||'暂时无法处理，请稍后重试')
  return res.json()
}
async function session(){
  const a=await api('access')
  if(!a.content||stamp&&stamp!==a.stamp){leave();throw Error()}
  stamp=a.stamp
}
const recheck=()=>alive&&!document.hidden&&session().catch(leave)
document.addEventListener('visibilitychange',recheck)
setInterval(recheck,20000)
function dialog(title,body,actions='',cb){
  handler=cb
  panel.innerHTML=`<header><h2 id="dialog-title">${esc(title)}</h2>${btn('close','×','','close')}</header><form><div class="body">${body}</div>
    <footer><div class="error" role="alert"></div>${btn('close','关闭','','btn')}${actions}</footer></form>`
  if(!panel.open)panel.showModal()
  panel.scrollTop=0
}
panel.addEventListener('close',()=>{if(!panel.open){panel.replaceChildren();handler=null}})
panel.onsubmit=e=>e.preventDefault()
const go=(op,title,style='btn primary')=>btn(op,title,'',style)
const rowLabel=x=>`<b>${esc(x.label)}</b><small>${course(x)}　${esc(x.topic)}</small>`
const smallId=x=>esc(x.slice(0,8))
const tile=(k,label,value,help)=>`<div class="tile"><div class="row">${label}</div><div class="tagicon">${icon(k)}</div><strong>${value}</strong><small>${help}</small></div>`
function inventory(){
  const rows=state.needs.map((x,i)=>{
    if(filter&&x.subject!==filter)return null
    const qty=x.slots.reduce((n,s)=>n+s.count,0)
    const counts=Object.fromEntries(x.slots.map(s=>[s.purpose,s.count]))
    const positions=['diagnostic','diagnostic','example','transfer','review','review'].map((key,j)=>{
      const has=(counts[key]??(key==='review'?counts.manualReview:0))>([1,5].includes(j)?1:0)
      return `<i class="${has?'missing':''}" title="${Object.values(roleName)[j]}">${has?'诊诊例迁核核'[j]:'–'}</i>`
    }).join('')
    return [rowLabel(x),'难度 '+x.level,`<div class="positions">${positions}</div>`,qty+' 个',x.subject==='数学'?'本地模板':'模拟阅读',btn('preview','预览批次',i)]
  }).filter(Boolean)
  const summary=['数学','语文','英语'].filter(s=>!filter||s===filter).map(subject=>{
    const needs=state.needs.filter(x=>x.subject===subject),groups=state.batches.filter(x=>x.subject===subject)
    const count=(...stages)=>groups.filter(g=>stages.includes(g.stage)).length
    return [subject,new Set(needs.map(x=>x.topic)).size+' 个',needs.reduce((n,x)=>n+x.slots.reduce((a,b)=>a+b.count,0),0)+' 个',
      count('queued','pending','review','approved')+' 组',count('active')+' 组',count('blocked','frozen','withdrawn')+' 组']
  })
  return card('学科库存','按当前权限统计。缺口来自最近盘点，草稿与停用题组不计入发布量。',table(['学科','待补考点','缺少位置','处理中','已发布','隔离或停用'],summary))+
    card('待补知识点','按最近一次完整盘点显示。确认前会扣除已有草稿和可复用内容。',
    table(['学习目标','层级','需求位置','缺口','优先来源','操作'],rows,'当前范围没有待补知识点'),
    `<select aria-label="筛选学科" id="subject"><option value="">全部学科</option>${['数学','语文','英语'].map(v=>`<option ${filter===v?'selected':''}>${v}</option>`).join('')}</select>`)
}
function batchTable(){
  const rows=state.batches.filter(x=>x.cost||x.take).map(x=>{
    if(x.take)return [rowLabel(x),time(x.created),modeName[x.mode],tag(x.stage),x.checked+' / '+x.count,'—','—','—',btn('takeReturn','接手修订',x.id)]
    let acts=btn('cost','费用明细',x.id)
    if(x.own){
      if(x.proof)acts+=btn('detail','查看稿件',x.id)
      if(x.stage==='queued')acts+=btn('run','执行',x.id)
      if(['queued','pending'].includes(x.stage))acts+=btn('cancel','取消',x.id,'action warn')
    }
    return [rowLabel(x),time(x.created),modeName[x.mode],tag(x.stage),x.checked+' / '+x.count,
      money(x.cost.settled),money(x.cost.pending),money(x.cost.perNew),acts]
  })
  return card('编题批次','按北京时间排序。待核金额不计入已结算费用，未采用时不显示单题成本。',
    table(['学习目标','创建时间','渠道','状态','机验通过','已结算','待核','每题成本','操作'],rows,'暂无批次，请先从知识点库存预览'))
}
function reviewTable(){
  const rows=state.batches.filter(x=>(x.vote||x.reviewed)&&(!reviewSubject||reviewSubject===x.subject)&&(!reviewGrade||reviewGrade===String(x.grade)))
  const filterBox=(name,id,values,active)=>`<select aria-label="复核${name}" id="${id}"><option value="">全部${name}</option>${values.map(v=>`<option value="${v}" ${v===active?'selected':''}>${id==='review-grade'?grade(Number(v)):v}</option>`).join('')}</select>`
  const controls='<div class="controls">'+filterBox('年级','review-grade',['4','7'],reviewGrade)+filterBox('学科','review-subject',['语文','数学','英语'],reviewSubject)+'<small>共 '+rows.length+' 组 · 待复核 '+rows.filter(x=>x.vote).length+' 组</small></div>'
  return card('独立复核','先提交自己的答案，再对照原文、解题过程与验题证据。私有候选通过教研复核后仍需独立授权。',controls+table(['学习目标','版本','机验通过','状态','操作'],
    rows.sort((a,b)=>a.topic.localeCompare(b.topic)).map(x=>[rowLabel(x),'V'+x.revision,x.checked+' / '+x.count,x.mode==='private'&&x.stage==='approved'?'已复核 · 未授权':tag(x.stage),x.vote?btn('detail','进入复核',x.id):'已处理']),'暂时没有需要你独立复核的题组'))
}
function releaseTable(){
  const {publisher}=state.permissions
  const groups=state.batches.filter(x=>x.release||x.manage)
  const rows=groups.map(x=>[rowLabel(x),'V'+x.revision,smallId(x.proof),tag(x.stage),
    (x.release?btn('grant','核对并签发',x.id):'')+(['active','syncing','inactive'].includes(x.stage)?btn('freeze','紧急冻结',x.id,'action warn'):'')+
    (publisher&&['active','frozen','syncing','inactive'].includes(x.stage)?btn('withdraw','撤回',x.id,'action warn'):'')])
  return card('签发与撤回','隔离题库 · 当前第 '+state.generation+' 代。每次变更均生成新清单。',
    table(['学习目标','版本','审核凭据','状态','操作'],rows),publisher&&state.generation?btn('restore','重建可用清单','','btn'):'')+
    card('发布事件与影响单','记录学习端收到的变更和重算结果。',table(['代次','北京时间','事件','原因','接收状态','影响记录','剩余弱项','待复测'],
      state.events.map(e=>['第 '+e.generation+' 代',time(e.at),tag(e.action),esc(e.note||'—'),e.applied?'已应用':'等待同步',
        e.impact?.affected??'—',e.impact?.weak??'—',e.impact?.due??'—'])),publisher&&state.events.some(x=>!x.applied)?btn('sync','同步待处理事件','','btn'):'')
}
function render(){
  const {permissions:p,batches}=state
  const tabs=Object.keys(names).filter(k=>({bank:p.author,write:p.budget||p.author,review:p.review,publish:p.review||p.publisher})[k])
  if(!tabs.includes(tab))tab=tabs[0]
  const nav=tabs.map(k=>`<a href="#${k}" data-op="tab" data-id="${k}" class="${tab===k?'active':''}">${icon(k)}<span>${names[k]}</span></a>`).join('')
  const stats=[tile('bank','可见批次',batches.length,'当前权限范围'),tile('write','机验通过',batches.reduce((n,x)=>n+x.checked,0),'按批次位置计数'),
    tile('review','等待复核',batches.filter(x=>x.stage==='review').length,'需独立作答'),
    tile('publish','已发布题组',batches.filter(x=>x.stage==='active').length,'仅在隔离库生效')]
  root.innerHTML=`<aside><a class="brand" href="/bos"><img src="/mark.svg" alt=""><span>知伴-AI私教<small>运营后台</small></span></a>
    <div class="nav-heading">内容管理</div><nav class="nav">${nav}</nav><div class="sidebottom"><a class="row" href="/bos">${icon('report')}运营总览</a></div></aside>
    <main class="studio"><div class="bos-bar"><a class="row" href="/bos">${icon('report')} 运营后台</a> / <b>出题管理</b>
    <div class="sidefoot">${themeControl()}${btn('exit','退出','','btn')}</div></div><div class="wrap">
    <header class="titlebar"><div><h1>出题管理</h1><p class="sub">${[p.author&&'内容编辑',p.review&&'教研复核',p.publisher&&'发布人',p.budget&&'预算管理'].filter(Boolean).join(' · ')}　/　不会向正式家庭派题</p></div>
    <div class="controls"><span class="badge lab">${icon('shield')} 隔离演练</span>${btn('refresh',icon('refresh')+'刷新','','btn')}</div></header>
    <div class="cards">${stats.join('')}</div><div class="tabs">${tabs.map(k=>`<button aria-pressed="${tab===k}" data-op="tab" data-id="${k}">${names[k]}</button>`).join('')}</div>
    ${({bank:inventory,write:batchTable,review:reviewTable,publish:releaseTable})[tab]()}</div></main>`
}
async function refresh(message){
  const data=await api('list')
  if(!alive)return
  state=data
  panel.close();render()
  if(message)tell(message)
}

const ref=x=>({batch:x.id,proof:x.proof})
const note=`<label>处理意见<textarea name="note" maxlength="300" required placeholder="记录核对依据或具体原因"></textarea></label>`
const noteText=x=>`<div class="box">${esc(x)}</div>`
const listOf=rows=>`<ul>${rows.map(x=>'<li>'+esc(x)+'</li>').join('')}</ul>`
async function preview(x){
  const p=await api('preview',{keys:x.keys})
  const key=request()
  dialog('确认编题批次',`<h3>${esc(x.label)}　·　${course(x)}</h3><div class="box">${modeName[p.mode]}　·　${p.count} 个位置
    <p>${p.roles.map(r=>roleName[r]).join('、')}</p><p>本批费用上限　<b>${money(p.ceiling)}</b></p>
    <small>${p.revision?'模拟费率 V'+p.revision+'，无真实扣费':'本地计算，不调用模型'}</small></div>
    ${p.skipped.length?noteText('已跳过 '+p.skipped.reduce((n,x)=>n+x.count,0)+' 个位置，可能已有兼容草稿或需要核对复用许可。'):''}
    <p>先执行自动验题，能唯一定位的引文错误可修正一次。通过后送交独立复核。</p>`,
    p.count?go('confirm','确认并生成'):'',async()=>{
      const {id}=await api('confirm',{keys:x.keys,request:key,token:p.token,ceiling:p.ceiling})
      tab='write'
      await api('run',{batch:id})
      await refresh('已执行编题任务，请核对状态')
    })
}
function cost(x){
  const c=x.cost
  dialog('费用与验题明细',`<h3>${esc(x.label)}　${tag(x.stage)}</h3>
    <div class="box">${modeName[x.mode]}　·　批次 ${smallId(x.id)}
    <p>费用上限 ${money(c.ceiling)}　已结算 ${money(c.settled)}　待核 ${money(c.pending)}</p>
    <p>已采用 ${c.netNew} 个位置　需核复用许可 ${c.reused} 个　每题成本 ${money(c.perNew)}</p>
    <small>演练金额仅用于验证计费，不从家庭账户扣款。</small></div>
    ${x.stop?noteText('停止原因　'+x.stop):''}
    ${x.slots?table(['位置','状态','修订','验题结果'],x.slots.map(s=>[roleName[s.role],({checked:'通过',isolated:'隔离',cancelled:'取消',pending:'待核',queued:'排队',leased:'已领取',sent:'生成中'})[s.state],s.revision?'V'+s.revision:'—',esc(s.codes?.join('、')||(s.revision>1?'修正后通过':'—'))])):''}
    <h3>请求与回执</h3>${table(['请求','输入 / 输出','预留','结算'],c.attempts.map(a=>[smallId(a.request),a.usage?a.usage.input+' / '+a.usage.output:'待核',money(a.reserved),a.cost==null?'待核':money(a.cost)]),'本批没有模型调用')}`)
}
const stem=x=>`${x.passage?'<p class="passage">'+esc(x.passage)+'</p>':''}<p><b>${esc(x.prompt)}</b></p>${x.options?listOf(x.options.map((v,i)=>'ABCD'[i]+'　'+v)):''}`
function comparison(d,i,x){
  const {item:v,teaching:t}=x,old=d.previous?.[i]?.item
  const changed=old&&(v.reason!==old.reason||v.hint!==old.hint)
  return `<article><h3>${i+1}　${roleName[v.role]} · 难度 ${v.difficulty}</h3>${stem(v)}
    <p class="pill">${d.answers?'独立作答　'+esc(d.answers[i])+'　 /　':''}参考答案　${esc(v.answer)}</p>
    <p>${esc(v.reason)}</p>${changed?'<div class="diff">上一版讲解　'+esc(old.reason)+'<p>上一版提示　'+esc(old.hint)+'</p></div>':''}
    <p>提示　${esc(v.hint)}</p><p>常见误区　${esc(t.mistake)}</p>
    ${v.quote?'<p>第 '+v.sentence+' 句　'+esc(v.quote)+'</p>'+listOf(v.evidence.map((e,j)=>'ABCD'[j]+' · '+(e.verdict==='support'?'支持':'排除')+'　'+e.basis))+'<p>'+esc(v.rubric)+'</p><small>可接受表达　'+esc(v.alternatives?.join(' / ')??'按原文核对')+'</small>':
    '<p>独立复算　'+esc(d.report.evidence[i].actual)+'　·　列式　'+esc(t.expression)+'</p>'}
    <small>校验凭据　${esc(d.report.evidence[i].proof?.slice(0,12))}</small></article>`
}
async function detail(x){
  const d=await api('detail',ref(x)),key=request()
  if(d.blind){
    dialog('独立作答 · '+x.topic,noteText('请独立完成全部题目。提交后才能查看参考答案与逐项证据，答案仅能提交一次。')+
      d.items.map((v,i)=>`<article><h3>第 ${i+1} 题</h3>${stem(v)}<label>你的答案${v.options?
      '<select name="answer" required><option value="">请选择</option>'+v.options.map((_,index)=>'<option>'+'ABCD'[index]+'</option>').join('')+'</select>':
      '<input name="answer" maxlength="80" required autocomplete="off">'}</label></article>`).join(''),go('blind','提交并核对'),async(_,f)=>{
        await api('blind',{...ref(x),request:key,answers:f.getAll('answer')});await detail(x)
      })
    return
  }
  const canEdit=d.editor&&['review','approved','blocked','returned'].includes(d.stage)
  const canVote=!d.editor&&d.stage==='review'
  const top=`<div class="box">${tag(d.stage)}　${esc(x.label)}　·　V${d.revision}
    <p>自动核验 ${d.report.passed?'通过':'未通过'}　·　${d.report.edges.length} 条依赖　·　${d.report.durationMs} ms</p>
    ${d.note?'<p>教研意见　'+esc(d.note)+'</p>':''}${listOf(d.report.findings.map(v=>String(v.path)+'　'+v.code))}
    <details><summary>审核记录与修订</summary>${listOf(d.history.map(h=>'V'+h.revision+'　'+time(h.created)+'　'+(h.reason==='initial'?'首次送检':h.reason)+'　'+(h.note||'')))}</details></div>`
  const vote=canVote?`<h3>逐项确认</h3><div class="checks">${Object.entries(noteNames).map(([k,v])=>`<label class="check"><input type="checkbox" name="checks" value="${k}">${v}</label>`).join('')}</div>${note}`:''
  dialog(d.editor?'查看稿件':'逐题核对',top+d.items.map((v,i)=>comparison(d,i,v)).join('')+vote,
    canVote?go('return','退回修订','btn')+go('approve','审核通过'):canEdit?go('revise','修订与重验'):'',
    async(op,f)=>{
      if(op==='revise')return edit(x,d)
      await api('decide',{...ref(x),request:key,approve:op==='approve',checks:f.getAll('checks'),note:f.get('note')})
      await refresh(op==='approve'?'已提交签发人核对':'已退回编辑')
    })
}
function edit(x,d){
  const key=request()
  dialog('修订与重验',noteText('修订后将生成新版本，既有审核和签发预览失效。硬性错误无法手动放行。')+
    `<label>题目<select name="slot" id="slot">${d.items.map(({item},i)=>`<option value="${i+1}">${i+1} · ${roleName[item.role]}</option>`).join('')}</select></label>
    <p id="prompt"></p><label>讲解<textarea name="explanation" maxlength="900" required></textarea></label>
    <label>提示<textarea name="hint" maxlength="240" required></textarea></label>${note}`,go('save','保存并重新验题'),
    async(_,f)=>{
      await api('revise',{...ref(x),request:key,slot:Number(f.get('slot')),explanation:f.get('explanation'),hint:f.get('hint'),note:f.get('note')})
      await refresh('已重新检查整组题目')
    })
  const populate=()=>{
    const v=d.items[Number($('#slot').value)-1].item
    $('#prompt').textContent=v.prompt;$('[name=explanation]').value=v.reason;$('[name=hint]').value=v.hint
  }
  $('#slot').onchange=populate;populate()
}
function grant(x){
  const key=request()
  dialog('核对授权范围',noteText(grade(x.grade)+' · '+x.label+'　'+x.count+' 个位置　/　凭据 '+smallId(x.proof))+
    `<div class="split"><label>演练受众<select name="audience">${state.audiences.map(a=>'<option>'+esc(a)+'</option>').join('')}</select></label>
    <label>用途<select name="purpose"><option value="practice">专项练习</option><option value="exam">测评</option></select></label></div>
    <label>有效天数（现在起）<input required name="days" type="number" min="1" max="365" value="30"></label>
    <label>授权凭证编号<input name="evidence" pattern="[A-Za-z0-9._\\-]{3,80}" required placeholder="使用英文、数字、点、短横线或下划线"></label>
    <label class="check"><input type="checkbox" name="history">撤回时允许已看过的记录按授权只读</label>`,
    go('preflight','预览发布'),async(_,f)=>{
      const from=Date.now()
      const grant={from,until:from+Number(f.get('days'))*86400000,purpose:f.get('purpose'),history:f.has('history'),audience:f.get('audience'),evidence:f.get('evidence')}
      const p=await api('publishPreview',{...ref(x),grant})
      dialog('确认发布至隔离题库',noteText(x.label+'　·　'+p.count+' 个位置')+
        `<p>受众　${esc(grant.audience)}　·　${grant.purpose==='exam'?'测评':'专项练习'}</p><p>编号　${esc(grant.evidence)}</p>
        <p>授权至　${new Date(grant.until).toLocaleString('zh-CN')}</p><p>允许历史只读　${grant.history?'是':'否'}</p>
        <p>即将从第 ${p.generation} 代切换到第 ${p.generation+1} 代。正式家庭看不到这批题。</p>`,go('publish','确认签发'),async()=>{
          const out=await api('publish',{...ref(x),request:key,grant,generation:p.generation,token:p.token})
          await refresh(out.applied?'已发布并同步至隔离库':'已签发，等待同步')
        })
    })
}
function incident(op,x){
  const key=request(),restore=op==='restore'
  const message=restore?'只重建当前仍在授权期内的清单，不会恢复已冻结或撤回的内容。':
    op==='freeze'?'立即停止分发并隐藏历史题面，保留原始答题和奖励记录。':'停止新增和在途展示。默认隐藏历史记录，取消勾选也不能超出原授权。'
  dialog(labels[op],noteText(message)+(x?'<h3>'+esc(x.label)+'</h3>':'')+
    (op==='withdraw'?'<label class="check"><input type="checkbox" name="hide" checked>同时隐藏历史题面</label>':'')+note,
    go('proceed','确认'+labels[op],restore?'btn primary':'btn danger'),async(_,f)=>{
      const out=await api(op,{...(!restore?{...ref(x),hide:op==='freeze'||f.has('hide')}:{}),generation:state.generation,request:key,note:f.get('note')})
      await refresh(out.applied?'变更已应用，影响单已生成':'变更已提交，等待同步')
    })
}
async function perform(op,id){
  if(op==='exit'){await api('logout');bus?.postMessage('switch');leave();return}
  if(op==='refresh')return refresh('已刷新')
  if(op==='tab'){tab=id;render();return}
  if(op==='sync'){const r=await api('sync');return refresh(r.applied?'同步成功':'仍有待同步事件')}
  if(op==='preview')return preview(state.needs[Number(id)])
  const x=state.batches.find(x=>x.id===id)
  if(op==='cost')return cost(x)
  if(op==='takeReturn'){await api(op,{...ref(x),request:request()});return refresh('已接手，请修订并重新送验')}
  if(op==='detail')return detail(x)
  if(op==='grant')return grant(x)
  if(['freeze','withdraw','restore'].includes(op))return incident(op,x)
  if(op==='cancel')return dialog('取消未发送任务',noteText('已发送的请求仍需核对账单，不再生成其余内容。'),go('stop','确认取消'),async()=>{await api('cancel',{batch:id});await refresh('批次已停止')})
  if(op==='run'){await api('run',{batch:id});return refresh('已执行')}
}
document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-op]')
  if(!el)return
  e.preventDefault()
  if(busy)return
  const {op,id}=el.dataset
  if(op==='close'){panel.close();return}
  const form=panel.querySelector('form')
  if(form&&!form.reportValidity())return
  busy=true;el.disabled=true
  try{
    if(panel.open)await handler(op,new FormData(form))
    else await perform(op,id)
  }catch(err){
    if(panel.open)panel.querySelector('.error').textContent=err.message
    else if(alive)tell(err.message)
  }finally{el.disabled=false;busy=false}
})
root.onchange=e=>{
  if(e.target.id==='review-grade'){reviewGrade=e.target.value;render()}
  if(e.target.id==='review-subject'){reviewSubject=e.target.value;render()}
  if(e.target.id==='subject'){filter=e.target.value;render()}}
try{await session();await refresh()}catch(e){if(alive)root.textContent=e.message}
