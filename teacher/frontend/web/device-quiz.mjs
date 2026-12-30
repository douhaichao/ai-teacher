// Keep the same classroom shell. Only generation and independent verification use the relay.
export function reviewPlan(tracks,today,course='自动'){
  const inCourse=x=>['语文','数学','英语'].includes(x.subject)&&(course==='自动'||course===x.subject)
  const pick=x=>({subject:x.subject,name:x.name})
  const due=tracks.filter(x=>inCourse(x)&&(x.phase==='retest'||x.phase==='practice'&&x.next<=today))
    .sort((a,b)=>Number(b.phase==='retest')-Number(a.phase==='retest')||b.misses-a.misses||(a.due||0)-(b.due||0))
    .slice(0,2).map(pick)
  const skip=tracks.filter(x=>inCourse(x)&&(x.phase==='waiting'||x.phase==='mastered'||x.phase==='practice'&&x.next>today)).slice(-12).map(pick)
  return {skills:due.map(x=>x.name),review:due,exclude:skip}
}
export function mountDeviceQuiz(root,{api,s,esc,say,question}){
  const box=root.querySelector('[data-ft=sheets]')
  let paper,busy=false,hidden=true,closed=false,focus
  const active=()=>!hidden&&!paper?.done&&paper?{sheet:paper.id,index:paper.index}:null
  const event=()=>root.dispatchEvent(new CustomEvent('practice-item',{detail:active()}))
  const btn=(action,title,css='outline')=>`<button type="button" data-local="${action}" class="${css}">${title}</button>`
  function draw(content){
    if(closed)return
    box.hidden=false;hidden=false;root.classList.add('ca-sheets')
    box.innerHTML=`<article class="ft-question"><div class="ft-line"><b>今日练习</b>${btn('close','收起','text')}</div>${content}</article>`
    event()
    box.scrollIntoView({block:'nearest'})
  }
  function show(){
    const {index:i,items,answers}=paper
    const prev=items[i-1]
    const last=i?`<details ${paper.done?'open':''}><summary>第 ${i} 题 · ${answers[i-1].correct?'答对了':'已记入错题本'} · 看讲解</summary><p>${esc(prev.options[prev.answer])}　${esc(prev.why)}</p></details>`:''
    if(paper.mode==='daily')label(paper.done?'今日练习 · 已完成':'今日练习 · 继续')
    if(paper.done){
      const detail=items.map((x,j)=>`<details><summary>${j+1}. ${esc(x.name)} · ${answers[j].correct?'答对':'待巩固'}</summary><p>${esc(x.prompt)}</p><p>参考答案　${esc(x.options[x.answer])}</p><p>${esc(x.why)}</p></details>`).join('')
      return draw(`<h2>完成 ${items.length} 题，答对 ${answers.filter(a=>a.correct).length} 题</h2><p>已获得 20 颗学习豆</p>${detail}`)
    }
    const x=items[i]
    draw(last+`<small>第 ${i+1} / ${items.length} 题 · ${esc(x.subject)}</small><h2>${esc(x.prompt)}</h2>
      ${x.options.map((o,j)=>btn(String(j),'ABCD'[j]+'　'+esc(o))).join('')}
      <div class="ft-actions">${btn('miss','暂时不会')+btn('ask','问老师','text')}</div>
      <small>可以在对话框输入选项。答错或选“不会”自动收录。</small>`)
  }
  const trigger=root.querySelector('[data-ft=papers]')
  let dateChecked=-1,preparing=null,timer
  const label=text=>{if(trigger&&!closed)trigger.textContent=text}
  const todayNumber=()=>Math.floor((Date.now()+28800000)/86400000)
  async function prepareToday(){
    const today=todayNumber()
    if(!s.autoDaily||closed||document.hidden||!s.canStudy||preparing||dateChecked===today||busy)return
    dateChecked=today
    preparing=(async()=>{
      const data=await api('deviceDay',{mode:'daily'})
      if(closed||document.hidden)return
      if(data.paper){label(data.paper.done?'今日练习 · 已完成':'今日练习 · 继续');return}
      label('今日练习 · 备卷中')
      const ready=await api('agentSheetQuiz',{automatic:true,mode:'daily',course:'自动',unit:0,level:'标准',
        count:s.deviceCalendar.formats.daily.count,...reviewPlan(data.tracks,today),text:'优先复测到期考点，换情境出新题，覆盖本学期已学内容。'})
      label(ready?'今日练习 · 已备好':'今日练习')
    })().catch(e=>{
      label('今日练习')
      if(!closed&&!e.stale)say('今日自动出卷未完成，可手动重试。'+e.message)
    }).finally(()=>{preparing=null})
    await preparing
  }
  if(s.autoDaily){
    document.addEventListener('visibilitychange',prepareToday)
    timer=setInterval(prepareToday,60000)
    queueMicrotask(prepareToday)
  }
  async function expand(mode='daily',course='自动',unit=0,level='标准',text=''){
    if(preparing&&mode==='daily')await preparing
    if(closed)return
    const data=await api('deviceDay',{mode})
    const today=Math.floor((Date.now()+28800000)/86400000)
    if(data.paper&&(!data.paper.done||Math.floor((data.paper.at+28800000)/86400000)===today)){
      paper=data.paper;return show()
    }
    const plan=reviewPlan(data.tracks,today,course),skills=plan.skills
    const count=s.deviceCalendar.formats[mode]?.count||3
    focus={mode,course,unit,level,count,...plan}
    paper=null
    draw(`<h2>${esc(course==='自动'?'综合':course)} · ${count} 题</h2>
      <p>${skills.length?'优先复习 '+skills.map(esc).join('、'):'结合当前进度练习'}，穿插新方向。</p>
      <label>想重点练什么<input maxlength="500" data-local-topic value="${esc(text)}" placeholder="例如，数轴距离"></label>
      <p>生成和验题会发送年级、进度、上述考点和要求，使用两次 AI 额度。作答记录只保存在本机。</p>${btn('go','确认生成','primary')}`)
  }
  async function answer(choice){
    paper=await api('deviceAnswer',{...active(),choice})
    show()
  }
  function hide(){box.hidden=hidden=true;root.classList.remove('ca-sheets');event()}
  box.addEventListener('click',async e=>{
    const target=e.target.closest('[data-local]')
    if(!target||busy)return
    const k=target.dataset.local
    busy=true;target.disabled=true
    try{
      if(k==='close')hide()
      else if(k==='go'){
        target.textContent='正在出题并验题…'
        paper=await api('agentSheetQuiz',{...focus,text:box.querySelector('[data-local-topic]').value.trim()||'按本学期已学范围出题'})
        show()
      }else if(k==='ask')question(active())
      else await answer(k==='miss'?-1:Number(k))
    }catch(err){say(err.message);if(k==='go')target.textContent='重试'}
    finally{busy=false;target.disabled=false}
  })
  return {active,expand,hide,context:()=>({...s.localProfile,calendar:s.deviceCalendar}),save:async()=>{},dispose(){closed=true;clearInterval(timer);document.removeEventListener('visibilitychange',prepareToday)},
    async intent(text){if(/^(今日练习|复习错题|随堂测验)$/.test(text)){await expand();return true}return false},
    async replyToItem(ref,text){
      if(!active()||ref.sheet!==paper.id||ref.index!==paper.index||busy)return false
      const v=text.trim().toUpperCase(),i='ABCD'.indexOf(v)
      if((v.length===1&&i>=0)||/^(不会|暂时不会|不知道)$/.test(v)){await answer(i);return true}
      paper=await api('deviceAnswer',{...ref,help:true});return false
    }}
}
