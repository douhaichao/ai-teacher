import {centerTrigger,profileForm,localCenter,privacyView,registrationExtra,watchFields,declarations} from '/learner.mjs'
watchFields()
import {paperDialog} from '/real-paper.mjs'
import {notebookPanel} from '/agent-notebook.mjs'
import {readingDesk} from '/reading-work.mjs'
const readingUI=()=>readingDesk(state,{esc,button,submit,uid,grade})
import {renderSheet} from '/worksheet.mjs'
import {yuan,soloCents,legalVersion,passBeans} from '/catalog.mjs'
let handleGrade
import {lessonDesk} from '/lessons.mjs'
import {folders,paperDesk} from '/paper.mjs'
import {examDesk} from '/exams.mjs'
let handleExam
function examAction(k,v,f){
  handleExam??=examDesk({api,modal,esc,button,submit,say,state,grade,uid,refresh,openTask,readingText,optionRows,numericInput,lessonAction,trackTask})
  return handleExam(k,v,f)
}
import {studentStep} from '/follow.mjs'
import {coachDesk,disposeAudio,playLesson} from '/coach.mjs'
let handleCoach
function coaching(){
  handleCoach??=coachDesk({api,modal,esc,button,turnData,say,classroom:!!state?.classroom,paired:!!state?.pairedTeachers,individual:!!state?.dayPlanner})
  return handleCoach
}
let handlePaper
async function paperAction(k,v,form){
  handlePaper??=paperDesk({api,modal,esc,button,submit,say,state,grade,uid,openTask,refresh,lessons:lessonAction})
  const id=await handlePaper(k,v,form)
  if(typeof id==='string'&&state)return paperAction('paperFolder',id)
}
let handleLesson
function lessonAction(key,value,f){
  if(!state?.study)throw Error('请重新打开学习桌')
  handleLesson??=lessonDesk({api,modal,esc,button,submit,say,state,openPractice,grade})
  return handleLesson(key,value,f)
}
const online=document.body.dataset.teacher==='public'||location.origin==='__TEACHER_ORIGIN__'
let payTimer
const $=s=>document.querySelector(s)
const app=$('#app'),dialog=$('#dialog'),toast=$('#toast')
const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))
const uid=()=>crypto.randomUUID()
const date=n=>new Date(Number(n)).toLocaleDateString('zh-CN',{month:'long',day:'numeric'})
const grade=n=>['','一年级','二年级','三年级','四年级','五年级','六年级','初一','初二','初三'][n]??''
const grades=Array.from({length:9},(_,i)=>`<option value="${i+1}" ${i===3?'selected':''}>${grade(i+1)}</option>`).join('')
const button=(action,label,style='soft',value='')=>`<button type="button" class="${style}" data-action="${action}" data-value="${esc(value)}">${label}</button>`
const submit=label=>`<button type="submit" class="primary">${label}</button>`
const input=(key,label,ph='',more='')=>`<label>${label}<input name="${key}" placeholder="${esc(ph)}" ${more} required></label>`
const symbols={
  lock:'M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3',
  eye:'M2 12Q12 -2 22 12Q12 26 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  board:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  chat:'M21 11.5a9 9 0 0 1-12 8.6L3 22l1.7-5A9 9 0 1 1 21 11.5Z M8 10h8m-8 4h5',
  library:'M3 4h4v16H3z M10 4v16 M14 5l4-1 4 15-4 1z',
  island:'M8 14c-5 3-2 8 2 6l2-.6 2 .6c4 2 7-3 2-6-2-4-6-4-8 0Z M5 9a1.6 2.2 0 1 0 0 .1 M11 5a1.6 2.2 0 1 0 0 .1 M17 5a1.6 2.2 0 1 0 0 .1 M22 9a1.6 2.2 0 1 0 0 .1',
  memory:'M5 20V5a2 2 0 0 1 2-2h12v14H7a2 2 0 0 0 0 4h12V7 M10 7l4 4m0-4-4 4',
  report:'M4 20V10h3v10z M11 20V4h3v16z M18 20v-7h3v7z',
  settings:'M14 3a3.5 3.5 0 1 1 0 7 M17 14q5 0 5 6 M2 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1 M12 6.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  fold:'M3 5h18 M3 12h8 M3 19h18 M20 9l-3 3 3 3',
  user:'M5 21a7 7 0 0 1 14 0 M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  tasks:'M8 5H5v16h14V5h-3 M9 3h6v4H9z M9 11h6m-6 5h4',
  timer:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2',
  check:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M8 12l3 3 6-6',
  review:'M4 11a8 8 0 1 1 2 7 M4 5v6h6 M12 8v4l3 2',
  sparkle:'M11 3Q10 11 3 12q7 1 8 9 1-8 8-9-7-1-8-9Z M19 2v6m-3-3h6',
  circle:'M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18 M8 12h8 M12 8v8',
  refresh:'M4 10a8 8 0 0 1 14-4l2 3m0-5v5h-5 M20 14a8 8 0 0 1-14 4l-2-3m0 5v-5h5',
  leave:'M10 3H4v18h6m6-14 5 5-5 5m-6-5h11'
}
const symbol=name=>`<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="${symbols[name]}"/></svg>`
import {themeControl} from '/appearance.mjs'
const managed=!!document.body.dataset.teacher
const canRegister=document.body.dataset.register!=='false'
const localPreview=document.body.dataset.teacher==='local'
const modelFlow=managed?await import('/account/flow.mjs'):null
let selectedPass=''
const brand=`<div class="brand"><img src="/mark.svg" alt="">知伴-AI私教</div>`
const check=(label)=>`<label class="check"><input type="checkbox" name="consent" required>${label}</label>`
const kitty=`<img class="kitten" src="/kitten.png" alt="我的宠物小橘">`
function savedLogins(){
  try{
    const names=JSON.parse(localStorage.getItem('island-trusted-logins')||'[]')
    return Array.isArray(names)?names.filter(n=>typeof n==='string'&&n.length<=32).slice(0,6):[]
  }catch{return []}
}
function remember(login,save){
  const names=savedLogins().filter(n=>n!==login)
  if(save)names.unshift(login)
  try{localStorage.setItem('island-trusted-logins',JSON.stringify(names.slice(0,6)))}catch{}
}
function shortcuts(){
  const names=savedLogins()
  return !names.length?'':`<div class="shortcuts"><small>本机常用账号 · 选择后仍需密码</small><div class="actions">${names.map(n=>button('pickLogin',esc(n),'soft',n)).join('')}${button('forget','清除记录','text')}</div></div>`
}
let startFresh=false,requestedTool=null,personal=null,localAgent=false,autoOpen=true
function stopPersonal(){
  personal?.dispose()
  personal=null
  document.body.classList.remove('personal-teaching')
}
let state=null,tab='board',screen='login',timer,lock=false,revision=0,taskFilter='全部'
const bus='BroadcastChannel' in window?new BroadcastChannel('island-session'):null
function say(msg){
  toast.textContent=msg;toast.hidden=false;clearTimeout(timer)
  timer=setTimeout(()=>toast.hidden=true,4200)
}
let generation=0,recovery=null
const inflight=new Set()
const staleSession=()=>Object.assign(Error('会话已切换'),{stale:true})
let deviceClient
if(managed)window.addEventListener('storage',e=>{
  if(e.key==='teacher.modelChanged'&&state?.device&&!lock)run(async()=>{
    await personal?.save()
    await refresh()
  })
})
async function api(path,data={}){
  const epoch=generation
  if(path==='state'||path==='probe'){
    const s=await wire(path,data)
    if(!s.device)return s
    if(deviceClient?.actor!==s.actor){
      const {createDevice}=await import('/device.mjs')
      const client=await createDevice(s.actor,(...args)=>{
        if(epoch!==generation)throw staleSession()
        return wire(...args)
      })
      if(epoch!==generation)throw staleSession()
      deviceClient=client
    }
    const decorated=await deviceClient.decorate(s)
    if(epoch!==generation)throw staleSession()
    return decorated
  }
  if(state?.device&&(path.startsWith('agent')||path.startsWith('device')||['setupLearner','setGrade'].includes(path))){
    const value=await deviceClient.call(path,data)
    if(epoch!==generation)throw staleSession()
    return value
  }
  return wire(path,data)
}
async function wire(path,data={},stamp=state?.stamp??''){
  const epoch=generation,controller=new AbortController()
  inflight.add(controller)
  const timeout=setTimeout(()=>controller.abort(),['agentSheetPlan','agentSheetQuiz'].includes(path)?145000:['readingQuiz','readingMark'].includes(path)?80000:['submit','probe','state'].includes(path)?14000:['talkAudio','talkWord'].includes(path)?375000:90000)
  try{
    const visit=path==='register'&&window.promoVisit?.()
    const r=await fetch('/v1/'+path,{method:'POST',cache:'no-store',signal:controller.signal,body:JSON.stringify(data),
      headers:{'Content-Type':'application/json','X-Session-Stamp':stamp,...(visit?{'X-Promo-Visit':visit}:{}),'X-Model-Revision':String(state?.modelAccess?.revision??0)}})
    const result=await r.json()
    if(epoch!==generation)throw staleSession()
    if(!r.ok)throw Object.assign(Error(result.error||'请求未完成'),{status:r.status,agent:result.agent,renewable:result.renewable})
    return result
  }catch(e){
    if(epoch!==generation)throw staleSession()
    if(!e.status&&(e.name==='AbortError'||e instanceof TypeError||e instanceof SyntaxError))
      throw Object.assign(Error('连接异常，请检查网络后重试。'),{network:true})
    throw e
  }finally{clearTimeout(timeout);inflight.delete(controller)}
}
let classroomPanel
async function classroomAction(k,form){
  const current=state
  if(!current?.classroom)return
  if(!classroomPanel){
    const {makeClassroom}=await import('/classroom.mjs')
    if(current!==state)return
    classroomPanel=makeClassroom({api,esc,say,practice:({grade,subject})=>run(()=>practiceShelf(grade,subject)),native:()=>run(async()=>{tab='chat';await refresh()})})
  }
  let hint
  if(k==='askTeacher'){
    if(!confirm('查看老师提示后，这一题会标记为辅助作答。继续吗？'))return
    const r=await api('talkStep',turnData(form))
    if(!form.isConnected)return
    hint={id:r.hintId,text:r.card?.ask||r.reply?.text||r.text||'请回到作业，按老师的提示完成下一步。',subject:r.subject||'general',paused:r.continuation===false}
    const again=form.querySelector('[data-action="askTeacher"]')
    if(again)again.textContent='继续问这道题'
    let box=form.querySelector('.quick-hint')
    if(!box){box=document.createElement('div');box.className='hint quick-hint';form.append(box)}
    coaching().showHint(box,r)
  }
  if(current===state)await classroomPanel.open(current,hint,hint?form.querySelector('.prompt')?.textContent:'')
}
function close(){
  classroomPanel?.close()
  activity=null
  recovery=null
  clearTimeout(payTimer)
  handlePaper=null
  handleGrade=null
  handleExam=null
  disposeAudio()
  handleCoach=null
  handleLesson=null
  dialog.close();dialog.replaceChildren()
  if('speechSynthesis' in window)speechSynthesis.cancel()
}
function userClose(){
  if(dialog.querySelector('form[data-dirty="yes"]:is([data-form="assign"],[data-form="worksheetSubmit"])')&&!confirm('关闭将放弃未提交的试卷内容，确定关闭吗？'))return
  if(dialog.querySelector('form.exam-work[data-dirty="yes"]')&&!confirm('还有未保存的答案。确定放弃本次修改？'))return
  if(recovery&&!confirm('关闭后会清除本页草稿并停止重试。已交的答案仍会保留，请重新打开作业确认。'))return
  close()
}
dialog.addEventListener('cancel',e=>{e.preventDefault();if(!lock)userClose()})
function modal(title,body,large=false,payment=false){
  disposeAudio()
  dialog.removeAttribute('aria-labelledby')
  dialog.className=large?'large':''
  dialog.innerHTML=`<div class="dialogtop"><h2>${esc(title)}</h2>${button('close','×','close')}</div>${body}`
  if(payment){
    dialog.classList.add('pay-card')
    dialog.querySelector('.dialogtop h2').id='payment-title'
    dialog.setAttribute('aria-labelledby','payment-title')
    dialog.querySelector('.close').setAttribute('aria-label','关闭')
  }
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
}
let simpleSignup=false,needsEmail=false,codeTimer,profileSignup=false,soloSignup=false,keySetup=false,officialPlan=true,modelPanel=''
const rulesLink=(path,label)=>`<a href="/${path}" target="_blank" rel="noopener noreferrer">${label}</a>`
function rulesLinks(){
  return online?`<div class="rules-links">${rulesLink('terms','用户协议')}${rulesLink('privacy','隐私协议')}${rulesLink('children','儿童个人信息保护规则')}</div>`:''
}
function registrationRules(student=false,renew=false,minor=false,managed=false){
  const individual=!student&&(renew||profileSignup)
  return `<div class="legal-checks" data-version="${legalVersion}">
    ${student?'<input type="hidden" name="declaredAs" value="guardian">':`<fieldset><legend>由成年人办理开通</legend>
      <label><input type="radio" name="declaredAs" value="self" ${minor?'disabled':''} required>为自己开通</label>
      <label><input type="radio" name="declaredAs" value="guardian" required>为孩子开通</label>
    </fieldset>`}
    ${individual?registrationExtra(renew,managed):''}
    <label class="check"><input type="checkbox" name="termsConsent" required><span>我已阅读并同意${rulesLink('terms','《用户协议》')}</span></label>
    <label class="check"><input type="checkbox" name="privacyConsent" required><span>我已阅读并同意${rulesLink('privacy','《隐私协议》')}</span></label>
    <label class="check" data-child-notice ${student?'':'hidden'}><input type="checkbox" name="childConsent" ${student?'required':'disabled'}><span>我是孩子的监护人，已阅读${rulesLink('children','《儿童个人信息保护规则》')}并单独同意处理孩子的学习信息。</span></label>
    ${individual?'<label class="check"><input type="checkbox" name="photoConsent" required><span>同意将提问和必要的学习上下文发给火山方舟（豆包），用于在线答疑、批改和出题。</span></label><label class="check"><input type="checkbox" name="paperPermission"><span>允许拍题（选填）。确认后将所选内容发给方舟并保存识别结果。请先遮住姓名和学校。</span></label>':!student&&soloSignup?'<label class="check"><input type="checkbox" name="photoConsent" required><span>我同意将提问、必要的学习上下文和我确认的作业选区发给火山方舟（豆包），由本站保存识别结果，用于批改、讲解和小测。拍题时请先遮住个人信息。</span></label>':''}
  </div>`
}
document.addEventListener('change',event=>{
  if(!event.target.matches('.legal-checks input[type="radio"][name="declaredAs"]'))return
  const group=event.target.closest('.legal-checks'),notice=group.querySelector('[data-child-notice]')
  const box=notice.querySelector('input'),child=event.target.value==='guardian'
  notice.hidden=!child;box.disabled=!child;box.required=child;box.checked=false
  for(const el of group.querySelectorAll('input[type="checkbox"]'))el.checked=false
})
function onboardSteps(current){
  return '<ol class="path-steps" aria-label="初次使用">'+['注册账号','完善信息','选择服务'].map((text,i)=>
    `<li ${i+1===current?'aria-current="step"':''} class="${i+1<=current?'reached':''}"><span>${i+1<current?'✓':i+1}</span>${text}</li>`).join('')+'</ol>'
}
function loginTabs(){
  if(!canRegister||operatorDestination())return ''
  return `<nav class="seg" role="tablist" aria-label="账号入口">${[['login','登录'],['register','注册']].map(([key,label])=>
    `<button id="tab-${key}" type="button" role="tab" aria-selected="${screen===key}" tabindex="${screen===key?0:-1}" aria-controls="auth-panel" data-action="screen" data-value="${key}">${label}</button>`).join('')}</nav>`
}
async function selectTab(key){
  if(key==='register'){
    if(!canRegister||operatorDestination())return
    const options=await api('signupOptions')
    if(state||location.pathname!=='/')return
    simpleSignup=options.simple===true
    needsEmail=options.emailRequired
    profileSignup=!!options.profiles
    soloSignup=options.solo===true
    keySetup=options.keySetup===true;officialPlan=options.official!==false
  }
  screen=key
  welcome()
  $('#tab-'+key)?.focus({preventScroll:true})
}
document.addEventListener('keydown',e=>{
  if(e.target.getAttribute('role')!=='tab'||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
  e.preventDefault()
  const next=e.key==='Home'?'login':e.key==='End'?'register':screen==='login'?'register':'login'
  if(next!==screen)run(()=>selectTab(next))
})
function emailFields(){
  return `<div class="verify-email">
    <label for="parent-email">验证邮箱</label>
    <input type="email" id="parent-email" name="email" autocomplete="email" placeholder="用于接收验证码" maxlength="254" required>
    <label for="signup-code">邮箱验证码</label>
    <div class="mail-row"><input id="signup-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="请输入 6 位验证码" required>${button('requestCode','发送验证码','outline')}</div>
    <small role="status" class="mail-status">验证码 10 分钟内有效，仅用于本次注册。</small>
  </div>`
}
async function requestCode(form,button){
  const mail=form.elements.email,notice=form.querySelector('.mail-status')
  if(!mail.reportValidity())return
  button.disabled=true
  mail.readOnly=true
  button.textContent='发送中…'
  notice.textContent='正在连接邮箱服务，请稍候。'
  try{
    const result=await api('signupCode',{email:mail.value})
    if(!form.isConnected)return
    form.dataset.challenge=result.challenge
    form.dataset.sentTo=mail.value.trim().toLowerCase()
    notice.textContent='已发送，请查收邮件。验证码 10 分钟内有效。'
    form.elements.code.value=''
    form.elements.code.focus()
    const until=Date.now()+result.retryAfter*1000
    const tick=()=>{
      const left=Math.max(0,Math.ceil((until-Date.now())/1000))
      button.textContent=left?left+' 秒后重发':'重新发送'
      if(!left||!form.isConnected){clearInterval(codeTimer);button.disabled=false}
    }
    clearInterval(codeTimer);codeTimer=setInterval(tick,1000);tick()
  }catch(e){
    button.disabled=false;button.textContent='重新发送'
    notice.textContent=e.message
  }finally{mail.readOnly=false}
}
document.addEventListener('input',e=>{
  const form=e.target.form
  if(e.target.name==='email'&&form?.dataset.sentTo){
    const match=form.dataset.sentTo===e.target.value.trim().toLowerCase()
    form.querySelector('.mail-status').textContent=match?'已发送，请查收邮件。':'邮箱已变化，请重新发送验证码。'
    if(!match)form.elements.code.value=''
  }
})
function operatorDestination(){
  const next=new URLSearchParams(location.search).get('next')
  return ['/bos','/bos/','/bos/learning','/bos/users','/bos/reviews','/bos/promotion','/bos/content','/bos/privacy'].includes(next)?next:null
}
// A deterministic preview for people who do not yet have a model or account.
const samples=[
  {name:'数学',topic:'数轴上的距离',text:'小鹿从 −3 走到 5，一共走了几个单位？',choices:['2 个','8 个','−8 个'],answer:1,
    hint:'先走到 0，再从 0 走到 5。两段路各有多长？',why:'从 −3 到 0 走了 3 格，从 0 到 5 再走 5 格。两段相加，3 ＋ 5 ＝ 8。'},
  {name:'语文',topic:'读懂动作',text:'“我一点儿也不紧张。”他把手里的入场券揉成了小球。哪个词最能看出他的真实心情？',choices:['一点儿','入场券','揉'],answer:2,
    hint:'他说了什么？他的手却做了什么？试着找一个动作。',why:'“揉”让紧张有了画面。嘴上说不紧张，手却把票揉成一团，动作和语言形成对照。'},
  {name:'英语',topic:'一般过去时',text:'Did Mia ___ home early yesterday?',choices:['go','went','goes'],answer:0,
    hint:'句首的 Did 已经表示过去。后面的动词还要变吗？',why:'Did Mia go home early yesterday? 意思是“米娅昨天很早就回家了吗？”有了 Did，后面用动词原形 go。'}
]
function mountTrial(node){
  let index=0
  function draw(){
    const item=samples[index]
    node.innerHTML=`<div class="dt-trial-top"><strong>试做一道题</strong><span>免登录 · 示例</span></div><div class="dt-subjects" role="group" aria-label="试学科目">
      ${samples.map((x,i)=>`<button type="button" data-demo="${i}" aria-pressed="${index===i}">${x.name}</button>`).join('')}</div>
      <p class="dt-task">${item.text}</p><div class="dt-choices">${item.choices.map((x,i)=>`<button type="button" data-demo-choice="${i}">${x}</button>`).join('')}</div>
      <div class="dt-reveal" role="status">想一想，再点选你的答案。</div>
      <div class="dt-next"><button type="button" class="text" data-demo-help>给我提示</button><button type="button" class="text" data-demo-next>换一科 →</button></div>`
  }
  node.onclick=e=>{
    const b=e.target.closest('button')
    if(!b)return
    const item=samples[index],result=node.querySelector('.dt-reveal')
    if(b.hasAttribute('data-demo')||b.hasAttribute('data-demo-next')){
      index=b.hasAttribute('data-demo')?Number(b.dataset.demo):(index+1)%samples.length
      draw();node.querySelector('[aria-pressed=true]').focus({preventScroll:true})
    }else if(b.hasAttribute('data-demo-help')){
      result.textContent=item.hint
    }else if(b.hasAttribute('data-demo-choice')){
      const ok=Number(b.dataset.demoChoice)===item.answer
      for(const btn of node.querySelectorAll('[data-demo-choice]'))btn.setAttribute('aria-pressed',String(b===btn))
      result.textContent=ok?'答对了！'+item.why:'再试一次。'+item.hint
      if(ok){
        const helper=node.querySelector('[data-demo-help]')
        helper.removeAttribute('data-demo-help')
        helper.textContent='回到登录 / 注册'
        helper.onclick=()=>{
          const tab=app.querySelector('#tab-login')
          tab.scrollIntoView({block:'center'});tab.focus({preventScroll:true})
        }
        for(const btn of node.querySelectorAll('[data-demo-choice]'))btn.disabled=true
        node.querySelector('[data-demo-next]').focus({preventScroll:true})
      }
    }
  }
  draw()
}

function welcome(){
  clearInterval(codeTimer)
  const register=screen==='register',login=screen==='login'
  const ops=login&&!!operatorDestination()
  const title=login?(ops?'登录运营后台':'欢迎回来'):'注册个人学习号'
  const desc={login:ops?'请使用已授权的运营账号。':'输入账号和密码，继续今天的学习。',register:online&&soloSignup?'注册免费，个人学习资料保存在本机。'+(keySetup?'自带 Key 的用量由所选服务商计费。':'月卡确认付款后开通。'):soloSignup?keySetup?(officialPlan?'可购买官方月卡，也可自带方舟 Key 免月卡学习。':'自带方舟 Key 免月卡学习。'):'一个账号，一份错题本。¥'+yuan(soloCents)+' / 30 天，按需续费。':'使用个人学习号开始学习。'}[screen]
  if(register&&simpleSignup){
    app.innerHTML=`<div class="landing dt-onboard">
      <header>${brand}${themeControl()}</header>
      <main class="entry">
        ${loginTabs()}
        <div role="tabpanel" id="auth-panel" aria-labelledby="tab-register">
          ${onboardSteps(1)}<h1>创建学习账号</h1><p class="path-desc">注册免费。先设好账号，再选年级和学习方式。</p>
          <form data-form="register">
            <div class="credentials">
              <label>${symbol('user')}<span class="offscreen">账号</span><input name="login" placeholder="账号" autocomplete="username" autocapitalize="off" minlength="3" maxlength="32" required></label>
              <label>${symbol('lock')}<span class="offscreen">密码</span><input name="password" type="password" placeholder="密码，至少 6 位" autocomplete="new-password" minlength="6" maxlength="128" required>
                <button type="button" data-action="reveal" aria-label="显示密码" aria-pressed="false">${symbol('eye')}</button></label>
              <label>${symbol('lock')}<span class="offscreen">确认密码</span><input name="confirmPassword" type="password" placeholder="确认密码" autocomplete="new-password" minlength="6" maxlength="128" required></label>
            </div>
            <p class="dt-agree">点击“同意并注册”表示你已阅读并同意${rulesLink('terms','《用户协议》')}和${rulesLink('privacy','《隐私协议》')}。</p>
            ${submit('同意并注册')}
          </form>
        </div>
      </main>
    </div>`
    return
  }
  const trial=login&&!ops
  app.innerHTML=`<div class="landing${trial?' dt-start':''}">
    <header>${brand}<span class="tag">${ops?'运营后台':soloSignup?'个人学习':login?'学习平台':'家庭学习'}</span>${trial?'<button class="text dt-skip" type="button">免费试题</button>':''}${themeControl()}</header>
    <div class="welcome">
      ${trial?`<section class="dt-lesson">
        <div class="dt-intro"><div><strong>知伴-AI私教</strong><h1>卡在哪一步，<br>就从哪一步开始。</h1></div><img src="/kitten.png" alt=""></div>
        <div class="dt-trial" aria-label="免登录试学"></div>
      </section>`:`<section class="poster">
        <div class="orbit-cat"><img src="/kitten.png" alt="戴着耳机一起读书的小橘"></div>
        <div class="posterCopy"><h1>${ops?'学习数据与运营报表':'今天，想学点什么？'}</h1>
        <p>${ops?'查看用户增长、学习进度和复测情况。':'我是小橘，陪你把每一道题想明白。'}</p></div>
      </section>`}
      <section class="entry">
        <img class="sign-mark" src="/mark.svg" alt="">
        <h2>${title}</h2><p>${desc}</p>
        ${loginTabs()}
        <div role="tabpanel" id="auth-panel" ${canRegister&&!ops?'aria-labelledby="tab-'+screen+'"':'aria-label="登录"'}>
        <form data-form="${screen}">
        ${login&&!ops?shortcuts():''}
        <div class="credentials">
          <label>${symbol('user')}<span class="offscreen">账号</span><input name="login" placeholder="请输入账号" autocomplete="username" minlength="3" maxlength="32" required></label>
          <label>${symbol('lock')}<span class="offscreen">密码</span><input name="password" type="password" placeholder="${login?'请输入密码':'至少 8 位'}" minlength="${login?6:8}" maxlength="128" autocomplete="${login?'current-password':'new-password'}" required>
          <button type="button" data-action="reveal" aria-label="显示密码" aria-pressed="false">${symbol('eye')}</button></label>
        </div>
        ${register&&soloSignup?`${profileForm(null,esc,grades)}
        ${keySetup?`<label class="solo-grade">AI 服务<select name="modelPlan">${officialPlan?`<option value="official">官方月卡 · ¥${yuan(soloCents)} / 30 天</option>`:''}<option value="personal">自带方舟 Key · 免月卡</option></select></label>`:''}`:''}
        ${register&&needsEmail?emailFields():''}
        ${login?'<div id="login-error" class="error" role="alert" hidden></div>':''}
        ${login?'<label class="check"><input name="remember" type="checkbox">在这台设备记住账号</label>':''}
        ${online&&register?registrationRules():register&&soloSignup?check('我已成年，为自己或作为监护人为孩子开通，知悉'+(online?'可选官方月卡或自带 Key，月卡不自动续费。':'自带 Key 由方舟计费，本机模拟月卡不扣款。'))+
        '<label class="check"><input type="checkbox" name="photoConsent" required>允许将提问和确认后的作业选区发给豆包批改、讲解，保存识别结果，按学习提问和复习要求生成每日小测、补题和验题。请遮住个人信息。</label>':register?check('我已了解并确认注册个人学习号。'):''}
        ${submit(login?'登录并进入':'注册并进入')}</form></div>
        ${trial?`<div class="dt-start-note">${online?`注册免费 · 可选官方套餐或自带个人 Key<br>`:''}${online?'<a href="/learn" target="_blank" rel="noopener">免费练习 100 题 ↗</a>':'<a href="/ai-tutor">看看知伴怎么教 →</a>'}</div>`:''}
      </section>
    </div><div class="footnote">${managed&&login&&!ops?'<a class="work-link" href="/bos/users">运营登录</a>':''}${online&&login?rulesLinks():''}${online?'学习桌资料保存在本机，工作台对话保存在服务器。在线答疑会将问题和必要上下文发送给所选模型服务商。':'学习桌资料保存在本机，工作台对话保存在服务器。在线提问会发送给所选模型服务商。'}</div></div>`
  if(trial){
    const sample=app.querySelector('.dt-trial')
    mountTrial(sample)
    app.querySelector('.dt-skip').onclick=()=>{
      sample.scrollIntoView({block:'center'})
      sample.querySelector('[aria-pressed=true]').focus({preventScroll:true})
    }
  }
}
function clear(){
  selectedPass=''
  deviceClient=null
  modelPanel=''
  stopPersonal()
  autoOpen=true;startFresh=false
  generation++
  for(const c of inflight)c.abort()
  clearTimeout(timer);clearInterval(codeTimer);toast.replaceChildren()
  $('#tools').hidden=true;$('#tools').removeAttribute('src');delete $('#tools').dataset.readerGrade;delete $('#tools').dataset.readingClub;delete $('#tools').dataset.readingJob;delete $('#tools').dataset.readerAudio
  revision++;close();state=null;tab='board';screen='login';taskFilter='全部'
  toast.hidden=true;welcome()
}
async function refresh(entering=false,review=null){
  const key=++revision
  try{
    let next
    try{next=await api('state')}catch(e){
      if(e.agent)localAgent=true
      if(!e.renewable||state||e.status!==401||location.pathname!=='/'||operatorDestination())throw e
      const renew=async()=>{
        try{return await api('state')}catch(err){if(!err.renewable)throw err}
        await api('agentResume')
        return api('state')
      }
      next=navigator.locks?await navigator.locks.request('family-personal-renew',renew):await renew()
    }
    if(key!==revision)return
    if(state&&state.stamp!==next.stamp){clear();say('账号已切换，请重新登录');return}
    state=next
    if(next.owner){
      stopPersonal();close()
      $('#tools').hidden=true
      $('#tools').removeAttribute('src')
      app.innerHTML='<div class="wrap content"><section class="panel"><h1>请使用个人学习号</h1><p>此账号已停止使用。请切换到个人学习号。</p>'+button('logout','切换账号','primary')+'</section></div>'
      return
    }
    if(next.solo){
      if(next.setup==='profile')tab='complete'
      else if(next.agent.exam)tab='chat'
      else if(next.privacy&&(tab==='privacy'||tab==='board'&&(!next.privacy.ready||next.privacy.closing))){
        tab='privacy'
        next.center=await api('agentPrivacy',{action:'read'})
        if(key!==revision)return
        next.overview=await learnerOverview(next)
        if(key!==revision)return
      }else if(!next.agent.enabled||managed&&next.device&&!next.canStudy&&tab==='board')tab='subscription'
      else if(!['memory','subscription'].includes(tab))tab='chat'
    }
    if(next.agent&&!next.solo)localAgent=true
    if(next.agent?.exam||next.agent?.enabled&&(autoOpen&&tab==='board'||['library','reading','practice'].includes(tab)&&!next.journey?.lock&&!next.readWork?.jobs?.some(j=>j.progress.locked)&&!$('#tools').dataset.readingJob))tab='chat'
    if(next.agent?.enabled&&tab==='chat')autoOpen=false
    if(next.agent?.enabled&&tab==='memory'){
      next.notebook=await api('agentNotebook',{})
      if(key!==revision)return
    }
    if(!next.agent?.enabled&&(!entering||next.individual)&&tab==='board'&&next.study&&!next.owner&&next.kind==='family'){
      if(next.journey&&next.native){
        try{
          const plan=await api('readingJourney')
          if(key!==revision)return
          if(plan.work&&plan.journey)Object.assign(next,{journey:plan.journey,readWork:{...plan.work,reason:plan.reason,slots:plan.status},tasks:plan.tasks,wallets:plan.wallets})
          next.follow=plan.follow
        }catch(e){
          if(e.status===401||e.stale)throw e
          if(key!==revision)return
          next.journey.retry=true
          next.follow={resting:true}
        }
      }else next.follow=await api(next.dayPlanner&&!entering?'followDay':'followToday')
      if(key!==revision)return
      if(!next.journey&&(next.follow.issuedNow||next.follow.focus?.actionable&&!next.tasks.some(t=>t.id===next.follow.focus.id))){
        const updated=await api('state')
        if(key!==revision)return
        if(updated.stamp!==next.stamp){clear();return}
        Object.assign(next,updated)
      }
      const exams=await api('periodicList')
      next.scheduled=exams.items.find(x=>x.status==='open'&&x.segment===exams.today)
      if(key!==revision)return
      if(next.follow.remind)say('今天只练一步 · '+next.follow.focus.skill)
    }
    if(!next.agent?.enabled&&tab==='board'&&next.tutor&&!next.owner&&[4,7].includes(next.grade)){
      try{next.today=await api('tutorToday')}catch(e){if(e.status===401||e.stale)throw e}
      if(key!==revision)return
    }
    if(!next.agent?.enabled&&!next.journey&&next.readingClub&&next.native&&next.readWork?.guides&&!next.owner&&['board','library'].includes(tab)){
      try{
        const day=await api('readingDay',{})
        if(key!==revision)return
        if(day.work)next.readWork=day.work
        next.readWork.reason=day.reason
        next.readWork.slots=day.status
      }catch(e){
        if(e.status===401||e.stale)throw e
        if(key!==revision)return
        next.readWork.reason=e.status===403||e.status===423?'rest':'retry'
      }
    }
    close()
    dashboard(review&&next.actor===review.student&&next.grade===review.grade&&!next.agent?.exam?review.row:null)
  }catch(e){
    if(e.status===401){clear();return}
    throw e
  }
}
function announceChange(){
  if(managed)try{localStorage.setItem('deeptutor.authBoundary',uid())}catch{}
  if(bus)bus.postMessage('switch')
  else try{localStorage.setItem('dt-session-change',uid())}catch{}
}
async function account(path,b){
  const result=await api(path,b)
  if(result.operations){
    announceChange()
    location.replace(operatorDestination()||'/bos')
    return
  }
  const next=new URLSearchParams(location.search).get('next')
  history.replaceState(null,'','/')
  if(path==='login'&&b.remember==='on')remember(b.login.trim(),true)
  clear();announceChange()
  if(managed&&path==='login'&&['/account','/chat'].includes(next)){
    location.replace(next)
    return
  }
  if(path==='register'){if(b.modelPlan==='personal')modelPanel='personal'}
  if(path==='login'&&requestedTool)tab=requestedTool
  requestedTool=null
  if(path!=='logout')await refresh(path==='login')
  if(result.skipped)say('本次为临时登录。')
  if(path==='login'&&state?.period&&!state.owner&&!state.agent?.enabled&&!state.solo)chooseGrade()
}
function chooseGrade(){
  modal('选择我的年级',`<form data-form="setGrade">
    <label>当前学习年级<select name="grade">${grades}</select></label>
    <p>切换后，新作业记入新年级。原来的作业、错题和学习豆都保留。</p>
    ${submit('确认并进入')}</form>`)
  dialog.querySelector('select').value=String(state.grade)
}
function switchNotice(){
  clear();say('账号已在其他页面切换，请重新登录')
}
if(bus)bus.onmessage=switchNotice
else window.addEventListener('storage',e=>{if(e.key==='dt-session-change')switchNotice()})
window.addEventListener('pagehide',()=>clear())
window.addEventListener('pageshow',e=>{if(e.persisted)run(acceptFragment)})
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&state?.agent?.enabled)probe()
})
window.addEventListener('pageshow',e=>{if(e.persisted){clear();refresh().catch(err=>say(err.message))}})
// Re-check the current identity and live grants without replacing a valid in-progress draft.
async function probe(){
  if(!state||state.owner||lock||document.hidden)return
  const before=state
  try{
    const info=await api('probe')
    if(state!==before||lock)return
    if(info.stamp!==before.stamp){switchNotice();return}
    if(dialog.open&&dialog.querySelector('.payqr')&&before.solo)return
    if(before.agent?.enabled&&!info.agentEnabled){clear();await refresh();return}
    const current=before.students.map(x=>x.actor)
    if(!dialog.open&&before.dayPlanner&&!before.owner&&tab==='board'&&bjDay(before.now)!==bjDay(info.now)){
      await refresh();return
    }
    if(!dialog.open&&before.tasks.some(t=>t.questions.some((x,i)=>x.hasRepeat&&t.progress[i]?.due>before.now&&t.progress[i].due<=info.now))){
      await refresh();return
    }
    if(before.solo&&(info.modelRevision!==before.modelAccess?.revision||info.privacyRevision!==before.privacy?.revision)){modelPanel='';await refresh();return}
    if(info.practiceScope!==before.practiceScope||info.active!==!!before.period||current.some(x=>!info.subjects.includes(x))){
      clear();await refresh()
    }
  }catch(e){
    if(state===before&&!lock&&(e.status===401||e.status===409)){
      clear()
      if(e.status===401&&localAgent)await refresh().catch(()=>clear())
    }
  }
}

setInterval(probe,30000)
function learner(actor){return state.students.find(s=>s.actor===actor)?.label??state.name}
function wallet(actor){
  const items=state.wallets.filter(x=>x.student===actor)
  const have=key=>items.find(x=>x.product===key)?.quantity??0
  return {beans:items.reduce((s,x)=>s+x.delta,0),xp:have('reward')*20,have}
}
const resultText={correct:'已通过',incorrect:'需订正',needs_review:'待复核'}
function status(t){
  if(t.book)return '待完成'
  const events=Object.values(t.progress)
  if(events.some(s=>s.result==='needs_review'||s.retest?.result==='needs_review'))return '待复核'
  if(events.some(s=>s.result==='incorrect'))return '需订正'
  if(t.questions.some((x,i)=>x.repeat&&!t.progress[i].verified))return '待复测'
  return t.completed?'已完成':'待完成'
}
function tasklist(){
  const readingTasks=(state.journey||state.agent?.enabled&&state.readWork)&&state.native?state.readWork.jobs.filter(j=>!j.unavailable&&!j.progress.task&&j.date<=state.readWork.today).map(j=>({
    id:j.job,student:j.student,title:j.title,subject:j.lang==='en'?'英语':'语文',book:j
  })):[]
  const tasks=[...readingTasks,...deskGroups(state)].sort((a,b)=>Number(!!a.completed)-Number(!!b.completed)||a.subject.localeCompare(b.subject,'zh'))
  const all=['全部','待完成','待复核','需订正','待复测','已完成']
  const shown=tasks.filter(t=>taskFilter==='全部'||taskFilter===status(t))
  return `<section class="panel"><div class="flex"><h2>我的作业</h2>${button('refresh',symbol('refresh')+'刷新','text push')}</div>
  <div class="filters">${all.map(x=>`<button type="button" data-action="filter" data-value="${x}" class="${x===taskFilter?'on':''}" aria-pressed="${x===taskFilter}">${x} ${x==='全部'?tasks.length:tasks.filter(t=>status(t)===x).length}</button>`).join('')}</div>
  ${shown.map(t=>{
    if(t.book){
      const j=t.book
      return `<button type="button" class="task" data-action="readStart" data-value="${esc(j.job)}">
        <span class="subject ${j.lang==='en'?'eng':'cn'}">${t.subject}</span>
        <span class="topic"><strong>${esc(t.title)}</strong><small>${j.date} · 阅读作业 · ${j.progress.finished?'继续答题':'第 '+(j.start+j.progress.page-1)+' 页'}</small></span>
        <span class="status">待完成</span><span class="arrow">›</span></button>`
    }
    const ns=Object.values(t.progress).filter(x=>x.result==='correct').length,st=status(t)
    return `<button type="button" class="task" data-action="${t.segments?'paperFolder':'task'}" data-value="${t.id}">
      <span class="subject ${t.subject==='数学'?'math':t.subject==='英语'?'eng':'cn'}">${t.segments?'小卷':t.subject}</span>
      <span class="topic"><strong>${esc(t.title)}</strong><small>${esc(learner(t.student))}　·　${date(t.created)}　·　通过 ${ns}/${t.questions.length} 题</small></span>
      <span class="status ${['待复核','需订正','待复测'].includes(st)?'warm':''}">${st}</span><span class="arrow">›</span></button>`
  }).join('')||`<div class="empty">${symbol('tasks')}${tasks.length?'这里暂时没有符合条件的练习。':'今天还没有新作业。'}</div>`}
  </section>`
}
// Keep pet controls usable if the current gateway has not loaded the optional artwork.
app.addEventListener('error',e=>{if(e.target.matches?.('img.cottage-art'))e.target.remove()},true)
function petWindow(){
  return modal('我的宠物',pet()+(state.native&&[4,7].includes(state.grade)?
    '<div class="flex">'+button('classicIsland','打开经典存档','outline')+'<small>原宠物、房屋和星币独立保存</small></div>':''))
}
function pet(){
  const w=wallet(state.actor)
  return `<section class="panel"><div class="flex"><h2>小橘的家</h2><b class="push beans">${w.beans} 学习豆</b></div>
    <div class="home ${w.have('hut')?'built':''} ${w.have('bed')?'bed':''}"><img class="cottage-art" src="/cottage.png" alt="树屋外观">${kitty}</div>
    <div class="flex"><strong>等级 ${Math.floor(w.xp/60)+1}</strong><small class="push">${w.xp} 经验</small></div><progress value="${w.xp%60}" max="60"></progress>
    <p>喂食 ${w.have('meal')+w.have('treat')} 次　·　${w.have('hut')?'树屋已建成':'树屋等待建造'}</p>
    ${Object.entries(state.goods).map(([k,x])=>{
      const owned=!!w.have(k)&&!['meal','treat'].includes(k)
      return `<div class="shop"><span>${x.name}</span>${owned?(k==='wave'?button('wave','挥爪','soft'):'<small>已解锁</small>'):button('buy',x.cost+' 豆 · '+(k==='hut'?'建造':['meal','treat'].includes(k)?'喂食':'解锁'),'soft',k)}</div>`
    }).join('')}</section>`
}
function reviewState(x,p){
  if(p.result==='needs_review'||p.retest?.result==='needs_review')return ['待复核','等待反馈',2]
  if(p.result!=='correct')return ['待订正','已记录，可稍后订正',0]
  if(x.gradedPractice)return ['已订正','在分级练习查看下一次独立验证',4]
  if(x.reviewGate==='unknown')return ['待确认','需核对题型或独立验证记录，暂不加练',4]
  if(x.reviewGate==='covered')return ['已覆盖','同类题已独立通过，不再重复安排',4]
  if(x.reviewGate==='combined')return ['已合并','本次和同类题合并复测',4]
  if(x.reviewGate==='paused')return ['暂缓','休息或测评期间暂不安排复测',4]
  if(x.reviewGate)return ['保留记录','等待核对年级和题型，暂不派题',4]
  if(x.unknownExposure)return ['历史练习','未见状态待核对',3]
  if(p.verified)return ['独立通过','已完成本次复测',5]
  if(x.awaitingNew)return ['待补题','已做过上次的题，等待不同的新题',3]
  if(!x.hasRepeat)return ['待补题','等待同类新题',3]
  if(x.repeat)return ['可复测',p.retest?.assisted?'已收到提示，继续作答':'试试能否独立完成',1]
  const previous=p.lastReview?.result==='incorrect'?'上次未通过':p.lastReview?.assisted?'上次提示后通过':'已订正'
  return ['待复测',p.due?previous+' · '+instant(p.due)+' 后再练':previous,4]
}
function reviewItems(s){
  const rows=[]
  for(const t of s.tasks)for(const [i,x] of t.questions.entries()){
    const p=t.progress[i]
    if(!p?.trouble)continue
    const [label,description,rank]=!x.gradedPractice&&s.study&&t.subject!=='数学'&&p.result==='correct'?
      ['已订正',t.reading?'家庭教师按题型安排换文练习':'阅读与表达由成人安排回顾',4]:reviewState(x,p)
    rows.push({t,x,i,p,label,description,rank})
  }
  return rows.sort((a,b)=>a.rank-b.rank||(a.p.due??0)-(b.p.due??0)||b.t.created-a.t.created)
}
function memory(){
  const entries=reviewItems(state)
  if(state.notebook&&!entries.length)return `<section class="panel practice-review">${notebookPanel(state.notebook,false,esc,button)}${button('refresh','刷新记录','text')}</section>`
  const count=rank=>entries.filter(e=>e.rank===rank).length
  return `<section class="panel practice-review">${notebookPanel(state.notebook,false,esc,button)}<div class="flex"><h2>${state.notebook?'原作业回顾':'错题回顾'}</h2>`+
    button('refresh',symbol('refresh')+'刷新','text push')+`</div>
    <p>有备用题时，订正满七天再独立做一次。时间按北京时间显示。</p>
    <div class="review-summary">${[[0,'待订正'],[1,'可复测'],[5,'独立通过']].map(([rank,label])=>`<span>${label}<b>${count(rank)}</b></span>`).join('')}</div>
    ${entries.map(({t,x,i,label,description,rank})=>`<button type="button" class="task review-task" data-action="reviewItem" data-value="${t.id}:${i}">
      <span class="topic"><strong>${esc(x.skill)}　·　${esc(learner(t.student))}</strong>
      <small>${esc(x.prompt)}</small><small class="review-note">${esc(description)}</small></span>
      <span class="status ${rank<2?'warm':''}">${label}</span><span aria-hidden="true">›</span>
    </button>`).join('')||'<div class="empty">暂时没有需要回顾的题目。</div>'}</section>`
}
function instant(n){
  return new Date(Number(n)).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
}
const tutorText={
  stopped:'这个考点今天先到这里。',paused:'辅导已暂停，原作业和复测仍可打开。',skipped:'今天先休息，明天再看看。',time:'今天不加练了，已有作业可以继续。',done:'今天的专项已安排，不再加题。',verified:'独立复测已通过，这一轮到这里。',empty:'先完成日常作业，有了记录再定计划。',unavailable:'题组现在不可用，暂不安排新题。',no_verified_pair:'暂时没有合适的新题，今天不加练。',confirm:'先检查上次的答案。',review:'有一道题待复核，暂不加题。',retry:'下次复测时，再独立试试。',wait:'已订正，等到复测时再试一次。',missing:'复测题待补充。',due:'到复测时间了，先独立试一次。',existing:'先做已布置的作业。',correct:'先订正上次做错的题。'
}
function tutorPanel(p){
  if(!p?.goal)return ''
  const t=state.tasks.find(x=>x.id===p.next?.id)
  const exercise=p.reason==='new'
  const words=exercise?(p.automatic?'准备好了吗？试一道 5 分钟的小练习。':'今天先复习已有内容。'):
    p.reason==='unconfirmed'?'先看看今天学过的内容。':tutorText[p.reason]
  const next=t&&p.next.minutes?esc(t.title)+' · 第 '+(p.next.index+1)+' 题 · 约 '+p.next.minutes+' 分钟':''
  const measured=p.usedMs==null?'暂无有效用时':'已记录 '+Math.floor(p.usedMs/60000)+' 分 '+Math.floor(p.usedMs/1000)%60+' 秒'
  return `<section class="tutor-plan" aria-label="今天练什么">
    <div class="flex"><h2>${symbol('sparkle')}今天练什么</h2><span class="tag">${grade(p.next?.grade||p.grade)} · ${esc(p.next?.subject||'数学')}</span>
      ${button('refresh','刷新','text push')}</div>
    <div class="tutor-body"><div><h3>${next||esc(p.goal)}</h3><p>${words}</p>
      ${p.due&&!t&&!exercise&&!['paused','skipped'].includes(p.reason)?`<p>下一次复测　${instant(p.due)}（北京时间）</p>`:''}
      <small class="plan-time"><span>每日 ${p.minutes} 分钟</span><span>${measured}</span><span>待办预计 ${p.reserved} 分钟</span><span>预计余量 ${p.available} 分钟</span></small></div>
      <div class="actions">
        ${exercise?button('tutorSkip','今天跳过','soft',p.version):''}
        ${exercise&&p.automatic?button('tutorStart','开始练习','primary',p.version):''}
        ${next?button('tutorOpen',p.reason==='due'?'去复测':'继续作业','primary',t.id):''}
      </div></div></section>`
}
async function tutorAction(k,v){
  if(k==='tutorOpen')return openTask(v)
  if(!['tutorStart','tutorSkip'].includes(k))return
  const r=await api(k,{version:v})
  await refresh()
  if(k==='tutorStart')openTask(r.id)
  else say('今天不再加练，原作业保留')
}
const practiceNames={'语文':'语文阅读','数学':'数学小测','英语':'英语阅读'}
function readingText(p){
  return p.passage?`<article class="passage" lang="${p.subject==='英语'?'en':'zh-CN'}">${p.passage.split('\n').map(s=>'<p>'+esc(s)+'</p>').join('')}</article>`:''
}
function optionRows(x,name,selected='',editable=true){
  return `<div class="answer-list">${x.options.map((label,i)=>{
    const letter='ABCD'[i]
    return `<label class="pick ${!editable?'static':''} ${!editable&&selected===letter?'mine':''}">${editable?`<input type="radio" name="${name}" required value="${letter}" ${selected===letter?'checked':''}>`:''}<b>${letter}</b>${esc(label)}</label>`
  }).join('')}</div>`
}
function numericInput(name,value=''){
  return `<label>我的答案<input name="${name}" required autocomplete="off" maxlength="100" value="${esc(value)}" placeholder="只填数值，不写单位"></label>`
}
async function practiceShelf(level,subject='语文'){
  const s=state
  const n=level||s.grade||s.practiceGrades[0]
  const {items}=await api('practiceList',{grade:n})
  if(s!==state)return
  if(!items.length){
    await refresh()
    return say('该年级暂时没有可用题组，已刷新学习桌。')
  }
  const subjects=Object.keys(practiceNames).filter(k=>items.some(x=>x.subject===k))
  if(!subjects.includes(subject))subject=subjects[0]
  const list=items.filter(p=>p.subject===subject)
  const skills=[...new Set(list.flatMap(p=>p.skills))]
  modal('阅读与小测',`<div class="bank-head">
    <b>${grade(n)} · 自主练习</b>
    <small>自主练习即时批改，不计入作业和学习豆。</small>
  </div>
  <div class="bank-filters">${subjects.map(k=>`<button type="button" data-action="bankFilter" aria-pressed="${k===subject}" data-value="${n}${k}">${practiceNames[k]}<span>${items.filter(x=>x.subject===k).length}</span></button>`).join('')}</div>
  <label class="bank-skills">已学考点<select id="bank-skill"><option value="">全部考点</option>${skills.map(k=>`<option value="${esc(k)}">${esc(k)}</option>`).join('')}</select></label>
  <small class="bank-note">${subject==='数学'?'错题订正满 7 天后，可在正式作业中换题复测。':'阅读支持答题和订正，暂不自动复测。'}</small>
  <div class="bank-shelf">${list.map((p,i)=>{
    const task=!s.owner&&s.tasks.find(t=>t.pack===p.pack&&!t.targeted&&!t.completed)
    return `<button type="button" class="bank-item" data-action="bankOpen" data-value="${p.pack}" data-skills="${esc(JSON.stringify(p.skills))}" data-revision="${esc(p.revision)}">
      <span class="book-no">${String(i+1).padStart(2,'0')}</span>
      <span><strong>${esc(p.title)}</strong><small>${p.count} 题 · 约 ${p.minutes} 分钟</small><small>${esc(p.skills.join('、'))}</small></span>
      <span class="push">${task?'继续作业 ':''}›</span></button>`
  }).join('')}</div>`,true)
}
function lessonButton(t,kind,index=0,round){
  if(!state.lessonAudio||state.owner)return ''
  const ref=t.id?{id:t.id,repeat:['review','reviewEnglish'].includes(kind),round}:{pack:t.pack,revision:t.revision,round:t.round}
  const name={passage:'朗读课文',english:'朗读英文部分',reviewEnglish:'朗读英文部分',dictation:'播放听写',explanation:'听讲解',review:'听复测讲解'}[kind]
  const value=JSON.stringify({...ref,kind,index})
  return `<div class="lesson-actions lesson-sound">${button('fixedAudio',(state.pairedTeachers?'▷ 老师 · ':'▷ 千问 · ')+name,'outline',value)}${button('fixedStop','停止','text')}<small role="status"></small></div>`
}
function practicePaper(p,answers=[],results=null){
  const n=results?.filter(r=>r.result==='correct').length
  const passed=n===p.count
  const meta=`<div class="flex bank-head">${button('bankFilter','‹ 返回列表','text',p.grade+p.subject)}<small>${grade(p.grade)} · ${practiceNames[p.subject]} · ${p.count} 题 · 约 ${p.minutes} 分钟</small></div>`
  const body=p.questions.map((x,i)=>{
    const r=results?.[i],value=answers[i]||'',name='q'+i
    return `<section class="turn stack">
      <b>第 ${i+1} 题　·　${esc(x.skill)}</b><strong class="prompt">${esc(x.prompt)}</strong>

      ${x.options?optionRows(x,name,value,!passed):passed?`<b>我的答案　${esc(value)}</b>`:numericInput(name,value)}
      ${r?`<div data-check class="${r.result==='correct'?'hint':'error'}">${r.result==='correct'?'答对了　'+esc(r.explanation):'再试一次　'+esc(r.hint||r.reason)}${r.result==='correct'&&r.explanation?lessonButton(p,'explanation',i):''}</div>`:''}
    </section>`
  }).join('')
  modal(p.title,meta+`<form class="bank-paper" data-form="bankCheck" data-pack="${p.pack}" data-revision="${esc(p.revision)}" data-round="${esc(p.round||'')}" data-request="${uid()}">
    ${results?`<div class="hint" role="status">本次答对 ${n} / ${p.count} 题。${n===p.count?'全部通过！可以选下一组了。':'核对下面的提示，修改后可以再检查。'}</div>`:''}
    ${readingText(p)}${p.passage?lessonButton(p,'passage'):''}${body}
    ${n===p.count?button('bankFilter','挑选下一组','primary',p.grade+p.subject):submit(results?'重新检查':'检查答案')}
  </form>`,true)
}
async function manualPractice(action,data){
  const current=state
  try{return await api(action,data)}catch(e){
    if(e.status!==412||current!==state||!confirm(e.message))throw e
    return api(action,{...data,reviewOnce:true})
  }
}
async function openPractice(pack,form=null,revision=form?.dataset.revision){
  const s=state
  const p=await manualPractice('practiceOpen',{pack,revision,...(form?{reviewOnce:true}:{})})
  if(s!==state)return
  if(p.task){await refresh();return openTask(p.task)}
  if(!form)return practicePaper(p)
  const fields=new FormData(form)
  const answers=p.questions.map((_,i)=>fields.get('q'+i))
  p.round=form.dataset.round
  const response=await api('practiceCheck',{pack,answers,revision,round:p.round})
  if(s!==state||!form.isConnected)return
  if(response.task){await refresh();return openTask(response.task)}
  practicePaper(p,answers,response.results)
}
document.addEventListener('change',e=>{
  if(e.target.id==='bank-skill'){
    const skill=e.target.value
    for(const el of dialog.querySelectorAll('.bank-item'))el.hidden=!!skill&&!JSON.parse(el.dataset.skills).includes(skill)
  }
})
document.addEventListener('input',e=>{
  if(e.target.form?.dataset.form!=='bankCheck')return
  e.target.form.querySelector('[role=status]')?.remove()
  e.target.closest('.turn')?.querySelector('[data-check]')?.remove()
})
/* The cards are read-only projections. All calls to action reuse the existing task,
   review, exam and tutor handlers, including their eligibility checks. */
const bjDay=timestamp=>Math.floor((Number(timestamp)+28800000)/86400000)
const bjDate=()=>new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Shanghai'}).format(new Date())
function deskGroups(s){
  return folders(s.tasks)
}
function rings(items,review,pendingBooks){
  const records=items.flatMap(t=>Object.values(t.progress))
  const values=[
    [items.filter(t=>t.completed).length,items.length+pendingBooks,'完成作业','份','#1684ff'],
    [records.filter(p=>p.result==='correct').length,items.reduce((n,t)=>n+t.questions.length,0),'答题通过','题','#925af6'],
    [review.filter(e=>e.p.result==='correct').length,review.length,'错题订正','题','#ff8a44']
  ]
  return `<section class="panel ring-card"><div class="flex"><h2>学习进度</h2><small class="push">全部作业</small></div>
    <div class="ring-row"><svg aria-hidden="true" viewBox="0 0 176 176">${values.map(([value,total,,,color],i)=>{
      const r=79-20*i
      return `<g transform="rotate(-90 88 88)" stroke="${color}" stroke-width="15.5" fill="none">
        <circle cx="88" cy="88" r="${r}" opacity=".14"/>
        ${value&&total?`<circle cx="88" cy="88" r="${r}" stroke-linecap="round" pathLength="100" stroke-dasharray="${Math.min(100,value/total*100)} 100"/>`:''}</g>`
    }).join('')}</svg>
    <div>${values.map(([value,total,title,unit,color])=>`<div><small><svg aria-hidden="true" width="9" height="9"><circle cx="4.5" cy="4.5" r="4" fill="${color}"/></svg>${title}</small><b>${value}</b> / ${total} ${unit}</div>`).join('')}</div></div>
    <div class="ring-footer flex">${symbol('timer')}待作答 ${items.filter(t=>['待完成','需订正'].includes(status(t))).length+pendingBooks} 份
    <span class="push">待复核 ${items.filter(t=>status(t)==='待复核').length} 份</span></div></section>`
}
function nextReading(s){
  if(!s.readingClub||!s.native||s.owner||!s.period||s.scheduled||s.follow?.focus?.actionable)return
  const work=s.readWork
  return work?.jobs.filter(j=>!j.unavailable&&j.grade===s.grade&&j.date<=work.today&&!j.progress.task&&!j.progress.completed)
    .sort((a,b)=>Number(b.progress.reached>0)-Number(a.progress.reached>0)||
      Number(b.teacher?.target?.mode==='retest')-Number(a.teacher?.target?.mode==='retest')||
      a.date.localeCompare(b.date)||a.lang.localeCompare(b.lang))[0]
}
function challenges(s){
  if(!s.readingClub||s.owner||!s.native||!s.period||s.scheduled)return ''
  const math=s.challengeMath??[]
  return `<section class="panel next-challenge"><div><h2>想试试更难的题？</h2><small>自主加练 · 不影响今天的作业和学习豆</small></div>
    <div class="flex">${s.grade>=7?button('readHard','语文长文','soft','zh')+button('readHard','英语推理','soft','en'):button('readHard','语文进阶','soft','zh')+button('readHard','英语进阶','soft','en')}
    ${math.map((id,i)=>button('bankOpen',i?'方程与方案':'数学挑战','soft',id)).join('')}</div></section>`
}
function journeyDesk(s,items,unread){
  const {queue,minutes,waiting,retry,lock}=s.journey
  const f=s.follow?.focus,day=s.follow?.day
  const review=reviewItems(s),due=review.find(v=>v.rank===1)
  const steps=queue.slice()
  if(!lock&&f?.actionable&&!steps.some(x=>x.id===f.id||x.task===f.id)){
    steps.push({action:'followOpen',id:f.id,subject:f.subject,title:f.skill,reason:f.step,detail:'继续学习',position:'1 题',seconds:day?.seconds||120,rank:f.mode==='due'?4:6})
  }
  if(!lock&&due&&!steps.some(x=>x.task===due.t.id||x.id===due.t.id))steps.push({action:'deskReview',id:due.t.id+':'+due.i,subject:due.t.subject,title:due.x.skill,reason:due.description,detail:'开始复测',position:'独立完成 1 题',seconds:120,rank:4})
  steps.sort((a,b)=>a.rank-b.rank)
  if(!lock&&day?.reason==='graded')steps.push({action:'gradeHome',id:'',subject:'分级练习',title:day.skill,reason:day.why,detail:'去看验证题',position:'验证小卷',seconds:day.seconds})
  if(s.scheduled&&!lock)steps.unshift({action:'deskExam',id:'',title:s.scheduled.title,subject:'阶段测评',reason:'先独立完成今天的测评。',position:'进度会自动保存',detail:'继续测评'})
  const first=steps[0]
  const info=x=>[x.grade&&grade(x.grade),x.position,x.size&&x.size+' '+x.unit,x.seconds&&'约 '+Math.ceil(x.seconds/60)+' 分钟'].filter(Boolean).map(esc).join(' · ')
  const empty=retry?'正在等课程同步':waiting?'已交作业，等老师复核':items.length||s.readWork.jobs.length?'今天先到这里':'今天没有必做作业'
  const sum=steps.reduce((n,x)=>n+(x.seconds||0),0)
  const reason=first?.reason||(waiting?'复核前不用重做，可以休息了。':retry?'原有任务仍可从下方打开。':day?.why||'可以休息，也可以和老师聊聊。')
  return `<div class="columns desk-insights">
    <section class="focus-card day-card cj-focus"><div><strong>${symbol('sparkle')} AI 家庭教师 · ${esc(first?.subject||'今日安排')}</strong>
    <h2>${esc(first?.title||empty)}</h2><p>${esc(reason)}</p><small>${first?info(first):'已保存学习进度'}</small>
    <div class="day-actions">${first?button(first.action,esc(first.detail)+'　→','primary',first.id):retry?button('nav','重新同步','primary','board'):button('nav','问问老师','outline','chat')}</div></div>
    <img class="focus-pet" alt="" src="/kitten.png"></section>${rings(items,review,unread)}</div>
    <section class="panel cj-agenda"><div class="flex"><h2>今天的安排</h2><small class="push">${steps.length} 项待做　${waiting?waiting+' 项待复核　':''}每日计划 ${minutes} 分钟</small></div>
    ${steps.map((x,i)=>`<div class="cj-item"><span>${i+1}</span><div><strong>${esc(x.subject)} · ${esc(x.title)}</strong><small>${info(x)}</small></div>${i?button(x.action,esc(x.detail),'outline',x.id):'<b>先做这项</b>'}</div>`).join('')}
    ${sum>minutes*60?'<p>已布置的作业较多，可以分段完成。休息后从上次的位置继续。</p>':''}
    ${retry&&first?'<p role="status">部分课程暂未同步。'+button('nav','重试','text','board')+'</p>':''}
    ${s.readWork.reason==='time'||Object.values(s.readWork.slots??{}).includes('time')?'<p>给作业和订正留出时间，今天不再加阅读。</p>':''}
    ${lock?'<p>正在独立复测。交卷后就能继续问老师。</p>':''}
    </section>
    <details class="cj-more"><summary>阅读进度、专项练习与其他计划</summary>${readingUI()?.board()??''}${challenges(s)}${studentStep(s.follow,button,esc)}${tutorPanel(s.today)}</details>`
}
function studentOverview(s,items,ready,unread){
  const review=reviewItems(s)
  const fix=review.find(e=>e.rank===0||e.rank===1)
  const pending=items.find(t=>status(t)==='需订正')||items.find(t=>status(t)==='待完成')
  const first=nextReading(s)
  const focus=s.follow?.focus,day=first?null:s.follow?.day
  let detail=''
  let title='今天，想学点什么？',desc='从一份新练习开始，慢慢积累学习豆。'
  let cta=button('deskJump','查看作业　→','primary','tasks')
  if(!s.period){
    title='我的学习记录';desc='可以查看之前的作业和学习进度。'
  }else if(s.scheduled){
    title=esc(s.scheduled.title);desc='今天有阶段测评，先完成这一段。'
    cta=button('deskExam','进入测评　→','primary')
  }else if(first){
    const p=first.progress
    title=esc(first.title)
    const independent=first.teacher?.target?.mode==='retest'
    desc=p.finished?'文章读完了。做三道选择题，再用自己的话回答两个小问。':
      independent?'今天换篇独立复测。先读原文，再完成题目。':
      first.lang==='en'?'先听一句，跟读一遍。遇到生词就点它，再用自己的话说说句意。':'先听读，找出转折和关键细节。答题时说出判断，再找原文依据。'
    detail='<div class="day-actions">'+button('readStart',p.finished?'开始答题　→':p.reached?'接着读　→':independent?'开始复测　→':'开始带读　→','primary',first.job)+'</div>'
    cta=''
  }else if(day){
    title=focus?esc(focus.skill):day.reason==='graded'?esc(day.skill):'今天先到这里'
    desc=focus?esc(focus.step):esc(day.why)
    detail=focus?`<p class="day-why">${esc(day.why)}${esc(focus.stop)}</p>`:''
    if(day.deferred)detail+='<small class="day-why">'+esc(day.deferred)+'</small>'
    const actions=[]
    if(day.reason==='graded')actions.push(button('gradeHome','去看验证题','primary'))
    if(focus?.actionable)actions.push(button('followOpen',focus.mode==='due'?'独立试一题':'继续学习','primary',focus.id))
    if(focus?.drill)actions.push(button('followPractice','换个情境试试','outline',focus.drill))
    if(focus?.actionable&&focus.mode!=='due')actions.push(button('followHelp','我还不会','outline',focus.id))
    if(actions.length)actions.push(button('followSkip','今天到这里','text'))
    cta=actions.length?'<div class="day-actions">'+actions.join('')+'</div>':button('deskJump','查看作业','outline','tasks')
  }else if(focus?.actionable){
    title=esc(focus.skill);desc=esc(focus.step)
    cta=button('deskFocus','继续学习　→','primary',focus.id)
  }else if(s.follow?.resting||focus?.mode==='stop'){
    title='今天先到这里';desc='进度已保存，下次从这里继续。'
  }else if(s.individual&&focus?.mode==='later'){
    title=esc(focus.skill);desc=esc(focus.step)
  }else if(fix){
    title=esc(fix.x.skill);desc=esc(fix.description)
    cta=button('deskReview',fix.rank===1?'开始复测　→':'去订正　→','primary',fix.t.id+':'+fix.i)
  }else if(pending){
    title=esc(pending.title)
    desc=esc(pending.subject)+'　·　已通过 '+Object.values(pending.progress).filter(p=>p.result==='correct').length+' / '+pending.questions.length+' 题'
    cta=button(pending.segments?'deskFolder':'deskTask','继续学习　→','primary',pending.id)
  }else if(s.today?.goal){
    title=esc(s.today.goal);desc='先看今天的练习安排。'
    cta=button('deskJump','看看计划　→','primary','plan')
  }else if(s.practiceGrades?.length){
    title=items.length?'今天的作业已处理':'从一道小题开始'
    desc='选一篇阅读或一组小测，按自己的节奏来。'
    cta=button('deskBank','挑选练习　→','primary')
  }else if(s.classroom){
    desc='有没想明白的地方吗？可以向老师提问。'
    cta=button('deskAsk','AI 辅导　→','primary')
  }else if(items.length){
    title='今天的作业已处理';desc='看看之前的反馈和复习安排。'
  }
  return `<div class="columns desk-insights">
    <section class="focus-card ${day||first?'day-card':''}"><div><strong>${symbol('sparkle')} ${first?(first.lang==='en'?'英语':'语文')+' · '+(first.progress.finished?'读后练习':'从这里开始'):day?'今日目标'+(focus?' · '+esc(focus.subject):''):'今日重点'}</strong>
    <h2>${title}</h2><p>${desc}</p>
    <small>${grade(s.grade)}　·　${first?(first.size+' '+(first.lang==='en'?'词':'字')+' · '+first.count+' 页 · 通过得 20 学习豆'):day?(day.count?(day.reason==='graded'?'验证小卷':'1 题')+' · 约 '+Math.ceil(day.seconds/60)+' 分钟'+(day.optional?' · 可选 1 道短练习':''):'今天不加题')+'　/　每日 '+day.minutes+' 分钟':ready?ready+' 道题可以复测':'累计 '+wallet(s.actor).beans+' 学习豆'}</small>${detail}${cta}</div>
    <img class="focus-pet" alt="" src="/kitten.png"></section>${rings(items,review,unread)}</div>`
}
async function learnerOverview(s){
  if(!s.agent?.enabled||s.agent.exam||s.privacy&&(!s.privacy.ready||s.privacy.closing))return null
  try{
    const result=await api('agentNotebook',{overview:true})
    return result.grade===s.grade&&Number.isInteger(result.completed)?result:{unavailable:true}
  }catch(e){
    if(e.status===401||e.stale)throw e
    return {unavailable:true}
  }
}
function workNav(s,nav){
  const role='学习号'
  const active=nav.find(([key])=>key===tab)?.[1]||({reading:'阅读资料',practice:'逐题练习'})[tab]||'学习桌'
  return `<header class="top">
    <div class="rail${s.native?' ca-rail':''}">
      <div class="rail-brand">${brand}<small>个人学习</small></div>
      <nav aria-label="功能导航">${(s.classroom||s.agent?.enabled)?'<button type="button" class="new-talk" data-action="newTalk" aria-label="新建会话" title="新建会话">'+symbol('chat')+'<span data-short="提问">＋ 新建会话</span></button>':''}${nav.map(([k,v])=>`<button type="button" data-action="nav" data-value="${k}" title="${v}" aria-label="${v}" ${k===tab?'class="active" aria-current="page"':''}>${symbol(k)}<span data-short="${({board:'学习桌',chat:'对话',island:'宠物',memory:'错题本'})[k]||v}">${v}</span></button>`).join('')}</nav>
      <div class="rail-bottom">${symbol('user')}<span>${esc(s.name)}<small>${s.demo?'示例家庭':s.period?date(s.period.ends)+' 到期':s.grace?'只读宽限期':'未开通或到期'}</small></span></div>
    </div>
    <div class="desk-bar">
      <button type="button" class="fold" data-action="fold" aria-label="切换侧栏宽度" aria-expanded="${!document.body.classList.contains('compact')}">${symbol('fold')}</button>
      <div class="crumb"><span>个人学习</span><i>/</i><b>${active}</b></div>
      ${themeControl()}
      ${s.period?`<button type="button" class="grade-picker" data-action="grade" aria-label="${grade(s.grade)} · 切换年级">${grade(s.grade)}<span> · 切换年级</span></button>`:''}
      <div class="account">${s.agent?.enabled&&s.native?centerTrigger(s,esc,symbol):'<i>'+symbol('user')+'</i><span>'+(esc(s.name)+' · '+role)+'</span>'}${button('logout',symbol('leave')+'退出','text')}</div>
    </div>
  </header>`
}
function dashboard(review=null){
  stopPersonal()
  const s=state
  if(s.solo&&tab!=='chat')return individualDesk(s)
  if(s.agent?.enabled&&tab==='chat'){
    document.body.classList.add('personal-teaching')
    $('#tools').hidden=true
    $('#tools').removeAttribute('src')
    app.innerHTML='<div class="ft-root"></div>'
    const target=app.firstChild,newChat=startFresh
    startFresh=false
    import('/family-teacher.mjs').then(({mount})=>{
      if(target.isConnected&&s===state)personal=mount(target,{api,esc,say,s,grade,themeControl,uid,review,symbol,newChat,
        preview:options=>paperDialog({s,api,esc,uid,modal,dialog,button,coach:personal?.coach,close,...options}),
        expired:()=>{clear();refresh().catch(()=>clear())}})
    }).catch(()=>{if(target.isConnected){tab=s.solo?'subscription':'board';dashboard();say('家教界面加载失败，可以从 AI 对话重试。')}})
    return
  }
  const nav=[['board',s.agent?.enabled?'我的作业':'学习桌'],...(s.native?[['chat','AI 对话']]:[]),['memory','错题本'],...(s.native?[['island','我的宠物']]:[])]
  const tools=openTool(tab)
  $('#tools').hidden=!tools
  if(!tools&&!nav.some(([k])=>k===tab))tab='board'
  if(s.agent?.enabled&&!tools&&['board','memory'].includes(tab)){
    app.innerHTML=workNav(s,nav)+'<div class="wrap content ca-work">'+(tab==='board'?tasklist():'<h1>错题本</h1>'+memory())+'</div>'
    return
  }
  const deskItems=deskGroups(s)
  const unread=s.readWork?.jobs.filter(j=>!j.progress.task&&j.date<=s.readWork.today).length??0
  const count=deskItems.filter(x=>!x.completed).length+unread
  const ready=reviewItems(s).filter(e=>e.rank===1).length
  const compactDesk=s.native&&s.readingClub&&tab==='board'
  const note=`${esc(s.name)}，${s.scheduled?'今天有一段'+esc(s.scheduled.title)+'，可以从阶段测评进入。':count?'一起完成今天的练习吧':'今天的作业都完成了！'}`
  const on=!!s.period
  app.innerHTML=`${workNav(s,nav)}<div class="wrap content" ${tools?'hidden':''}>
    <div class="flex trail"><div class="space-label">${esc(s.label)}　<span class="tag">${s.demo?'示例家庭':online?'家庭学习桌':'本机试点'}</span></div>
    ${s.demo?`<div class="switcher push"><small>切换视角</small>${s.personas.filter(m=>m.role==='student').map(m=>button('persona',esc(m.label),m.actor===s.actor?'on':'',m.actor)).join('')}</div>`:
    `<small class="push term">${on?'本期至 '+date(s.period.ends):s.grace?'只读宽限期':'尚未开通或已到期'}</small>`}</div>
    ${!on?`<div class="notice">${s.grace?'已进入 7 天只读期，仍可导出作业记录。':'当前学习服务已到期。'}</div>`:''}
    <section class="hero"><div><small>${bjDate()}</small><h1>${tab==='memory'?'错题本':grade(s.grade)+' · 我的学习桌'}</h1>
      <p>${tab==='memory'?(s.notebook?'先看下次练什么，再展开记录回顾原题。':'回看错题和订正记录。有复测题时，满七天再独立试一次。'):note}</p></div>
      ${compactDesk?'<details class="more-learning"><summary>更多练习与测评</summary>':''}<div class="bank-actions">${s.gradePractice&&tab==='board'?button('gradeHome','分级练习','soft'):''}${s.study&&s.kind==='family'&&tab==='board'?button('paperHome','随堂小卷','outline')+button('periodicHome','阶段测评','outline'):''}${s.study&&tab==='board'?button('lessonHome','今天学了什么','outline'):''}${s.practiceGrades?.length?button('bank',symbol('library')+'阅读与小测','primary'):''}
      </div>${compactDesk?'</details>':''}</section>
      ${tab==='board'?(s.journey&&s.native?journeyDesk(s,deskItems,unread):(studentOverview(s,deskItems,ready,unread)+(readingUI()?.board()??'')+challenges(s))+studentStep(s.follow,button,esc)):''}
      ${s.practiceUnavailable?`<div class="hint">题库暂不可用。请稍后再试。</div>`:''}
      ${tab==='board'&&!(s.journey&&s.native)?tutorPanel(s.today):''}
      ${tab==='board'&&ready?`<div class="flex review-ready"><b>${ready} 道题已到复测时间</b>${button('nav','打开错题本','outline push','memory')}</div>`:''}
      <div class="columns">${tab==='memory'?memory():tasklist()}${pet()}</div>
    <footer><span>整份作业通过后可获得 20 学习豆</span>${(on||s.grace)?button('export','导出我的作业','text'):'知伴-AI私教'}</footer>
  </div>`
}
let activity=null
dialog.addEventListener('input',e=>{
  const f=e.target.closest('form.exam-work')
  if(f){f.dataset.dirty='yes';f.querySelector('[data-saved]').textContent='有未保存的答案'}
})
function trackTask(task,exam=false){
  if(!(state?.tutor||state?.study)||state.owner||!exam&&!dialog.querySelector('form.turn textarea:not(:disabled),form.turn input:not(:disabled)'))return
  activity={task,exam,at:performance.now(),stamp:state.stamp,begin:true}
  heartbeat()
}
async function heartbeat(){
  const a=activity
  if(!a||a.pending)return
  if(!dialog.open||state?.stamp!==a.stamp||!dialog.querySelector((a.exam?'form.exam-work':'form.turn')+'[data-id="'+a.task+'"]')){activity=null;return}
  if(document.hidden||!navigator.onLine||performance.now()-a.at>30000){a.begin=true;return}
  a.pending=true
  try{
    await api(a.exam?'periodicPulse':state.study?'paperPulse':'tutorPulse',{task:a.task,request:uid(),begin:a.begin})
    a.begin=false
  }catch(e){
    a.begin=true
    if([401,403,404,409].includes(e.status)&&activity===a){activity=null;probe()}
  }finally{a.pending=false}
}
for(const name of ['input','pointerdown','keydown'])dialog.addEventListener(name,()=>{
  if(activity&&!document.hidden){
    if(performance.now()-activity.at>30000)activity.begin=true
    activity.at=performance.now()
    if(activity.begin)heartbeat()
  }
})
document.addEventListener('visibilitychange',()=>{if(activity&&document.hidden){activity.begin=true;activity.at=-Infinity}})
window.addEventListener('offline',()=>{if(activity)activity.begin=true})
setInterval(heartbeat,15000)
// A tab-local draft can only return to the same member, edition and attempt.
function keepTaskDrafts(t){
  if(!state.journey||state.owner||t.exam||t.historyOnly||!state.period)return
  const key=['dt.task',state.space,state.actor,t.id,t.edition||'',t.grade_snapshot].join('/')
  let stored={}
  try{stored=JSON.parse(sessionStorage.getItem(key)||'{}')}catch{}
  let active
  for(const form of dialog.querySelectorAll('form.turn')){
    const field=form.elements.answer
    if(!field||field.disabled||field.readOnly)continue
    const {index,event,round,repeat}=form.dataset
    const id=[index,event,round,repeat].join('/')
    const value=stored[id]
    if(typeof value==='string'&&value)field.value=value
    if(stored.current===id)active=form
    form.addEventListener('input',()=>{
      stored[id]=field.value;stored.current=id
      try{sessionStorage.setItem(key,JSON.stringify(stored))}catch{}
    })
    form.dataset.localKey=key
    form.dataset.localItem=id
  }
  active?.scrollIntoView({block:'nearest'})
}
function forgetSubmitted(form){
  const {localKey:key,localItem:id}=form.dataset
  if(!key)return
  try{
    const data=JSON.parse(sessionStorage.getItem(key)||'{}')
    delete data[id]
    if(data.current===id)delete data.current
    if(Object.keys(data).length)sessionStorage.setItem(key,JSON.stringify(data))
    else sessionStorage.removeItem(key)
  }catch{}
}
function openTask(key){
  const t=state?.tasks.find(t=>t.id===key)
  if(!t)return
  if(t.worksheet&&!state.owner&&state.period&&!t.questions.some((_,i)=>t.progress[i]?.event)){
    modal(t.title,renderSheet(t,{esc,uid,submit,readingText,optionRows}),true)
    const work=dialog.querySelector('form')
    work.addEventListener('input',()=>{
      work.dataset.dirty='yes'
      const values=new FormData(work)
      const n=t.questions.filter((_,i)=>values.get('item'+i)?.trim()).length
      work.querySelector('[data-answered]').textContent='已答 '+n+' / '+t.questions.length+' 题'
    })
    return
  }
  const summary=t.worksheet?`<div class="hint">在线试卷 · 共 ${t.questions.length} 题　通过 ${t.questions.filter((_,i)=>t.progress[i]?.result==='correct').length}　待订正 ${t.questions.filter((_,i)=>t.progress[i]?.result==='incorrect').length}　待复核 ${t.questions.filter((_,i)=>t.progress[i]?.result==='needs_review').length}</div>`:''
  modal(t.title,`${summary}${t.paper?button('paperFolder','‹ 返回小卷 · 第 '+t.paper.part+' / '+t.paper.size+' 题','text',t.paper.id):''}<p>${esc(learner(t.student))}　·　${t.subject}　·　${status(t)}</p>${readingText(t)}${t.passage?lessonButton(t,'passage'):''}${t.questions.map((x,i)=>{
    const p=t.progress[i]
    return turn(t,x,i,p,false)+(x.repeat&&p?.result==='correct'?turn(t,x,i,p?.retest,true):'')
  }).join('')}`,true)
  if(state.lessonAudio&&!state.pairedTeachers&&!state.owner&&(t.pack||t.passage||t.subject==='英语'||t.questions.some(x=>x.activity==='dictate')))
    api('talkWarm',{id:key}).catch(()=>{})
  keepTaskDrafts(t)
  trackTask(key)
}
function cardTools(t,i,repeat){
  const link=state.tutorTools?.find(x=>x.id===t.id&&x.index===i&&x.repeat===repeat)
  if(!link)return ''
  return `<div class="tutor-step"><div class="actions">${button('tutorAsk',link.started?'继续上次提示':link.after?'答对了，但我还不确定':'给我一步提示','outline')}
    ${link.after?'':button('tutorExample','我不会','soft')}${button('tutorPause','先停一下','text')}</div>
    <small>${link.after?'理解检查不改变原来的成绩。':'看过提示后会记为辅助作答，不扣学习豆。'}</small><div class="card-result" aria-live="polite"></div></div>`
}
async function cardStep(k,v,form){
  if(k==='tutorPause'){
    const p=await api('tutorToday')
    await api('tutorSkip',{version:p.version})
    state.today={...p,reason:'skipped',next:null}
    state.tutorTools=[]
    dialog.querySelectorAll('.tutor-step').forEach(el=>el.remove())
    dashboard()
    return say('今天的辅导已暂停，当前答案可以继续填写。')
  }
  const step={tutorAsk:'ask',tutorExample:'example',tutorReply:'reply',tutorUnsure:'unsure'}[k]
  const {request,...packet}=turnData(form)
  const card=await api('tutorCard',{...packet,step,...(step==='reply'?{choice:v}:{})})
  if(!form.isConnected)return
  const box=form.querySelector('.tutor-step')
  let content
  if(card.stage==='ask'){
    content=`<strong>${esc(card.prompt)}</strong><div class="actions">${card.choices.map(choice=>button('tutorReply',esc(choice),'outline',choice)).join('')}
      ${button('tutorUnsure','不确定','text')}</div>`
  }else{
    const boxes=(n,cls)=>`<div class="${cls}" aria-hidden="true">${Array.from({length:n},(_,j)=>`<i class="${j<card.n?'paint':''}"></i>`).join('')}</div>`
    const graphic=card.type==='grid'?boxes(10,'decimal-grid'):card.type==='line'?`<div class="tutor-axis" aria-hidden="true">−${card.n}${boxes(card.n,'unit-steps')}0</div>`:''
    content=graphic+'<p>'+esc(card.text)+'</p>'
  }
  box.querySelector('.actions').innerHTML=button('tutorPause','先停一下','text')
  box.querySelector('.card-result').innerHTML=content
}
function turn(t,x,i,p,repeat){
  const editable=state.period
  const asking=!p||p.result==='incorrect'
  const prompt=repeat?x.repeat:x.prompt
  const picks=!repeat&&x.options
  const explanation=repeat?x.repeatExplanation:x.explanation
  return `<form class="turn" data-form="submit" data-request="${uid()}" data-id="${t.id}" data-index="${i}" data-event="${p?.event??''}" data-repeat="${repeat}" data-round="${repeat&&x.round||''}">
    <div class="flex"><b>${repeat?(x.position>1?'新题复测 · 第 '+x.position+' 轮':'七天复测'):('第 '+(i+1)+' 题')}　·　${esc(x.skill)}</b><small class="push">${resultText[p?.result]??'未提交'}</small></div>
    <strong class="prompt">${esc(prompt)}</strong>
    ${t.subject==='英语'&&/[a-z]/i.test(prompt)?(state.classroom?lessonButton(t,repeat?'reviewEnglish':'english',i,x.round):window.speechSynthesis?button('listen','朗读英文部分','text'):''):''}
    ${x.activity==='poem'?'<p>第一行写出合适的诗句，第二行说说它怎样表达了这个情境。不同答案都可以请成人核对。</p>':x.activity==='dictate'?lessonButton(t,'dictation',i)+(state.lessonAudio?'<p>先听一遍，第一行听写，第二行写订正理由。可以重听。</p>':'<p>请成人结合题目语境朗读词语，第一行听写，第二行写订正理由。没有朗读时可跳过。</p>'):''}
    ${cardTools(t,i,repeat)}
    ${x.transfer&&!repeat?'<div class="coach-transfer">'+button('coachTransfer','换个情境试一题 · 选做','outline')+'</div>':''}
    ${picks?optionRows(x,'answer','',editable&&asking):''}
    ${p?.assisted?'<small class="review-note">有提示的作答，单独记录</small>':''}
    ${p?`<div class="hint">${p.answer?'作答　'+esc(p.answer)+'<br>':''}${esc(p.reason)}</div>`:''}
    ${editable&&!repeat&&state.teacherPrep&&x.guideAvailable&&p?.result==='incorrect'&&!p.assisted?
      `<div class="guide-dialog" data-task="${esc(t.id)}">${button('guideStart','跟老师一起想','soft')}</div>`:''}
    ${editable&&!repeat&&state.gradePractice&&x.checkTopic&&p?.result==='incorrect'&&!p.assisted?
      `<div class="skill-check" data-task="${esc(t.id)}" data-topic="${esc(x.checkTopic)}">${button('skillOpen','找找卡在哪里 · 选做','outline')}</div>`:''}
    ${explanation?`<div class="hint">解析　${esc(explanation)}${lessonButton(t,repeat?'review':'explanation',i,x.round)}</div>`:''}
    ${t.subject==='数学'&&p?.trouble&&!repeat&&p.result==='correct'?`<small class="review-note">${esc(reviewState(x,p).slice(0,2).join(' · '))}</small>`:''}
    ${editable&&!repeat&&!x.repeat&&p?.lastReview?.result==='incorrect'?
      button('contestReview','复核上次复测','text',p.lastReview.event):''}
    ${editable&&p?.result==='incorrect'&&p.answer?button('appeal','申请复核','text'):''}
    ${!repeat&&x.history?.length?`<details class="trailbox"><summary>作答与反馈记录（${x.history.length}）</summary>
      ${x.history.map(e=>`<div><small>${date(e.at)}　·　${e.repeat?'复测　':''}${({submit:'提交',decide:'成人复核',appeal:'申请复核',help:'求助'})[e.action]}　·　${resultText[e.result]}</small>
       ${e.action==='submit'?`<strong>${esc(e.answer)}</strong>`:''}<p>${esc(e.reason)}</p></div>`).join('')}</details>`:''}
    ${editable&&!repeat&&x.written&&t.reading?`<div class="flex">${button('readStart',asking?'按采分点订正':'查看简答与讲解',asking?'primary':'outline',t.reading)}${p?.result==='correct'?button('appeal','申请复核','text'):''}</div>`:
      editable?(asking?`${picks?'':(t.pack||t.gradedPractice)&&x.kind==='number'?numericInput('answer'):'<label>我的答案<textarea required maxlength="1000" name="answer" placeholder="在这里写下答案"></textarea></label>'}<div class="flex">${state.study?(cardTools(t,i,repeat)?'':button('stepHint','给我一步提示','outline'))+(state.classroom?button('askTeacher','问老师','soft'):'')+button('help','请成人复核','text'):button('help','我需要提示','soft')}${submit(p?'提交订正':'提交答案')}</div>`:
      p.result==='needs_review'?'<small>这道题还在等待复核。</small>':button('appeal','申请复核','text')):''}
  </form>`
}
function turnData(form){
  const d=form.dataset
  return {id:d.id,index:Number(d.index),previous:d.event||null,request:d.request,repeat:d.repeat==='true',...(d.round?{round:d.round}:{})}
}
function rememberDrafts(form){
  return [...dialog.querySelectorAll('form.turn')].filter(f=>f!==form&&f.elements.answer)
    .map(f=>({index:f.dataset.index,repeat:f.dataset.repeat,event:f.dataset.event,value:f.elements.answer.value}))
}
function restoreTask(packet,drafts,advance=false){
  openTask(packet.id)
  const find=(i,r)=>dialog.querySelector(`form.turn[data-index="${i}"][data-repeat="${r}"]`)
  for(const d of drafts){
    const form=find(d.index,d.repeat)
    // A new verdict from the other device wins over an out-of-date local draft.
    if(d.value&&form?.dataset.event===d.event&&form.elements.answer)form.elements.answer.value=d.value
  }
  const current=find(packet.index,packet.repeat)
  if(advance&&!state.owner){
    const task=state.tasks.find(t=>t.id===packet.id)
    // Do not circle back to a wrong answer. Preserve all unsent drafts and
    // move focus only after the server acknowledges this submission.
    const forms=[...dialog.querySelectorAll('form.turn')]
    const i=forms.indexOf(current)
    const next=[...forms.slice(i+1),...forms.slice(0,i)].find(f=>{
      if(f===current||f.dataset.event||!f.elements.answer)return false
      const n=Number(f.dataset.index)
      return f.dataset.repeat==='true'?!task.progress[n]?.retest:!task.progress[n]
    })
    if(next){
      next.tabIndex=-1
      next.focus({preventScroll:true})
      next.scrollIntoView({block:'start'})
      return 'next'
    }
    if(current&&!drafts.some(d=>d.value)&&task.questions.every((_,n)=>task.progress[n]?.event)){
      if(!packet.repeat&&task.paper&&!task.exam&&!task.paper.paused){
        const parts=state.tasks.filter(t=>t.student===task.student&&t.paper?.id===task.paper.id&&
          !t.paper.paused&&!t.exam&&!t.completed&&!t.progress[0]&&t.questions.length===1)
          .sort((a,b)=>a.paper.part-b.paper.part)
        const part=parts.find(t=>t.paper.part>task.paper.part)??parts[0]
        if(part){
          openTask(part.id)
          dialog.querySelector('form.turn')?.setAttribute('tabindex','-1')
          dialog.querySelector('form.turn')?.focus()
          return 'next'
        }
      }
      close()
      return 'finished'
    }
  }
  current?.scrollIntoView({block:'start'})
}
function displayRetry(item,busy=false){
  const form=item.form
  if(!form.isConnected||!dialog.open||item.epoch!==generation)return
  recovery=item
  for(const el of dialog.querySelectorAll('form.turn input,form.turn textarea,form.turn button'))el.disabled=true
  dialog.querySelector('.reconnect')?.remove()
  const title=busy?'正在核对作业进度…':item.saved?'答案已保存，正在等待加载反馈':'尚未收到提交结果'
  const note=item.saved?'网络恢复后只更新页面，不会再交一次。':'已保留本次答案。恢复联网后会用同一编号重试，不会重复计分。'
  form.insertAdjacentHTML('afterend',`<aside class="reconnect" role="status"><div><b>${title}</b>
    <p>${note} 请保留这个页面，${state.journey?'原请求会在本页重试。':'刷新或关闭会清除未发送的草稿。'}</p></div>
    ${busy?'':button('retryAnswer',item.saved?'加载反馈':'重新连接','primary')}</aside>`)
  dialog.querySelector('.reconnect').scrollIntoView({block:'nearest'})
}
function stillHere(item){
  return item.epoch===generation&&state?.stamp===item.stamp&&item.form.isConnected&&dialog.open
}
async function deliverAnswer(item,retry=false){
  if(!stillHere(item))return
  const {packet,form}=item
  try{
    if(retry){
      displayRetry(item,true)
      const info=await api('probe')
      if(!stillHere(item))return
      if(info.stamp!==item.stamp){switchNotice();return}
      if(!info.active||info.practiceScope!==state.practiceScope){
        clear();await refresh();say('年级、套餐或题库权限已更新，请重新打开作业确认进度。');return
      }
    }
    if(!item.saved){
      const result=await api('submit',packet)
      if(!stillHere(item))return
      item.saved=true;item.replayed=result.replayed
      forgetSubmitted(form)
    }
    const drafts=rememberDrafts(form)
    await refresh()
    if(item.epoch!==generation||state?.stamp!==item.stamp)return
    if(!state.tasks.some(t=>t.id===packet.id))return say('作业已更新，请查看当前列表。')
    const submitted=state.tasks.find(t=>t.id===packet.id).progress[packet.index]
    const wrong=(packet.repeat?submitted?.retest??submitted?.lastReview:submitted)?.result==='incorrect'
    const moved=restoreTask(packet,drafts,wrong)
    if(wrong){
      if(moved==='next'){
        dialog.querySelector('form.turn:focus')?.insertAdjacentHTML('afterbegin','<small role="status" class="review-note">上一题已记入错题本</small>')
      }
      return say(moved==='next'?'已记入错题本，继续下一题':'已记入错题本，稍后可以再练')
    }
    const corrected=state.tasks.find(t=>t.id===packet.id&&t.reading&&t.completed)
    if(corrected&&state.journey&&!item.replayed){await showMeal(corrected.reading);return}
    say(item.replayed?'已确认上次提交，未重复计分':corrected?'阅读作业已通过，20 学习豆已入账':'本题已保存')
  }catch(e){
    if(e.stale||!stillHere(item))return
    if(e.network||e.status>=500){displayRetry(item);return}
    if(retry&&![401,403,404,409].includes(e.status)){
      recovery=null;dialog.querySelector('.reconnect')?.remove()
      for(const el of dialog.querySelectorAll('form.turn input,form.turn textarea,form.turn button'))el.disabled=false
    }
    throw e
  }
}
async function resumeAnswer(){
  const item=recovery
  if(item&&stillHere(item))await deliverAnswer(item,true)
}
window.addEventListener('online',()=>{
  if(recovery&&!document.hidden)run(resumeAnswer)
  else probe()
})
document.addEventListener('visibilitychange',()=>{
  if(recovery&&!document.hidden&&navigator.onLine)run(resumeAnswer)
  else probe()
})
async function sendAnswer(form,action,data={}){
  if(!form.isConnected||!state||recovery)return
  const packet={...turnData(form),...data}
  if(action==='submit'){
    const item={packet,form,epoch:generation,stamp:state.stamp,saved:false}
    if(!navigator.onLine)return displayRetry(item)
    return deliverAnswer(item)
  }
  const drafts=rememberDrafts(form),epoch=generation
  await api(action,packet)
  await refresh()
  if(state&&epoch===generation){
    restoreTask(packet,drafts)
    say(action==='help'?(state.study?'已请成人复核，可以继续其他题':'已请求提示'):'本题已保存')
  }
}
async function doSubmit(f){
  const type=f.dataset.form,fields=new FormData(f),v=Object.fromEntries(fields.entries())
  if(type==='personalKey'&&state?.modelAccess?.shared){
    const data=modelFlow.readKey(f)
    const confirm=f.querySelector('[type=submit]')
    confirm.textContent='正在验证…'
    confirm.disabled=true
    f.querySelector('[role=status]').textContent=''
    try{
      await activateShared(data)
    }catch(e){
      if(e.status===401||e.stale)throw e
      f.querySelector('[role=status]').textContent=e instanceof TypeError?'连接异常，请稍后重试。':e.message
      f.elements.key.focus()
    }finally{
      confirm.disabled=false
      confirm.textContent='验证并使用'
    }
    return
  }
  if(type==='register'&&simpleSignup){
    if(v.password!==v.confirmPassword){
      f.elements.confirmPassword.focus()
      throw Error('两次输入的密码不一致。')
    }
    return account('register',{login:v.login.trim(),password:v.password,confirmPassword:v.confirmPassword,
      simple:true,solo:true,legalVersion,termsConsent:true,privacyConsent:true,consent:true})
  }
  if(type==='completeProfile'){
    const editingPermissions=state.device&&!!state.grade&&!state.blocked
    if(editingPermissions&&(v.photo||v.autoDaily)&&!v.ai)throw Error('请先开启在线辅导，或取消拍题和每日自动出卷。')
    await api('setupLearner',{action:'complete',grade:Number(v.grade),
      ...(state.device?{}:{legalVersion,childConsent:true,schoolConsent:v.schoolConsent==='on'}),
      ...(editingPermissions?{ai:v.ai==='on',photo:v.photo==='on',autoDaily:v.autoDaily==='on'}:{}),
      province:v.province,city:v.city,district:v.district,name:v.name.trim(),school:v.school.trim()})
    tab=state.device&&(state.period||state.modelAccess.mode==='personal')?'chat':'subscription';modelPanel=''
    await refresh()
    return
  }
  if(state?.device&&type==='deviceArchive'){
    f.reset()
    await api('agentPrivacy',{action:'archive',confirmed:true,proof:v.proof});return
  }
  if(state?.device&&type==='deviceCredentials'){
    f.reset()
    await api('agentPrivacy',{action:'credentials',previousLogin:state.login,...v})
    await refresh();say('登录信息已保存。');return
  }
  if(type==='enableLearning'){
    await api('setupLearner',{action:'activate',legalVersion,ai:true,photo:v.photo==='on'})
    await refresh()
    say('已同意在线辅导，可在设置中选择服务。')
    return
  }
  if(type==='localProfile'||type==='localCredentials'){
    const security=type==='localCredentials'
    for(const el of f.querySelectorAll('input[type=password]'))el.value=''
    await api('learnerAccount',security?{...v,action:'credentials'}:{...v,action:'profile',schoolConsent:v.schoolConsent==='on',
      previous:Number(f.dataset.grade),grade:Number(v.grade),revision:Number(f.dataset.revision)})
    if(security)remember(v.previousLogin,false)
    close()
    await refresh()
    say(security?'登录信息已保存。':'档案已保存，新提问将使用最新进度。')
    return
  }
  if(type==='privacy'&&state?.center){
    const p=state.center,action=f.dataset.op
    for(const el of f.querySelectorAll('[type=password]'))el.value=''
    if(action==='confirm')declarations(f,v)
    if(action==='profile')Object.assign(v,{areaRevision:p.areaRevision,grade:Number(v.grade),previous:p.grade,schoolConsent:v.schoolConsent==='on'})
    if(action==='schedule'){
      Object.assign(v,{days:fields.getAll('days').map(Number),subjects:fields.getAll('subjects'),subscribe:v.subscribe==='on',personal:v.personal==='on',personalConsent:v.personal==='on'})
      if(!v.subscribe)return say(p.schedule.enabled?'如需停止提醒，请点击取消订阅。':'请先勾选订阅每日站内练习。')
    }
    if(action==='purposes')Object.assign(v,{ai:v.ai==='on',photo:v.photo==='on'})
    if(action==='erase'&&!confirm('确定永久删除学习资料？账号和月卡会保留。'))return
    if(action==='finish'&&!confirm('最终确认后，学习档案和对话将被删除且无法恢复。继续注销吗？'))return
    const out=await api('agentPrivacy',{...v,action,revision:p.revision})
    if(action==='credentials')remember(v.previousLogin,false)
    if(out.closed){remember(p.login,false);clear();announceChange();say('学习号已注销。');return}
    await refresh()
    say(({schedule:'练习安排已保存。',unsubscribe:'已取消每日练习。',generic:'已切换至通用练习。',erase:'学习资料已删除。',request:'已收到申请，可在我的申请中查看进度。',others:'已退出其他设备。',cancel:'申请已撤销。',confirm:'协议已确认。',purposes:'授权选择已保存。'})[action]||'设置已保存。')
    return
  }
  if(type==='modelKey'&&state?.solo){
    const key=v.apiKey.trim()
    f.elements.apiKey.value=''
    const note=f.querySelector('[role=status]')
    note.textContent='正在验证方舟连接…'
    try{await updateModel('save',key)}catch(e){
      note.textContent=state?.device?'未完成保存。已有配置不会被未验证的 Key 替换。':'验证未完成，请检查后重新填写。'
      throw e
    }
    return
  }
  if(type.startsWith('periodic'))return examAction(type,'',f)
  if(type.startsWith('paper'))return paperAction(type,'',f)
  if(type.startsWith('lesson'))return lessonAction(type,'',f)
  v.consent=v.consent==='on'
  const policy=f.querySelector('.legal-checks')
  if(online&&policy&&type==='register'){
    v.legalVersion=policy.dataset.version
    for(const k of ['termsConsent','privacyConsent','childConsent'])v[k]=v[k]==='on'
    v.consent=v.termsConsent&&v.privacyConsent&&['self','guardian'].includes(v.declaredAs)
  }
  if(type==='register'){
    const options=await api('signupOptions')
    if(profileSignup!==!!options.profiles||soloSignup!==!!options.solo||soloSignup&&(keySetup!==!!options.keySetup||officialPlan!==(options.official!==false))){profileSignup=!!options.profiles;soloSignup=!!options.solo;keySetup=!!options.keySetup;officialPlan=options.official!==false;welcome();say('请确认新的学习号开通规则');return}
    if(soloSignup){
      v.solo=true;v.grade=Number(v.grade);v.photoConsent=v.photoConsent==='on'
      v.schoolConsent=v.schoolConsent==='on'
      if(profileSignup){
        if(v.declaredAs==='self')v.ageBand='adult'
        v.paperPermission=v.paperPermission==='on'
      }
    }
    if(options.emailRequired!==needsEmail){
      needsEmail=options.emailRequired;welcome();say('邮箱验证设置已更新，请重新填写');return
    }
    if(needsEmail){
      if(!f.dataset.challenge||f.dataset.sentTo!==v.email.trim().toLowerCase())throw Error('请先为当前邮箱发送验证码')
      v.challenge=f.dataset.challenge
    }
  }
  if(type==='login'&&f.querySelector('#login-error')){
    const error=f.querySelector('#login-error')
    error.hidden=true
    if(v.personalWorkspace==='on'){
      Object.assign(v,{personalWorkspace:true,legalVersion,termsConsent:true,privacyConsent:true,confirmPassword:v.password})
    }
    try{return await account(type,v)}catch(e){
      if(e.status===428&&managed&&!state&&f.isConnected){
        error.textContent=e.message
        error.hidden=false
        if(!f.elements.personalWorkspace)error.insertAdjacentHTML('afterend',
          `<label class="check"><input name="personalWorkspace" type="checkbox" required><span>我已阅读并同意${rulesLink('terms','《用户协议》')}和${rulesLink('privacy','《隐私协议》')}，确认创建个人学习空间。</span></label>`)
        f.elements.personalWorkspace.focus()
        return
      }
      // A rejected sign-in has no expired session. Keep the account and the form.
      if(e.status!==401||state||!f.isConnected)throw e
      const password=f.elements.password
      password.value=''
      password.type='password'
      const reveal=f.querySelector('[data-action=reveal]')
      reveal.setAttribute('aria-pressed','false')
      reveal.setAttribute('aria-label','显示密码')
      error.textContent='账号或密码不匹配，请核对后重试。'+(operatorDestination()?'':online
        ?'当前使用线上账号，本机注册的账号不会自动同步。'
        :'当前使用本机账号，官网账号请在 已配置的公网学习站点 登录。')
      error.hidden=false
      password.setAttribute('aria-describedby',error.id)
      password.focus()
      error.scrollIntoView({block:'nearest'})
      return
    }
  }
  if(['login','register'].includes(type))return account(type,v)
  if(type==='setGrade'){
    await api('setGrade',{previous:state.grade,grade:Number(v.grade)})
    // The student may have selected the shelf in the inner tools navigation.
    const tools=$('#tools')
    if(!tools.hidden&&tools.contentWindow?.location.hash==='#library')tab='library'
    await refresh()
    return
  }
  if(type==='followPractice'){
    const result=await api('followPractice',{version:f.dataset.version,answer:fields.get('answer')})
    await refresh()
    modal(result.ok?'这一步做对了':'一起看这一步',`<p>${esc(result.explanation)}</p>
      <p>这次小练习不计分，原来的复测时间不变。</p>${button('close','完成','primary')}`)
    return
  }
  if(type==='bankCheck')return openPractice(f.dataset.pack,f)
  if(type==='worksheetSubmit'){
    const answers=[...f.querySelectorAll('[data-answer]')].map(el=>({request:el.dataset.request,answer:fields.get('item'+el.dataset.answer)?.trim()}))
    if(answers.some(x=>!x.answer))throw Error('请先完成所有题目')
    const id=f.dataset.id
    await api('worksheetSubmit',{id,answers})
    await refresh();openTask(id);say('整卷已提交，请查看批改结果');return
  }
  if(type==='submit')await sendAnswer(f,type,{answer:v.answer})
}

function paymentModal(title,body){
  modal(title,body,false,true)
}
function rewardText(row){
  const r=row.reward
  if(!r)return ''
  if(r.local)return '+'+r.beans+' 颗学习豆已存入本机'
  if(r.pending)return r.beans+' 颗学习豆待到账，请在本机刷新重试'
  return r.claimed?'已领取 '+r.beans+' 颗学习豆':r.beans+' 颗学习豆待领取'
}
function planText(row){
  if(row.sku==='extra')return '增购席位 · '+row.quantity+' 个孩子'
  return (row.sku==='solo'?offerLabel[row.plan]||'月卡':'家庭套餐')+' · '+(row.days||30)+' 天'
}
function previewSimulation(row){
  paymentModal('确认开通',`<div class="pay-preview">
    <section class="pay-plan"><div><small>本机模拟付款</small><strong>${esc(planText(row))}</strong></div>
      <img src="/kitten.png" alt=""></section>
    <dl><div><dt>套餐价格</dt><dd>¥${yuan(row.amount)}</dd></div>
      <div><dt>实际扣款</dt><dd>¥0.00</dd></div></dl>
    <p>${symbol('lock')}仅模拟开通流程，不会发起真实支付。</p>
    <div class="pay-actions">${button('close','暂不开通','outline')+button('confirmSimulation','确认模拟开通','primary',row.id)}</div>
  </div>`)
}
async function showPaymentResult(order){
  const stamp=state.stamp
  clearTimeout(payTimer)
  if(state.solo)tab='chat'
  await refresh()
  if(!state||state.stamp!==stamp)return
  const row=state.orders?.find(o=>o.id===order)
  if(row?.status!=='granted')return say('正在核对开通状态，请稍后刷新订单。')
  const simulated=row.kind==='sandbox'
  if(!state.solo)return say(simulated?'模拟开通成功':'支付成功，已开通学习权益')
  const settings=state.device&&!state.privacy.ai&&!state.blocked
  paymentModal(simulated?'模拟开通成功':'支付成功',`<div class="pay-result">
    <div class="pay-celebrate"><img src="/kitten.png" alt="小橘">${symbol('check')}</div>
    <h3>${esc(planText(row))} 已开通</h3>
    ${row.reward?`<div class="pay-beans" role="status">${symbol('sparkle')}${rewardText(row)}</div>`:''}
    <p>${simulated?'本次模拟付款，实际扣款为 0 元。':'已支付 ¥'+yuan(row.amount)+'，不会自动续费。'}</p>
    ${settings?'<p>在个人中心开启在线辅导后，就可以提问了。</p>':''}
    ${state.modelAccess?.shared&&state.modelAccess.provider!=='official'?button('useOfficial','使用官方豆包','primary full'):''}
    ${settings?button('nav','去个人中心设置','soft full','privacy'):button('close','回到学习','soft full')}
  </div>`)
}
async function checkout(order){
  const current=state
  const result=await api('checkout',{order})
  if(state!==current)return
  const row=state.orders.find(o=>o.id===order)
  if(!row||row.amount!==result.amount)throw Error('报价已改变，请刷新')
  row.kind='hupijiao'
  paymentModal('微信扫码付款',`<div class="payqr"><strong>¥${yuan(result.amount)}</strong>
    <p>${row.sku==='solo'?offerLabel[row.plan]||'月卡':(row.sku==='extra'?'单独增购':'家庭套餐')+' · '+row.quantity+' 个孩子'} · ${row.days||30} 天</p>
    ${state.device&&passBeans(row.plan)?`<span class="pay-beans">${symbol('sparkle')}付款成功送 ${passBeans(row.plan)} 颗学习豆</span>`:''}
    <img src="${esc(result.qr)}" width="216" height="216" alt="微信付款二维码" referrerpolicy="no-referrer">
    <p role="status">请使用微信扫码，付款成功后自动开通。</p>
    <small>订单号 ${esc(order)}<br>已扣款请勿重复支付。</small>
    ${button('confirmPayment','我已付款，查询结果','primary full',order)}</div>`)
  async function poll(){
    if(!dialog.open||!$('.payqr')||current!==state)return
    const status=$('.payqr [role=status]')
    try{
      const r=await api('paymentStatus',{order})
      if(!status.isConnected||current!==state)return
      if(r.status==='granted'){
        if(!lock)return run(()=>showPaymentResult(order))
        payTimer=setTimeout(poll,1000)
        return
      }
      if(r.status==='paid'){
        $('.payqr img')?.remove()
        status.textContent='已收到付款，正在开通，请勿重复支付。'
      }else if(r.status!=='pending'||Date.now()>=result.expires){
        $('.payqr img')?.remove()
        status.textContent='付款码已过期，请先核对支付结果。未付款可关闭后重新获取。'
        return
      }
    }catch(e){
      if([401,409].includes(e.status)){clear();return}
      status.textContent='正在重新查询付款结果，请勿重复付款。'
    }
    if(status.isConnected)payTimer=setTimeout(poll,3000)
  }
  clearTimeout(payTimer);payTimer=setTimeout(poll,2500)
}
async function showMeal(job){
  const j=state?.readWork?.jobs.find(v=>v.job===job)
  if(!state?.journey||!j||!j.progress.completed)return
  const stamp=state.stamp
  const r=await api('readingReceipt',{job,id:j.id,version:j.version})
  if(state?.stamp!==stamp)return
  const food=state.goods.meal,enough=r.balance>=food.cost
  modal('我的宠物 · 小橘的家',`<div class="cj-meal"><img src="/kitten.png" alt="小橘"><strong>《${esc(j.title)}》已通过 · +${r.delta} 学习豆</strong>
    <p>余额 ${r.balance} 豆。${enough?'一份正餐 '+food.cost+' 豆，喂食后剩 '+(r.balance-food.cost)+' 豆。':'正餐需要 '+food.cost+' 豆，下次再来吧。'}</p>
    <div class="flex">${enough?button('journeyMeal','确认喂食','primary',job):''}${button('close','回学习桌','outline')}</div></div>`)
}
async function click(btn){
  if(btn.dataset.action==='close'&&btn.closest('dialog.rp-dialog'))return userClose()
  if(personal&&btn.dataset.action!=='logout')await personal.save()
  if(btn.dataset.action==='scanPaper')return paperDialog({s:state,api,esc,uid,modal,dialog,button,coach:personal?.coach,close})
  if(btn.dataset.action==='nbSubject'&&!state.owner&&state.notebook){
    const book=btn.closest('[data-notebook]')
    const subject=btn.dataset.value
    if(!book||!['全部','语文','数学','英语'].includes(subject))return
    const slot=book.parentElement
    book.outerHTML=notebookPanel(state.notebook,false,esc,button,!!state.solo,subject)
    slot.querySelector('.nb-subjects [aria-pressed=true]')?.focus({preventScroll:true})
    return
  }
  if(btn.dataset.action==='nbTeach'&&!state.owner&&state.agent?.enabled){
    const row=state.notebook?.entries.find(x=>[x.ref,x.index,x.part,x.revision].join('/')===btn.dataset.value)
    if(!row?.prompt)return say('请刷新错题记录。')
    tab='chat';autoOpen=false
    return refresh(false,{student:state.actor,grade:state.grade,row:{subject:row.subject||'数学',prompt:row.prompt,answer:row.answer||''}})
  }
  if(state?.solo&&['nbPass','nbMiss'].includes(btn.dataset.action)){
    const [ref,i,part,revision]=btn.dataset.value.split('/')
    const input=btn.closest('.nb-edit').querySelector('input'),reason=input.value.trim()
    if(!reason){input.focus();say('请先写下理由。');return}
    await api('agentSelfCheck',{ref,index:Number(i),part,revision:Number(revision),request:uid(),reason,verdict:btn.dataset.action==='nbPass'?'pass':'miss'})
    await refresh();say('已更新原卷记录，不计入独立答对次数。');return
  }
  const deskActions={deskBank:'bank',deskAsk:'newTalk',deskExam:'periodicHome',deskReview:'reviewItem',deskFolder:'paperFolder',deskTask:'task'}
  const k=deskActions[btn.dataset.action]??btn.dataset.action,v=btn.dataset.value,form=btn.closest('form')
  if(['guideStart','guideReply','guidePhrase','guideBack','guideCloud','guideDifferent'].includes(k)&&state?.teacherPrep&&!state.owner){
    const active=state
    const {guideAction}=await import('/teacher.mjs')
    if(active===state&&btn.isConnected)return guideAction(btn,{api,button,esc,uid})
    return
  }
  if((k==='skillOpen'||k==='skillPick')&&state?.gradePractice&&!state.owner){
    const active=state
    const {skillAction}=await import('/grade-desk.mjs')
    if(active===state&&btn.isConnected)return skillAction(btn,{api,button,esc,uid})
    return
  }
  if(k==='localCenter'){
    const active=state
    const profile=await api('learnerAccount',{action:'read'})
    if(active!==state)return
    const overview=await learnerOverview(active)
    if(active!==state)return
    return modal('学习中心',localCenter(profile,{esc,grades,submit,overview}))
  }
  if(k==='deviceStorage'&&state?.device){
    if(v==='import'){
      const file=document.createElement('input')
      file.type='file';file.accept='.json'
      file.onchange=()=>run(async()=>{if(file.files[0]){await api('deviceFiles',{action:v,file:file.files[0]});await refresh()}})
      file.click();return
    }
    try{await api('deviceFiles',{action:v})}catch(e){if(e.name==='AbortError')return;throw e}
    if(v!=='export')await refresh()
    return
  }
  if(k==='grade')return chooseGrade()
  if(k.startsWith('grade')&&state?.gradePractice){
    if(k==='gradeHome'){
      if(handleGrade&&btn.closest('.grade-switch')&&btn.classList.contains('selected'))return
      const active=state
      const {gradeDesk}=await import('/grade-desk.mjs')
      if(active!==state)return
      handleGrade=gradeDesk({api,modal,button,esc,grade,uid,state,dialog,refresh,paperAction,say})
    }
    return handleGrade?.(k,v)
  }
  if(k==='reveal'){
    const field=form.elements.password,show=field.type==='password'
    field.type=show?'text':'password'
    btn.setAttribute('aria-pressed',String(show))
    btn.setAttribute('aria-label',show?'隐藏密码':'显示密码')
    return
  }
  if(state?.journey?.lock&&(['newTalk','askTeacher','grade','readHard'].includes(k)||k==='nav'&&['chat','island'].includes(v)))
    return say('还有独立复测没交。请回到学习桌继续，可以在原文中改为普通练习。')
  if(k==='journeyMeal'&&state?.journey){
    btn.dataset.request??=uid()
    await api('buy',{product:'meal',request:btn.dataset.request})
    await refresh()
    return say('小橘收到正餐啦！还剩 '+wallet(state.actor).beans+' 学习豆')
  }
  if(k==='fixedStop'){disposeAudio();return}
  if(k==='fixedAudio'){
    const bar=btn.closest('.lesson-sound')
    playLesson(api,bar,'talkClip',JSON.parse(v),message=>{bar.querySelector('small').textContent=message})
    return
  }
  if(k==='newTalk'&&state?.agent?.enabled){startFresh=true;tab='chat';return refresh()}
  if(k==='newTalk'||k==='askTeacher'){disposeAudio();return classroomAction(k,form)}
  if(k.startsWith('periodic'))return examAction(k,v,form)
  if(k==='followPractice'){
    const step=await api(k,{version:v})
    if(!step.ask)return refresh()
    modal('换个情境试试',`<form class="turn stack" data-form="followPractice" data-version="${esc(step.version)}">
      <small>只练这一步 · 不计分</small><strong>${esc(step.ask)}</strong>
      ${step.choices?step.choices.map((choice,i)=>`<label class="check"><input type="radio" required name="answer" value="${i}">${esc(choice)}</label>`).join(''):numericInput('answer')}
      ${submit('看看结果')}</form>`)
    return
  }
  if(k==='followOpen'||k==='deskFocus'||k==='followHelp'){
    const expected=state?.follow?.focus
    await refresh()
    const focus=state?.follow?.focus
    if(!focus?.actionable||focus.id!==v||focus.index!==expected?.index||focus.mode!==expected?.mode)return say('进度已更新')
    openTask(v)
    const item=document.querySelector(`dialog[open] .turn[data-index="${focus.index}"][data-repeat="${focus.mode==='due'}"]`)
    item?.scrollIntoView({block:'start'})
    if(k==='followHelp'&&item&&focus.mode!=='due'){
      const hint=item.querySelector('[data-action="stepHint"],[data-action="tutorAsk"]')
      if(hint&&confirm('看一步提示会记录为辅助作答，不扣学习豆。现在看吗？'))return click(hint)
    }
    return
  }
  if(k==='followSkip'){
    if(form?.elements.answer?.value?.trim()&&!confirm('原题会保留，尚未提交的输入会清除。今天到这里吗？'))return
    await api(k);return refresh()
  }
  if(k.startsWith('coach'))return coaching().act(k,v,form)
  if(k.startsWith('paper'))return paperAction(k,v,form)
  if(k.startsWith('lesson'))return lessonAction(k,v,form)
  if(k==='fold'){
    const small=document.body.classList.toggle('compact')
    btn.setAttribute('aria-expanded',String(!small))
    return
  }
  if(k.startsWith('tutor')&&form?.classList.contains('turn'))return cardStep(k,v,form)
  if(k.startsWith('tutor'))return tutorAction(k,v)
  if(online&&k==='checkout'){
    if(state?.modelAccess?.shared){
      const current=state
      const {status}=await api('paymentStatus',{order:v})
      if(current!==state)return
      if(status==='granted')return showPaymentResult(v)
      if(status!=='pending')return refresh()
    }
    return checkout(v)
  }
  if(online&&k==='confirmPayment'){
    const current=state
    const {status}=await api('paymentStatus',{order:v})
    if(current!==state||!btn.isConnected)return
    if(status==='granted')return showPaymentResult(v)
    if(status==='paid'){
      $('.payqr img')?.remove()
      $('.payqr [role=status]').textContent='已收到付款，正在开通，请勿重复支付。'
      return
    }
    if($('.payqr [role=status]'))$('.payqr [role=status]').textContent='暂未确认到账。如已扣款，请勿重复支付。'
    return
  }
  if(k==='pickLogin'){
    form.elements.login.value=v
    form.elements.password.value='';form.elements.password.focus()
    return
  }
  if(k==='forget'){
    try{localStorage.removeItem('island-trusted-logins')}catch{}
    return welcome()
  }
  if(k==='requestCode')return requestCode(form,btn)
  if(k==='screen')return screen===v?undefined:selectTab(v)
  if(k==='demo'||k==='logout'||k==='switch'||k==='persona'){
    if(k==='logout'&&state.demo&&!confirm('退出后无法再次打开这个示例家庭。确定退出吗？'))return
    if(k==='persona'&&state.actor===v)return
    return account(k,{actor:v,space:v})
  }
  if(k==='nav'&&v==='island'&&!state.owner&&(state.solo||state.native)){
    return petWindow()
  }
  if(k==='classicIsland'&&state.native&&!state.owner&&[4,7].includes(state.grade)&&!state.journey?.lock){
    close();tab='island';return refresh()
  }
  if(k==='edition'&&state.center){
    const prior=await api('agentPrivacy',{action:'edition',edition:v})
    return modal('协议记录 · '+v,`<div class="pc-document">${esc(prior.text)}</div>`,true)
  }
  if(k==='useOfficial'&&state?.modelAccess?.shared)return activateShared({provider:'official'})
  if(k==='modelPanel'&&state?.solo){
    if(!['official','personal'].includes(v))return
    modelPanel=v
    individualDesk(state)
    if(state.modelAccess?.shared){
      app.querySelector('.model-option[aria-pressed=true]')?.focus({preventScroll:true})
      if(v==='personal')openPersonalDialog(state.modelAccess)
    }
    return
  }
  if(k==='editKey'&&state?.device){
    const m=state.modelAccess
    modal(m.configured?'更换方舟 Key':'配置方舟 Key',`<div class="key-dialog">${keyEditor(m,true)}</div>`)
    return
  }
  if(k==='deleteKey'&&state?.device&&dialog.open&&btn.closest('.key-delete'))return updateModel('remove')
  if(k==='setModel'&&state.solo){
    if(state.device&&v==='remove'){
      modal('删除本机方舟 Key？',`<div class="key-delete"><p>只删除此学习号在当前浏览器中保存的 Key。方舟上的密钥仍然有效。</p>
        <p>${state.period?'后续使用官方套餐额度。':'再次使用 AI 需要配置 Key 或开通套餐。'}</p>
        <div class="pay-actions">${button('close','取消','outline')+button('deleteKey','确认删除','danger outline')}</div></div>`)
      return
    }
    const note=v==='remove'?'移除已保存的 Key？'+(state.period?'之后使用官方额度。':'需开通套餐或重新配置才能继续使用 AI。'):
      v==='official'?'切换到官方服务？'+(state.device?'个人 Key 仍会加密保存在本机。':'个人 Key 会保留。')+(state.period?'之后使用月卡额度。':'需购买套餐才能继续使用 AI。'):
      '验证并切换到自己的 Key？验证会发出一条极短测试请求，后续调用由方舟直接计费。'
    if(confirm(note))return updateModel(v)
    return
  }
  if(k==='soloOrder'&&state.solo){
    const plan=app.querySelector('.plan-card input:checked')?.value
    const item=state.offers.find(i=>i.plan===plan)
    if(!item)throw Error('请选择套餐。')
    if(localPreview){
      paymentModal('付款码预览 · 不收款',modelFlow.previewCard(item))
      modelFlow.bindPreview(dialog,item,close)
      return
    }
    btn.dataset.request??=uid()
    const request=btn.dataset.request
    for(const input of app.querySelectorAll('.plan-card input'))input.disabled=true
    try{
      if(state.setup==='services')await api('setupLearner',{action:'activate',legalVersion,ai:true,photo:!!app.querySelector('.access-line input')?.checked})
      const o=await api('order',{sku:'solo',quantity:1,request,amount:item.amount,plan:item.plan,revision:item.revision})
      await refresh()
      if(online&&state?.orders?.some(x=>x.id===o.id&&x.status==='pending'))await checkout(o.id)
    }catch(e){
      if(state&&e.status!==401&&!e.stale)await refresh()
      throw e
    }finally{
      for(const input of app.querySelectorAll('.plan-card input'))input.disabled=false
    }
    return
  }
  if(k==='nav'){
    autoOpen=false;toast.hidden=true;tab=v;taskFilter='全部'
    await refresh()
    if(btn.hasAttribute('data-focus-schedule')){
      const section=app.querySelector('.pc-schedule')
      if(section){
        const detail=section.querySelector('details')
        if(detail&&!state.subscribed)detail.open=true
        section.scrollIntoView({block:'start'})
        detail?.querySelector('summary')?.focus({preventScroll:true})
      }
    }
    return
  }
  if(k==='filter'){taskFilter=v;return dashboard()}
  if(k==='close')return userClose()
  if(k==='retryAnswer')return resumeAnswer()
  if(k==='refresh')return refresh()
  if(k==='bank')return practiceShelf()
  if(k==='bankFilter')return btn.getAttribute('aria-pressed')==='true'?undefined:practiceShelf(Number(v[0]),v.slice(1))
  if(k==='bankOpen')return openPractice(v,null,btn.dataset.revision)
  if(k==='reviewItem'){
    const [id,index]=v.split(':')
    await refresh()
    const item=state?.tasks.find(t=>t.id===id)
    if(!item)return say('作业状态已更新')
    openTask(id)
    const repeat=!!item.questions[index]?.repeat
    const field=dialog.querySelector(`form.turn[data-index="${index}"][data-repeat="${repeat}"]`)
    field?.scrollIntoView({block:'center'})
    return
  }
  if(k==='task'){
    if(state.practiceScope)await refresh()
    return openTask(v)
  }
  if(k==='stepHint'){
    const r=await api(k,turnData(form))
    if(!form.isConnected)return
    let box=form.querySelector('.quick-hint')
    if(!box){
      box=document.createElement('div');box.className='hint quick-hint';box.setAttribute('role','status')
      btn.parentElement.before(box)
    }
    coaching().showHint(box,r)
    box.scrollIntoView({block:'nearest'})
    btn.disabled=true
    return
  }
  if(k==='help')return sendAnswer(form,k)
  if(k==='appeal'||k==='contestReview'){
    const feedback=prompt('请说明希望复核的原因')
    if(feedback)return sendAnswer(form,'appeal',{feedback,...(k==='contestReview'?{repeat:true,previous:v}:{})})
    return
  }
  if(k==='listen'){
    const utterance=new SpeechSynthesisUtterance(form.querySelector('.prompt').textContent.replace(/[^a-zA-Z ,.'?!]/g,' '))
    const voice=speechSynthesis.getVoices().find(v=>v.localService&&v.lang.startsWith('en'))
    if(!voice)return say('设备暂未提供本地英语语音，请先朗读再输入答案。')
    utterance.voice=voice;utterance.lang=voice.lang;speechSynthesis.cancel();speechSynthesis.speak(utterance);return
  }
  if(k==='export'){
    const doc=await api('export'),link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:'application/json'}))
    link.download='知伴-AI私教练习记录.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000);return
  }
  if(k==='wave'){(dialog.querySelector('.home .kitten')||document.querySelector('.home .kitten'))?.animate([{transform:'rotate(0)'},{transform:'rotate(15deg)'},{transform:'rotate(-15deg)'},{transform:'rotate(0)'}],{duration:700});return}
  if(k==='simulate'||k==='confirmSimulation'){
    const order=state.orders?.find(o=>o.id===v)
    if(online||order?.kind!=='sandbox'||order.status!=='pending')throw Error('请刷新并核对待付款订单。')
    if(k==='simulate')return previewSimulation(order)
    if(!dialog.open||!btn.closest('.pay-preview'))return
    btn.disabled=true
    try{
      await api('simulate',{order:v,amount:order.amount})
      await showPaymentResult(v)
    }finally{btn.disabled=false}
    return
  }
  if(k==='buy'){
    if(!confirm('花 '+state.goods[v].cost+' 学习豆购买'+state.goods[v].name+'？'))return
    btn.dataset.request??=uid()
    const shopping=dialog.open&&!!dialog.querySelector('.home')
    await api(state.solo?'agentPet':'buy',{order:v,id:v,product:v,request:btn.dataset.request});await refresh()
    if(shopping&&state&&!state.owner&&!state.agent?.exam)return petWindow()
    say('小橘收到啦！')
  }
}
async function run(fn){
  if(lock)return
  lock=true
  document.body.setAttribute('aria-busy','true')
  try{await fn()}catch(e){
    if(e.stale)return
    if(e.status===401||e.message.includes('账号已切换'))clear()
    else if((state?.practiceScope||recovery)&&[403,404,409].includes(e.status)&&dialog.open){
      close()
      await refresh().catch(()=>clear())
    }
    const text=e.status===401?'登录已过期，请重新登录查看作业进度。':e instanceof TypeError?'连接异常，请刷新后确认保存状态。':e.message
    if(dialog.open){
      let msg=dialog.querySelector('.error')
      if(!msg){msg=document.createElement('div');msg.className='error';dialog.append(msg)}
      msg.textContent=text;msg.scrollIntoView({block:'nearest'})
    }else say(text)
  }finally{lock=false;document.body.removeAttribute('aria-busy')}
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-action]')
  if(btn)run(()=>click(btn))
})
document.addEventListener('submit',e=>{e.preventDefault();run(()=>doSubmit(e.target))})
function openTool(key){
  if(!state?.native||state.owner||!['chat','island'].includes(key))return false
  const frame=$('#tools')
  if(!frame.hasAttribute('src'))frame.src='/family/tools#'+key
  else frame.contentWindow.location.hash=key
  return true
}
window.addEventListener('message',e=>{
  if(e.origin!==location.origin||e.source!==$('#tools').contentWindow)return
  if(e.data==='family-logout')run(()=>account('logout',{}))
  if(e.data==='family-expired')run(async()=>{await account('logout',{});say('会话已过期，请重新登录')})
})
async function acceptFragment(){
  const path=location.pathname,fragment=location.hash
  if(fragment)history.replaceState(null,'',path+location.search)
  const key=fragment.slice(1)
  if(['chat','reading','library','practice','island'].includes(key))requestedTool=tab=key
  await refresh()
  if(state)requestedTool=null
  else if(key==='register'&&path==='/'&&!operatorDestination()&&screen==='login')await selectTab('register')
}
window.addEventListener('hashchange',()=>run(acceptFragment))
run(acceptFragment)

// Keep the focused control inside the visible part of a modal on touch keyboards.
if(window.visualViewport&&window.matchMedia('(any-pointer:coarse)').matches){
  const viewport=window.visualViewport
  let frame
  function fitTouchViewport(){
    cancelAnimationFrame(frame)
    frame=requestAnimationFrame(()=>{
      if(viewport.scale!==1)return
      const style=document.documentElement.style
      style.setProperty('--visible-height',Math.floor(viewport.height)+'px')
      style.setProperty('--visible-top',Math.floor(viewport.offsetTop)+'px')
      const field=document.activeElement
      if(!field?.matches('input,textarea,select'))return
      const box=field.getBoundingClientRect(),parent=field.closest('dialog')
      const bounds=parent?.getBoundingClientRect()
      const top=(bounds?.top??viewport.offsetTop)+(parent?.querySelector('.dialogtop')?.offsetHeight??0)
      const bottom=bounds?.bottom??viewport.offsetTop+viewport.height
      if(box.bottom>bottom-10||box.top<top+10)field.scrollIntoView({block:'center',inline:'nearest'})
    })
  }
  viewport.addEventListener('resize',fitTouchViewport)
  document.addEventListener('focusin',fitTouchViewport)
  window.addEventListener('pageshow',fitTouchViewport)
  fitTouchViewport()
}

async function updateModel(action,key){
  const result=await api('agentModel',{action,confirmed:true,revision:state.modelAccess.revision,...(action==='save'?{key}:{})})
  modelPanel=result.mode
  if(state.device&&tab==='privacy'&&app.querySelector('.device-key')){
    state.modelAccess=result
    close()
    app.querySelector('.device-key').outerHTML=keySettings(result)
    say(action==='remove'?'已删除本机方舟 Key':'方舟 Key 已加密保存并启用')
    return
  }
  tab=result.mode==='personal'&&action!=='remove'?'chat':'subscription'
  await refresh()
  say(action==='remove'?'已移除个人 Key':result.mode==='personal'?'已连接个人 Key，由方舟计费':'已切换到官方服务')
}
function modelChoice(s,view){
  const choice=s.modelAccess
  if(!choice?.available&&!choice?.configured)return ''
  if(choice.shared)return modelFlow.switcher(view)
  const own=choice.mode==='personal'
  return `<div class="key-switch" role="group" aria-label="选择 AI 服务">
    ${[['official','官方套餐'],['personal','自带方舟 Key']].map(([id,label])=>
      `<button type="button" data-action="modelPanel" data-value="${id}" aria-pressed="${view===id}">${label}</button>`).join('')}
    </div>${own?'<p class="key-status">个人 Key 使用中 · 方舟计费</p>':''}`
}
function keyNotice(){
  return `<aside class="key-safety" id="key-safety">${symbol('lock')}<div>
    <strong>仅在这台设备的当前浏览器加密保存</strong>
    <p>刷新或退出后仍保留，同一学习号再登录即可使用。不会同步到其他设备，也不写入学习备份。</p>
    <p>验证和调用时，本站临时转发 Key 给火山方舟，本站服务器不保存。请勿在公共设备保存。清除站点数据后需重新填写。</p>
  </div></aside>`
}
function keyEditor(m,local){
  return `${local?keyNotice():''}<form data-form="modelKey" autocomplete="off">
    <label>${m.configured?'更换':'填写'}方舟 API Key<input type="password" name="apiKey" ${local?'aria-describedby="key-safety" ':''}required minlength="20" maxlength="256" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="请粘贴 API Key"></label>
    <small>${local?'':'密钥在服务端加密保存，只显示末四位。'}请勿填写登录密码或 SSH 私钥。</small>
    <label class="check"><input type="checkbox" required name="allowKey">我已知晓验证会向方舟发送一条简短测试请求，可能产生少量费用。</label>
    <button type="submit" class="primary">${local?'验证、保存并启用':'验证并启用'}</button><p role="status"></p>
  </form>`
}
function keySummary(m){
  if(m.error)return '<strong role="alert">'+esc(m.error)+'</strong>'
  return `<strong>${m.mode==='personal'?'正在使用':'本机已保存'} · •••• ${esc(m.hint)}</strong>`
}
async function activateShared(data){
  const before=state
  await modelFlow.selectModel(data,before.stamp)
  if(before!==state)return
  // Keep the success dialog over the old chat until refresh mounts the new model.
  modelPanel=''
  tab='chat'
  await refresh()
  if(state?.stamp===before.stamp)say(data.provider==='official'?'已启用官方豆包':'个人模型已验证并启用')
}
function openPersonalDialog(current){
  modal('配置个人 API Key',`<form class="key-fields" data-form="personalKey" autocomplete="off">
    ${modelFlow.keyFields()}
    <div class="key-error" role="status"></div>
    <div class="key-actions">
      <a href="/account?from=desk#personal">跳过，去设置页</a>
      <button type="submit" class="primary">验证并使用</button>
    </div>
  </form>`)
  dialog.classList.add('personal-dialog')
  dialog.querySelector('.dialogtop h2').id='key-dialog-title'
  dialog.setAttribute('aria-labelledby','key-dialog-title')
  dialog.querySelector('.close').setAttribute('aria-label','关闭')
  const form=dialog.querySelector('form')
  modelFlow.bindKeyFields(form,current)
  form.elements.key.focus({preventScroll:true})
}
function sharedSettings(m,active){
  const own=m.mode==='personal'
  return `<section class="device-key"><h2>模型设置</h2>
    <p>${own?'当前使用个人模型 · '+esc(m.model):active&&m.official?'官方豆包 · 权益生效中':'可订阅官方豆包，也可以使用自己的 API Key。'}</p>
    <a class="work-link" href="/account?from=desk">管理模型与订阅 →</a>
    <a class="work-link" href="/chat">进入 AI 工作台 →</a></section>`
}
function personalBranch(m){
  const own=m.mode==='personal'
  return `<div class="personal-branch">
    <h2>${own?'个人模型已启用':'使用自己的模型'}</h2>
    <p>${own?'当前模型 · '+esc(m.model):'支持豆包、通义千问、DeepSeek 和 OpenAI。用量由所选服务商计费。'}</p>
    <div class="flex">${button('modelPanel',own?'更换 API Key':'填写 API Key','primary','personal')}
    <a class="work-link" href="/account?from=desk#personal">${own?'管理模型':'跳过，去设置页'} →</a></div>
  </div>`
}
function keySettings(m,active){
  if(m.shared)return sharedSettings(m,active)
  return `<section class="device-key">
    <h2>自带方舟 Key</h2>
    ${m.configured?keySummary(m):'<p>未配置，可使用自己的方舟账号付费。</p>'}
    <small>只保存在当前浏览器，退出后仍保留。更换或删除仅对本机生效。</small>
    <div class="flex">${button('editKey',m.configured?'更换 Key':'配置 Key','soft')}
    ${m.configured?button('setModel','删除 Key','text danger','remove'):''}</div>
  </section>`
}
function personalSetup(s){
  const m=s.modelAccess
  return `<h1>使用自己的 API Key</h1>
    <p>火山方舟 · 豆包 Seed 2.0 Mini</p>
    <p>无需购买套餐。对话、拍题、出题和验题由方舟直接计费。连接失败不会使用官方额度。${s.period?'已购套餐仍按原日期到期。':''}</p>
    ${m.configured?`<div class="key-managed">${s.device?keySummary(m):`<strong>已保存 · •••• ${esc(m.hint)}</strong>`}<div class="flex">${m.mode!=='personal'&&m.available&&!m.error?button('setModel','验证并启用','soft','personal'):''}${button('setModel',s.device?'删除 Key':'移除密钥','text','remove')}</div></div>`:''}
    ${m.available?keyEditor(m,s.device):'<p>当前部署无法读取个人密钥，请联系维护者。</p>'}`
}
function deviceFiles(s){
  return `<section class="device-files"><h2>本机学习资料</h2>
    <p>${s.locationName?'文件夹 · '+esc(s.locationName)+'<br>'+esc(s.localFile):'保存在当前浏览器。清除站点数据或使用无痕窗口，可能丢失资料。'}</p>
    <small>拍题选区、视频选帧、试卷及错题按北京时间归档。选择目录后分为账号 / 年 / 月 / 日，根目录 JSON 是索引和个人档案。迁移请用完整导出。请勿选择共享或云同步目录。</small>
    <div class="flex">${s.localError?button('deviceStorage','重新授权','soft','allow'):button('deviceStorage','导出本机资料','soft','export')}
      ${window.showDirectoryPicker?button('deviceStorage',s.locationName?'更换目录':'选择保存目录','outline','select'):'<small>此浏览器不支持直接选择目录，请使用导出。</small>'}
      ${s.locationName?'<small>更换目录后原文件保留，请自行管理副本。</small>':''}
      ${s.localError?'':button('deviceStorage','恢复备份','text','import')}
      ${button('deviceStorage',s.localError?'断开已失效的目录':'清除本机资料','text','clear')}</div>
    ${s.legacy?`<details><summary>导出旧版只读资料</summary>
    <form data-form="deviceArchive"><label>请验证密码（设置过监护密码时使用监护密码）<input required type="password" name="proof" autocomplete="off"></label>
    <small>下载旧档案、对话、练习和识别记录。保留原存档，下载文件仅供查阅。</small>${submit('下载历史存档')}</form></details>`:''}
  </section>`
}
function deviceCenter(s){
  const start=`<div class="landing dt-onboard dt-complete device-center">
    <header>${brand}<div class="flex">${themeControl()}${button('logout','退出','text')}</div></header>`
  if(s.localError)return `${start}<main class="entry"><h1>恢复本机资料</h1>
    <p role="alert">${esc(s.localError)}</p>
    <div class="flex">${button('deviceStorage','重新授权','primary','allow')+button('deviceStorage','断开已失效的目录','text','clear')}</div>
    </main></div>`
  if(!s.grade)return `${start}<main class="entry device-intro">
    ${onboardSteps(2)}<h1>完善信息</h1>
    <p>选好年级和地区，老师就能按进度出题。姓名和学校可以留空。</p>
    <form data-form="completeProfile">
      ${profileForm(null,esc,grades,true,true)}
      <small>${symbol('lock')}资料只保存在本机，可在个人中心修改。</small>
      ${submit('提交完善信息')}
    </form>
    </main></div>`
  return `${start}<main class="entry"><h1>个人中心</h1>
    <p>账号 · ${esc(s.login)}　资料只保存在这台设备上。</p>
    <nav class="flex">${button('nav','家庭教师','soft','chat')+button('nav','服务设置','text','subscription')}</nav>
      <form data-form="completeProfile">
        ${profileForm(s.localProfile,esc,grades,true,true)}
        <div class="dt-notice">请监护人阅读${rulesLink('children','《儿童个人信息保护规则》')}。保存档案不会发送资料。在线辅导时将本次问题、必要上下文、年级和进度经本站转发给所选模型服务商。学习桌资料保存在本机，工作台对话和文件保存在服务器。</div>
        ${s.blocked?'<p>隐私申请处理中，暂停在线辅导。</p>':`
          <label class="check"><input name="ai" type="checkbox" ${s.privacy.ai?'checked':''}>开启在线辅导</label>
          <label class="check"><input name="photo" type="checkbox" ${s.privacy.photo?'checked':''}>允许拍题和视频选帧，预览确认后才发送选区</label>
          ${navigator.locks?`<label class="check"><input name="autoDaily" type="checkbox" ${s.autoDaily?'checked':''}>每日自动出卷 · 本机</label>
          <small>每天首次打开学习对话时自动生成并验题，使用两次 AI 调用，${s.modelAccess.mode==='personal'?'由个人模型服务商计费':'消耗官方套餐额度'}。发送年级、进度和待复习考点，不自动上传图片或聊天记录。有未完成的随堂测验时先续答。可随时关闭，更换模型、切换保存目录或恢复备份后需重新开启。</small>`:'<small>此浏览器不支持自动出卷，可在今日练习中手动生成。</small>'}`}
        ${submit('保存更改')}
      </form>
      ${keySettings(s.modelAccess,!!s.period)}
      ${deviceFiles(s)}
      <details><summary>修改账号或密码</summary><form data-form="deviceCredentials">
      <label>登录账号<input name="newLogin" required minlength="3" maxlength="32" value="${esc(s.login)}"></label>
      <label>当前密码（设置过监护密码时使用监护密码）<input type="password" name="proof" autocomplete="current-password" required></label>
      <label>新密码（不改请留空）<input name="newPassword" type="password" minlength="6" maxlength="128" autocomplete="new-password"></label>${submit('保存登录信息')}</form></details>
      <small>申请注销、限制使用或处理旧版信息，请联系 ${'__TEACHER_CONTACT__'||'部署管理员'}。</small>
      ${rulesLinks()}</main></div>`
}
function finishRegistration(){
  return `<div class="landing dt-onboard dt-complete">
    <header>${brand}<div class="flex">${themeControl()}${button('logout','退出','text')}</div></header>
    <main class="entry">
      <h1>完善信息</h1>
      <p>请选择孩子所在的地区和年级，用来匹配学习进度。</p>
      <form data-form="completeProfile">
        ${profileForm(null,esc,grades,true)}
        <div class="dt-notice">请监护人阅读${rulesLink('children','《儿童个人信息保护规则》')}。点击下方按钮，即同意保存以上学习资料。在线辅导和拍题可在设置中单独开启。</div>
        ${submit('同意并保存')}
      </form>
    </main>
  </div>`
}
const offerLabel={trial:'试用',month:'月卡',year:'年卡',custom:'指定日期权益'}
function onlineConsent(){
  return `<div class="access-line">
    <small>请监护人确认允许所选模型服务商处理提问和学习上下文，用于讲解、出题。${rulesLink('privacy','隐私协议')}</small>
    <label class="check"><input type="checkbox" name="photo"><span>同时开启拍题（选填），预览确认后发送给所选模型服务商并保存识别结果。</span></label>
  </div>`
}
function enableLearning(){
  return `<form data-form="enableLearning" class="dt-access">${onlineConsent()}${submit('同意开启 AI 辅导')}</form>`
}
function paymentLabel(s,item){
  if(s.modelAccess?.shared)return modelFlow.confirmLabel(item,localPreview)
  const action=online?'获取微信付款码':'模拟开通'
  return (s.setup==='services'?'同意并':'')+action+' ¥'+yuan(item.amount)
}
function packages(s,date,pending){
  const m=s.modelAccess,active=!!s.period,onboarding=s.setup==='services'
  const {aiPolicy:p,aiBalance:balance}=s
  const items=m?.shared?s.offers.filter(i=>['month','year'].includes(i.plan)):s.offers??[]
  const selected=(m?.shared&&items.find(i=>i.plan===selectedPass))||items.find(i=>i.plan==='month')||items[0]
  const cost=i=>Math.max(1,Math.floor((p.standard??p.cycle)*i.percent/100))
  const info=i=>i.plan==='trial'?`仅限新客 · ${cost(i)} 点`:i.plan==='year'?`12 期 × ${cost(i)} 点`:`每期 ${cost(i)} 点`
  const monthly=items.find(i=>i.plan==='month')
  const benefit=i=>{
    if(i.plan==='year'){
      const diff=monthly?.amount*12-i.amount
      return '折合每期 ¥'+yuan(Math.round(i.amount/12))+(diff>0&&i.percent===monthly.percent?' · 比 12 张月卡省 ¥'+yuan(diff):'')
    }
    return i.plan==='month'?'先用一个月，按需续费':'限首次购买'
  }
  const choice=items.map(i=>`<label class="plan-card">
    <input name="plan" type="radio" value="${i.plan}" ${i===selected?'checked':''}>
    <span class="plan-name">${offerLabel[i.plan]}<small>${i.days} 天</small></span>
    <strong><i>¥</i>${yuan(i.amount)}</strong>
    <small>${info(i)}</small><span class="plan-note">${benefit(i)}</span>
    ${online&&s.device&&passBeans(i.plan)?`<span class="plan-award">送 ${passBeans(i.plan)} 颗学习豆</span>`:''}
  </label>`).join('')
  const through=end=>date(s.gifts?.some(g=>g.plan==='custom'&&g.ends===end)?end-1:end)
  const status=active?`<div class="current-pass"><b>${offerLabel[p.plan??'month']} · ${through(Math.max(s.period.ends,s.nextBase??0))} 到期</b>
    ${balance?`<span>本期剩余 ${balance.cycle}% · 今日剩余 ${balance.day}% · 今天已调用 ${balance.calls} 次</span>`:''}
    ${p.count>1?`<span>第 ${p.number} / ${p.count} 期，本期至 ${through(p.until)}</span>`:''}</div>`:''
  let controls=''
  if(s.privacy?.closing)controls='注销申请处理中'
  else if(m?.official===false&&!localPreview)controls='当前未配置官方服务'
  else if(!m?.shared&&m?.mode==='personal')controls=button('setModel','切换到官方服务','primary','official')
  else if(localPreview&&pending)controls='<p>本机不能处理线上待付款订单，请登录原下单站点核对支付进度。</p>'
  else if(pending){
    controls=`<div class="solo-buy"><div>${offerLabel[pending.plan]||'月卡'} · ${pending.days||30} 天　<strong>¥${yuan(pending.amount)}</strong></div>
      ${pending.status==='paid'?button('refresh','已付款，刷新状态','soft'):button(online?'checkout':'simulate',online?'继续微信付款':'模拟付款并开通','primary',pending.id)}</div>`+
      (pending.status==='pending'&&pending.kind!=='hupijiao'?button('cancelOrder','取消待付款订单','text',pending.id):'')
  }else if(!selected)controls='<p>当前暂无在售套餐。</p>'
  else controls=`<div class="solo-buy">${button('soloOrder',paymentLabel(s,selected),'primary full')}</div>`
  const choosing=selected&&!pending&&(localPreview||m?.official!==false)&&!s.privacy?.closing
  const gifts=s.gifts?.map(g=>`<p>运营赠送 · ${offerLabel[g.plan]}　${date(g.starts)} 至 ${through(g.ends)}</p>`).join('')??''
  if(active&&onboarding&&gifts)return `<h1>已获赠学习权益</h1>${gifts}<p>无需付款。请确认在线辅导授权后开始学习。</p>${enableLearning()}`
  const head=m?.shared?`<h2 class="pass-caption">${pending?'待处理订单':active?'续订官方套餐':'选择订阅套餐'}</h2>`:`<div id="official-plans" class="dt-pass-head"><div><h1>${active?'续费学习服务':'选择学习套餐'}</h1><p>遇到难题先问一步，学完换一道题再试。</p></div><img src="/kitten.png" alt=""></div>
    ${!active&&!pending?`<div class="learn-perks"><span>${symbol('chat')} 逐步讲解</span><span>${symbol('memory')} 错题重练</span><span>${symbol('sparkle')} 随堂测验</span></div>`:''}
    `
  return `${m?.shared&&active&&m.official&&m.provider!=='official'?`<div class="use-included">已有订阅权益，无需重复购买。${button('useOfficial','使用官方豆包','soft')}</div>`:''}
    ${head}${status}${gifts}
    ${choosing?`<div class="plan-grid" role="radiogroup" aria-label="学习套餐">${choice}</div>
    <div class="plan-recap" role="status"><b data-plan-recap>${offerLabel[selected.plan]} · ${selected.days} 天，一次支付 ¥${yuan(selected.amount)}</b><span>不自动续费</span></div>
    <small>每天最多 ${p.dayLimit??p.daily} 点 · ${active?'续费接在当前服务之后':'付款后生效'} · 额度用完等下期恢复</small>`:''}
    ${online&&s.device&&(choosing&&items.some(i=>passBeans(i.plan))||pending&&passBeans(pending.plan))?
      '<small class="plan-benefit">学习豆用于喂养宠物，存入首次领取的设备，不跨设备同步。</small>':''}
    ${onboarding&&choosing?onlineConsent():''}
    ${controls}
    ${localPreview&&choosing?'<small class="preview-hint">当前为本机预览，不会下单、扣款或发放订阅权益。</small>':''}
    ${!online&&!localPreview?'<small>本机模拟付款，实际扣款 0 元，不赠送学习豆。</small>':''}
    ${p.enabled?'':'<p>在线 AI 暂停服务中。</p>'}
    <details class="plan-more"><summary>额度说明</summary>每天北京时间零点恢复，每日最多 120 次。按模型用量扣点，1 点对应 0.01 元预估用量。年卡分 12 期，额度用完等下期，不结转、不另扣费。${items.some(i=>i.plan==='trial')?'试用仅限未付费学习号一次，不赠豆。':''}${balance?.pending?'有用量待核对。':''}</details>
    ${s.orders.length?`<details class="plan-more"><summary>订单记录</summary>${s.orders.map(o=>`<p>${date(o.created)}　${offerLabel[o.plan]||'月卡'}　¥${yuan(o.amount)}　${({pending:'待付款',paid:'开通中',granted:'已开通',closed:'已取消',refunded:'已退款'})[o.status]||'待核对'}${o.reward?'　'+rewardText(o):''}</p>`).join('')}</details>`:''}`
}
document.addEventListener('change',e=>{
  if(!state?.solo||!e.target.matches('.plan-card input'))return
  const item=state.offers.find(i=>i.plan===e.target.value)
  if(item&&state.modelAccess?.shared)selectedPass=item.plan
  const summary=app.querySelector('[data-plan-recap]')
  if(item&&summary)summary.textContent=offerLabel[item.plan]+' · '+item.days+' 天，一次支付 ¥'+yuan(item.amount)
  const action=app.querySelector('[data-action=soloOrder]')
  if(item&&action){delete action.dataset.request;action.textContent=paymentLabel(state,item)}
})
function individualDesk(s){
  $('#tools').hidden=true
  $('#tools').removeAttribute('src')
  const date=n=>new Date(Number(n)).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})
  if(s.device&&(s.setup==='profile'||tab==='privacy')){app.innerHTML=deviceCenter(s);return}
  if(s.setup==='profile'){app.innerHTML=finishRegistration();return}
  const onboarding=s.setup==='services'
  const pending=s.orders.find(x=>x.status==='pending'||x.status==='paid')
  const balance=s.aiBalance
  const m=s.modelAccess
  const view=m?.shared?(modelPanel||(pending?'official':m.mode==='personal'||!m.official&&!localPreview?'personal':'official')):modelPanel||(m?.error||m?.available&&m.official===false?'personal':m?.mode||'official')
  const active=!!s.period
  if(tab==='privacy'&&s.center){
    app.innerHTML=privacyView(s,{esc,button,submit,grade,grades,brand,themeControl,rulesLinks,registrationRules})
    return
  }
  const notebook=tab==='memory'
  app.innerHTML=`<div class="solo-page">
    <header><div class="flex">${brand}${themeControl()}</div><div class="flex">${s.privacy||!online?centerTrigger(s,esc,symbol):esc(s.name)}<span>${grade(s.grade)}</span>${button('logout','退出','text')}</div></header>
    <nav class="flex">${s.agent.enabled?button('nav','家庭教师','soft','chat')+button('nav',notebook?'服务设置':'错题本','text',notebook?'subscription':'memory'):''}</nav>
    ${notebook?`<section class="panel"><h1>我的错题本</h1>${notebookPanel(s.notebook,false,esc,button,true)}</section>`:`<section class="panel solo-pass">
      ${s.device&&!active&&!pending&&!s.orders.length&&m?.mode!=='personal'&&(m?.shared||m?.official!==false)?onboardSteps(3):''}<h2 class="dt-settings">服务设置</h2>
      ${modelChoice(s,view)}
      ${view==='personal'&&m?.shared?personalBranch(m):view==='personal'?(onboarding?'<h1>自带方舟 Key</h1><p>用量由方舟计费，免购套餐。</p>'+enableLearning():personalSetup(s)):packages(s,date,pending)}
      ${s.device&&!s.privacy.ai&&!s.blocked?`<div class="device-access">在线提问前，请在个人中心开启辅导。${button('nav','去个人中心设置','text','privacy')}</div>`:
        s.privacy&&!s.privacy.ai&&!onboarding?'<p class="pc-warn">在线 AI 已暂停。请到个人中心查看授权或注销进度。</p>':''}
      ${s.device&&!active&&!pending&&online?'<a class="free-path" href="/learn" target="_blank" rel="noopener">先免费练 100 道示例题，不用开通 ↗</a>':''}
      ${view==='personal'&&s.gifts?.length?'<p>已有赠送权益，可在官方订阅中切换。</p>':''}
      ${m?.shared?'<div class="service-links"><a class="work-link" href="/account?from=desk">管理模型与订单</a><a class="work-link" href="/chat">进入 AI 工作台 →</a></div>':''}
      ${rulesLinks()}
    </section>`}
  </div>`
}
