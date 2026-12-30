let media,recorder,url,timeout,serial=0,reader,readerURL,playVersion=0,cancelVoice
function stopReading(){
  playVersion++
  cancelVoice?.()
  cancelVoice=null
  reader?.pause()
  reader?.remove()
  if(readerURL)URL.revokeObjectURL(readerURL)
  readerURL=reader=null
  window.speechSynthesis?.cancel()
}
function stopMic(){
  clearTimeout(timeout)
  if(recorder?.state==='recording')recorder.stop()
  for(const track of media?.getTracks()??[])track.stop()
  media=recorder=null
}
export function disposeAudio(){
  serial++
  stopReading()
  stopMic()
  if(url)URL.revokeObjectURL(url)
  url=null
  if('speechSynthesis' in window)speechSynthesis.cancel()
}
window.addEventListener('pagehide',disposeAudio)
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
    disposeAudio()
    const player=document.querySelector('.word-practice audio')
    if(player){player.removeAttribute('src');player.hidden=true}
    const status=document.querySelector('.word-status')
    if(status)status.textContent='已清除临时录音，可以重新录制或默读。'
  }
})
export function playLesson(api,panel,path,ref,notice){
  stopReading()
  const token=playVersion,active=()=>panel.isConnected&&token===playVersion&&!document.hidden
  let part=0
  cancelVoice=()=>notice('')
  const load=async()=>{
    notice('正在准备朗读…')
    for(let i=0;i<180&&active();i++){
      const clip=await api(path,{...ref,part})
      if(!active())return
      if(clip.pending){
        notice('正在准备第 '+(part+1)+' 段，准备好会自动播放。')
        await new Promise(resolve=>setTimeout(resolve,clip.teacher?1100:2500))
        continue
      }
      const bytes=Uint8Array.from(atob(clip.audio),ch=>ch.charCodeAt(0))
      reader?.remove()
      if(readerURL)URL.revokeObjectURL(readerURL)
      readerURL=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}))
      reader=new Audio(readerURL)
      reader.playbackRate=clip.playbackRate||1
      reader.onended=()=>{
        if(!active())return
        if(++part<clip.count)load().catch(fail)
        else{stopReading();notice(path==='talkWord'?'现在请你读一遍。':'朗读完毕，可以重听。')}
      }
      reader.onerror=()=>fail(Error('浏览器无法播放音频，请尝试其他浏览器。'))
      reader.onplaying=()=>{if(active())notice((clip.teacher||'千问')+' · 本地播放 '+(part+1)+' / '+clip.count)}
      try{await reader.play()}catch(e){
        if(!active())return
        if(e.name!=='NotAllowedError')return fail(Error('浏览器无法播放音频，请尝试其他浏览器。'))
        reader.controls=true
        reader.setAttribute('aria-label','老师朗读')
        panel.append(reader)
        notice('声音已准备好，请点播放。')
      }
      return
    }
    if(active())throw Error('仍在准备中，稍后可再次点击播放。')
  }
  const fail=e=>{
    if(!active())return
    stopReading()
    notice(e.name==='NotAllowedError'?'已准备好，请再次点击播放。':e.message||'暂时无法朗读。')
  }
  load().catch(fail)
}
export function coachDesk({api,modal,esc,button,turnData,say,classroom=false,paired=false,individual=false}){
  let word
  async function words(next=false){
    disposeAudio()
    word=await api(next?'coachWordDone':'coachWords',next?{index:word.index,today:word.today}:{})
    const x=word.entry
    if(!x)return modal('英语跟读','<p>今天先到这里。没有练到的单词会保留到下一次。</p>')
    modal('英语跟读',`<div class="word-practice lesson-desk"><div class="lesson-block">
      <small>第 ${word.index+1} 个 · 不计分 · 不上传录音</small>
      <div class="word-reveal"><h2>${esc(x.word)}</h2><p>${esc(x.ipa)}　${esc(x.meaning)}</p>
        <strong>${esc(x.sentence)}</strong>
        ${word.audio?`<div class="lesson-actions">${button('coachSpeak',paired?'英语女老师 · 听读音和例句':classroom?'千问 · 听读音和例句':'听读音和例句','outline')}${button('coachRecord','同意本次录音并开始','soft')}${button('coachStop','停止','text')}</div>
          <audio hidden controls></audio>${button('coachClear','清除录音','text')}`:'<p>家庭未启用设备声音，可以默读。</p>'}
        <p class="word-status" role="status">默读或跟读后，试试遮住单词。</p></div>
      <div class="word-quiz" hidden><p>${esc(x.sentence.replace(new RegExp(x.word,'i'),'______'))}</p>
        <label>补全单词 · ${esc(x.meaning)}<input autocomplete="off" spellcheck="false" maxlength="40" name="spelling"></label>
        ${button('coachCheck','核对拼写','primary')}<p class="word-check" role="status"></p></div>
      <div class="lesson-actions">${button('coachHide','遮词自测','outline')}${button('coachNext','下一个','text')}${button('close','今天先到这里','text')}</div>
      </div></div>`)
  }
  function reply(box,r){
    const graph=r.visual==='grid'?'<div class="coach-grid">'+Array.from({length:10},(_,i)=>'<i class="'+(i<r.n?'fill':'')+'"></i>').join('')+'</div>':
      r.visual==='line'?'<div class="coach-line">'+Array.from({length:r.n+1},(_,i)=>'<span>'+(i-r.n)+'</span>').join('')+'</div>':''
    const lead=r.step?'<strong>'+(r.changed?'换一种方法':r.counter?'已经找对了，回原题检查':'第 2 步 · 试试这个方法')+'</strong>':''
    const columns=r.columns?'<div class="step-columns">'+r.columns.map(x=>'<span>'+esc(x)+'</span>').join('')+'</div>':''
    box.dataset.method=r.action??''
    box.innerHTML=lead+(r.why?'<small>'+esc(r.why)+'</small>':'')+(r.byModel?'<small>AI 根据这一步选了讲法</small>':'')+graph+columns+'<p>'+esc(r.text)+'</p>'+(r.checklist??[]).map(s=>'<small>'+esc(s)+'</small>').join('')+
      (r.stop?'<small>'+esc(r.stop)+'</small>':'')+'<small>小问题不计分，回到原题试一试。</small>'+
      (r.step?'<div class="lesson-actions">'+(r.canChange?button('coachChange','换个讲法','outline'):'')+button('coachReturn','回到原题','soft')+button(individual?'followSkip':'close',individual?'今天到这里':'先休息','text')+'</div>':'')
  }
  function showHint(box,r){
    if(r.reply)return reply(box,r.reply)
    const card=r.card
    box.innerHTML=card?`${card.step?'<small>第 1 步 · 先想一个小问题</small>':''}<strong>${esc(card.ask)}</strong>
      ${card.evidence?'<label>原文里的动作或条件<input name="quote" maxlength="150"></label><label>它说明了什么<input name="link" maxlength="150"></label>':''}
      <div class="lesson-actions">${card.choices.map((x,i)=>button('coachReply',esc(x),'outline',i)).join('')}${button('coachReply','还不确定','text','-1')}${card.step?button('coachReturn','先自己做','text'):''}</div>
      <small>看过提示后会标记为辅助作答。</small>`:esc(r.text)+' 看过提示后会标记为辅助作答。'
  }
  async function act(k,value,f){
    if(k==='coachReturn'){
      f.querySelector('.quick-hint')?.remove()
      f.querySelector('[data-action="stepHint"]')?.removeAttribute('disabled')
      f.querySelector('[name="answer"]')?.focus()
      return
    }
    if(k==='coachChange'){
      const box=f.querySelector('.quick-hint'),r=await api(k,turnData(f))
      if(box?.isConnected)reply(box,r)
      return
    }
    if(k==='coachReply'){
      const box=f.querySelector('.quick-hint'),packet=turnData(f)
      const r=await api(k,{...packet,choice:Number(value),quote:f.elements.quote?.value,link:f.elements.link?.value})
      if(!box.isConnected)return
      reply(box,r)
      if(r.suggest){
        const s=await api('coachSuggest',{...packet,request:crypto.randomUUID()}).catch(()=>null)
        if(s?.reply&&box.isConnected&&box.dataset.method===r.action&&box.childElementCount)reply(box,s.reply)
      }
      return
    }
    if(k==='coachTransfer'){
      const box=f.querySelector('.coach-transfer')
      const r=await api(k,{...turnData(f),answer:f.elements.extra?.value})
      box.innerHTML=r.prompt?'<p>'+esc(r.prompt)+'</p><input aria-label="迁移题答案" name="extra" maxlength="48">'+button(k,'核对一下','outline'):
        '<p>'+(r.result==='correct'?'做对了。':'再看一步。')+esc(r.reason)+' 本题不另发学习豆。</p>'
      return
    }
    if(k==='coachWords'||k==='coachNext')return words(k==='coachNext')
    const panel=document.querySelector('.word-practice')
    if(!panel||!word?.entry)return
    const p=s=>panel.querySelector(s),x=word.entry
    const notice=msg=>p('.word-status').textContent=msg
    const player=p('audio')
    if(k==='coachHide'){
      disposeAudio()
      p('.word-reveal').hidden=true;p('.word-quiz').hidden=false
      p('[data-action="coachHide"]').hidden=true
      p('[name=spelling]').focus()
    }
    if(k==='coachCheck')p('.word-check').textContent=p('[name=spelling]').value.trim().toLowerCase()===x.word?'拼对了！':'再看一遍拼写　'+x.word
    if(!word.audio)return
    if(k==='coachSpeak'){
      if(classroom){
        playLesson(api,panel,'talkWord',{index:word.index,today:word.today},notice)
        return
      }
      stopReading()
      deviceVoice()
    }
    function deviceVoice(){
      const voice=window.speechSynthesis?.getVoices().find(v=>v.localService&&v.lang.startsWith('en'))
      if(!voice)return notice('没有本机英语语音，可以默读。')
      const u=new SpeechSynthesisUtterance(x.word+'. '+x.sentence)
      u.voice=voice;u.lang=voice.lang;u.rate=0.86;speechSynthesis.cancel();speechSynthesis.speak(u)
    }
    if(k==='coachStop'){stopReading();stopMic();notice('已停止。')}
    if(k==='coachClear'||k==='coachRecord'){
      disposeAudio();player.hidden=true;player.removeAttribute('src');notice('已清除录音。')
    }
    if(k==='coachRecord'){
      const key=serial
      if(!window.MediaRecorder||!navigator.mediaDevices?.getUserMedia)return notice('设备不支持录音，可以默读和自测。')
      notice('请在浏览器中选择是否允许麦克风。')
      let pending
      try{
        const input=navigator.mediaDevices.getUserMedia({audio:true})
        input.then(s=>{if(key!==serial)s.getTracks().forEach(t=>t.stop())},()=>{})
        const stream=await Promise.race([input,new Promise((_,reject)=>{pending=setTimeout(reject,10000)})])
        if(key!==serial||!panel.isConnected){stream.getTracks().forEach(t=>t.stop());return}
        media=stream;const rec=recorder=new MediaRecorder(stream),data=[]
        rec.ondataavailable=e=>{if(key===serial&&e.data.size)data.push(e.data)}
        rec.onstop=()=>{
          stream.getTracks().forEach(t=>t.stop())
          if(key!==serial||!panel.isConnected)return
          if(!data.length)return notice('没有录到声音，也可以默读。')
          url=URL.createObjectURL(new Blob(data,{type:rec.mimeType}))
          player.src=url;player.hidden=false;notice('回放只在本页可用，不评口音。')
        }
        rec.start();notice('正在录音，读完按停止。最长 20 秒。')
        timeout=setTimeout(stopMic,20000)
      }catch(e){if(key===serial){
        disposeAudio()
        notice(e?.name==='NotSupportedError'?'录音格式不受支持，可以默读或跳过。':'未取得麦克风权限，可以默读或跳过，不计错。')
      }}
      finally{clearTimeout(pending)}
    }
  }
  return {act,showHint}
}
