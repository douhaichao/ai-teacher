import {mountDeviceQuiz} from './device-quiz.mjs'
import {centerTrigger} from './learner.mjs'
import {photoButton,renderPaper} from './real-paper.mjs'
import {mountModes} from './chat-agents.mjs'
import {mountSheets} from './agent-sheets.mjs'
// Student-only view of native conversations. The browser keeps no credentials or chat index.
export function mount(root,{s,api,esc,uid,grade,themeControl,say,expired,review,preview,symbol,newChat=false,context=null}){
  const pilot=!context&&s.grade>=1&&s.grade<=9
  let sheets,modes,asking,detached=false,photoRef=null
  let disposed=false,home,chat='',version=0,card=null,busy=false,epoch=0,turn=null,sending=null
  let saving=Promise.resolve(),dirty=false,timer,voice='',seq=0,partial='',failed=null
  const el=k=>root.querySelector('[data-ft="'+k+'"]')
  const tool=(k,title,css='text')=>`<button type="button" class="${css}" data-ft="${k}">${title}</button>`
  const nav=(key,title)=>`<button type="button" class="text" data-action="nav" data-value="${key}">${title}</button>`
  const end=Math.max(Number(s.period?.ends||0),s.nextBase>s.now?Number(s.nextBase):0)
  const through=s.gifts?.some(g=>g.plan==='custom'&&g.ends===end)?end-1:end
  const expires=end?new Date(through).toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric',timeZone:'Asia/Shanghai'})+' 到期':s.modelAccess?.mode==='personal'?'自带 Key · 未开通套餐':'未开通套餐'
  root.innerHTML=`<aside class="ft-side">
    <div class="ft-brand"><img src="/mark.svg" alt="">知伴-AI私教${tool('hide','收起')}</div>
    ${tool('new',symbol('chat')+' 新建会话','soft')}
    <div class="ft-label">我的对话</div><div data-ft="history"></div>
    <div class="ft-links">
      ${document.body.dataset.teacher?'<a href="/chat" class="work-link">'+symbol('sparkle')+'AI 工作台</a><a href="/account?from=desk" class="work-link">'+symbol('board')+'模型与订阅</a>':''}
      ${s.solo?nav('subscription',symbol('settings')+'服务设置'):nav('board',symbol('board')+'我的作业')}
      ${nav('memory',symbol('memory')+'错题本')+nav('island',symbol('island')+'我的宠物')}
    </div>
    <div class="ca-user"><span>${symbol('user')}</span><div><b>学习服务</b><small>${expires}</small></div><button type="button" class="text" title="退出并切换账号" aria-label="退出并切换账号" data-action="logout">${symbol('leave')}</button></div>
  </aside>
  <section class="ft-main">
    <div class="ft-bar"><div class="ft-actions">${tool('menu',symbol('fold')+' 对话')}<b>我的家庭教师</b>${pilot?tool('papers','今日练习'):''}</div>
      <div class="ft-actions">${themeControl()}<button class="soft" type="button" data-action="grade">${grade(s.grade)}</button>${tool('memory','学习记忆')}${s.privacy||s.native||s.solo&&!s.sharing?centerTrigger(s,esc,symbol):''}</div>
    </div>
    <div class="ft-read" data-ft="scroll">
      <div class="ft-body">
        ${s.subscribed||s.agent?.subscribed?'<div data-ft="notice" aria-live="polite"></div>':''}
        <div data-ft="intro"></div>
        <div data-ft="profile" hidden></div>
        <div data-ft="messages" role="log"></div>
        <div data-ft="card"></div>
        <div data-ft="live" role="status"></div>
        <div data-ft="paper" class="rp" hidden></div>
        <div data-ft="lesson" hidden></div>
        <div data-ft="sheets"></div>
      </div>
    </div>
    <div class="ft-bottom"><div class="ft-body">
      <div data-ft="error" role="alert" hidden></div>
      <div data-ft="modes" role="group" aria-label="学习 Agent"></div>
      <div class="ft-compose">
        <div data-ft="quote" class="ft-quote" hidden><span data-ft="quoted"></span>${tool('unquote','取消引用')}</div>
        <textarea rows="2" data-ft="input" maxlength="${s.solo?1600:4096}" aria-label="问家庭教师" placeholder="${s.privacy&&!s.privacy.ai?'在线 AI 已暂停，请到个人中心查看授权':s.privacy&&!s.privacy.photo?'直接输入你的学习问题…':'直接问我，或拍一道题、整页作业…'}" disabled></textarea>
      <div class="ft-line"><div class="ft-actions">${s.privacy&&!s.privacy.photo?nav('privacy',s.privacy.ai?'开启拍题':'查看授权'):photoButton}<small data-ft="saved">正在打开你的对话…</small></div><div class="ft-actions">${tool('star','收藏')+tool('stop','停止')+tool('send','发送 ↑','primary')}</div></div></div>
      <div class="ft-bottomline"><span>${s.solo?(s.device&&!s.canStudy?'未开通 · 请先选择服务':s.modelAccess?.mode==='personal'?'个人 Key · 所选服务商计费':s.aiPolicy?.plan==='year'?'官方年卡':s.aiPolicy?.plan==='trial'?'官方试用':s.aiPolicy?.plan==='custom'?'官方赠送权益':'官方月卡'):'对话使用当前 AI 模型'}，请勿发送个人隐私。</span></div>
    </div></div>
  </section>`
  if(context){
    root.classList.add('ft-inline')
    root.querySelector('.ft-side').remove()
    root.querySelector('.ft-bar').innerHTML=`<button type="button" class="text" data-ft="back">‹ 返回${context.math?'题目':'原文'}</button><strong>知伴-AI私教 · 随${context.math?'题':'文'}答疑</strong>${themeControl()}`
    root.querySelector('.ft-line .ft-actions').replaceChildren(el('saved'))
    el('modes').hidden=true
  }
  const input=el('input')
  if(context)input.placeholder=context.math?'接着问这道题…':'还有哪一句没读懂？'
  const basePlaceholder=input.placeholder
  if(s.privacy&&!s.privacy.ai)input.readOnly=true
  const alive=n=>!disposed&&root.isConnected&&n===epoch
  function controls(){
    input.disabled=!home||busy||!!turn
    root.querySelectorAll('[data-ft="modes"] button').forEach(b=>b.disabled=input.disabled)
    const scan=root.querySelector('[data-action="scanPaper"]')
    if(scan)scan.disabled=input.disabled
    el('stop').hidden=!turn
    el('send').hidden=!!turn
    el('send').disabled=input.disabled||input.readOnly
    el('star').hidden=!chat
    root.querySelectorAll('[data-ft="starter"],[data-ft="sample"],[data-ft="ask"],[data-ft="try"],[data-ft="suggest"],[data-answer],[data-ft="hint"]').forEach(b=>b.disabled=input.disabled||input.readOnly)
  }
  function error(e){
    if(disposed||e.stale)return
    if(e.status===401||e.message.includes('账号已切换'))return expired()
    const change=e.status===409
    el('error').hidden=false
    el('error').innerHTML=`${esc(e.message)} ${tool(change?'restore':'retry',change?'新对话保留问题':'重试')} ${s.solo?nav('subscription','服务设置'):nav('board','回学习桌')}`
    if(context)el('error').innerHTML=esc(e.message)+' '+tool('retry','重试')
    if(!home)el('saved').textContent='暂时无法打开对话'
  }
  function speak(text,rate=.9){
    if(!window.speechSynthesis)return say('设备暂时无法朗读，可以继续文字学习。')
    speechSynthesis.cancel()
    const msg=new SpeechSynthesisUtterance(text)
    msg.lang=/[\u4e00-\u9fff]/.test(text)?'zh-CN':'en-US'
    const match=speechSynthesis.getVoices().find(x=>x.voiceURI===voice)
    if(match&&match.lang.slice(0,2)===msg.lang.slice(0,2))msg.voice=match
    msg.rate=rate
    msg.onerror=e=>{if(!disposed&&!['canceled','interrupted'].includes(e.error))say('当前设备无法朗读，请检查系统语音包。')}
    speechSynthesis.speak(msg)
  }
  function history(){
    if(context)return
    el('history').innerHTML=[...home.history].sort((a,b)=>Number(b.favorite)-Number(a.favorite)).map(x=>
      `<button type="button" data-history="${esc(x.id)}" ${chat===x.id?'aria-current="page"':''}>${x.favorite?'★ ':''}${x.discipline?'【'+esc(x.discipline)+'】':''}${esc(x.title)}</button>`).join('')||'<small>问过老师的问题会留在这里。</small>'
  }
  function intro(){
    el('intro').hidden=false
    const record=home.record
    const topic=home.skills[0]?.name
    const note=home.focus?`你定的目标是「${esc(home.focus)}」。`:topic?`我们可以接着看「${esc(topic)}」。`:''
    root.classList.toggle('ca-blank',!chat)
    if(context){
      el('intro').innerHTML=chat?'':`<div class="ft-source"><small>已选${context.math?'题目':'原文'}</small><p>${esc(context.line)}</p><small>问题可以修改，点发送后老师才会收到。</small></div>`
      return
    }
    el('intro').innerHTML=chat?'':`<div class="ft-hello"><div class="ft-orbit" aria-hidden="true"><i>π</i><img src="/kitten.png" alt=""><i>Aa</i></div><div><small>${grade(s.grade)} · 我的家庭教师</small><h1>${esc(s.name)}，今天想弄懂什么？</h1></div></div>
      <p>${s.privacy&&!s.privacy.ai?'在线 AI 已暂停。这里可以查看历史对话。':note+(s.privacy&&!s.privacy.photo?'打字问我一道题。':'问我一道题，或拍照检查作业。')+'学完后可以说“按刚才聊的内容考考我”。'}</p>
      <div class="ft-actions">${record?tool('continue',record.choice===undefined?'继续上次的题':'回看上次的思路','soft'):home.sample?tool('sample','跟我练 · '+esc(home.sample),'soft'):''}
      ${tool('try','出一道数学题','outline')}${tool('ask','从哪里开始？','outline')}</div>
      ${s.device&&!s.privacy.ai||s.device&&!s.canStudy?`<div class="first-ask"><b>${!s.canStudy?'选一种方式，开始和老师对话':'还差一步，开启在线辅导'}</b>
        <p>${!s.canStudy?'可选官方套餐或自带个人 Key。':'请在个人中心确认授权。拍题可单独开启。'}</p>
        ${!s.canStudy?nav('subscription','查看学习服务 →'):nav('privacy','去个人中心 →')}</div>`:
        s.device&&!record&&!note?`<div class="ft-picks" aria-label="示例问题，点选后可以编辑">
        ${['数轴上，为什么距离不能是负数？','怎样用一个动作写出紧张？','Did 后为什么还用动词原形？'].map((q,i)=>`<button type="button" data-ft="starter" data-subject="${i}"><b>${['数学','语文','英语'][i]}</b><span>${q}</span></button>`).join('')}</div>`:''}`
  }
  function profile(){
    const voices=window.speechSynthesis?.getVoices()||[]
    const record=home.record
    el('profile').innerHTML=`<div class="ft-line"><h2>我的学习记忆</h2>${tool('close','关闭')}</div>
      ${home.topics.length?`<p>最近讨论过　${home.topics.map(esc).join('、')}</p>`:''}
      <p>${home.skills.map(v=>esc(v.name)+' · '+v.count+' 处待巩固').join('　')||'目前没有待巩固的作业记录。'}</p>
      ${record?`<p>${esc(record.topic)} · ${record.help?'看过提示':'未看提示'} · ${record.choice===undefined?'还没做完':record.correct?'已答对':'需要再练'}　${tool('continue','回到这道题')}</p>`:''}
      <label>我想学会什么<input data-ft="focus" maxlength="120" value="${esc(home.focus)}" placeholder="例如，读懂英语长句"></label>
      <label>希望老师怎么教<select data-ft="style">${[['guide','一步步提示'],['example','打比方、画图'],['challenge','挑战较难的问题']].map(([k,title])=>`<option value="${k}" ${home.style===k?'selected':''}>${title}</option>`).join('')}</select></label>
      <label>本次朗读声音<select data-ft="voice"><option value="">设备默认</option>${voices.map(v=>`<option value="${esc(v.voiceURI)}" ${voice===v.voiceURI?'selected':''}>${esc(v.name)}</option>`).join('')}</select></label>
      <small>只在本账号、本年级使用。清除会重置目标和偏好，停止引用此前的错题和提问。历史对话、作业和题卡仍保留。</small>
      <div class="ft-actions">${tool('save','保存','primary')+tool('forget','清除学习记忆')}</div>`
  }
  function showCard(){
    const node=el('card')
    if(!card){node.innerHTML='';return}
    const answered=card.choice!==undefined
    node.innerHTML=`<article class="ft-question"><small>随堂练习 · ${esc(card.topic)}</small>
      <h2>${esc(card.question)}</h2>
      ${card.options.map((x,i)=>`<button type="button" class="outline" data-answer="${i}" aria-pressed="${card.choice===i}" ${answered?'disabled':''}>${'ABC'[i]}　${esc(x)}</button>`).join('')}
      ${card.help?`<div class="ft-scale">${s.grade===7?'−2 ━━━ 0 ━ 1 ━━━━━ 4':'6　＋　6　＋　6　＋　6　＋　？'}</div><p>${esc(card.hint)}</p>`:''}
      ${answered?`<p><b>${card.correct?'答对了。':'已记入错题本。'}</b>${esc(card.why)}</p>${tool('explain','请老师换个讲法','soft')}`:card.help?'':tool('hint','给我一个提示')}
      <small>随对话保存 · 不计入正式成绩</small></article>`
    controls()
  }
  function messages(list){
    const node=el('card')
    el('messages').after(node)
    if(el('messages').contains(el('paper')))el('sheets').before(el('paper'))
    el('messages').innerHTML=list.map(m=>`<div data-message="${esc(String(m.id))}" class="ft-${m.role==='user'?'mine':'reply'}"><div class="ft-bubble">${esc(m.text)}</div>${m.role==='assistant'?tool('read','朗读'):''}</div>`).join('')
    const reply=el('messages').lastElementChild
    if(reply?.classList.contains('ft-reply')){
      const options=context&&!context.math?['举个例子','换个说法','考考我这句话']:['给我一点提示','换个例子','再来一道同类题']
      const actions=document.createElement('div')
      actions.className='ft-prompts'
      actions.innerHTML=options.map(t=>tool('suggest',t,'outline')).join('')
      reply.append(actions)
    }
    if(card?.message){
      const anchor=[...el('messages').children].find(m=>m.dataset.message===card.message)
      if(anchor)anchor.after(node)
    }
  }
  const bottom=()=>{
    const sc=el('scroll')
    const tail=el('sheets').hidden?sc.scrollHeight-sc.scrollTop:el('sheets').getBoundingClientRect().top-sc.getBoundingClientRect().top
    sc.scrollTop=chat?Math.max(0,sc.scrollTop+tail-sc.clientHeight+8):0
  }
  function save(){
    clearTimeout(timer)
    const n=epoch
    saving=saving.catch(()=>{}).then(async()=>{
      if(!dirty||!alive(n))return
      if(context&&!chat){context.draft=input.value;dirty=false;el('saved').textContent='确认后发送';return}
      const text=input.value
      const r=await api('agentDraft',{chat,text,version})
      if(!alive(n))return
      version=r.version
      if(input.value===text){dirty=false;el('saved').textContent=text?'草稿已保存':'可以直接问我'}
    })
    return saving
  }
  async function open(id,refreshHome=false,follow=null){
    const n=++epoch
    busy=true;controls();turn=null;partial='';seq=0
    root.classList.remove('ft-open')
    el('profile').hidden=true
    if(!home||refreshHome){
      const result=await api('agentHome')
      if(!alive(n))return
      home=result
    }
    const dest=id??home.current
    const r=await api('agentOpen',{chat:dest})
    if(!alive(n))return
    chat=r.chat;version=r.version;dirty=false;input.value=context&&!chat?context.draft:r.draft;card=r.card
    if(id===''||id&&id!==paperChat&&!follow)clearPaper()
    if(asking)useQuestion(asking)
    if(follow&&!el('paper').hidden)paperChat=chat
    el('star').textContent=r.favorite?'已收藏':'收藏'
    el('star').setAttribute('aria-pressed',String(r.favorite))
    el('live').textContent=''
    el('saved').textContent=r.draft?'已恢复草稿':'对话自动保存'
    el('error').hidden=true
    if(context&&!chat)el('saved').textContent='确认后发送'
    history();intro();messages(r.messages);showCard()
    if(r.collected)say('已记入'+r.collected+'错题本')
    modes?.restore(r.teaching)
    if(!el('paper').hidden&&paperChat===chat){
      const anchor=el('messages').querySelectorAll('[data-message]')[paperAfter]
      if(anchor)anchor.before(el('paper'))
    }
    turn=follow??r.active[0]??null
    busy=false;controls();bottom()
    if(turn)watch(n).catch(e=>{if(alive(n))error(e)})
  }
  async function watch(n){
    while(alive(n)&&turn){
      el('live').textContent=partial||'老师正在想…'
      const r=await api('agentStatus',{chat,turn:turn.turn,seq})
      if(!alive(n)||!turn)return
      seq=r.seq;partial+=r.delta
      if(r.status!=='running'&&r.status!=='pending'){
        turn=null
        await open(chat,true)
        if(r.status!=='completed'&&r.status!=='cancelled'){
          el('live').textContent='这次回复没有完成。请检查模型连接后再试。'
          const last=el('messages').querySelectorAll('.ft-mine .ft-bubble')
          if(!input.value&&last.length){input.value=last[last.length-1].textContent;dirty=true}
        }
        return
      }
      if(partial){el('live').textContent=partial;bottom()}
      await new Promise(done=>setTimeout(done,430))
    }
  }
  async function send(sample=false,suggested=''){
    if(turn||sending||input.readOnly||!home)return
    const text=sample?'请陪我练习「'+home.sample+'」，先提示思考方法。':suggested||input.value.trim()
    if(!text)return input.focus()
    if(!sample&&!suggested&&asking&&sheets&&await sheets.replyToItem(asking,text)){
      failed=null;asking=null;quote(null)
      input.value='';dirty=true;await save()
      return
    }
    const teaching=!sample&&!photoRef&&!asking?modes?.current():null
    const quizRequest=/^(?:请|帮我|给我|老师|麻烦|，| )*(?:考考我|测测我|随堂测验|小测|(?:来|出|安排|生成|做一次).{0,35}(?:题|测验|小测))/.test(text)
    if(teaching?.mode==='daily'&&!suggested&&sheets&&quizRequest&&!/怎么|为什么|不要|别出|讲解|解析/.test(text)){
      await save()
      return sheets.expand('daily',teaching.course,teaching.unit,teaching.level,text)
    }
    if(!context&&!teaching&&(!s.privacy||s.privacy.photo)&&!sample&&!asking&&!photoRef&&/^(?:请|麻烦|老师|帮我|给我|你|，| |一下)*(?:批改|检查作业)/.test(text)){
      preview(text.length>14||/[=＝\n:：]/.test(text)?{source:text}:{intent:text})
      return
    }
    if(!suggested&&!teaching&&!sample&&!asking&&!photoRef&&!text.includes('先给提示。\n原题：')&&sheets){
      const result=await sheets.intent(text)
      if(result==='keep')return
      if(result){input.value='';dirty=true;await save();return}
    }
    await save()
    if(sheets&&!el('sheets').hidden)await sheets.hide()
    if(disposed||root.classList.contains('ft-exam'))return
    modes?.stopAudio()
    const ref=sample?null:photoRef
    const payload=failed&&failed.mode===teaching?.mode&&failed.text===text&&failed.chat===chat&&failed.sample===sample&&failed.scan===ref?.scan&&failed.index===(ref?.index??asking?.index)?failed:
      {text,sample,chat,version:context&&!chat?null:version,request:uid(),...teaching,...asking,...(ref?{scan:ref.scan,index:ref.index}:{})}
    sending=payload
    try{
      el('live').textContent='正在发送…'
      el('intro').hidden=true
      root.classList.remove('ca-blank')
      bottom()
      const result=await api('agentSend',payload)
      if(disposed)return
      failed=null;detached=false;quote(null)
      await open(result.chat,true,result)
      if(result.collected)say('已记入'+result.collected+'错题本')
    }catch(e){
      if(!disposed){intro();failed=payload;el('live').textContent='问题尚未确认送达。'}
      throw e
    }finally{sending=null}
  }
  async function next(button){
    const k=button.dataset.ft
    if(k==='back')return context.close()
    if(k==='unquote'){detached=true;asking=null;quote(null);input.focus();return}
    if(k==='papers'){modes?.stopAudio();return sheets?.expand()}
    if(k==='read')return speak(button.parentElement.querySelector('.ft-bubble').textContent)
    if(k==='menu'||k==='hide'){root.classList.toggle('ft-open',k==='menu'&&!root.classList.contains('ft-open'));return}
    if(k==='stop'&&turn){
      await api('agentCancel',{turn:turn.turn,chat})
      return open(chat,true)
    }
    if(busy)return
    busy=true;controls()
    try{
      el('error').hidden=true
      if(k==='restore'){
        const draft=input.value
        failed=null
        await open('',true)
        if(draft){input.value=draft;dirty=true}
      }else if(k==='retry'){
        if(failed)await send(failed.sample,failed.text)
        else await open(chat||(context?'':undefined),true)
      }else if(k==='new'||k==='continue'||button.dataset.history){
        await sheets?.hide();await save();failed=null;asking=null;detached=false;quote(null)
        await open(k==='new'?'':k==='continue'?home.record.chat:button.dataset.history)
      }else if(k==='starter'){
        if(input.value.trim())return say('保留了输入框里的内容。清空后可以试试示例问题。')
        input.value=button.querySelector('span').textContent+' 请先给我一个提示，等我回答。'
        dirty=true
        await save()
        input.disabled=false;input.focus()
      }else if(k==='try'||k==='suggest'){
        if(input.value.trim())return say('已保留输入框里的内容。请先发送或清空草稿。')
        const prompt=k==='try'?'请出一道适合我的数学题。先等我回答，再和我一起检查思路。':button.textContent
        input.value=prompt
        dirty=true
        await send(false,prompt)
      }else if(k==='send'||k==='sample')await send(k==='sample')
      else if(k==='memory'||k==='profile'||k==='close'){
        if(k==='profile')root.classList.remove('ft-open')
        if(!home)return
        if(el('profile').hidden){profile();el('profile').hidden=false;el('scroll').scrollTop=0}
        else el('profile').hidden=true
      }else if(k==='star'){
        await api('agentFavorite',{chat,favorite:button.getAttribute('aria-pressed')!=='true'})
        await save();await open(chat,true)
      }else if(k==='save'||k==='forget'){
        if(k==='forget'&&!confirm('清除本年级的学习记忆并开始新对话？历史作业和对话将保留。'))return
        await save()
        await api('agentMemory',{style:el('style').value,focus:el('focus').value,clear:k==='forget',revision:home.revision})
        voice=el('voice').value
        await open(k==='forget'?'':chat,true)
        say(k==='forget'?'学习记忆已清除':'已保存，下次提问就会使用。')
      }else if(k==='hint'||button.dataset.answer!=null){
        const r=await api('agentCard',{chat,request:card.request,hint:k==='hint',choice:Number(button.dataset.answer)})
        if(disposed)return
        card=r.card;home.record={...card,chat};showCard();bottom()
      }else if(k==='explain'||k==='ask'){
        input.value=input.value||(k==='explain'?'这道题我还没理解，请换个例子带着我想。':'请根据我的学习目标，先问我一个小问题，看看我学到哪一步了。')
        dirty=true
        await save()
        input.disabled=false;input.focus()
      }
    }finally{busy=false;controls()}
  }
  function useQuestion(r){
    quote(null);asking={sheet:r.sheet,index:r.index}
    el('quote').hidden=false
    el('quoted').textContent='练习第 '+(r.index+1)+' 题 · 直接答题或说“不会”，提问算用过帮助'
  }
  root.addEventListener('practice-item',e=>{
    const r=e.detail
    if(asking&&(asking.sheet!==r?.sheet||asking.index!==r?.index)){asking=null;quote(null)}
    detached=false
  })
  input.addEventListener('input',()=>{
    const active=sheets?.active()
    if(active&&!asking&&!detached&&!photoRef&&input.value.trim())useQuestion(active)
    dirty=true;failed=null
    el('saved').textContent='正在保存…'
    clearTimeout(timer);timer=setTimeout(()=>save().catch(error),320)
  })
  input.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();el('send').click()}
  })
  root.addEventListener('click',e=>{
    const b=e.target.closest('button')
    if(!b||b.dataset.ca||b.dataset.action||b.dataset.rp||b.dataset.sp||b.hasAttribute('data-theme-toggle'))return
    next(b).catch(error)
  })
  if(pilot){
    if(s.agent.exam)root.classList.add('ft-exam')
    sheets=(s.device?mountDeviceQuiz:mountSheets)(root,{api,s,esc,uid,say,expired,speak,saveChat:save,clearIntent:()=>open(undefined,true),
      question:r=>{
        if(input.disabled)return
        useQuestion(r)
        input.value=input.value||'请帮我分析这道题的第一步，先不要告诉我答案。'
        dirty=true;input.focus()
      }})
  }
  if(sheets&&!s.agent.exam)modes=mountModes(root,{s,esc,sheets,say,speak,grade,report:error,
    ready:()=>!disposed&&!busy&&!turn&&!sending&&!!home,
    send:async suggestion=>{
      if(photoRef||asking)return say('请先处理当前引用，再开始新练习。')
      busy=true;controls()
      try{await send(false,suggestion)}catch(e){error(e)}finally{busy=false;controls()}
    }})
  let paperChat=null,paperAfter=0
  function clearPaper(){
    paperChat=null;quote(null);el('paper').replaceChildren();el('paper').hidden=true
  }
  function quote(ref,focus=false){
    photoRef=ref
    el('quote').hidden=!ref
    el('quoted').textContent=ref?'正在问第'+ref.no+'题':''
    input.placeholder=ref?'哪里没懂？接着问我…':basePlaceholder
    if(ref)asking=null
    if(focus)input.focus()
  }
  input.addEventListener('paste',e=>{
    const file=e.clipboardData?.files?.[0]
    if(!context&&file&&(file.type.startsWith('image/')||s.device&&file.type.startsWith('video/'))){e.preventDefault();preview({file})}
  })
  const coach={
    show(view){
      if(disposed||!root.isConnected)return
      if(view.source&&view.source===input.value.trim()){input.value='';dirty=true;save().catch(error)}
      paperChat=chat;failed=null
      const host=el('paper')
      el('sheets').before(host)
      paperAfter=el('messages').querySelectorAll('[data-message]').length
      host.hidden=false
      renderPaper(host,view,{esc,select:quote})
      host.scrollIntoView({block:'start'})
    },
    async explain(row){
      if(disposed)return
      const question='请带我分析这道'+row.subject+'题，先给提示。\n原题：'+row.prompt+'\n我的回答：'+row.answer
      const draft=[input.value,question].filter(Boolean).join('\n')
      if(draft.length>input.maxLength)return say('原草稿接近字数上限，已保留原文。先处理草稿，再从错题本打开。')
      input.value=draft
      dirty=true;input.focus()
      say('已放入对话框，核对后点击发送。')
    }
  }
  if(!s.agent.exam)open(review||newChat?'':undefined,true).then(()=>{
    if(review&&!disposed&&!chat&&!busy)return coach.explain(review)
  }).catch(e=>{busy=false;controls();error(e)})
  return {coach,save:async()=>{await sheets?.save();await save()},dispose(){disposed=true;modes?.dispose();sheets?.dispose();epoch++;clearTimeout(timer);window.speechSynthesis?.cancel()}}
}
