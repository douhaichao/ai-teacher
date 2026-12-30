const messages={finished:'今天已经学过一步，不再加题。',periodic:'今天安排了阶段测评，不再增加随堂小卷。',single:'目前沿用单题练习。家长可单独开启小卷。',paused:'今天暂停新增，已布置的作业仍可继续。',targeted:'今天已经有专项练习，先做这一份就好。',
  existing:'还有作业没有完成，先接着做。',due:'今天有到期复测，优先试一试。',correct:'先把之前的错题订正，不加新题。',review:'等成人复核，今天可以先休息。',
  unconfirmed:'先确认课时，再由学生勾选今天学过的内容。',missing:'该范围内还没有合适的新题，请查看下方原因。',time:'留出订正时间后，今天先不加题。',issued:'今天已有一份小卷，随时可以继续。'}
const subjects=['数学','语文','英语']
export function folders(tasks){
  const map=new Map()
  for(const t of tasks){
    if(!t.paper){map.set(t.id,t);continue}
    const key=t.paper.id
    if(!map.has(key))map.set(key,{...t,id:key,completed:t.paper.finished,created:t.paper.created,title:t.exam?t.title:t.gradedPractice?'个性化小卷':'随堂小卷',segments:[],questions:[],progress:{}})
    const group=map.get(key)
    group.segments.push(t);group.questions.push(t.questions[0])
    if(t.progress[0])group.progress[group.questions.length-1]=t.progress[0]
  }
  return [...map.values()]
}
export function paperDesk({api,modal,esc,button,submit,say,state,grade,uid,openTask,refresh,lessons}){
  let student,v
  const minutes=s=>Math.ceil(s/60)+' 分钟'
  const tick=b=>b?'checked':''
  const controls=(name,values)=>subjects.map(s=>`<label class="check"><input type="checkbox" name="${name}" value="${s}" ${tick(values.includes(s))}>${s}</label>`).join('')
  const owner=state.owner
  const modes=[['single','仅单题练习'],['confirm','家长逐卷确认'],['auto','允许学生按范围开启']]
  if(state.dayPlanner)modes.push(['daily','每天由 AI 老师安排'])
  const consent=()=>!state.dayPlanner?'':`<div class="daily-consent">
    <b>每天由 AI 老师安排</b>
    <p>选用后，孩子每天第一次打开学习桌时优先复测和订正。有余量才从下方已确认的数学课时安排一道题。阅读只辅导原题。漏掉的天数不补发。</p>
    <details><summary>核对本次授权范围 · ${v.linked.length} 个关联课时</summary>
      <small>仅勾选学科生效。保存时重新确认当前课时，修改过的课时需再次授权。选回其他策略并保存即可停止自动安排。</small>
      ${v.linked.map(l=>`<p>${esc(l.subject)} · ${esc(l.title)}${l.eligible?l.approved?'　已授权':'　可安排':'　仅原作业辅导'}</p>`).join('')||'<p>请先在「课程与资料」确认课时并关联题组。</p>'}
    </details>
    <label class="check"><input type="checkbox" name="rememberMethod" ${tick(v.policy.remember)}>允许孩子选择并记住一种讲法，保留 30 天。取消勾选保存后删除。</label>
  </div>`
  const methods=()=>!v.method?'':`<form class="lesson-block" data-form="paperMethod">
    <h3>我喜欢的讲法</h3>
    <small>${v.method.subject?esc(v.method.subject)+' · '+(v.method.method==='columns'?'分栏对照':'分步提示')+'，保留至 '+new Date(v.method.expires+28800000).toISOString().slice(0,10):'还没选。先回答老师的小问题，需要帮助时可以优先用你喜欢的讲法。'}</small>
    <div class="lesson-grid"><label>学科<select name="subject">${subjects.map(s=>`<option ${v.method.subject===s?'selected':''}>${s}</option>`).join('')}</select></label>
    <label>讲法<select name="method"><option value="steps">分步提示</option><option value="columns" ${v.method.method==='columns'?'selected':''}>分栏对照</option></select></label></div>
    <div class="lesson-actions">${submit('记住这一种 · 30 天')}${v.method.subject?button('paperForget','清除偏好','text'):''}</div></form>`
  const set=()=>`<details class="daily-set" ${v.policy.mode==='single'?'open':''}><summary>学习方式与设备权限</summary>
    <form data-form="paperSettings" class="lesson-block">
    <div class="lesson-grid"><label>今日任务策略<select name="mode">${modes.map(([k,s])=>`<option value="${k}" ${(v.policy.daily?'daily':v.policy.mode)===k?'selected':''}>${s}</option>`).join('')}</select></label>
    <label>每日预算<select name="minutes">${(v.minuteOptions??[10,15]).map(n=>`<option ${v.policy.minutes===n?'selected':''} value="${n}">${n} 分钟</option>`).join('')}</select></label></div>
    <strong>小卷学科</strong><div class="flex">${controls('subjects',v.policy.subjects)}</div>${consent()}
    <label class="check"><input type="checkbox" name="audio" ${tick(v.policy.audio)}>允许本机朗读及临时录音回放，录音前仍需本人同意${state.pairedTeachers?'。单词、课文、听写和书架听读由服务端按需合成并缓存，录音留在当前设备。':state.classroom?'。单词、课文、听写和解析会在本机提前合成并缓存。':''}</label>
    <label class="check"><input type="checkbox" name="words" ${tick(v.policy.words)}>确认使用英语词表，允许用剩余时间练习</label>
    ${v.canModel?'<small>允许 AI 从审核过的讲法中选择。发送考点、学习状态类别和讲法编号，不发原答或姓名。每天最多 2 次，可能产生费用，取消勾选并保存即可关闭。</small><div class="flex">'+controls('model',v.policy.model)+'</div>':''}
    <div class="lesson-actions">${submit('确认并保存设置')}</div></form></details>`
  async function preview(next){
    student=owner?next||state.students[0]?.actor:state.actor
    if(!student)return say('请先添加学生')
    v=await api('paperPreview',{student})
    const {time,items,reason,policy}=v
    const cost=items.reduce((a,t)=>a+t.seconds,0)
    const tab=owner?'<div class="lesson-tabs">'+state.students.map(s=>button('paperHome',esc(s.label)+' · '+grade(s.grade),s.actor===student?'primary':'soft',s.actor)).join('')+'</div>':''
    const choices=items.map((x,i)=>`<div class="lesson-row"><div class="lesson-main"><strong>${x.subject}　${esc(x.skill)}</strong><small>${i?'随堂检查':'今日重点'} · ${['复测后再练','多次首错','再确认一次','已确认课时'][x.priority]}${x.needsReviewItem?' · 仅正题，待补新情境核验题':''}</small></div><span>${minutes(x.seconds)}</span></div>`).join('')
    modal('随堂小卷',`<div class="lesson-desk">${tab}<section class="lesson-block">
      <div class="flex"><h3>${items.length?items.length+' 题 · 预计 '+minutes(cost):'今天的安排'}</h3><small class="push">上限 ${time.minutes} 分钟</small></div>
      <p>${items.length?'已为订正留出 2 分钟。整卷通过一次奖励 20 学习豆。':policy.daily&&reason==='unconfirmed'?'请家长重新确认允许的课时。':messages[reason]||''}</p>
      <div class="paper-meter" aria-hidden="true"><progress max="${time.minutes*60}" value="${time.minutes*60-time.left+cost}"></progress></div>
      <small>${time.usedMs==null?'暂无计时':'已用 '+Math.floor(time.usedMs/60000)+' 分 '+Math.floor(time.usedMs/1000%60)+' 秒'} · 已有任务预留 ${minutes(time.reserved)} · 可用 ${Math.floor(time.left/60)} 分钟</small>
      ${choices}
      ${v.skipped.length&&!['issued','single'].includes(reason)?'<details><summary>查看顺延与材料缺口</summary>'+v.skipped.map(x=>'<p>'+x.subject+' · '+esc(x.skill)+'　'+esc(x.reason)+'</p>').join('')+'</details>':''}
      <div class="lesson-actions">
      ${items.length?(v.stage&&v.stage!=='live'&&!(owner&&v.stage==='coach')?'<p>当前仅预览，不自动安排新题。</p>':owner||policy.mode==='auto'?button('paperConfirm',owner?'确认布置':'开始今天的小卷','primary'):'<p>已选好，等待家长确认。</p>'):''}
      ${v.issued?button('paperFolder','查看小卷','primary',v.issued):v.priority?button('task','查看原作业','primary',v.priority):''}
      ${button('paperLessons',owner?'确认课时':'今天学了什么','outline')}</div></section>
      ${owner?set():methods()+(policy.words?button('coachWords','英语跟读与自测','outline'):'')}</div>`,true)
  }
  function folder(key){
    const parts=state.tasks.filter(t=>t.paper?.id===key).sort((a,b)=>a.paper.part-b.paper.part)
    if(!parts.length)return say('当前没有可见的卷内题目')
    const h=parts[0].paper
    modal(parts[0].exam?parts[0].title:parts[0].gradedPractice?'个性化小卷':'随堂小卷',`<div class="lesson-desk"><section class="lesson-block">
      <div class="flex"><h3>完成 ${h.done} / ${h.size}</h3><small class="push">预计 ${minutes(h.seconds)}</small></div>
      <p>${h.paid?'已发放 20 学习豆。重做或改判不会重复发放。':'全部通过后可获得 20 学习豆。'}</p>
      ${h.blocked?'<p>部分材料已撤回，需要家长处理，其他题目可以继续。</p>':''}
      ${parts.map(t=>`<div class="lesson-row"><span class="lesson-main"><strong>${t.subject} · ${esc(t.questions[0].skill)}</strong><small>${t.completed?'已通过':t.progress[0]?.result==='needs_review'?'等待复核':t.progress[0]?'请订正':'待完成'}</small></span>${!owner&&h.paused?'':button('task',t.completed?'查看':'打开','outline',t.id)}</div>`).join('')}
      ${!h.finished||h.paused?button(h.paused?'paperResume':'paperPause',h.paused?'继续做卷':'暂停小卷',h.paused?'primary':'text',key):''}</section></div>`,true)
  }
  return async(k,value,form)=>{
    if(k==='paperHome')return preview(value)
    if(k==='paperFolder')return folder(value)
    if(k==='paperLessons')return lessons('lessonHome',student)
    if(k==='paperMethod'||k==='paperForget'){
      const f=new FormData(form)
      await api('paperMethod',{version:v.method.version,...(k==='paperForget'?{method:'forget'}:{subject:f.get('subject'),method:f.get('method')})})
      say(k==='paperForget'?'讲法偏好已清除':'已记住这次选择')
      return preview(student)
    }
    if(k==='paperSettings'){
      const f=new FormData(form)
      await api(k,{student,grade:v.grade,revision:v.policy.revision,confirmed:true,
        ...(f.get('mode')==='daily'?{mode:'auto',daily:true,scopeVersion:v.scopeVersion}:{mode:f.get('mode')}),
        ...(state.dayPlanner?{remember:f.has('rememberMethod')}:{}),minutes:Number(f.get('minutes')),subjects:f.getAll('subjects'),model:f.getAll('model'),audio:f.has('audio'),words:f.has('words')})
      say('已保存本年级的学习设置')
      return preview(student)
    }
    if(k==='paperConfirm'){
      const result=await api(k,{student,version:v.version,request:uid(),...(owner?{confirmed:true}:{})})
      await refresh();return result.id
    }
    const t=state.tasks.find(x=>x.paper?.id===value)
    if(t){await api(k,{student:t.student,id:value});await refresh();return value}
  }
}
