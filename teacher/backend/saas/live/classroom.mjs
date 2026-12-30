const subjects={general:'综合',math:'数学',chinese:'语文',english:'英语'}
const ideas={general:['0.40 和 0.4 一样大吗？','什么是绝对值？'],math:['12 × 6','什么是绝对值？'],chinese:['怎么找出一段话的中心？','怎样看出人物的心情？'],english:['How can I introduce myself?','如何理解一般现在时？']}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
export function makeClassroom({api,esc,say,native,practice}){
  if(!document.getElementById('talk-style')){
    const css=document.createElement('link')
    css.id='talk-style';css.rel='stylesheet';css.href='/classroom.css';document.head.append(css)
  }
  let session
  function close(){session?.exit()}
  async function open(user,hint,original=''){
    close()
    const box=document.createElement('dialog')
    box.className='talk';box.setAttribute('aria-label','AI 辅导课堂')
    const el=s=>box.querySelector(s)
    const btn=(key,title,cls='',v='')=>`<button type="button" class="${cls}" data-talk="${key}" data-v="${esc(v)}">${title}</button>`
    const warning=msg=>{if(el('.talk-note'))el('.talk-note').textContent=msg}
    let home,active,subject=hint?.subject||'general',thread,turns=[],timer,playing=0,voiceSubject,choice,cloud=false,serial=0,filter='',page=0,onlySaved=false,listVersion=0,watching=false
    const synth=window.speechSynthesis
    const prefKey='dt-classroom-reader-'+user.space+'-'+user.actor
    let reader={}
    try{reader=JSON.parse(localStorage.getItem(prefKey)||'{}')||{}}catch{}
    const deviceVoices=k=>(synth?.getVoices()||[]).filter(v=>v.localService===true&&v.lang.toLowerCase().startsWith(k==='english'?'en':'zh'))
    const speedFor=x=>[0.8,1,1.2].includes(x)?x:1
    function stopSound(){
      playing++;synth?.cancel()
      if(el('.talk-stop'))el('.talk-stop').hidden=true
      if(el('.talk-voice-state'))el('.talk-voice-state').textContent=''
    }
    function exit(){
      if(session?.box!==box)return
      session=null;serial++;clearInterval(timer);stopSound()
      if(active)api('talkStop',{request:active}).catch(()=>{})
      box.close();box.remove()
    }
    session={box,exit}
    document.body.append(box)
    box.innerHTML=`<section class="talk-loading">正在打开…</section>`
    box.showModal()
    box.addEventListener('cancel',e=>{e.preventDefault();if(el('.talk-settings:not([hidden])'))back();else exit()})
    const alive=()=>session?.box===box
    const call=async(key,data)=>{
      const r=await api('talk'+key,data)
      if(!alive())throw Object.assign(Error('已离开会话'),{stale:true})
      return r
    }
    function error(e){
      if(!alive()||e.stale)return
      if([401,403,423].includes(e.status)||e.message.includes('账号已切换')){
        exit();say(e.message);return
      }
      warning(e.message||'请稍后重试')
    }
    function head(name){
      return `<header class="talk-head"><img src="/mark.svg" alt=""><strong>${name}</strong><span class="talk-voice-state" role="status"></span>${btn('quiet','停止朗读','talk-stop')}${btn('exit',hint?'返回原题':'关闭','talk-exit')}</header>`
    }
    async function consent(){
      const c=await call('Consent')
      box.classList.add('talk-consent')
      box.innerHTML=head('孩子的云答疑设置')+`<section class="talk-perms"><h2>谁可以使用豆包答疑？</h2>
        <p>开启后，孩子仍可选择基础提示。使用云答疑时，孩子主动提交的问题和本会话最近三轮云问答会发给方舟，计入家庭 AI 用量。每个孩子每天最多 20 次。</p>
        <p>每期家庭共用 4 元 AI 估算额度，达到限额后仍可使用基础提示。会话保存在本平台，朗读使用设备本地语音。请提醒孩子不要填写姓名、学校和联系方式。</p>
        ${!c.available?'<p>暂时无法连接云答疑，可稍后再试。</p>':''}
        ${user.students.map(s=>`<div><b>${esc(s.label)} · ${s.grade} 年级</b>${btn('consent',c.allowed.includes(s.actor)?'关闭云答疑':'开启云答疑',c.allowed.includes(s.actor)?'outline':'primary',s.actor)}</div>`).join('')}
        <p class="talk-note" role="status"></p></section>`
      el('.talk-stop').hidden=true
      box.querySelectorAll('[data-talk=consent]').forEach(b=>{b.disabled=!c.available&&!c.allowed.includes(b.dataset.v);b.dataset.on=c.allowed.includes(b.dataset.v)})
    }
    async function list(){
      const v=++listVersion
      const data=await call('List',{term:filter,page,saved:onlySaved})
      if(v!==listVersion)return
      el('.talk-history').innerHTML=data.items.map(t=>btn('history',`<small>${subjects[t.subject]}</small>${esc(t.title)}`,t.thread===thread?.thread?'chosen':'',t.thread)).join('')||
        `<p>${filter||onlySaved?'没有找到相关会话':'发出第一条消息后，历史会话会保存在这里。'}</p>`
      el('.talk-pages').innerHTML=(page?btn('prev','上一页'):'')+(data.more?btn('next','下一页'):'')
    }
    function paint(){
      el('.talk-title').textContent=thread?.title||'新建会话'
      el('.talk-manage').hidden=!thread||!!active
      el('.talk-subject').innerHTML=Object.entries(subjects).map(([key,s])=>btn('subject',s,subject===key?'picked':'',key)).join('')
      el('.talk-subject').querySelectorAll('button').forEach(b=>{b.disabled=!!thread||!!active;b.setAttribute('aria-pressed',String(b.dataset.v===subject))})
      el('.talk-voice').textContent='♫ 朗读设置'
      el('.talk-mode').textContent=cloud?'豆包 Mini · 切换到基础提示':'基础提示'+(home.cloud?' · 切换到豆包':'')
      el('.talk-mode').disabled=!home.cloud||!!active
      el('.talk-info').textContent=cloud?hint?'原题不会自动发送。只发送你输入的问题和最近三轮云问答。':'问题和最近三轮云问答会发给豆包。请勿填写个人信息。':'基础提示仅支持基础算术和学习提示。'+(home.cloud?'可切换至云答疑。':'家长可在家庭管理中开启云答疑。')
      el('.talk-send').textContent=active?'停止生成':'发送'
      el('textarea').disabled=!!active
      // Only the visible problem belongs to this view. History must not keep it.
      const context=el('.talk-origin')
      context.hidden=!hint||!original
      context.querySelector('p').textContent=hint?original:''
      el('.talk-work').classList.toggle('with-origin',!context.hidden)
      const log=el('.talk-log')
      log.innerHTML=(!turns.length&&!hint?`<section class="talk-intro"><img alt="" src="/kitten.png"><h2>今天想弄懂什么？</h2>
        <p>告诉我你卡在哪一步，我们一起想办法。</p><div>${ideas[subject].map(x=>btn('idea',esc(x),'outline',x)).join('')}</div></section>`:'')+
        (hint?`<article><small>原题提示 · 已记为辅助作答</small><p>${esc(hint.text)}</p>${btn('readHint','▷ 朗读提示','text')}</article>`:'')+
        turns.map(t=>`<article class="talk-question"><p>${esc(t.question)}</p></article><article><small>我的老师</small><p>${esc(t.reply|| (t.status==='streaming'?'正在想…':'没有完整的回复'))}</p>
          ${t.status==='completed'?btn('read','▷ 朗读','text',t.request)+btn('bookmark',t.saved?'★ 已收藏':'☆ 收藏','text',t.request)+(!hint&&subject!=='general'&&user.practiceGrades?.includes(user.grade)?btn('practice','去练习','text',t.request):''):t.status==='streaming'?'':'<small>本次回答已中断</small>'+btn('retry','重新提问','text',t.request)}</article>`).join('')
      log.scrollTop=log.scrollHeight
      for(const b of box.querySelectorAll('[data-talk=history],[data-talk=new]'))b.disabled=!!active
    }
    function fresh(){
      stopSound();serial++;thread=null;turns=[];hint=null;el('textarea').value='';warning('');box.classList.remove('show-list')
      paint();el('textarea').focus()
      list().catch(error)
    }
    async function history(id){
      stopSound()
      const epoch=++serial,r=await call('History',{thread:id})
      if(epoch!==serial)return
      thread=r.thread;subject=thread.subject;turns=r.turns;hint=null
      el('textarea').value='';box.classList.remove('show-list')
      const last=turns.at(-1)
      active=last?.status==='streaming'?last.request:null
      paint();list().catch(error)
      if(active)poll(last,epoch).catch(error)
    }
    async function poll(row,epoch){
      let retry=0
      while(alive()&&epoch===serial&&active===row.request){
        try{
          const r=await call('Read',{request:row.request,after:row.reply.length})
          if(epoch!==serial||active!==row.request)return
          row.reply+=r.text;row.status=r.status;retry=0
          if(row.status!=='streaming')active=null
          paint()
          if(!active){
            await list()
            return
          }
        }catch(e){
          if(!e.network||++retry>3)throw e
          warning('连接暂时中断，正在继续接收…')
        }
        await sleep(260)
      }
    }
    async function send(saved){
      const field=el('textarea')
      if(active){
        const request=active
        const r=await call('Stop',{request})
        if(active!==request)return
        const row=turns.find(t=>t.request===request)
        if(row){row.reply=r.text;row.status=r.status}
        active=null;serial++;paint();return
      }
      const question=(saved||field.value).trim()
      if(!question){field.focus();return}
      const cmd={subject,cloud,thread:thread?.thread,request:crypto.randomUUID(),question}
      const epoch=++serial
      const row={question,reply:'',request:cmd.request,status:'streaming'}
      active=row.request;turns.push(row);field.value='';stopSound();paint()
      let accepted=false
      try{
        let r
        try{r=await call('Send',cmd)}catch(e){if(!e.network)throw e;r=await call('Send',cmd)}
        if(epoch!==serial)return
        accepted=true
        thread=thread?{...thread,version:thread.version+1}:{thread:r.thread,version:1,title:[...question].slice(0,24).join(''),subject}
        await poll(row,epoch)
      }catch(e){
        if(epoch!==serial)return
        if(!accepted){turns.pop();field.value=question}else row.status='interrupted'
        active=null;paint();throw e
      }
    }
    function settings(){
      stopSound();voiceSubject=subject;choice={...reader[voiceSubject]}
      el('.talk-work').hidden=true;el('.talk-settings').hidden=false;voices()
    }
    function back(){
      stopSound();el('.talk-work').hidden=false;el('.talk-settings').hidden=true;paint()
    }
    function voices(){
      const options=deviceVoices(voiceSubject)
      const label=voiceSubject==='english'?'英语':'中文'
      el('.talk-settings').innerHTML=`<div class="talk-row">${btn('back','‹ 返回对话','text')}<small>本机朗读</small></div>
        <h2>选择老师的声音</h2><p>各科的语音和速度保存在这台设备上。仅使用设备自带的本地语音。</p>
        <div class="talk-tabs">${Object.entries(subjects).map(([k,v])=>btn('voiceTab',v,voiceSubject===k?'picked':'',k)).join('')}</div>
        <label class="talk-voice-pick">${label}声音<select data-field="speaker">
        <option value="">自动选择本机${label}声音</option>${options.map(v=>`<option value="${esc(v.voiceURI)}" ${v.voiceURI===choice.uri?'selected':''}>${esc(v.name)} · ${esc(v.lang)}</option>`).join('')}</select></label>
        ${!options.length?`<p>暂未找到本地${label}声音。请在设备设置中安装对应语音，或稍后重新打开此页。</p>`:''}
        <label class="talk-voice-pick">朗读速度<select data-field="speed">${[0.8,1,1.2].map(n=>`<option ${speedFor(choice.speed)===n?'selected':''} value="${n}">${n} 倍</option>`).join('')}</select></label>
        <div class="talk-row">${btn('preview','▷ 试听','outline')}${btn('save','保存'+subjects[voiceSubject]+'设置','primary')}</div>`
    }
    function speak(opts){
      stopSound()
      const k=opts.preview?voiceSubject:subject,pref=opts.preview?choice:reader[k]||{}
      const voices=deviceVoices(k)
      const voice=voices.find(v=>v.voiceURI===pref.uri)||voices.find(v=>v.default)||voices[0]
      const text=opts.preview?(k==='english'?'Good morning!':'你好，我们一起学习。'):opts.hintId?hint?.text:turns.find(t=>t.request===opts.request)?.reply
      if(!voice||!text||!window.SpeechSynthesisUtterance)return warning('当前设备无可用的本地语音，请在系统设置中安装对应语言。')
      const serial=playing,queue=text.match(/[\s\S]{1,150}/gu)||[]
      const next=()=>{
        if(serial!==playing||!alive())return
        if(!queue.length){stopSound();return}
        const u=new SpeechSynthesisUtterance(queue.shift())
        u.voice=voice;u.lang=voice.lang;u.rate=speedFor(pref.speed)
        u.onend=next;u.onerror=()=>{if(serial===playing){stopSound();warning('朗读未完成，请检查设备声音后重试。')}}
        synth.speak(u)
      }
      el('.talk-stop').hidden=false;el('.talk-voice-state').textContent='正在朗读'
      next()
    }
    async function act(b){
      const op=b.dataset.talk,v=b.dataset.v
      warning('')
      if(op==='exit')return exit()
      if(op==='quiet')return stopSound()
      if(op==='native'&&user.native){await call('Home');exit();return native()}
      if(op==='consent'){
        const enabled=b.dataset.on!=='true'
        if(enabled&&!confirm('同意将该孩子主动发送的问题和最近三轮云问答发给方舟，并计入家庭 AI 用量吗？'))return
        await call('Consent',{student:v,enabled});return consent()
      }
      if(op==='list'){box.classList.toggle('show-list');return}
      if(op==='history'&&!active)return history(v)
      if(op==='new'&&!active)return fresh()
      if(op==='prev'||op==='next'){page+=op==='next'?1:-1;return list()}
      if(op==='subject'&&!thread&&!active){stopSound();subject=v;paint()}
      if(op==='mode'&&!active&&home.cloud){cloud=!cloud;paint()}
      if(op==='idea'){el('textarea').value=v;el('textarea').focus()}
      if(op==='send')return send()
      if(op==='retry'&&!active)return send(turns.find(x=>x.request===v)?.question)
      if(op==='rename'){
        const title=prompt('修改会话标题',thread.title)?.trim()
        if(title){await call('Rename',{thread:thread.thread,version:thread.version,title});await history(thread.thread)}
      }
      if(op==='delete'&&confirm('删除这段会话、其中的消息和收藏？')){
        stopSound();await call('Delete',{thread:thread.thread,version:thread.version});return fresh()
      }
      if(op==='voice')return settings()
      if(op==='voiceTab'){stopSound();voiceSubject=v;choice={...reader[v]};voices()}
      if(op==='back')return back()
      if(op==='save'){
        reader[voiceSubject]={uri:choice.uri||'',speed:speedFor(choice.speed)}
        try{localStorage.setItem(prefKey,JSON.stringify(reader))}catch{return warning('设备未允许保存设置')}
        back();warning('已保存'+subjects[voiceSubject]+'朗读设置')
      }
      if(op==='saved'){
        onlySaved=!onlySaved;page=0;b.textContent=onlySaved?'查看全部':'我的收藏';return list()
      }
      if(op==='bookmark'){
        const t=turns.find(x=>x.request===v)
        if(!t)return
        t.saved=(await call('Save',{request:v,saved:!t.saved})).saved
        paint();return list()
      }
      if(op==='practice'){
        const src=await call('Practice',{request:v})
        const {items}=await api('practiceList',{grade:src.grade})
        if(!alive())return
        if(!items.some(x=>x.subject===src.subject))return warning('本年级这门课暂时没有可用的练习。')
        exit();return practice(src)
      }
      if(op==='preview')return speak({preview:true})
      if(op==='read')return speak({request:v})
      if(op==='readHint')return speak({hintId:hint.id})
    }
    box.addEventListener('click',e=>{
      const b=e.target.closest('[data-talk]')
      if(b)act(b).catch(error)
    })
    box.addEventListener('change',e=>{
      if(!e.target.dataset.field)return
      stopSound()
      if(e.target.dataset.field==='speaker')choice.uri=e.target.value
      else choice.speed=Number(e.target.value)
      voices()
    })
    box.addEventListener('input',e=>{
      if(e.target.type==='search'){filter=e.target.value;page=0;list().catch(error)}
    })
    box.addEventListener('keydown',e=>{
      if(e.target.tagName==='TEXTAREA'&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&!active){
        e.preventDefault();send().catch(error)
      }
    })
    try{
      if(user.owner)return await consent()
      home=await call('Home')
      cloud=home.cloud
      box.innerHTML=head('AI 辅导课堂')+`<div class="talk-work"><aside>
        ${btn('new','＋ 新建会话','primary')}<input type="search" placeholder="搜索会话" aria-label="搜索会话" maxlength="60">${btn('saved','我的收藏','outline')}<div class="talk-history"></div><div class="talk-pages"></div>
        ${user.native?btn('native','打开历史会话 ↗','outline'):''}</aside>
        <section class="talk-chat"><div class="talk-row talk-top">${btn('list','历史','talk-toggle')}<b class="talk-title"></b><div class="talk-manage">${btn('rename','改名','text')}${btn('delete','删除','text')}</div></div>
        <div class="talk-row talk-controls"><div class="talk-subject"></div>${btn('voice','','talk-voice')}</div>
        <section class="talk-origin" hidden><small>当前习题</small><p></p><b>分步练习</b>
        <ol><li>读题，圈出已知条件</li><li>看提示，想一想卡在哪一步</li><li>回到原题，自己试一次</li></ol>
        <small>这次提示会记录为辅助作答。</small></section>
        <div class="talk-log" aria-live="polite"></div>
        <section class="talk-entry"><div class="talk-row">${btn('mode','','talk-mode')}<span class="talk-info"></span></div>
        <div class="talk-compose"><textarea maxlength="900" rows="2" aria-label="向老师提问" placeholder="写下问题，或告诉我哪一步没听懂…"></textarea>${btn('send','发送','primary talk-send')}</div></section></section></div>
        <section class="talk-settings" hidden></section><div class="talk-note" role="status"></div>`
      el('.talk-stop').hidden=true
      paint();el('textarea').focus();await list()
      timer=setInterval(async()=>{
        if(watching||!alive())return
        watching=true
        try{
          const latest=await call('Home')
          if(home.cloud!==latest.cloud){home=latest;cloud=false;paint();warning(latest.cloud?'家长已开启云答疑，可以切换到豆包。':'授权已关闭，已切换到基础提示。')}
        }catch(e){if(alive())error(e)}finally{watching=false}
      },5500)
    }catch(e){if(alive()){exit();throw e}}
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)close()})
  return {open,close}
}
