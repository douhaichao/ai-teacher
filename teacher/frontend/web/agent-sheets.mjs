import {regionFields,readRegion} from './region-picker.mjs'
// Accept only unambiguous short answers to the *quoted* item. Longer
// questions go to the teacher. Grading always uses the stored sheet key.
export function shortAnswer(text,choice){
  const t=text.normalize('NFKC').trim().replace(/−/g,'-').replace(/[。.!！]+$/,'').trim()
  if(/^(?:我|这题|这道题|还是|暂时|真的|完全|,|\s)*(?:不会(?:做|答|写|算|解)?|不知道(?:怎么做|答案)?|答不(?:出|上)来?|没答(?:上|对)|做不出来|没思路|i (?:do not|don't) know)(?:了|啊|呀|呢)?(?:,?\s*(?:下一题|看答案|告诉我答案|讲一下|跳过))?$/i.test(t))return {unsure:true,value:''}
  const m=t.match(/^(?:(?:我|我的|这题|这道题)?(?:选(?:择)?|觉得(?:是)?|算出来(?:是)?|答案(?:是|为)?|填|答(?:案)?|认为是|得出|是)\s*[:=]?\s*|[xX]\s*=\s*)?([a-cA-C]|[+-]?\d{1,12}(?:\.0+)?)\s*(?:选项|项)?$/)
  if(m&&choice===/^[a-c]$/i.test(m[1]))return {value:m[1].toUpperCase()}
  return null
}
// The paper lives in the conversation. Only the server has the answer key.
export function mountSheets(root,{api,s,esc,uid,say,expired,speak,question,saveChat,clearIntent}){
  const host=root.querySelector('[data-ft=sheets]'),scroll=root.querySelector('[data-ft=scroll]')
  const get=k=>host.querySelector('[data-sp="'+k+'"]')
  const btn=(k,label,style='text',data='')=>`<button type="button" class="${style}" data-sp="${k}" data-key="${esc(String(data))}">${label}</button>`
  const tag=p=>p.quiz?.label||({practice:'同类巩固',retest:'七天复测'}[p.reviewMode??p.review]||labels[p.mode])
  const roleName={review:'错题巩固',explore:'新方向',warmup:'热身'}
  function mixLine(p){
    const {review,explore}=p.quiz.mix
    const warmup=p.count-review-explore
    return [review&&'错题巩固 '+review+' 题',warmup&&'热身 '+warmup+' 题',explore?'新方向 '+explore+' 题':'新方向题未通过筛选'].filter(Boolean).join(' · ')
  }
  const notebook='<button type="button" class="text" data-action="nav" data-value="memory">查看错题本</button>'
  const labels={one:'随堂一题',mini:'随堂小卷',exam:'正式卷'}
  let plan,r,preview,form,dirty=false,busy=false,timer,saving=Promise.resolve(),disposed=false,formal=false
  const live=()=>!disposed&&root.isConnected
  const openButton=root.querySelector('[data-ft=papers]')
  const keyName='dt-sheet-view:'+s.actor+':'+s.grade
  let initial=true,visible=!!s.agent.exam
  try{visible||=sessionStorage.getItem(keyName)==='on'}catch{}
  const show=on=>{
    visible=on||formal
    host.hidden=!visible
    root.classList.toggle('ca-sheets',visible)
    root.classList.toggle('ft-solving',visible&&r?.state==='open')
    if(visible)root.dispatchEvent(new CustomEvent('practice-item',{detail:r?.state==='open'&&!formal?{sheet:r.sheet,index:r.index}:null}))
    if(openButton){
      openButton.textContent=visible?'收起练习':r?.state==='open'?'继续练习 · '+(r.index+1)+'/'+r.count:preview&&get('start')?'回到试卷':'今日练习'
      openButton.setAttribute('aria-expanded',String(visible))
    }
    try{if(visible)sessionStorage.setItem(keyName,'on');else sessionStorage.removeItem(keyName)}catch{}
  }
  show(visible)
  const move=()=>{
    if(initial&&!visible&&!formal)return
    show(true)
    scroll.scrollTop+=host.getBoundingClientRect().top-scroll.getBoundingClientRect().top-12}
  const level=x=>`<span class="ps-level">${esc(x)}</span>`
  const opts=(dict,val)=>Object.entries(dict).map(([k,v])=>`<option value="${k}" ${String(val)===k?'selected':''}>${esc(v)}</option>`).join('')
  const line=p=>(p.quiz?p.quiz.label+' · ':'')+p.structure.map(k=>k.name+' '+k.count+' 题').join(' · ')
  const notice=root.querySelector('[data-ft=notice]')
  const settings=!s.solo?'':'<button type="button" class="text" data-action="nav" data-value="privacy" data-focus-schedule>订阅设置</button>'
  let card=null,alternative=false,polling=false,watch
  function cost(billing,balance){
    return billing==='family'?'家庭豆包 · 使用当前家庭 AI 额度':billing==='personal'?'自带 Key · 方舟直接计费，剩余额度请在方舟查看':
      '官方月卡 · '+(balance?'今日剩余 '+balance.day+'%，本期剩余 '+balance.cycle+'%':'请先查看可用额度')
  }
  function authorize(task,current){
    if(!s.dailyPractice&&!s.agent?.subscribed)return {}
    const billing=current?.billing||(!s.solo?'family':s.modelAccess?.mode==='personal'?'personal':'official')
    const source=cost(billing,current?current.balance:s.aiBalance)
    return confirm(task+'\n'+source+'。\n出题和独立验题最多调用两次。即使未通过验题，已调用部分也可能计费。继续吗？')?{confirmed:true,billing}:null
  }
  async function refreshNotice(alt=false){
    if(!notice||!live()||formal||s.agent.exam||r||polling)return
    polling=true
    try{
      const a=await api('agentSheetReminder',{action:'read',alternative:alt})
      if(!live()||formal||r)return
      if(alt===alternative&&a?.token===card?.token&&a?.balance?.day===card?.balance?.day&&a?.canGenerate===card?.canGenerate)return
      alternative=alt
      card=a
      if(!a){notice.replaceChildren();return}
      const title={continue:'接着上次练',practice:'今天巩固一下',retest:'七天换题复测',gap:'暂缺新题',daily:'今天练什么'}[a.kind]
      const meta=a.subjects?[a.subjects.join('、'),a.count?a.count+' 题':'',a.levels.join(' / ')].filter(Boolean).join(' · '):''
      const price=a.canGenerate?cost(a.billing,a.balance):''
      notice.innerHTML=`<section class="ps-sheet ps-notice"><div class="ft-line"><h2>${title}</h2><small>${a.personal?'个性化':'通用'} · ${esc(a.term)} · ${esc(a.stage)}</small></div>
        ${meta?'<b>'+esc(meta)+'</b>':''}<p>${esc(a.reason)}</p>
        <div class="ft-actions">${a.kind!=='gap'?btn('begin',a.sheet?'继续练习':'开始练习 · 不扣额度','primary'):''}
        ${a.alternative?btn('alt','改做通用题','soft'):alt?btn('back','返回推荐'):''}
        ${btn('dismiss','今天不再提醒')}${settings}</div>
        ${a.canGenerate?`<details><summary>需要新题？</summary><small>${esc(price)} · 生成并验题最多两次</small><div>${btn('generate',a.personal?'根据错题补题':'按当前范围生成一道'+esc(a.generateSubject)+'题','soft')}</div></details>`:''}
        <div role="status"></div></section>`
    }finally{polling=false}
  }
  async function handleNotice(k){
    if(k==='alt'||k==='back')return refreshNotice(k==='alt')
    const intent={alternative,token:card.token}
    if(k==='dismiss'){
      await api('agentSheetReminder',{...intent,action:'dismiss'})
      card=null;notice.replaceChildren();return
    }
    const paid=k==='generate'
    const consent=paid?authorize(card.personal?'将必要的错题内容提交给豆包，生成同类题。':'只发送年级、学科和复习范围，不使用个人学习记录。',card):{}
    if(!consent)return
    const note=notice.querySelector('[role=status]')
    note.textContent=paid?'正在出题和独立验题，请稍候…':'正在打开练习…'
    await saveChat()
    const result=paid?await api('agentSheetQuiz',{...intent,...consent,action:'generate',reminder:true,request:uid()}):
      await api('agentSheetReminder',{...intent,action:'start'})
    if(result.formal)return location.reload()
    if(result.ready)return refreshNotice()
    await action(result.paused?'resume':'report',result.sheet)
    move()
  }
  notice?.addEventListener('click',async e=>{
    const b=e.target.closest('button[data-sp]')
    if(!b||!card||busy||building||polling)return
    busy=true;notice.setAttribute('aria-busy','true')
    try{await handleNotice(b.dataset.sp)}
    catch(err){
      if(!live()||err.stale)return
      if(err.status===401)return expired()
      say(err.message)
      card=null;notice.replaceChildren()
      await refreshNotice().catch(error)
    }finally{busy=false;notice.removeAttribute('aria-busy')}
  })
  const poll=()=>{if(!document.hidden&&live()&&!busy&&!building&&!preview)refreshNotice(alternative).catch(e=>{
    if(!live())return
    card=null;notice.replaceChildren()
    if(e.status===401)expired()
  })}
  function lock(on){
    formal=on;root.classList.toggle('ft-exam',on)
    if(on){window.speechSynthesis?.cancel();root.classList.remove('ft-open')}
  }
  function replace(html){
    if(!live())return
    dirty=false
    show(visible)
    host.innerHTML=`<section class="ps-sheet">${html}<div data-sp="err" role="alert"></div></section>`
  }
  function error(e){
    if(!live()||e.stale)return
    if(e.status===401||e.message?.includes('账号已切换'))return expired()
    if(e.status===423&&!formal)return location.reload()
    if(!get('err'))replace('')
    get('err').innerHTML=esc(e.message||'连接中断，重新查看进度即可。')+' '+btn('reload','重新载入')
  }
  function variantNote(){
    const notes={
      rejected:'这批新题没有通过验题，已保留复习进度，明天再试。',
      busy:'正在为你出题并验算，请稍候。',
      budget:'本次 AI 额度或调用频率受限，先复习原题或做已有的题。',
      paused:s.solo?'这次没有可自动补题的原题，请先核对识别结果。':'请确认原题信息完整，且已开启试卷识别和豆包补题。',
      interrupted:'这次没能完成验题，已保留进度，明天再试。',
      unavailable:'暂时无法连接补题服务，先复习原题。',
      limit:'今天已补过一批题，其他考点下次再安排。'
    }
    if(plan.checkedCount)return '<small class="ps-checked">已验题 · 本卷含 '+plan.checkedCount+' 道根据你的错题生成的变式题</small>'
    if(!plan.needsVariants)return ''
    const hint=notes[plan.variantStatus]||'暂时没有合适的新题，先看看原题讲解。'
    return '<p role="status">'+esc(hint)+'</p>'+(plan.manualSupply&&!plan.variantStatus?btn('refill','确认费用并补同类题','soft'):'')
  }
  let building=false
  const pausedQuiz=()=>plan.paused.some(x=>x.quiz&&!(x.day<plan.today)||x.mode==='exam')
  function quizCard(){
    const q=plan.quiz,c=q.calendar
    const region=[...new Set([q.province,q.city,q.district].filter(Boolean))].join(' · ')
    const unavailable=!q.connected?'当前未连接出题服务。':!q.allowed?'当前未开启每日小测。':''
    const state={other:'今天已在另一个年级安排小测。',failed:'本轮未能完成验题，今天不再重复扣费。可以继续问老师。',busy:'老师正在准备题目，请稍候。'}[q.state]
    const ready=q.state==='new'&&!unavailable
    const practice=plan.daily.ticket||plan.needsVariants
    replace(`<div class="ft-line"><h2>每日小测</h2>${s.dailyPractice?settings:''}<small>${c.month} 月 · ${c.term} · 第 ${c.week} 周</small></div>
      <div class="ft-line qz-location"><span>${esc(region||'未填写地区')}</span>${s.privacy?'<button type="button" class="text" data-action="nav" data-value="privacy">到学习中心修改地区</button>':btn('editRegion',region?'修改地区':'补填地区')}</div>
      <div data-sp="regionFields" hidden><div class="qz-pair" data-areas>${regionFields(q,esc,'data-sp')}</div>
        <small>仅用来匹配学期日历，不填学校和住址。</small>
        <div class="ft-actions">${btn('region','保存地区','soft')}${btn('cancelRegion','取消')}</div></div>
      ${ready?`<div class="qz-pair">
          <label>复习阶段<select data-sp="stage">${opts({auto:'自动 · '+c.label,daily:'随堂测验',mid:'期中小测',final:'期末小测',break:'假期回顾'},'auto')}</select></label>
          <label>学科<select data-sp="subject">${opts({'自动':'跟随对话','语文':'语文','数学':'数学','英语':'英语'},'自动')}</select></label>
        </div><p data-sp="quizScope"></p>
        <label class="qz-request">想重点练什么？（选填）
        <input data-sp="quizPrompt" maxlength="160" placeholder="例如，只考前三单元，应用题难一点"></label>
        <small>参考${esc(c.basis)}，阶段可调整。每天一次，可指定 1 至 5 题。豆包会收到筛选的学习提问、考点和要求，${s.modelAccess?.mode==='personal'?'出题与验题由方舟直接计费。':'出题与验题计入 AI 额度。'}</small>`:
        `<p>${esc(state||(q.state==='ready'?'今天的小测已完成。明天会根据新学的内容调整题目。':unavailable))}</p>`}
      <div class="ft-actions">${ready?btn('quiz','开始小测','primary'):q.localPack?btn('usePack','使用期末备用题 · 不消耗 AI 额度','primary'):q.state==='ready'?btn('report','查看今日讲评','primary',q.sheet):''}
        ${plan.status==='work'&&!s.solo?'<button type="button" class="soft" data-action="nav" data-value="board">查看作业</button>':''}
        ${practice?btn('reviewDue',plan.daily.review==='retest'?'七天复测':'复习错题','soft'):''}${notebook}
        ${!s.solo&&!q.allowed&&plan.topics.length&&plan.canStart&&!plan.daily.ticket?btn('daily','本地练习','text'):''}
        ${!s.solo&&plan.topics.length?btn('custom','专项练习','text'):''}</div>
      <div data-sp="generating" role="status"></div>
      ${plan.paused.length?'<div class="ft-actions"><small>已保留进度</small>'+plan.paused.map(x=>btn('resume','继续'+esc(tag(x))+' · 第 '+(x.index+1)+' 题','text',x.id)).join('')+'</div>':''}
      ${plan.completed.length?`<details><summary>最近的讲评</summary>${plan.completed.map(x=>btn('report',new Date(x.at).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai'})+'　'+esc(line(x)),'text',x.id)).join('')}</details>`:''}`)
    if(ready){
      const describe=()=>{
        const stage=get('stage').value==='auto'?c.stage:get('stage').value
        const note={daily:'错题巩固，穿插 1～2 道新方向题',mid:'跨单元检查基础和应用',final:'均衡抽查，加强综合应用',break:'回顾刚结束的一学期'}[stage]
        const guidance=stage==='daily'?'没有错题也能练。答错或选「不会」会自动收录，跳过不记错。':'优先用学过的内容，缺少的部分按年级补充。'
        const format=c.formats[stage]
        get('quizScope').textContent=c.range+' · '+note+'，预计 '+format.count+' 题，约 '+format.minutes+' 分钟。'+guidance
      }
      get('stage').addEventListener('change',describe)
      get('subject').addEventListener('change',()=>{chosenUnit=0;describe()})
      describe()
    }
    if(q.state==='busy')refreshing=setTimeout(()=>{if(live()&&!busy&&!r&&!building)load().catch(error)},5000)
  }
  let chosenUnit=0,priorSuggestion=''
  async function startQuiz(prompt,stage='auto',subject='自动'){
    if(building)return
    if(!plan?.quiz||r?.state==='open'||pausedQuiz()){move();say('请先完成手里的练习。');return}
    if(plan.quiz.state==='ready')return action('report',plan.quiz.sheet)
    if(plan.quiz.state!=='new'||!plan.quiz.allowed){move();say('请先查看今日小测的安排。');return}
    const consent=authorize('将筛选的学习提问、考点和要求交给豆包生成小测。')
    if(!consent)return
    building=true
    const note=get('generating')
    const disable=[...host.querySelectorAll('button,input,select')]
    disable.forEach(b=>b.disabled=true)
    if(note)note.textContent='老师正在根据学习记录出题并验算，请稍候…'
    move()
    try{
      await saveChat()
      const out=await api('agentSheetQuiz',{...consent,request:uid(),today:plan.today,grade:s.grade,prompt,stage,subject,...(chosenUnit?{unit:chosenUnit}:{})})
      if(live())render(out)
    }catch(e){
      if(live()&&e.status!==401){
        const old=get('quizPrompt')?.value
        await load().catch(()=>{})
        if(old&&get('quizPrompt'))get('quizPrompt').value=old
      }
      throw e
    }finally{
      building=false
      if(note)note.textContent=''
      disable.forEach(b=>b.disabled=false)
    }
  }
  function daily(){
    const active=plan.paused[0]
    if(plan.quiz&&(!active||plan.quiz.allowed&&!pausedQuiz())&&plan.status!=='rest')return quizCard()
    const rows=s.solo||plan.daily.ticket?[]:plan.topics
    if(!active&&!plan.daily.ticket&&plan.status==='ready'){
      const manual=rows.length>0
      replace(`<div class="ft-line"><h2>今天的练习</h2><small>独立答对 ${plan.goal} 天 · 七天后复测</small></div>
        ${variantNote()||(plan.hold?'<p>'+esc(plan.why)+'</p>':'')}
        <div class="ft-actions">${notebook}${btn('home','返回每日小测','text')}
         ${manual?btn('custom','自己选题','text'):''}${manual&&plan.canStart?btn('daily','预览数学小卷','text'):''}</div>
        ${plan.completed.length?`<details><summary>最近的讲评</summary>${plan.completed.map(x=>btn('report',new Date(x.at).toLocaleDateString('zh-CN')+'　'+esc(line(x)),'text',x.id)).join('')}</details>`:''}
        ${manual&&!plan.hold?supply():''}`)
      return
    }
    const main=plan.status==='work'?' <button type="button" class="primary" data-action="nav" data-value="board">查看作业</button>':
      active?btn('resume','继续第 '+(active.index+1)+' 题','primary',active.id):plan.status==='ready'?plan.canStart?btn('daily',plan.daily.ticket?'预览'+tag(plan.daily):'预览今日小卷','primary'):'':''
    const title={ready:plan.daily.ticket?tag(plan.daily):plan.hold?'从我的试卷开始':'今天的数学课',done:'今天已安排',work:'先做手里的作业',rest:'今天休息',resume:'接着上次学'}[plan.status]
    const info=plan.hold?'错题优先':!plan.canStart?'仅余 '+plan.available+' 题':plan.status==='ready'?plan.daily.count+' 题 · 约 '+Math.ceil(plan.daily.count*3.2)+' 分钟':'家庭教师'
    replace(`<div class="ft-line"><h2>${title}</h2><small>${info}</small></div>
      <p>${esc(plan.why)}</p>${variantNote()}
      <div class="ps-topics">${rows.map(x=>`<div>${esc(x.name)} ${level(x.band)}<small>${x.reteach?'换一种讲法':x.seen?'已练 '+x.seen+' 题':'先试一试'} · 可用 ${x.available} 题</small></div>`).join('')}</div>
      <div class="ft-actions">${main}${plan.status==='rest'||!rows.length?'':btn('custom','自己选题','soft')}${notebook}${!plan.quiz&&!active?btn('home','返回每日小测','text'):''}</div>
      ${plan.paused.slice(1).map(x=>btn('resume','继续 '+esc(line(x)),'text',x.id)).join('')}
      ${plan.completed.length?`<details><summary>最近的讲评</summary>${plan.completed.map(x=>btn('report',new Date(x.at).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai'})+'　'+esc(line(x)),'text',x.id)).join('')}</details>`:''}
      ${plan.hold||!rows.length?'':supply()}`)
  }
  function supply(){
    return plan.topics.filter(t=>t.needs).map(t=>{
      const log=plan.supply[t.skill]||[]
      const action=!plan.ai?'暂未开启补题':log.includes('review')?'候选题待核对':log.includes('pending')?'正在补题':log.length>=2?'今日补题次数已用完':btn('fill','用豆包补题','text',t.skill)
      return `<div class="ft-line"><small>${t.name} · 可用 ${t.available} 题，另留 ${t.held} 题复测</small>${action}</div>`
    }).join('')
  }
  function custom(){
    replace(`<h2>想怎么练？</h2><div class="ps-fields">
    <label>范围<select data-sp="topic">${opts({'':'本年级混合',...Object.fromEntries(plan.topics.map(x=>[x.skill,x.name]))},form?.skill)}</select></label>
    <label>形式<select data-sp="count">${opts({1:'一题',2:'小卷 · 2 题',3:'小卷 · 3 题',4:'小卷 · 4 题',5:'小卷 · 5 题',8:'正式卷 · 8 题'},form?.count??4)}</select></label>
    <label>难度<select data-sp="hard">${opts({auto:'跟随我的进度',hard:'综合与挑战'},form?.hard?'hard':'auto')}</select></label></div>
    <div class="ft-actions">${btn('preview','看看这份卷','primary')+btn('home','返回')}</div>${plan.hold?'':supply()}`)
  }
  async function prepare(spec){
    preview=await api('agentSheetPreview',spec)
    form={ticket:preview.ticket,auto:preview.auto,skill:preview.skill,mode:preview.mode,hard:preview.hard,count:preview.requested}
    const p=preview
    replace(`<div class="ft-line"><h2>${tag(p)} · ${p.ok?p.count+' 题':'题量不足'}</h2>
      <small>${p.ok?'约 '+p.minutes+' 分钟 · '+p.points+' 分':'需要 '+p.requested+' 题'}</small></div>
      <b>${esc(line(p))}</b><p>${p.levels.map(k=>level(k.name+' '+k.count)).join(' ')}</p>
      <details class="ft-reason"><summary>为什么选这些题</summary><p>${esc(p.reason)}</p></details>
      <p>${(p.mode==='exam'||p.review==='retest')?'开卷后可保存并离开。交卷前所有会话暂停辅导，交卷后统一讲评。':'答完一题就有反馈。卡住时可以在下方问我，随时回来接着做。'}</p>
      <small>每题结果 10 分。${plan.ai?'数学题填写思路会发送给豆包，过程分单列，不计入总分。':'本次答题不消耗 AI 额度。'}</small>
      <div class="ft-actions">${p.ok?btn('start',(p.mode==='exam'||p.review==='retest')?'确认开卷':'开始答题','primary'):p.count&&p.count<=5?btn('reduce','只做这 '+p.count+' 题','soft'):''}
      ${(p.review?'':btn('custom','调整'))+btn('home','返回')}</div>${plan.hold||p.review?'':supply()}`)
    move()
  }
  const note=a=>a.process?`<p><b>豆包 · 思路 ${a.process.score}/2</b>　「${esc(a.process.evidence)}」<br>${esc(a.process.comment)}</p>`:a.review?`<p>${esc(a.review)}</p>`:''
  function summary(p,misses,other){
    const first=p.graded[0]
    if(p.reviewMode&&p.graded.length===1){
      if(first.status==='skip')return '这次先跳过，保留进度，下次再换题。'
      const status=p.showSteps?first.steps?.verdict??(first.process?.score===2?'pass':'pending'):first.status
      if(status==='pending')return '这个评分点还要核对，暂不算成功或失败。'
      if(status==='miss')return '这一步还需要练习，已经记好。下次换个情境再试。'
      if(!first.help&&p.reviewMode==='retest')return '这次独立通过了！这个评分点暂停日练，新作业再遇到困难时才会安排。'
    }
    if(misses.length)return '已自动记入错题本，下次换题练习'+[...new Set(misses.map(x=>x.title))].join('、')+'。'
    if(other.length)return '跳过或待核对的题不会算作错题。'
    if(p.graded.some(x=>x.help))return '看过提示也没关系，下一次试试独立做。'
    return '这次结果全部正确！'
  }
  function results(p){
    const misses=p.graded.filter(x=>x.status==='miss')
    const other=p.graded.filter(x=>x.status==='skip'||x.status==='pending')
    replace(`<div class="ft-line"><h2>${tag(p)}讲评</h2><b>${p.score} / ${p.points} 分</b></div>
      <p>${esc(summary(p,misses,other))}</p>
      ${p.graded.map((a,i)=>`<details ${a.correct&&p.count>1?'':'open'}><summary>${i+1}. ${a.quizRole?roleName[a.quizRole]+' · ':''}${esc(a.title)} · ${a.status==='pending'?'等待核对':a.correct?'答对了':a.unsure?'暂时不会':a.value?'再看看':'未作答'}${a.help?' · 看过提示':''}</summary>
      <p>${esc(a.prompt)}</p><p>你的答案　${esc(a.unsure?'暂时不会':a.value||'未填写')}　参考答案　<b>${a.answer}</b></p>
      <p>${esc(a.why)}</p>${a.work?'<p>我的思路　'+esc(a.work)+'</p>':''}${note(a)}${a.steps?'<p>步骤复核　'+esc(a.steps.reason)+'</p>':''}${a.decision?'<p>历史反馈　'+esc(a.decision)+'</p>':''}</details>`).join('')}
      <div class="ft-actions">${btn('home','回到今日安排','primary')}${notebook}${p.graded.some(x=>x.review==='批改中')?btn('report','刷新点评','text',p.sheet):''}</div>`)
  }
  function render(p){
    if(!live())return
    r=p
    if(notice){card=null;notice.replaceChildren()}
    if(p.state==='done'){
      if(formal)return location.reload()
      results(p);move();return
    }
    if(p.state==='paused')return load()
    lock(p.formal)
    const head=p.quiz?.label||(p.reviewMode?tag(p):p.formal?'独立考试':labels[p.mode])
    const n=p.index+1
    const a=p.last
    const cue=p.item.subject==='英语'?'哪个词或句型让你这样选？':p.item.subject==='语文'?'文中哪处细节支持你的选择？':'先算什么？为什么？'
    const parts=p.item.prompt.split('\n')
    const stem=p.item.choice?`<div class="ps-stem ps-reading">${esc(parts[0])}<strong>${esc(parts.slice(1).join('\n'))}</strong></div>`:
      `<h2 class="ps-stem">${esc(p.item.prompt)}</h2>`
    replace(`<div class="ft-line"><b>${head}　${n} / ${p.count}</b><small>${p.points} 分 · 建议 ${p.minutes} 分钟</small></div>
      ${p.quiz&&n===1?`<p class="qz-source">${p.quiz.term} · ${p.quiz.mix?mixLine(p):p.quiz.localPack?'期末备用题 · 已验题':p.quiz.linked?'结合对话 '+p.quiz.linked+' 题':'按年级和要求出题'}${!p.quiz.mix&&p.quiz.linked&&p.quiz.linked<p.count?'，补充 '+(p.count-p.quiz.linked)+' 题':''}${p.count<p.quiz.requested?' · 仅展示验题通过的 '+p.count+' 题':''}</p>`:''}
      <progress value="${p.index}" max="${p.count}" aria-label="已完成进度"></progress>
      ${a?`<div class="ps-last" role="status">${a.status==='skip'?'上一题已跳过，不计错题。':a.status==='pending'?'上一题等待核对。':a.correct?'上一题答对了。':'上一题已记入错题本，下次换题练。'}<details><summary>回看上一题</summary><p>${esc(a.prompt)}</p>参考答案　${a.answer}　${esc(a.why)}${note(a)}</details></div>`:''}
      <small>${esc(p.item.title)}　${p.item.band} · 10 分${p.item.quiz?(p.item.quizRole?' · '+roleName[p.item.quizRole]:p.item.fromChat?' · 来自学习对话':' · 年级拓展')+' · 已验题':p.item.verified?' · 豆包变式题，已验题':''}</small>
      ${stem}
      <div class="ft-actions">${btn('read','朗读题目')}${p.formal?'':btn('help','给我提示')+btn('ask','问老师')}</div>
      ${p.help?`<p class="ps-last">${esc(p.help)}</p>`:''}
      <label>答案${p.item.choice?`<select data-sp="value">${opts({'':'选出最合适的一项',A:'A',B:'B',C:'C'},p.value)}</select>`:`<input data-sp="value" type="text" maxlength="32" autocomplete="off" placeholder="填整数，可带负号" value="${esc(p.value)}">`}</label>
      <label>我的思路 <small>${p.showSteps?'本次练习步骤，请填写':'选填'} · ${plan.ai&&!p.item.choice?'提交后由豆包点评，请勿填写个人信息':'用于回顾'}</small><textarea data-sp="work" maxlength="260" placeholder="${cue}">${esc(p.work)}</textarea></label>
      <div class="ft-line"><small data-sp="saved" role="status">${p.value||p.work?'已保存':'自动保存'}</small>
      <div class="ft-actions">${p.formal?
      (n>1?btn('back','上一题'):'')+(n<p.count?btn('next','下一题','primary'):'')+btn('finish','交卷',n===p.count?'primary':'outline'):
      btn('pause','暂停')+btn('skip','跳过')+btn('unsure','不会，记入错题本','soft')+btn('answer',n===p.count?'提交看讲评':'提交并下一题','primary')}</div></div>
      ${p.formal?'<small>交卷前不给提示或分数。关闭页面后可以从这里继续。</small>'+btn('leave','保存并退出账号'):p.item.choice?'<small>按所选答案计分，写下的依据留给自己回顾。</small>':'<small>思路分单列，不改变答案分。</small>'}`)
    move()
  }
  const identity=()=>({sheet:r.sheet,index:r.index,version:r.version,request:uid()})
  const values=()=>({value:get('value').value,work:get('work').value})
  function save(){
    clearTimeout(timer)
    saving=saving.catch(()=>{}).then(async()=>{
      if(!live()||!dirty||!get('value')||!r)return
      const v=values(),before=r
      const updated=await api('agentSheetDraft',{...identity(),...v})
      if(before!==r||!live())return
      r=updated
      if(get('value')&&v.value===values().value&&v.work===values().work){
        dirty=false;get('saved').textContent='已保存'
      }
    })
    return saving
  }
  let refreshing
  async function load(reviewOnly=false,consent={}){
    clearTimeout(refreshing)
    const waiting=setTimeout(()=>{
      if(live()&&!host.firstChild)replace('<p role="status">正在读取今天的学习安排…</p>')
    },900)
    try{plan=await api(reviewOnly?'agentSheetPlan':'agentSheetDay',consent)}finally{clearTimeout(waiting)}
    if(!live())return
    if(plan.current)return render(await api('agentSheetView',{sheet:plan.current}))
    if(formal||s.agent.exam)return location.reload()
    chosenUnit=0;r=null;daily()
    if(notice)await refreshNotice()
    if(plan.variantStatus==='busy'&&!plan.daily.ticket)refreshing=setTimeout(()=>{
      if(live()&&!busy&&!r&&!preview)load(true).catch(error)
    },4000)
  }
  async function action(k,key){
    if(k==='read')return speak(r.item.prompt)
    if(k==='reload')return location.reload()
    if(k==='ask'){await save();question(r);return}
    if(k==='home'){preview=null;await load();move();return}
    if(k==='editRegion'||k==='cancelRegion'){
      const fields=get('regionFields')
      fields.hidden=!fields.hidden
      if(!fields.hidden)get('province').focus()
      return
    }
    if(k==='region'){
      const old=[get('stage')?.value,get('subject')?.value,get('quizPrompt')?.value]
      const area=readRegion(get('regionFields'))
      if(!area)return
      await api('agentSheetRegion',{grade:s.grade,...area})
      await load()
      if(old[0]&&get('stage')){
        get('stage').value=old[0];get('subject').value=old[1];get('quizPrompt').value=old[2]
        get('stage').dispatchEvent(new Event('change'))
      }
      return say('已更新地区和学期安排')
    }
    if(k==='usePack'&&plan?.quiz?.localPack){
      await saveChat()
      return render(await api('agentSheetQuiz',{request:uid(),grade:s.grade,today:plan.today,localPack:true}))
    }
    if(k==='quiz')return startQuiz(get('quizPrompt').value.trim(),get('stage').value,get('subject').value)
    if(k==='refill'){
      const consent=authorize('将到期错题的必要内容提交给豆包，补充同类题。')
      if(consent){await load(true,consent);move()}
      return
    }
    if(k==='reviewDue'){
      get('generating').textContent='正在核对错题和复习进度…'
      await load(true);move();return
    }
    if(k==='custom'){custom();move();return}
    if(k==='daily')return prepare(plan.daily)
    if(k==='preview'){
      const count=Number(get('count').value)
      return prepare({count,mode:count===8?'exam':count===1?'one':'mini',skill:get('topic').value,hard:get('hard').value==='hard'})
    }
    if(k==='reduce')return prepare({...form,count:preview.count,mode:preview.count===1?'one':'mini'})
    if(k==='fill'){
      const out=await api('agentSheetFill',{skill:key,request:uid()})
      say(out.state==='review'?'已验算 '+out.count+' 题，待复核后使用。':'没有通过验题的新题。')
      return load()
    }
    if(k==='start'){
      await saveChat()
      const out=await api('agentSheetStart',{...form,key:preview.key,request:uid()})
      if(out.formal)return location.reload()
      return render(out)
    }
    if(k==='report'||k==='resume'){
      const p=await api('agentSheetView',{sheet:key})
      return render(k==='resume'?await api('agentSheetResume',{sheet:key,version:p.version,request:uid()}):p)
    }
    await save()
    if(k==='leave')return root.querySelector('[data-action="logout"]').click()
    if(k==='finish'&&!confirm('确认提交整份卷？空题按未作答处理，交卷后查看讲评。'))return
    const command={pause:'Pause',help:'Help',answer:'Answer',skip:'Answer',unsure:'Answer',finish:'Finish',next:'Answer',back:'Answer'}[k]
    if(!command)return
    if(k==='finish'||k==='answer')get('saved').textContent='正在批改…'
    const body={...identity(),...values(),skip:k==='skip',confirm:k==='finish',next:r.index+(k==='back'?-1:1)}
    if(k==='unsure')body.unsure=true
    if(body.skip||body.unsure)body.value=''
    const next=await api('agentSheet'+command,body)
    if(formal&&next.state==='done'){
      lock(false)
      if(s.agent.exam)await clearIntent()
    }
    await render(next)
  }
  host.addEventListener('input',e=>{
    if(!['value','work'].includes(e.target.dataset.sp))return
    dirty=true;clearTimeout(timer);get('saved').textContent='正在保存…'
    timer=setTimeout(()=>save().catch(error),350)
  })
  host.addEventListener('click',async e=>{
    const b=e.target.closest('button[data-sp]')
    if(!b||busy)return
    busy=true
    const before=host.firstChild
    const fields=[...host.querySelectorAll('input,textarea')]
    for(const f of fields)f.readOnly=true
    if(get('err'))get('err').replaceChildren()
    host.setAttribute('aria-busy','true')
    try{await action(b.dataset.sp,b.dataset.key)}
    catch(e){error(e)}
    finally{
      for(const f of fields)f.readOnly=false
      busy=false;host.removeAttribute('aria-busy')
      if(live()&&before===host.firstChild&&get('saved')&&get('saved').textContent==='正在批改…')get('saved').textContent='已保存'
    }
  })
  const loaded=load().catch(error).finally(()=>{initial=false;if(live())root.dispatchEvent(new Event('practice-ready'))})
  if(notice){watch=setInterval(poll,30000);document.addEventListener('visibilitychange',poll)}
  return {save,context:()=>plan?.quiz,
    async replyToItem(ref,text){
      if(!ref||formal||!r||r.state!=='open'||r.sheet!==ref.sheet||r.index!==ref.index)return false
      const answer=shortAnswer(text,r.item.choice)
      if(!answer)return false
      if(busy)throw Error('正在保存这道题，稍后再试。')
      busy=true
      try{
        await save()
        if(!live()||ref.sheet!==r.sheet||ref.index!==r.index)throw Error('题目已切换，请核对后再答。')
        if(r.showSteps&&answer.value&&!values().work.trim()){
          move();get('value').value=answer.value;dirty=true;get('work').focus()
          say('这道题还需要写下思路，再一起提交。')
          return true
        }
        const next=await api('agentSheetAnswer',{...identity(),...values(),...answer})
        await render(next)
        return true
      }finally{busy=false}
    },
    active:()=>visible&&r?.state==='open'&&!formal?{sheet:r.sheet,index:r.index}:null,
    async hide(){await save();if(!formal)show(false)},
    async expand(stage,course,unit=0,level='标准',draft=''){
      await loaded
      if(!live()||busy||building||formal)return
      if(!stage&&visible){await save();show(false);return}
      if(!stage&&preview&&get('start')){move();return}
      if((!plan?.quiz||stage&&r?.state==='done')&&r?.state!=='open')await load()
      if(stage&&r?.state!=='open'&&get('stage')){
        chosenUnit=unit
        get('stage').value=stage
        get('subject').value=course
        get('stage').dispatchEvent(new Event('change'))
        const prompt=get('quizPrompt')
        const guidance=level==='标准'?'':level==='挑战'?'提高难度，侧重综合推理与迁移':'先从基础辨析开始'
        const suggestion=[draft,guidance].filter(Boolean).join('，')
        if(suggestion.length>prompt.maxLength)say('已保留对话草稿。请在“想重点练什么”里简写出题要求。')
        else if(!prompt.value||prompt.value===priorSuggestion){
          priorSuggestion=suggestion
          prompt.value=priorSuggestion
        }else if(draft)say('已保留对话草稿和原有测验要求，请核对范围。')
        if(unit)get('quizScope').textContent+=' 已学到第 '+unit+' 单元。'
      }else if(stage&&r?.state==='open')say('已为你保留当前练习。完成后再安排新测验。')
      move()
    },
    async location(fields){
      await loaded
      if(!live()||formal||busy||building||!plan?.quiz)throw Error('请等当前练习载入后再修改。')
      await api('agentSheetRegion',{grade:s.grade,...fields})
      if(r?.state==='open'){
        const updated=await api('agentSheetDay')
        if(updated.quiz)plan.quiz=updated.quiz
      }else await load()
    },dispose(){disposed=true;clearInterval(watch);document.removeEventListener('visibilitychange',poll);clearTimeout(timer);clearTimeout(refreshing)},move,
    async intent(text){
      // A request for a few questions is a conversation by default. Worksheet
      // shortcuts belong to the explicitly opened planner, never an active item.
      if(formal)return 'keep'
      if(r?.state==='open'||preview&&get('start'))return false
      if(/不要|不用|别出|不想|先不|不需要|怎么|为什么|讲解|解释|提示|讲一讲|能不能教|如何|再说一遍/.test(text))return false
      const explicit=/考考我|测测我|测验|小测|随堂测|小卷|卷子|试卷|组卷|正式卷|期[中末](?:考试|卷|练习)|复测|(?:练|复习|重做|巩固|考我).{0,8}(?:错题|做错)|错题再练/.test(text)
      if(!explicit&&(!visible||!get('daily')||!/^(?:来|做|练|考我|只问)[一二两三四五六七八九十\d]道?题(?:难的|简单的)?[。！! ]*$/.test(text)))return false
      const quizIntent=/(?:出|来|给|安排|做|考|生成|练|测).{0,32}(?:测验|小测|随堂测|期中卷|期末卷|期中试卷|期末试卷|期中考试|期末考试|期中练习|期末练习)|(?:期中|期末|今天|对话|这学期|本学期|刚才|学过).{0,22}(?:考考我|测验|小测|出.{0,8}题|卷子)|^(?:考考我|每日小测|小测验|小测|测测我|期中卷|期末卷|今日小测)$/.test(text)
      const wrong=/错题|做错|复测|同类题/.test(text)
      const request=/^(?:请|麻烦|帮我|老师|给我|，| )*(?:来|出|组|生成|考我).{0,30}(?:题|小卷|卷子|试卷)|^小卷$/.test(text)
      const consult=/怎么办|怎么复习|如何复习|怎么准备|如何准备|什么意思|哪天考|什么时候|怎么做|考什么|不要出题|别出题|不需要出题/.test(text)
      if((!wrong||/随堂|小测/.test(text))&&!consult&&(quizIntent||s.solo&&request||request&&/今天|对话|刚刚|本学期|刚才/.test(text))){
        await loaded
        if(r?.state==='open'){move();say('先完成当前练习。');return 'keep'}
        if(!plan?.quiz||r?.state==='done')await load()
        if(!plan?.quiz?.allowed){move();say('请先检查每日小测的出题授权。');return 'keep'}
        if(plan.quiz.state!=='new'||pausedQuiz()){move();say('请查看今日安排，已保留你的提问。');return 'keep'}
        await startQuiz(text,/随堂/.test(text)?'daily':'auto')
        return true
      }
      if(!wrong&&s.solo)return false
      const revisit=s.solo&&/(?:来|出|做|练|组|给我).{0,12}(?:小卷|试卷|同类题|练习卷|套题|道题)|^(?:小卷|试卷|同类题|复测|错题本组卷)$/.test(text)||/(?:练|复习|巩固|重做|出|来|做|考我).{0,8}(?:错题|做错的题|上次错的)|(?:错题|七天|7天).{0,4}(?:复测|再练|巩固)/.test(text)
      if(!revisit&&!/出.{0,16}(题|试卷|卷)|(?:来|做|考我|只问|练).{0,9}(?:[一二两三四五六七八九十\d]道?(?:难一点的|综合|挑战|难|数学|简单的)?题|小卷|整套|试卷|正式卷|整卷|难卷)|只问一题/.test(text))return false
      if(!revisit&&(![4,7].includes(s.grade)||/语文|英语|英文|阅读|作文|几何|函数|物理|单词/.test(text)))return false
      await loaded
      if(!plan)return false
      if(r?.state==='open'){move();say('先完成当前练习，或暂停后再选题。');return true}
      if(revisit){
        await load(true)
        if(!plan.current&&plan.daily?.ticket)await prepare(plan.daily)
        else if(!plan.current){move();say(plan.status==='ready'?'今天没有到期的错题，去错题本看看下次安排吧。':plan.why)}
        return true
      }
      if(s.solo)return false
      await prepare({text})
      return true
    }}
}
