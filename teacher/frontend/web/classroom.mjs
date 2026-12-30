const subjects={general:'综合',math:'数学',chinese:'语文',english:'英语'}
const picks=[[3,'温和讲解','陪你想一想'],[58,'清晰推理','一步步拆解'],[12,'慢速听写','听清每一个字'],[74,'朗读示范','留意停顿和重音'],[0,'美式跟读','日常英语'],[2,'英式跟读','语句节奏']]
const ideas={general:['0.40 和 0.4 一样大吗？','什么是绝对值？'],math:['12 × 6','什么是绝对值？'],chinese:['怎么找出一段话的中心？','怎样看出人物的心情？'],english:['How can I introduce myself?','如何理解一般现在时？']}
const qwenPicks=[
  ['serena','苏瑶','普通话 · 轻柔女声'],['vivian','薇薇','普通话 · 明亮女声'],['uncle_fu','傅叔','普通话 · 沉稳男声'],
  ['dylan','晓东','北京话 · 男声'],['eric','阿川','四川话 · 男声'],['ryan','Ryan','英语 · 清晰男声'],['aiden','Aiden','英语 · 自然男声']
]
const qwenFor=en=>qwenPicks.filter(([sid])=>['ryan','aiden'].includes(sid)===en)
const voiceName=sid=>[...picks,...qwenPicks].find(x=>x[0]===sid)?.[1]||((sid===1?'美式女声':sid<58?'普通话女声':'普通话男声')+' '+String(sid).padStart(3,'0'))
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
    const fromTask=!!hint
    const box=document.createElement('dialog')
    box.className='talk';box.setAttribute('aria-label','我的老师')
    const el=s=>box.querySelector(s)
    const btn=(key,title,cls='',v='')=>`<button type="button" class="${cls}" data-talk="${key}" data-v="${esc(v)}">${title}</button>`
    const warning=msg=>{if(el('.talk-note'))el('.talk-note').textContent=msg}
    let home,active,subject=hint?.subject||'general',thread,turns=[],timer,playing=0,audio,url,endPlay,voiceSubject,choice,cloud=false,serial=0,filter='',page=0,onlySaved=false,listVersion=0,watching=false
    let pendingPlay
    function stopSound(){
      if(pendingPlay)api('talkCancel',{playId:pendingPlay}).catch(()=>{})
      pendingPlay=null
      window.speechSynthesis?.cancel()
      playing++;audio?.pause();audio?.remove();endPlay?.();endPlay=null;audio=null
      if(url)URL.revokeObjectURL(url)
      url=null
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
      if([401,403,423].includes(e.status)||hint&&[404,409].includes(e.status)||e.message.includes('账号已切换')){
        exit();say(e.message);return
      }
      warning(e.message||'请稍后重试')
    }
    function head(name){
      return `<header class="talk-head"><img src="/mark.svg" alt=""><strong>${name}</strong><span class="talk-voice-state" role="status"></span>${btn('quiet','停止朗读','talk-stop')}${btn('exit',fromTask?'返回原题':'关闭','talk-exit')}</header>`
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
      const readOnly=!!(thread?.linked&&!hint||hint?.paused)
      el('.talk-title').textContent=hint?'继续问这道题':thread?.title||'新建会话'
      el('.talk-manage').hidden=!thread||!!active
      el('.talk-subject').innerHTML=Object.entries(subjects).map(([key,s])=>btn('subject',s,subject===key?'picked':'',key)).join('')
      el('.talk-subject').querySelectorAll('button').forEach(b=>{b.disabled=!!hint||!!thread||!!active;b.setAttribute('aria-pressed',String(b.dataset.v===subject))})
      el('.talk-voice').textContent=home.paired?
        (subject==='english'?'英语女老师':'语数男老师')+' · '+home.live[subject].speed+' 倍 · 声音设置':
        '♫ '+voiceName((home.live||home.voices)[subject].sid)+(home.qwen&&home.fixed?' / '+voiceName(home.fixed[subject].sid):'')+' · 换声音'
      el('.talk-mode').textContent=cloud?'豆包 Mini · 切换到本地':'本地提示'+(home.cloud?' · 切换到豆包':'')
      el('.talk-mode').disabled=!home.cloud||!!active||!!hint||readOnly
      el('.talk-mode').hidden=!!hint||readOnly
      el('.talk-info').textContent=cloud?'只发送当前问题和最近三轮云问答，请勿填写个人信息。':'本地仅支持基础算术和学习提示。'+(home.cloud?'可切换至云答疑。':'当前未开启云答疑。')
      el('.talk-send').textContent=active?'停止生成':'发送'
      if(hint||readOnly){
        el('.talk-mode').textContent='本地随题讲解'
        el('.talk-info').textContent=readOnly?(hint?'今天先到这里，回到原题保留进度。':'这是随题记录。要继续提问，请从原作业打开。'):'本地随题讲解 · 换题请新建会话。'
      }
      el('.talk-send').disabled=readOnly
      el('textarea').disabled=!!active||readOnly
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
      if(!active&&!readOnly&&(hint||turns.length&&['math','general'].includes(subject)&&!cloud)){
        log.insertAdjacentHTML('beforeend','<div class="talk-follow">'+btn('another','换个例子','outline')+(hint?btn('return','回原题试一试','primary'):'')+'</div>')
      }
      if(readOnly)log.insertAdjacentHTML('beforeend','<p class="talk-paused">'+esc(el('.talk-info').textContent)+'</p>')
      log.scrollTop=log.scrollHeight
      for(const b of box.querySelectorAll('[data-talk=history],[data-talk=new]'))b.disabled=!!active
    }
    function fresh(){
      stopSound();serial++;thread=null;turns=[];hint=null;el('textarea').value='';warning('');box.classList.remove('show-list')
      paint();el('textarea').focus()
      list().catch(error)
    }
    async function history(id,resume=false){
      stopSound()
      const epoch=++serial,r=await call('History',{thread:id})
      if(epoch!==serial)return
      thread=r.thread;subject=thread.subject;turns=r.turns
      if(!resume)hint=null
      if(thread.linked)cloud=false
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
          if(row.status==='interrupted'&&cloud){
            cloud=false
            warning('云答疑中断，已切换到本地提示。点“重新提问”再试，不会自动发送。')
          }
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
      if((thread?.linked&&!hint)||hint?.paused)return
      const cmd={subject,cloud,thread:thread?.thread,request:crypto.randomUUID(),question,...(hint?{hintId:hint.id}:{})}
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
        active=null
        if(!accepted&&cloud&&e.status===429){
          cloud=false;paint()
          warning('已切换到本地提示，问题已保留。确认后可再次发送。')
          return
        }
        paint();throw e
      }
    }
    function settings(){
      stopSound();voiceSubject=subject;choice={...home.voices[voiceSubject]}
      el('.talk-work').hidden=true;el('.talk-settings').hidden=false;voices()
    }
    function back(){
      stopSound();el('.talk-work').hidden=false;el('.talk-settings').hidden=true;paint()
    }
    function selectEngine(engine){
      stopSound()
      const saved=home.voices[voiceSubject]
      const profile=engine==='qwen3'?home.fixed:home.live
      if(profile)choice={...profile[voiceSubject]}
      else if((saved.engine||'kokoro')===engine)choice={...saved}
      else if(engine==='qwen3')choice={engine,sid:qwenFor(voiceSubject==='english')[0][0],speed:1}
      else choice={sid:({general:3,math:58,chinese:12,english:0})[voiceSubject],speed:1}
      voices()
    }
    function voices(){
      const en=voiceSubject==='english',qwen=choice.engine==='qwen3'
      if(home.paired){
        el('.talk-settings').innerHTML=`<div class="talk-row">${btn('back','‹ 返回对话','text')}<small>先试听，再保存语速</small></div>
          <h2>老师的声音</h2><p>语文和数学由同一位男老师讲解，英语由女老师带读。每科可以单独调速。</p>
          <div class="talk-tabs">${Object.entries(subjects).map(([k,label])=>btn('voiceTab',label,voiceSubject===k?'picked':'',k)).join('')}</div>
          <div class="talk-teacher"><strong>${en?'英语女老师':'语数男老师'}</strong>
            <p>${en?'美式英语 · 听完例句，跟着读一遍。':'普通话 · 先听思路，再试着自己说一遍。'}</p>
            <label>${subjects[voiceSubject]}朗读速度<select data-field="speed">${[0.8,1,1.2].map(n=>`<option value="${n}" ${n===choice.speed?'selected':''}>${n} 倍</option>`).join('')}</select></label>
          </div>
          <div class="talk-row">${btn('preview','▷ 试听','outline')}${btn('save','保存'+subjects[voiceSubject]+'语速','primary')}</div>`
        return
      }
      const cards=qwen?qwenFor(en):picks.filter(([sid])=>(sid<3)===en)
      const options=qwen?cards.map(x=>x[0]):Array.from({length:en?3:100},(_,i)=>i+(en?0:3))
      el('.talk-settings').innerHTML=`<div class="talk-row">${btn('back','‹ 返回对话','text')}<small>${qwen?'Qwen3-TTS · 0.6B':home.voice?'Kokoro · 本机合成':'本机语音暂不可用'}</small></div>
        <h2>选择老师的声音</h2><p>各科的答疑和课程朗读可以分别选声音、调语速。</p>
        <div class="talk-tabs">${Object.entries(subjects).map(([k,label])=>btn('voiceTab',label,voiceSubject===k?'picked':'',k)).join('')}</div>
        ${home.qwen||qwen?`<div class="talk-engines" role="group" aria-label="本机语音引擎">
          ${btn('engine','Kokoro · 实时答疑',qwen?'':'picked','kokoro')}${btn('engine','千问 · 课程朗读',qwen?'picked':'','qwen3')}
        </div>`:''}
        ${qwen?`<small class="talk-local">${home.qwen?'单词、课文、听写和固定解析提前在本机生成。更换音色后，首次准备可能需要几十秒。':'本机未启用千问语音，请切换到 Kokoro。'}</small>`:'<small class="talk-local">新会话、老师回复和原题提示使用 Kokoro，点击即可开始合成。</small>'}
        <div class="talk-choices">${cards.map(([sid,title,desc])=>btn('pick',`<b>${title}</b><small>${desc} · ${sid}</small>`,choice.sid===sid?'picked':'',sid)).join('')}</div>
        <div class="talk-filters"><label>全部${en?'英文':'中文'}音色 · ${options.length} 种<select data-field="speaker">${options.map(s=>`<option value="${s}" ${choice.sid===s?'selected':''}>${voiceName(s)}${picks.some(x=>x[0]===s)?' · '+s:''}</option>`).join('')}</select></label>
        <label>朗读速度<select data-field="speed">${[0.8,1,1.2].map(n=>`<option ${choice.speed===n?'selected':''} value="${n}">${n} 倍</option>`).join('')}</select></label></div>
        <div class="talk-row">${btn('preview','▷ 试听','outline')}${btn('save','保存'+subjects[voiceSubject]+(qwen?'朗读声音':'答疑声音'),'primary')}</div>`
    }
    async function speak(opts){
      stopSound()
      const epoch=playing
      const status=el('.talk-voice-state')
      status.textContent='合成中…';el('.talk-stop').hidden=false
      const prefs=opts.preview?{...choice,subject:voiceSubject}:{...(home.live||home.voices)[subject],subject}
      try{
        for(let index=0;playing===epoch;index++){
          status.textContent=opts.preview?'准备试听…':home.paired?'老师正在准备朗读…':'Kokoro 合成中…'
          const playId=opts.preview?undefined:crypto.randomUUID()
          pendingPlay=playId
          const r=await call('Audio',{...opts,...prefs,index,playId})
          if(pendingPlay===playId)pendingPlay=null
          if(playing!==epoch)return
          const bytes=Uint8Array.from(atob(r.audio),c=>c.charCodeAt(0))
          url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}))
          audio=new Audio(url)
          audio.playbackRate=r.playbackRate||1
          await new Promise((resolve,reject)=>{
            endPlay=resolve;audio.onended=resolve
            const failed=()=>reject(Error('浏览器无法播放音频，请尝试其他浏览器。'))
            audio.onerror=failed
            audio.onplaying=()=>{if(epoch===playing)status.textContent='正在朗读'}
            audio.play().catch(e=>{
              if(epoch!==playing)return
              if(e.name!=='NotAllowedError')return failed()
              status.textContent='请点播放'
              audio.controls=true
              audio.className='talk-manual'
              el('.talk-note').before(audio)
            })
          })
          if(epoch!==playing)return
          audio.remove()
          URL.revokeObjectURL(url);url=null;endPlay=null
          if(index+1>=r.count)break
        }
      }catch(e){
        if(epoch!==playing)return
        if(e.status!==503||prefs.engine==='qwen3')throw e
        const local=window.speechSynthesis?.getVoices().find(v=>v.localService&&v.lang.startsWith(prefs.subject==='english'?'en':'zh'))
        const text=opts.preview?(prefs.subject==='english'?'Good morning!':'你好，我们一起学习。'):opts.hintId?hint?.text:turns.find(r=>r.request===opts.request)?.reply
        if(!local||!text)throw e
        const u=new SpeechSynthesisUtterance(text)
        u.voice=local;u.lang=local.lang;u.rate=prefs.speed
        status.textContent='设备朗读'
        await new Promise(resolve=>{endPlay=resolve;u.onend=resolve;u.onerror=resolve;speechSynthesis.speak(u)})
      }finally{if(playing===epoch)stopSound()}
    }
    async function act(b){
      const op=b.dataset.talk,v=b.dataset.v
      warning('')
      if(op==='exit'||op==='return')return exit()
      if(op==='quiet')return stopSound()
      if(op==='native'&&user.native){await call('Home');exit();return native()}
      if(op==='list'){box.classList.toggle('show-list');return}
      if(op==='history'&&!active)return history(v)
      if(op==='new'&&!active)return fresh()
      if(op==='prev'||op==='next'){page+=op==='next'?1:-1;return list()}
      if(op==='subject'&&!hint&&!thread&&!active){stopSound();subject=v;paint()}
      if(op==='mode'&&!active&&home.cloud&&!hint&&!thread?.linked){cloud=!cloud;paint()}
      if(op==='another'&&!active){
        const draft=el('textarea').value,epoch=serial
        await send('我还是不懂，能换个例子吗？')
        if(alive()&&serial===epoch+1&&!el('textarea').value)el('textarea').value=draft
        return
      }
      if(op==='idea'){el('textarea').value=v;el('textarea').focus()}
      if(op==='send')return send()
      if(op==='retry'&&!active)return send(turns.find(x=>x.request===v)?.question)
      if(op==='rename'){
        const title=prompt('修改会话标题',thread.title)?.trim()
        if(title){await call('Rename',{thread:thread.thread,version:thread.version,title});await history(thread.thread,!!hint)}
      }
      if(op==='delete'&&confirm('删除这段会话、其中的消息和收藏？')){
        stopSound();await call('Delete',{thread:thread.thread,version:thread.version});return fresh()
      }
      if(op==='voice')return settings()
      if(op==='voiceTab'){stopSound();voiceSubject=v;choice={...home.voices[v]};voices()}
      if(op==='engine')return selectEngine(v)
      if(op==='pick'){stopSound();choice.sid=choice.engine==='qwen3'?v:Number(v);voices()}
      if(op==='back')return back()
      if(op==='save'){
        Object.assign(home,await call('Voice',{...choice,subject:voiceSubject}))
        back();warning('已保存'+subjects[voiceSubject]+(home.paired?'语速':choice.engine?'的课程朗读声音':'的答疑声音'))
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
      if(e.target.dataset.field==='speaker')choice.sid=choice.engine==='qwen3'?e.target.value:Number(e.target.value)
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
      home=await call('Home',hint?{hintId:hint.id,resume:true}:{})
      cloud=home.cloud&&!hint
      box.innerHTML=head('我的老师')+`<div class="talk-work"><aside>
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
      if(home.resume)await history(home.resume,true)
      else {paint();await list()}
      if(!alive())return
      el('textarea').focus()
      timer=setInterval(async()=>{
        if(watching||!alive())return
        watching=true
        try{
          const latest=await call('Home',hint?{hintId:hint.id}:{})
          if(home.cloud&&!latest.cloud){stopSound();cloud=false;home=latest;paint();warning('已切换到本地提示')}
        }catch(e){if(alive()){exit();say(e.message)}}finally{watching=false}
      },1800)
    }catch(e){if(alive()){exit();throw e}}
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)close()})
  return {open,close}
}
