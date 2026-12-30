export function planner({api,modal,button,esc,grade,label,current}){
  let data
  const card=(v,title)=>`<section class="lesson-block prep-card">
    <div class="flex"><h3>${title} · ${esc(v.date.slice(5))}</h3>
    <span class="prep-mode">${v.issued?.length?'已安排':v.automatic?'自动安排':'建议课程'}</span></div>
    ${v.issued?.length?`<p>今天已安排 ${v.issued.length} 道练习。</p>${v.issued.map(s=>`<div class="prep-point"><b>${esc(s.subject)} · ${esc(s.skill)}</b>
      <small>${esc(s.mode)} · ${esc(s.level)} · ${esc(s.status)}</small></div>`).join('')}`:`<p>${esc(v.message)}</p>`}
    ${v.sections.length?`<small>${v.sections.length} 道 · 约 ${v.minutes} 分钟，含检查时间</small>`:''}
    ${v.sections.map(s=>`<div class="prep-point">
      <b>${esc(s.subject)} · ${esc(s.skill)}　<span>${esc(s.level)}</span></b>
      <small>${esc(s.objective)}</small>
      <ol>${s.steps.map(x=>`<li>${esc(x)}</li>`).join('')}</ol>
      <small>${esc(s.criterion)}</small></div>`).join('')}
    ${v.waiting?`<small>另有 ${v.waiting} 个知识点在等待七天验证。</small>`:''}
  </section>`
  function draw(){
    const {today,next,causes}=data
    modal('我的课程',`<div class="grade-desk lesson-desk prep-desk">
      <div class="flex">${button('gradePlanReturn','‹ 返回练习','text')}<b class="push">${esc(label)} · ${esc(grade)}</b></div>
      <small>明天的安排按现在的进度预估。打开学习桌时会再检查作业、复测和可用时间。</small>
      <div class="prep-grid">${card(today,'今天')}${card(next,'明天')}</div>
      ${causes.length?`<section class="lesson-block prep-reasons"><h3>下一步怎么帮你</h3>
      ${causes.map(x=>`<div class="prep-point"><b>${esc(x.subject)} · ${esc(x.skill)}　${esc(x.label)}</b>
      <small>${esc(x.reason)} · 最近 ${x.sample} 道新题中首错 ${x.misses} 道，借助提示 ${x.assisted} 道</small>
      <p>${esc(x.strategy)}</p></div>`).join('')}</section>`:''}
    </div>`,true)
  }
  return async action=>{
    if(action==='open'){
      data=await api('gradePrepare',{})
      if(current())draw()
      return
    }
  }
}

// Update only this coaching thread. The answer form and its unsent draft stay intact.
export async function guideAction(btn,{api,button,esc,uid}){
  const box=btn.closest('.guide-dialog')
  if(!box||box.dataset.pending)return
  const {task,version,request}=box.dataset
  const action=btn.dataset.action
  if(action==='guideBack'){
    box.innerHTML=button('guideStart','再看老师的引导','soft')
    const field=box.closest('form')?.querySelector('[name=answer]')
    field?.focus({preventScroll:true})
    field?.scrollIntoView({block:'center'})
    return
  }
  function cloudPanel(d){
    if(!d)return ''
    const closed=d.turn>=d.limit
    const entry=(x,i)=>`<div class="reason-entry">
      <small>第 ${d.turn-d.log.length+i+1} 轮 · ${esc(x.style)}</small>
      <b>${esc(x.point)}</b><p>${esc(x.hint)}</p>
      <p class="reason-question">${esc(x.ask)}</p>
    </div>`
    return `<section class="cloud-dialog" data-version="${esc(d.version)}" data-request="${uid()}">
      <div class="flex"><b>豆包陪你想</b><small class="push">${d.turn} / ${d.limit} · 不计分</small></div>
      ${d.log.length>1?`<details><summary>看看前面的提示</summary>${d.log.slice(0,-1).map(entry).join('')}</details>`:''}
      ${d.log.length?entry(d.log.at(-1),d.log.length-1):d.turn?'<p>上次的对话已过期，可以重新说说思路。</p>':'<p>先说说你是怎么想的，卡在哪一步都可以。</p>'}
      ${closed?'<p>这道题先聊到这里。试着自己订正，或者看看下面的本机提示。</p>':
        d.busy?'<p>正在等老师回复，请稍后重新打开引导。</p>':`
        <label>${d.log.length?'接着说说你的想法':'我的解题思路'}<textarea maxlength="280" rows="3" autocomplete="off" placeholder="我先……因为……"></textarea></label>
        <small>点击下方按钮会把题目、这段话和最近 3 轮发给豆包，使用家庭额度。别写姓名、学校或电话。</small>
        <div class="flex">${button('guideCloud',d.log.length?'发送并继续':'发送给豆包','primary')}
          ${d.log.length?button('guideDifferent','换个讲法','outline'):''}</div>`}
      <small class="reason-message" role="status"></small>
    </section>`
  }
  if(action==='guideCloud'||action==='guideDifferent'){
    const pane=btn.closest('.cloud-dialog'),field=pane.querySelector('textarea')
    const alternate=action==='guideDifferent'
    const reply=field.value.trim()||(alternate?'我还没懂，请换个讲法':'')
    if(!reply){field.focus();return}
    const status=pane.querySelector('.reason-message')
    box.dataset.pending='1'
    status.textContent='豆包正在读你的思路…'
    for(const el of pane.querySelectorAll('button,textarea'))el.disabled=true
    try{
      const result=await api('gradeReason',{task,version:pane.dataset.version,request:pane.dataset.request,reply,alternate,confirmed:true})
      if(!pane.isConnected)return
      pane.outerHTML=cloudPanel(result)
      box.querySelector('.cloud-dialog')?.scrollIntoView({block:'center'})
    }catch(e){
      if(!pane.isConnected||e.stale)return
      status.textContent=e.message+' 可以使用下方的本机提示。'
      if(!e.network)pane.dataset.request=uid()
      for(const el of pane.querySelectorAll('button,textarea'))el.disabled=false
    }finally{delete box.dataset.pending}
    return
  }
  const field=box.querySelector('.guide-next textarea')
  const text=field?.value.trim()
  if(action==='guidePhrase'&&!text){field.focus();return}
  box.dataset.pending='1'
  try{
    const result=action==='guideStart'?await api('gradeGuide',{task}):
      await api('gradeTurn',{task,version,request,...(action==='guidePhrase'?{reply:text}:{choice:btn.dataset.value})})
    if(!box.isConnected)return
    Object.assign(box.dataset,{version:result.version??'',request:uid()})
    const unsent=box.querySelector('.cloud-dialog textarea')?.value
    box.innerHTML=`<section aria-live="polite" class="guide-card">
      ${cloudPanel(result.cloud)}
      ${result.cloud?'<details class="guide-local" '+(result.step?'open':'')+'><summary>本机提示 · 不发送思路</summary>':''}
      <div class="flex"><b>跟老师一起想</b><small class="push">${result.step} / 3 · 不计分</small></div>
      ${result.log.map(x=>`${x.response?`<p class="guide-me">${esc(x.response)}</p>`:''}<p>${esc(x.teacher)}</p>`).join('')}
      <div class="guide-next">
      ${result.version?`<div class="flex">${Object.entries(result.options).map(([key,v])=>button('guideReply',esc(v),'outline',key)).join('')}</div>
        <label>说说自己的想法<textarea maxlength="120" rows="2" placeholder="也可以选上面的说法"></textarea></label>
        <small>只记录难点分类，不保存这段文字。</small>${button('guidePhrase','请老师接着讲','primary')}`:
        `<small>${result.checkAvailable?'还可以做下方的短检查。':''}订正和独立复测会分开记录。</small>`}
      </div>${result.cloud?'</details>':''}
      ${button('guideBack','返回订正','text')}
    </section>`
    const draft=box.querySelector('.cloud-dialog textarea')
    if(unsent&&draft)draft.value=unsent
    box.querySelector(result.cloud&&!result.step?'.cloud-dialog':'.guide-next').scrollIntoView({block:'center'})
  }finally{delete box.dataset.pending}
}
