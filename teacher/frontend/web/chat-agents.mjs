import {initialRegion} from './region-options.mjs'
import {regionFields,readRegion} from './region-picker.mjs'
import {termPoems} from './term-poems.mjs'
// Chat activities. Speech and playback stay on the device, never in a submission.
const modes={
  daily:['随堂测验','M5 4h14v17H5z M9 2v4h6V2z M8 11l2 2 5-5 M9 17h6','先练常错的知识点，再试 1～2 道新方向题。没拍过试卷也能开始。','比如，考考我今天学的一元一次方程'],
  mid:['期中考试','M5 3h14v18H5z M9 8h6M9 12h3 M9 17h6','在当前可考范围内跨单元抽查基础、易混点和应用。','比如，英语期中，重点练一般现在时'],
  final:['期末考试','M3 5h5v14H3zM9 3h5v16H9zM16 6l4-1 2 13-4 1z','均衡抽查已开放的知识点，最后做跨单元综合题。','比如，来一套有难度的数学期末模拟题'],
  reading:['阅读理解','M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14','先读完整原文，再逐题找证据、推断动机，按采分点补答。','说说感兴趣的题材，或粘贴你想读的文章'],
  echo:['英语跟读','M4 15v-3a8 8 0 0 1 16 0v3 M4 13h4v7H5a1 1 0 0 1-1-1z M20 13h-4v7h3a1 1 0 0 0 1-1z','听一句，读一句。录音只在这台设备回放，离开后清除。','输入英语句子，或告诉我想练的场景'],
  poem:['背诵古诗','M6 3h14v15H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M4 16v3q0 2 2 2h13 M10 7v7m5-7v5','听老师领读，点开每一句看解释，再遮住原文试着背。','输入诗名、诗句，或者问问这一句是什么意思']
}
const lines=[
  ['Can I borrow your pencil?', '我能借用你的铅笔吗？','Can I / borrow your pencil?','borrow /ˈbɒrəʊ/ 借入，重读第一个音节。'],
  ['Could you show me how to get to the library?', '你能告诉我怎么去图书馆吗？','Could you show me / how to get to the library?','library /ˈlaɪbrəri/ 图书馆。重读 show 和 library。'],
  ['I was about to leave when the lights went out.', '我正要离开，灯突然灭了。','I was about to leave / when the lights went out.','leave /liːv/ 离开。重读 leave 和 out，when 引出突然发生的事。'],
  ['If I had known the bridge was closed, I would have taken a different route.', '要是早知道桥封了，我就走另一条路了。','If I had known / the bridge was closed, / I would have taken / a different route.','route /ruːt/ 路线。重读 known、closed、different，留意对过去的假设。']
]
const exam=k=>['daily','mid','final'].includes(k)
const options=(items,value)=>items.map(x=>'<option'+(x===value?' selected':'')+'>'+x+'</option>').join('')
const button=(id,label,css='text')=>'<button type="button" class="'+css+'" data-ca="'+id+'">'+label+'</button>'
export function mountModes(root,{s,esc,sheets,say,speak,send,grade,ready,report}){
  const by=k=>root.querySelector('[data-ft="'+k+'"]')
  const panel=by('lesson'),rail=by('modes'),input=by('input'),base=input.placeholder
  const get=k=>panel.querySelector('[data-param="'+k+'"]')
  const disabled=s.privacy&&!s.privacy.ai
  let mode='',course='自动',unit=0,level='标准',poem=0,pos=0,blind=false
  let selectedLine='',termOverride=''
  const defaultTerm=()=>{
    const month=new Date(Number(s.now)+8*3600000).getUTCMonth()+1
    return sheets.context()?.calendar?.term||(month>=9||month<=1?'上学期':'下学期')
  }
  const term=()=>termOverride||defaultTerm()
  const book=()=>termPoems(s.grade,term())
  const selected=()=>book()[poem]||book()[0]
  let recorder,url,epoch=0,stopTimer,collapsed=false
  const key=()=>sheets.context()?.progressSlot?'dt-pace:'+sheets.context().progressSlot+':'+course:''
  const syncUnit=()=>{
    if(!exam(mode)&&mode!=='reading'&&mode!=='echo')return
    let saved=0
    try{if(key())saved=Number(sessionStorage.getItem(key()))}catch{}
    unit=Number.isInteger(saved)&&saved>=0&&saved<=30?saved:0
    if(get('unit'))get('unit').selectedIndex=unit
  }
  const sample=()=>lines[Math.min(3,Math.max(0,Math.floor((s.grade-1)/3)+({'带读':-1,'标准':0,'挑战':1}[level])))]
  const text=()=>selectedLine||(mode==='echo'?sample()[0]:selected()[2][pos][0])
  const scroll=()=>{if(!panel.hidden)by('scroll').scrollTop+=panel.getBoundingClientRect().top-by('scroll').getBoundingClientRect().top-14}
  const stopAudio=()=>{
    epoch++
    clearTimeout(stopTimer)
    window.speechSynthesis?.cancel()
    if(recorder){if(recorder.state==='recording')recorder.stop();recorder.stream.getTracks().forEach(x=>x.stop());recorder=null}
    if(url){URL.revokeObjectURL(url);url=''}
    const rec=panel.querySelector('[data-ca=record]')
    if(rec){rec.textContent='录音跟读';rec.disabled=false;get('voice')?.replaceChildren()}
  }
  function toolbar(){
    rail.innerHTML=Object.entries(modes).map(([k,[name,path]])=>'<button type="button" data-ca="pick-'+k+'" aria-pressed="'+(k===mode)+'"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>'+name+'</button>').join('')
  }
  function readAlong(){
    const english=mode==='echo',row=sample(),[title,author,verses]=selected()
    let material=''
    if(selectedLine){
      material='<h2>'+esc(selectedLine)+'</h2>'+button('reset','返回示例')
    }else if(!english){
      material='<div class="ca-fields"><label>'+grade(s.grade)+' · 学期<select aria-label="选择学期" data-param="term">'+options(['上学期','下学期'],term())+'</select></label>'+
        '<label>参考篇目 · '+book().length+' 篇<select aria-label="选择古诗" data-param="poem">'+options(book().map(p=>p[0]),title)+'</select></label></div>'+
        '<small>'+author+' · 第 '+(pos+1)+' / '+verses.length+' 句 · 以本校课本为准</small>'+
        '<div class="ca-verse">'+verses.map(([line],i)=>button('line-'+i,blind?line[0]+' · · · ·':line,i===pos?'soft':'text')).join('')+'</div>'+
        '<div class="ft-actions">'+button('whole','听全诗')+button('blind',blind?'看原文':'遮字背诵')+button('next',pos+1===verses.length?'回到首句':'下一句')+'</div>'+
        (blind?'<p>试着背出这一句，再听示范核对。</p>':'<p>'+esc(verses[pos][1]||'选一句听读，试着用自己的话说一遍。想知道意思，可以请老师逐句讲。')+'</p>')
    }else{
      material='<h2 lang="'+(english?'en':'zh')+'">'+esc(text())+'</h2>'+'<p>'+row[1]+'<br><b lang="en">'+row[2]+'</b><br>'+row[3]+'</p>'
    }
    return '<section class="ca-listen">'+material+'<div class="ft-actions">'+button('speak','听示范','soft')+button('slow','慢速')+button('record','录音跟读','outline')+'</div><div role="status" data-param="voice"></div></section>'
  }
  function context(){
    const q=sheets.context()
    if(!q)return '<small>按账号的年级和当前月份安排，可补充正在学的课题。</small>'
    const area=[...new Set(initialRegion(q).filter(Boolean))].join(' · ')
    const c=q.calendar
    const address=s.privacy?'<button class="text" data-action="nav" data-value="privacy">到学习中心修改</button>':
      '<details><summary>修改地区'+(s.solo?'':'和学校')+'</summary><div class="ca-fields" data-areas>'+
      regionFields(q,esc,'data-param')+
      (s.solo?'':'<label>学校或简称（选填）<input data-param="school" maxlength="80" value="'+esc(q.school)+'"></label><label class="ca-check"><input type="checkbox" data-param="consent">同意在本机账号保存学校信息</label>')+
      button('region','保存','soft')+'</div></details>'
    const change=q.suggestedGrade>s.grade?'<button type="button" class="text" data-action="grade">已到新学年，预计是'+grade(q.suggestedGrade)+'。确认年级</button>':''
    return change+(exam(mode)?'<div class="ca-range"><b>'+esc(c.range)+'</b> · '+c.formats[mode].count+' 题，约 '+c.formats[mode].minutes+' 分钟'+'</div>':'')+'<details class="ca-region"><summary>'+esc(area||'未填写地区')+' · '+grade(s.grade)+' · '+c.month+' 月 · '+c.term+'第 '+c.week+' 周（估计）</summary><small>'+esc(c.basis)+' · '+esc(c.date)+' · '+(mode==='poem'?'全学期可选':('预计提前 '+c.ahead+' 天开放，'+esc(c.range)))+' · '+esc(q.school||'学校未填')+'。校名不发给模型。填过学校后，本页按学校、年级、学科记住本月进度，关闭标签页后清除。可在输入框补充课题。</small>'+address+'</details>'
  }
  function draw(){
    toolbar()
    panel.hidden=!mode||collapsed
    root.classList.toggle('ca-selected',!!mode)
    by('intro').hidden=!!mode
    by('notice')?.toggleAttribute('hidden',!!mode)
    input.placeholder=mode&&!disabled?modes[mode][3]:base
    if(!mode){panel.replaceChildren();return}
    if(collapsed)return
    const isExam=exam(mode),read=mode==='reading'
    const actions=mode==='daily'?
      (disabled?'':button('verified','开始随堂测验','primary')+button('start','逐题对话','outline')):
      (disabled?'':button('start',selectedLine?'问老师这句':isExam?'开始逐题对话':read?'生成阅读练习':mode==='poem'?'请老师讲这一句':'和老师练这一句','primary'))+
      (isExam?button('verified','计分测验','outline'):'')
    panel.innerHTML='<div class="ft-line"><h2>'+modes[mode][0]+'</h2>'+button('leave','返回对话')+'</div><p>'+modes[mode][2]+'</p>'+
      '<div class="ca-fields">'+(isExam||read?'<label>学科<select data-param="course">'+options(read?['语文','英语']:['自动','数学','语文','英语'],course)+'</select></label>':'')+
      '<label>难度<select data-param="level">'+options(['带读','标准','挑战'],level)+'</select></label>'+
      (mode!=='poem'?'<label>本校进度<select data-param="unit">'+options(['按月份估算',...Array.from({length:30},(_,i)=>'到第 '+(i+1)+' 单元')],unit?'到第 '+unit+' 单元':'按月份估算')+'</select></label>':'')+'</div>'+
      '<div data-param="context">'+context()+'</div>'+
      (isExam||read&&!selectedLine?'':readAlong())+
      '<div class="ft-actions ca-buttons">'+actions+'</div>'+
      '<small>'+(disabled?'在线 AI 已暂停。':mode==='daily'?'每天一份计分测验，答错或选「不会」自动记入错题本。逐题对话仅讲解，不计分。两种方式都使用 AI 额度。':isExam?'逐题对话按 AI 用量计费。计分测验每天共一次，单独验题后批改。':'示范使用设备朗读。向老师提问会使用 AI 额度。')+'</small>'
  }
  function pick(k,data){
    stopAudio()
    mode=k;collapsed=false;pos=0;blind=false;selectedLine=''
    course=data?.course||(k==='echo'?'英语':k==='poem'||k==='reading'?'语文':'自动')
    unit=data?.unit||0;level=data?.level||'标准'
    if(k==='poem'){
      termOverride=data?.poemTerm||''
      poem=book()[data?.poemIndex]?data.poemIndex:0
    }
    if(!data)syncUnit()
    draw()
  }
  function prompt(){
    const scope=course==='自动'?(mode==='daily'?'优先选我失分最多的学科，没有记录时就按当前年级进度选题。':'请先问我想练哪一科。'):'学科选'+course+'。'
    if(exam(mode))return '请带我做一次'+modes[mode][0]+'，'+scope+(unit?'我学到了第 '+unit+' 单元。':'')+'每次只出一道题，等我作答。'
    if(mode==='reading'&&!selectedLine)return '请生成一篇新的'+course+'阅读理解，难度选'+level+'。请先给完整原文和第一道题，等我答完再讲。'
    if(selectedLine)return '带我读这一句，讲清含义和语气，再让我试试。\n'+selectedLine
    if(mode==='poem')return '请带我理解'+term()+selected()[1]+'的《'+selected()[0]+'》中'+'“'+text()+'”，解释这句并考我一次。'
    return '请带我跟读这句话，讲清楚重音和句意，再让我换个情境试试。\n'+text()
  }
  async function record(){
    if(recorder){recorder.stop();return}
    if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)return say('此浏览器暂不支持录音，可先听示范。')
    stopAudio()
    const n=epoch,out=get('voice'),btn=panel.querySelector('[data-ca="record"]')
    out.textContent='请允许麦克风，仅在本机回放。'
    btn.disabled=true
    let stream
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:true})
      if(n!==epoch){stream.getTracks().forEach(x=>x.stop());return}
      const rec=recorder=new MediaRecorder(stream),chunks=[]
      rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
      rec.onstop=()=>{
        stream.getTracks().forEach(x=>x.stop())
        if(n!==epoch)return
        recorder=null;clearTimeout(stopTimer);btn.textContent='重新录音'
        if(!chunks.length){out.textContent='没有录到声音，请重试。';return}
        const a=document.createElement('audio')
        url=URL.createObjectURL(new Blob(chunks,{type:rec.mimeType||chunks[0].type}))
        a.controls=true;a.src=url;out.replaceChildren(a)
      }
      rec.start()
      btn.textContent='结束录音';out.textContent='正在录音，最多 30 秒'
      stopTimer=setTimeout(()=>{if(n===epoch&&rec.state==='recording')rec.stop()},30000)
    }catch{
      stream?.getTracks().forEach(x=>x.stop());recorder=null
      if(n===epoch)out.textContent='麦克风不可用。请检查浏览器权限，或继续听读。'
    }finally{btn.disabled=false}
  }
  function linesForReply(){
    if(!['poem','echo','reading'].includes(mode))return
    for(const item of Array.from(by('messages').querySelectorAll('.ft-reply')).slice(-8))appendLines(item)
  }
  function appendLines(last){
    if(last.querySelector('.ca-snippets'))return
    const text=last.querySelector('.ft-bubble').textContent
    const segments=text.split(/\n+|(?<=[。！？；])|(?<=[.!?])\s+(?=[A-Z])/u)
      .map(t=>t.replace(/^[#*\s\d.、①-⑩]+|\*+$/g,'').trim())
      .filter(t=>t.length>2&&t.length<=250&&(mode!=='echo'||/[a-z]{2}/i.test(t))).slice(0,80)
    if(!segments.length)return
    const part=document.createElement('details')
    part.className='ca-snippets'
    part.innerHTML='<summary>逐句听读和提问</summary>'+segments.map((t,i)=>'<div><span>'+esc(t)+'</span>'+button('listen-'+i,'听')+button('repeat-'+i,'跟读')+button('about-'+i,'问这句')+'</div>').join('')
    last.append(part)
  }
  async function act(b){
    const k=b.dataset.ca
    if(!ready())return say('请等老师回复完成。')
    if(k.startsWith('pick-')||k==='leave'){
      const wasCovered=root.classList.contains('ca-sheets')
      await sheets.hide()
      const chosen=k==='leave'?'':k.slice(5)
      if(mode===chosen&&(collapsed||wasCovered)){collapsed=false;draw()}
      else pick(mode===chosen?'':chosen)
      scroll()
      return
    }
    if(k.startsWith('repeat-')){
      await sheets.hide()
      stopAudio()
      selectedLine=b.parentElement.querySelector('span').textContent
      collapsed=false
      if(mode!=='poem'&&mode!=='echo')mode='reading'
      draw();scroll()
      return
    }
    if(k.startsWith('listen-')||k.startsWith('about-')){
      const line=b.parentElement.querySelector('span').textContent
      if(k.startsWith('listen-'))return speak(line)
      if(input.value.trim())return say('已保留草稿。先发完或清空，再引用这句。')
      input.value='请讲讲这句话的意思和读法，结合上下文带我理解。\n'+line
      input.dispatchEvent(new Event('input'));input.focus();return
    }
    if(k==='start'){
      if(input.value.trim())return say('输入框里有草稿。直接发送就会按所选助手处理。')
      const suggestion=prompt()
      stopAudio()
      return send(suggestion)
    }
    if(k==='verified'){
      if(input.value.trim())say('已保留对话草稿。计分测验请在“想重点练什么”中填写范围。')
      return sheets.expand(mode,course,unit,level)
    }
    if(k==='region'){
      const region=readRegion(panel)
      if(!region)return
      const local=s.solo?{}:{school:get('school').value.trim(),schoolConsent:get('consent').checked}
      const target=mode
      const fields={...region,...local}
      const waiting=[...panel.querySelectorAll('button,input,select'),...rail.querySelectorAll('button')].filter(el=>!el.disabled)
      for(const el of waiting)el.disabled=true
      try{
        await sheets.location(fields)
        if(mode===target){unit=0;draw()}
        say('已更新。可以选择学校现在学到的单元。')
      }finally{for(const el of waiting)el.disabled=false}
      return
    }
    if(k==='record')return record()
    if(recorder)return say('请先结束录音。')
    if(k==='speak'||k==='slow')return speak(text(),k==='slow' ? .65 : .9)
    if(k==='whole')return speak(selected()[2].map(v=>v[0]).join('。'),.8)
    stopAudio()
    if(k==='reset')selectedLine=''
    if(k==='blind')blind=!blind
    if(k==='next')pos=(pos+1)%selected()[2].length
    if(k.startsWith('line-'))pos=Number(k.slice(5))
    draw()
    if(k.startsWith('line-')||k==='next'||k==='blind'){
      const container=panel.querySelector('.ca-verse')
      const line=container?.children[pos]
      if(line&&container.scrollHeight>container.clientHeight)
        container.scrollTop+=(line.getBoundingClientRect().top-container.getBoundingClientRect().top)-(container.clientHeight-line.clientHeight)/2
      if(k!=='blind')speak(text())
    }
  }
  panel.addEventListener('change',e=>{
    const t=e.target,k=t.dataset.param
    if(k==='course'){course=t.value;syncUnit()}
    else if(k==='level')level=t.value
    else if(k==='unit'){
      unit=t.selectedIndex
      try{if(key())sessionStorage.setItem(key(),String(unit))}catch{}
    }
    else if(k==='term'){termOverride=t.value;poem=0;pos=0;blind=false}
    else if(k==='poem'){termOverride=term();poem=t.selectedIndex;pos=0;blind=false}
    else return
    if(k==='level'&&mode==='echo'||k==='poem'||k==='term'){
      stopAudio()
      panel.querySelector('.ca-listen').outerHTML=readAlong()
      get(k)?.focus()
    }
  })
  root.addEventListener('practice-ready',()=>{const slot=get('context');if(slot&&!collapsed){slot.innerHTML=context();if(!unit)syncUnit()
    if(mode==='poem'&&!termOverride&&!selectedLine&&get('term')?.value!==term()){stopAudio();poem=0;pos=0;draw()}
  }})
  root.addEventListener('click',e=>{
    const b=e.target.closest('button[data-ca]')
    if(b)act(b).catch(err=>{if(err.status===401)report(err);else say(err.message||'请重试')})
  })
  window.addEventListener('pagehide',stopAudio)
  toolbar()
  return {
    stopAudio,
    current:()=>mode?{mode,course,level,unit,...(mode==='poem'?{poemIndex:poem,poemTerm:term()}:{} )}:null,
    reset(){pick('')},
    restore(data){
      if(!data?.mode||!Object.hasOwn(modes,data.mode)){pick('');return}
      pick(data.mode,data)
      collapsed=true;panel.hidden=true;linesForReply()
    },
    dispose(){window.removeEventListener('pagehide',stopAudio);stopAudio()}
  }
}
