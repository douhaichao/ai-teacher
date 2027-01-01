import {regionFields,watchRegions} from './region-picker.mjs'
const kinds={copy:'查阅或复制资料',correct:'更正资料',delete:'删除资料',withdraw:'撤回其他授权',restrict:'限制使用',appeal:'批改异议与投诉',guardian:'监护核验',close:'注销学习号'}
const status={open:'待受理',handling:'办理中',verified:'等待最终确认',cancelled:'已撤销',resolved:'已办结',declined:'已退回'}
const ages={adult:'成年人',under14:'未满 14 周岁',teen:'14 至 17 周岁'}
const change={credentials:'修改登录信息',schedule:'更新练习订阅',generic:'关闭个性化',unsubscribe:'取消订阅',enroll:'注册确认',confirm:'确认新版协议',profile:'更新学习档案',purposes:'修改授权',request:'提交申请',cancel:'撤销申请',guardianPassword:'修改管理密码'}
export function registrationExtra(renew=false,managed=false){
  return `<div class="pc-guardian" data-minor hidden>
    <label>孩子的年龄段<select name="ageBand" disabled required><option value="">请选择</option><option value="under14">未满 14 周岁</option><option value="teen">14 至 17 周岁</option></select></label>
    ${managed?'':`<label>监护管理密码<input name="guardianPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" required disabled placeholder="至少 8 位，与登录密码不同"></label>
    <small>请由监护人保管。更改授权和申请注销时需要用到。</small>`}
  </div>`
}
export function declarations(form,v){
  for(const k of ['childConsent','termsConsent','privacyConsent','schoolConsent','photoConsent','paperPermission'])v[k]=v[k]==='on'
  if(v.declaredAs==='self')v.ageBand='adult'
  v.legalVersion=form.querySelector('.legal-checks').dataset.version
  v.consent=v.termsConsent&&v.privacyConsent&&['self','guardian'].includes(v.declaredAs)
}
export function watchFields(){
  watchRegions()
  document.addEventListener('input',e=>{
    if(e.target.name!=='school')return
    const f=e.target.form,notice=f?.querySelector('[data-school-notice]')
    if(!notice)return
    notice.hidden=!e.target.value.trim()
    const box=notice.querySelector('input')
    box.checked=false
    box.required=!notice.hidden
  })
  document.addEventListener('change',e=>{
    const field=e.target,f=field.form
    if(!f)return
    if(field.name==='declaredAs'){
      const region=f.querySelector('[data-minor]')
      if(region){
        region.hidden=field.value!=='guardian'
        for(const el of region.querySelectorAll('select,input')){el.disabled=region.hidden;el.value=''}
      }
      const consent=f.querySelector('[name=schoolConsent]')
      if(consent)consent.checked=false
    }
    if(field.name==='ai'&&f.elements.photo){
      f.elements.photo.disabled=!field.checked
      if(!field.checked)f.elements.photo.checked=false
    }
  })
}
// An empty nickname stays empty in the editable profile. Only the UI uses a default.
function nickname(value){
  const text=typeof value==='string'?value.trim():''
  return /^(undefined|null)$/i.test(text)?'':text
}
export const displayName=value=>nickname(value)||'小豆'
export function centerTrigger(s,esc,symbol){
  const name=esc(displayName(s.name))
  const action=s.privacy?'data-action="nav" data-value="privacy"':'data-action="localCenter" aria-haspopup="dialog"'
  return '<button type="button" class="text lc-trigger" '+action+' title="'+name+' · 学习中心" aria-label="'+name+'，打开学习中心">'+
    '<span class="lc-avatar">'+symbol('user')+'</span><span class="lc-name">'+name+'</span></button>'
}
function progress(data,link){
  if(!data)return ''
  if(data.unavailable)return '<p class="lc-note">暂时无法读取学习进度，仍可查看学习档案。</p>'
  const cells=[['近 7 天完成',data.completed,'份'],['待巩固',data.practice,'项'],['待复测',data.waiting+data.due,'项'],['已掌握',data.mastered,'项']]
  return '<section class="lc-progress" aria-label="当前年级学习概况"><div class="lc-heading"><strong>学习概况</strong>'+
    (link?'<button type="button" class="text" data-action="nav" data-value="memory">查看错题本 →</button>':'')+'</div>'+
    '<dl>'+cells.map(([label,n,unit])=>'<div><dt>'+label+'</dt><dd>'+n+' <small>'+unit+'</small></dd></div>').join('')+'</dl>'+
    '<p>统计本年级的练习与测验。'+(data.due?'有 '+data.due+' 项已到复测时间。':'')+'</p></section>'
}
export function privacyView(s,{esc,button,submit,grade,grades,brand,themeControl,rulesLinks,registrationRules}){
  const p=s.center
  const date=t=>new Date(Number(t)).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})
  const proof=(recovery=false)=>`<label>${p.guardian&&!recovery?'监护管理密码':'当前登录密码'}<input name="proof" type="password" autocomplete="current-password" required maxlength="128" placeholder="再次验证身份"></label>`
  const form=(action,body,title,recovery=false)=>`<form data-form="privacy" data-op="${action}">${body}${proof(recovery)}${submit(title)}</form>`
  const check=(name,value,title,info,disabled=false)=>`<label class="check pc-toggle"><input type="checkbox" name="${name}" ${value?'checked':''} ${disabled?'disabled':''}><span><b>${title}</b><small>${info}</small></span></label>`
  const details=(title,body)=>`<details class="pc-detail"><summary>${title}</summary>${body}</details>`
  function schedule(x){
    if(!x||!p.ready||p.closing)return ''
    const v=x.settings??{zone:'Asia/Shanghai',at:'19:00',days:[1,2,3,4,5,6,7],subjects:['语文','数学','英语'],level:'auto',stage:'auto',quietFrom:'21:30',quietTo:'07:00'}
    const resume=v.resume>x.today?v.resume:''
    const select=(label,name,options)=>`<label>${label}<select name="${name}">${Object.entries(options).map(([key,text])=>`<option value="${key}" ${v[name]===key?'selected':''}>${text}</option>`).join('')}</select></label>`
    const times=(name,label)=>`<label>${label}<input type="time" name="${name}" required value="${esc(v[name])}"></label>`
    const choice=(label,name,options)=>`<fieldset class="pc-days"><legend>${label}</legend>${options.map(([key,text])=>`<label><input type="checkbox" name="${name}" value="${key}" ${v[name].includes(key)?'checked':''}><span>${text}</span></label>`).join('')}</fieldset>`
    const quick=(op,title)=>`<form data-form="privacy" data-op="${op}">${submit(title)}</form>`
    const zones={'Asia/Shanghai':'北京','Asia/Tokyo':'东京','Asia/Singapore':'新加坡','Europe/London':'伦敦','America/New_York':'纽约','America/Los_Angeles':'洛杉矶',UTC:'UTC'}
    const names={auto:'按月份推荐',daily:'日常小测',mid:'期中复习',final:'期末复习',break:'假期回顾'}
    const when=[...'一二三四五六日'].map((ch,i)=>[i+1,'周'+ch])
    const title=!x.enabled?'未订阅':resume?'已暂停至 '+resume:x.personal?'个性化':'通用'
    const body=`<div class="pc-grid">${select('时区','zone',zones)}${times('at','提醒时间')}</div>
      ${choice('每周哪几天','days',when)}${choice('想练的科目','subjects',['语文','数学','英语'].map(a=>[a,a]))}
      <div class="pc-grid">${select('复习范围','stage',names)}${select('难度偏好','level',{auto:'自动调整',basic:'基础',normal:'适中',hard:'挑战'})}
      ${times('quietFrom','静默开始')}${times('quietTo','静默结束')}</div>
      <small>静默时不显示提醒，两个时间相同表示不静默。过了当天不补发。</small>
      <label>暂停至（选填，当天恢复）<input type="date" name="resume" value="${esc(resume)}"></label>
      ${check('subscribe',x.enabled,'订阅每日站内练习','只在家庭教师中提醒。按年级、校历和选择的范围安排，提醒和原有题目不扣 AI 额度。')}
      ${check('personal',x.personal,'允许个性化推荐（可选）','根据本人的错题、练习表现和掌握度安排新题，优先七天换题复测。关闭后只按通用范围推荐。')}`
    return `<section class="panel pc-schedule"><div class="flex"><h2>每日练习</h2><b>${esc(title)}</b></div>
      <p>${x.enabled?esc(zones[v.zone]+'时间 '+v.at+' · '+(v.days.length===7?'每天':when.filter(([n])=>v.days.includes(n)).map(([,t])=>t).join('、'))+' · '+v.subjects.join('、')):'每天一份，在家庭教师里接着练。不会发送短信或邮件。'}</p>
      ${!p.ai?'<small>请先开启在线 AI 辅导，再设置订阅。</small>':details(x.enabled?'调整安排或暂停':'设置每日练习',form('schedule',body,x.enabled?'保存订阅':'确认订阅'))}
      ${x.enabled?'<div class="flex">'+(x.personal?quick('generic','关闭个性化'):'')+quick('unsubscribe','取消订阅')+'</div>':''}
    </section>`
  }
  const pending=p.tickets.filter(t=>['handling','open','verified'].includes(t.status))
  const ticket=t=>`<div class="pc-ticket"><b>${kinds[t.kind]} · ${status[t.status]}</b><small>${date(t.created)}<br>${esc(t.id)}</small>
    <p>${esc(t.note||'需要补充说明时，请发送工单号至客服邮箱。')}</p>
    ${t.processor?'<p>服务方处置 · '+({pending:'待核对',sent:'已通知，等回执',ack:'已确认',na:'无需通知'})[t.processor]+' · 备份'+(t.retired?'已核对轮换':'待轮换核对')+'</p>':''}
    ${t.status==='verified'&&t.kind==='delete'?details('确认删除学习资料',form('erase',`<input type="hidden" name="ticket" value="${esc(t.id)}"><p class="pc-warn">将移除对话、草稿、错题、测验、学校和学习记录，无法恢复。保留账号、年级、城市区县、套餐、学习豆与个人 Key 配置。</p><label>输入“确认删除学习资料”<input name="confirm" required autocomplete="off"></label>`,'永久删除学习资料')):''}
    ${t.status==='verified'&&t.kind==='close'?details('最后确认注销',form('finish',`<input type="hidden" name="ticket" value="${esc(t.id)}"><p>确认后不可恢复。个人档案、对话、错题、个人 Key 和登录会话将移除，账务和必要的争议处理记录按规定留存。</p><label>输入“确认永久注销”<input name="confirm" required autocomplete="off"></label>`,'确认永久注销')):''}
    ${pending.includes(t)?details('撤销申请',form('cancel',`<input type="hidden" name="ticket" value="${esc(t.id)}">`,'确认撤销')):''}</div>`
  const minor=p.guardian||p.receipts.some(r=>r.declared_as==='guardian')
  const learning=profileForm(p,esc,grades)
  const choices=check('ai',p.ai,'在线 AI 辅导','提问和必要上下文会发给方舟，用于答疑、出题和批改。关闭后可按原权限看历史。')+
    check('photo',p.photo,'拍题与作业识别','只发送你预览并确认的选区。关闭拍题仍可打字提问。',!p.ai)
  const renew=`<h2>确认更新后的服务说明</h2><p>学习姓名用于称呼，地区和年级用于预估进度。可填写学校并按学科补充进度。旧记录保留，请本人或监护人阅读后确认。</p>${form('confirm',registrationRules(false,true,minor,p.guardian),'确认并继续')}`
  const history=p.receipts.map(r=>`<div class="pc-row"><span>${r.declared_as==='guardian'?'监护人':'本人'} · ${esc(r.edition)}<small>${date(r.confirmed_at)}</small></span>${button('edition','查看原文','text',r.edition)}</div>`).join('')
  const events=p.entries.map(x=>`<p><b>${change[x.event]||'资料变更'}</b><small>${date(x.at_ms)} · AI ${x.ai?'开':'关'} · 拍题${x.photo?'开':'关'} · ${x.school?'已填学校':'无学校信息'}</small></p>`).join('')
  const request=`<label>申请内容<select name="kind">${Object.entries(kinds).filter(([k])=>!['close','guardian'].includes(k)).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>`
  return `<div class="solo-page pc-page">
    <header><div class="flex">${brand}${themeControl()}</div><div class="flex">${s.agent.enabled?button('nav','家庭教师','soft','chat'):''}${button('nav','服务设置','text','subscription')}${button('logout','退出','text')}</div></header>
    <main><div class="pc-title"><div><h1>学习中心</h1><p>${esc(s.name)} · ${grade(s.grade)}${p.ageBand?' · '+ages[p.ageBand]:''}</p></div>${button('refresh','刷新','text')}</div>
    ${progress(s.overview,true)}
    ${p.restricted&&!p.closing?'<p class="pc-warn">申请办理中，已暂停在线 AI 和拍题。办结或撤销后可自行重新开启。</p>':''}
    ${p.closing?'<p class="pc-warn">正在办理注销，在线 AI 和新购买已暂停。最终确认前可以撤销，撤销后请按需重新授权。</p>':''}
    <div class="pc-columns"><div>
      ${!p.ready&&!p.closing?`<section class="panel">${renew}</section>`:''}
      ${p.ready&&!p.closing?`<section class="panel"><h2>学习档案</h2>${form('profile',learning,'保存学习档案')}</section>
      <section class="panel"><h2>隐私与授权</h2>${form('purposes',choices,'保存授权选择')}</section>`:''}
      <section class="panel"><h2>我的申请</h2><p>请保留工单号，补充说明请联系 ${'__TEACHER_CONTACT__'?'<a href="mailto:__TEACHER_CONTACT__">__TEACHER_CONTACT__</a>':'部署管理员'}。请勿提供密码或完整证件。申请删除、撤回、限制或监护核验将关闭 AI 与拍题。删除学习资料需核验后再次确认。</p>
      ${pending.map(ticket).join('')}${details('申请副本、更正、删除或申诉',form('request',request,'提交申请'))}
      ${p.tickets.length>pending.length?details('已结束的申请',p.tickets.filter(t=>!pending.includes(t)).map(ticket).join('')):''}</section>
    </div><div>
      ${schedule(p.schedule)}
      <section class="panel"><h2>协议与记录</h2>${rulesLinks()}${history||'<p>尚未确认官方协议</p>'}${events?details('最近的授权和资料变更',events):''}</section>
      <section class="panel"><h2>账号安全</h2><p>登录账号 ${esc(p.login)} · 当前有 ${p.devices} 个有效登录会话。</p>
        ${p.ready&&!p.closing?details('修改账号和密码',form('credentials',loginFields(p,esc),'保存登录信息')):''}
        ${details('退出其他设备',form('others','<small>仅保留当前会话，其他设备需重新登录。</small>','退出其他设备'))}
        ${p.guardian?details('修改监护管理密码',form('guardianPassword','<label>新管理密码<input name="guardianPassword" required type="password" autocomplete="new-password" minlength="8" maxlength="128"></label>','更改管理密码')):''}
        ${details(p.guardian?'忘记管理密码或监护有争议':'申请监护核验',form('request','<input type="hidden" name="kind" value="guardian"><p>用学习号登录密码提交工单，再由监护人通过客服核实。提交不会重置密码。</p>','申请人工核验',true))}
        ${!p.closing?details('申请注销学习号',form('request','<input type="hidden" name="kind" value="close"><p class="pc-warn">申请后退出其他设备，暂停在线 AI 和新购买。套餐继续计时。可撤销，核验后仍需本人最终确认。</p><label>输入“注销学习号”<input name="confirm" required autocomplete="off"></label>','提交注销申请')):''}
      </section>
    </div></div></main></div>`
}

export function profileForm(p,esc,grades,setup=false,device=false){
  const registration=!p
  if(device&&p)p={...p,name:nickname(p.name)}
  const field=(name,label,max,hint='',extra='')=>'<label>'+label+'<input name="'+name+'" maxlength="'+max+'" placeholder="'+hint+'" value="'+esc(p?.[name]||'')+'" '+extra+'></label>'
  const opts=grades.replace('selected','')
  const nameField=field('name',setup?'姓名或昵称（选填）':'姓名（建议用昵称）',24,'老师怎么称呼你',(setup?'':'required ')+'autocomplete="nickname"')
  const fields='<div class="study-place" data-areas>'+(setup?'':nameField)+
    '<label>学习年级<select name="grade" required>'+(p?opts.replace('value="'+p.grade+'"','value="'+p.grade+'" selected'):'<option value="" selected disabled>请选择</option>'+opts)+'</select></label>'+
    regionFields(p,esc)
  const school=field('school',setup?'学校（选填）':'学校或简称',80,'填写学校简称','autocomplete="off"'+(registration&&!setup?' required':''))
  if(device)return fields+nameField+school+'</div>'
  return fields+(setup?'</div><details class="dt-extra"><summary>姓名和学校（选填）</summary><div class="study-place">'+nameField:'')+school+'</div>'+
    '<label class="check" data-school-notice '+(p?.school?'':'hidden')+'><input type="checkbox" name="schoolConsent" '+(p?.school?'required':'')+'><span>同意将学校保存在本人的学习档案，区分校内学习进度。</span></label>'+
    (setup?'<small class="quiz-privacy">姓名和校名不会自动发给模型。请勿填写详细住址。</small></details>':
    '<small class="quiz-privacy">年级、地区和日期用于预估学习范围。姓名和校名不会自动发给模型。'+(p?'清空学校即可删除。切换年级会暂停未完成的练习，保留历史记录。':'请勿填写详细住址。')+'</small>')
}

function loginFields(p,esc){
  return '<input type="hidden" name="previousLogin" value="'+esc(p.login)+'">'+
    '<label>登录账号<input name="newLogin" value="'+esc(p.login)+'" required minlength="3" maxlength="32" autocomplete="username"></label>'+
    '<label>新密码<input name="newPassword" type="password" autocomplete="new-password" placeholder="不改密码请留空" minlength="6" maxlength="128"></label>'+
    (p.guardian?'<label>当前登录密码<input required type="password" name="currentPassword" maxlength="128" autocomplete="current-password"></label>':'')+
    '<small>保存后其他设备需要重新登录，对话和错题会保留。</small>'
}
export function localCenter(p,{esc,grades,submit,overview}){
  return progress(overview,false)+'<h3 class="lc-section">学习档案</h3><form data-form="localProfile" data-revision="'+p.revision+'" data-grade="'+p.grade+'">'+profileForm(p,esc,grades)+submit('保存学习档案')+'</form>'+
    '<details class="study-safety"><summary>修改账号和密码</summary><form data-form="localCredentials">'+loginFields(p,esc)+
    '<label>当前登录密码<input required type="password" name="proof" maxlength="128" autocomplete="current-password"></label>'+submit('保存登录信息')+'</form></details>'
}
