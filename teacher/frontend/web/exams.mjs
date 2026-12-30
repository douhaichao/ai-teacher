const date=n=>new Date(n*86400000).toISOString().slice(0,10)
const day=v=>Date.parse(v+'T00:00:00Z')/86400000
const mins=s=>Math.ceil(s/60)+' 分钟'
const resultLabel={right:'首答正确',wrong:'首答有误',assisted:'有帮助',blank:'未作答',pending:'待复核'}
const modeLabel={submit:'已交卷',early:'提前交卷',practice:'已转练习'}

export function examDesk({api,modal,esc,button,submit,say,state,grade,uid,refresh,openTask,readingText,optionRows,numericInput,lessonAction,trackTask}){
  const owner=state.owner
  let student,list,draft,preview,request,current
  const option=(value,label,selected)=>`<option value="${esc(value)}" ${selected?'selected':''}>${esc(label)}</option>`
  const panel=(title,html)=>modal(title,'<div class="lesson-desk exam-desk">'+html+'</div>',true)
  const back=()=>button('periodicHome','返回测评','text',student)
  const find=key=>list.items.find(v=>v.id===key)
  async function home(next){
    student=owner?next||student||state.students[0]?.actor:state.actor
    if(!student)return say('请先添加学生')
    list=await api('periodicList',{student})
    const tab=owner?'<div class="lesson-tabs">'+state.students.map(s=>button('periodicHome',esc(s.label)+' · '+grade(s.grade),s.actor===student?'primary':'soft',s.actor)).join('')+'</div>':''
    const rows=list.items.map(v=>{
      const open=v.status==='open'
      const detail=open?`第 ${v.at+1} / ${v.segments.length} 段　${date(v.segment)} · ${mins(v.segments[v.at].seconds)}`:modeLabel[v.status]
      return `<div class="lesson-row"><div class="lesson-main"><strong>${esc(v.title)}　${v.paused?'已暂停':''}</strong>
        <small>${detail}　已答 ${v.answered} / ${v.size} 题</small></div>
        <div class="actions">${open?owner?button('periodicSchedule','调整日程','outline',v.id)+button('periodicCancel','撤回','text',v.id):
          button(v.paused?'periodicResume':'periodicOpen',v.paused?'恢复测评':v.segment===list.today?'进入测评':'查看日程','primary',v.id):
          button('periodicResult','看结果与订正','outline',v.id)}</div></div>`
    }).join('')
    panel('阶段测评',tab+`<section class="lesson-block"><div class="flex"><h3>${owner?'按已学范围出卷':'我的测评'}</h3>
      ${list.canCreate?button('periodicDesign','新建测评','primary push'):''}</div>
      <p>${owner?'周测、单元测验、月考、期中和期末测评。先核对课时与每日用时，再决定是否布置。':'按计划分段完成。保存后可换设备，交卷前不显示分数和讲解。'}</p>
      ${rows||'<small>暂时没有测评安排。</small>'}</section>`)
  }
  async function design(restore=false){
    const v=await api('lessonOverview',{student})
    if(!restore)draft=null
    const pick=(key,options)=>options.map(([a,b])=>option(a,b,draft?.[key]===a)).join('')
    const listOf=v.lessons.map(l=>{
      const d=l.detail
      return `<label class="exam-choice"><input type="checkbox" name="lessons" value="${esc(l.id)}" ${draft?.lessons.includes(l.id)?'checked':''}>
        <span><b>${esc(l.subject)} · ${esc(d.lesson)}</b><small>${esc([d.edition||'教材待核',d.term,d.unit,d.skill].filter(Boolean).join('　'))}${d.key?'':' · 待关联题组'}</small></span></label>`
    }).join('')
    const term=draft?.term||v.lessons[0]?.detail.term||'专项'
    panel('新建测评',!listOf?`<section class="lesson-block"><h3>先确认孩子学过哪些课时</h3><p>在课程与资料中选择题库考点，填写学期和单元。版本不确定时，可以只做专项。</p>${button('periodicLessons','确认课时','primary')+back()}</section>`:
      `<form data-form="periodicBlueprint"><section class="lesson-block"><div class="lesson-grid">
        <label>测评类型<select name="kind">${pick('kind',Object.entries(list.types))}</select></label>
        <label>教材学期<select name="term">${['上册','下册','全册','专项'].map(x=>option(x,x==='专项'?'专项 · 教材待核':x,x===term)).join('')}</select></label>
        <label>总时长上限（分钟）<input type="number" name="minutes" required min="5" max="120" value="${draft?.minutes||20}"></label>
        <label>最早开始日期<input type="date" name="start" required min="${date(list.today)}" max="${date(list.today+30)}" value="${date(draft?.start??list.today)}"></label>
        <label>分段间隔<select name="spacing">${pick('spacing',[[1,'每天'],[2,'隔一天'],[3,'每三天'],[7,'每周']])}</select></label></div>
        <small>周测最多 30 分钟，单元 40 分钟，月考 60 分钟，期中 90 分钟，期末 120 分钟。按学习桌每日上限拆分。</small>
        <label class="check"><input type="checkbox" name="cross" ${draft?.cross?'checked':''}>确认将勾选的其他学期课时作为复习范围</label></section>
        <section class="lesson-block"><h3>确认已学范围</h3><small>周测请选本周学过的课时。单元卷只选同一科目的同一单元。</small>
          <div class="exam-choices">${listOf}</div></section><div class="lesson-actions">${submit('预览覆盖和日程')+back()}</div></form>`)
  }
  async function plan(form){
    const fd=new FormData(form)
    draft={student,kind:fd.get('kind'),term:fd.get('term'),minutes:Number(fd.get('minutes')),start:day(fd.get('start')),
      spacing:Number(fd.get('spacing')),cross:fd.has('cross'),lessons:fd.getAll('lessons')}
    preview=await api('periodicBlueprint',draft)
    request=uid()
    const v=preview,by=new Map(v.items.map(x=>[x.lesson,x]))
    const segments=v.segments.map((s,i)=>`<section class="lesson-block"><div class="flex"><h3>第 ${i+1} 段　${date(s.day)}</h3><small class="push">预计 ${mins(s.seconds)}</small></div>
      ${s.ids.map(k=>by.get(k)).map(x=>`<div class="lesson-row"><div class="lesson-main"><strong>${x.subject} · ${esc(x.skill)}</strong><small>${esc([x.edition,x.term,x.unit].filter(Boolean).join(' '))}　${x.form} · ${x.level} · ${x.rule}${x.passage?' · 含原文':''}</small></div><b>${x.points} 分</b></div>`).join('')}</section>`).join('')
    panel('核对并发布',`<section class="lesson-block"><h3>${esc(v.title)}　覆盖 ${v.items.length} / ${v.requested} 个课时</h3>
      <p>原创练习 · ${v.items.length} 题 · 共 ${v.items.length*5} 分 · 预计 ${mins(v.total)} · 每天上限 ${v.cap} 分钟</p>
      <small>仅按所选范围练习，不代表完整考纲。${v.shifted?'首段已顺延，优先已有任务和复测。':''}</small>
      ${v.gaps.map(x=>`<p class="hint">${x.subject} · ${esc(x.skill)}　${esc(x.reason)}</p>`).join('')}</section>${segments}
      <form data-form="periodicPublish">${v.items.length?`${v.incomplete?'<label class="check"><input type="checkbox" required name="gaps">接受以上缺口，仅按缩减版或专项范围发布</label>':''}
        <label class="check"><input type="checkbox" required name="dates">已逐段核对日期和已学范围，同意布置</label>`:''}
        <div class="lesson-actions">${v.items.length?submit('确认发布'):''}${button('periodicEdit','修改范围','outline')+back()}</div></form>`)
  }
  function schedule(item){
    panel('调整剩余日程',`<form data-form="periodicMove" data-id="${item.id}"><section class="lesson-block">
      <h3>${esc(item.title)}</h3><p>保留草稿。每段占用当天一个正式名额，请避开已有作业与复测。</p>
      <div class="lesson-grid">${item.segments.slice(item.at).map((s,i)=>`<label>第 ${i+item.at+1} 段 · ${mins(s.seconds)}<input required type="date" name="dates" min="${date(list.today)}" value="${date(Math.max(s.day,list.today+i))}"></label>`).join('')}</div>
      </section><div class="lesson-actions">${submit('确认改期')+back()}</div></form>`)
  }
  async function open(id){
    const v=current=await api('periodicOpen',{id})
    const blocked={future:'还没到这一段的日期。',late:'已错过本段，请家长调整剩余日程。',conflict:'先完成原作业和到期复测。时间不够时，请家长改期。'}
    if(v.blocked)return panel(v.title,`<section class="lesson-block"><h3>第 ${v.at+1} 段　${date(v.segment)}</h3><p>${blocked[v.blocked]}</p>${back()}</section>`)
    const part=v.segments[v.at]
    panel(v.title,`<form class="exam-work" data-id="${v.id}" data-form="periodicSave"><section class="lesson-block"><div class="flex">
      <h3>第 ${v.at+1} / ${v.segments.length} 段　${mins(part.seconds)}</h3><small class="push" data-saved>已保存 ${v.answered} / ${v.size} 题</small></div>
      <small>独立作答，交卷后再看讲解。换设备或关闭页面前记得保存。</small></section>
      ${v.questions.map((x,i)=>`<section class="lesson-block"><small>${x.subject} · 第 ${i+1} 题</small>${readingText(x)}
        <h3>${esc(x.prompt)}</h3>${(x.options?optionRows(x,x.key,x.answer):numericInput(x.key,x.answer)).replaceAll(' required','')}</section>`).join('')}
      <div class="lesson-actions">${button(v.at+1<v.segments.length?'periodicNext':'periodicFinish',v.at+1<v.segments.length?'完成本段':'确认交卷','primary')+submit('保存草稿')+button('periodicPause','保存并暂停','outline')}</div>
      <div class="lesson-actions">${button('periodicEarly','提前结束','text')+button('periodicPractice','需要讲解，转为练习','text')}</div></form>`)
    trackTask(id,true)
  }
  async function save(form){
    const v=current,fd=new FormData(form)
    const answers=Object.fromEntries(v.questions.map(x=>[x.key,fd.get(x.key)??'']))
    const r=await api('periodicSave',{id:v.id,revision:v.revision,answers})
    Object.assign(v,r)
    form.querySelector('[data-saved]').textContent='已保存 '+r.answered+' / '+r.size+' 题'
    form.dataset.dirty=''
  }
  async function results(id){
    const v=await api('periodicResult',{id,student})
    panel(v.title,`<section class="lesson-block"><h3>${modeLabel[v.status]} · 已答 ${v.answered} / ${v.size} 题</h3>
      <p>独立答对 ${v.right} 题（${v.right*5} 分）　首错 ${v.wrong} 题　已订正 ${v.corrected} 题</p>
      <small>未作答 ${v.blank}　辅助 ${v.assisted}　待复核 ${v.pending} · 空题不记错，转练习后不计独立首答。</small>
      ${v.focus?`<p class="hint">${v.focus.n>1?'优先巩固':'先确认一下'} · ${esc(v.focus.skill)}　${v.focus.n} 道不同题首错</p>`:''}</section>
      ${v.items.map((x,i)=>`<section class="lesson-block"><div class="flex"><b>第 ${i+1} 题 · ${x.subject}</b><small class="push">${resultLabel[x.result]}${x.corrected?' · 已订正':''}</small></div>
        <p>${esc(x.prompt)}</p><small>卷面作答　${esc(x.answer||'未作答')}　参考　${esc(x.reference)}</small>
        <p>${esc(x.explanation)}</p>${button('periodicTask',x.done||owner?'查看作答':'去订正','soft',x.id)}</section>`).join('')}${back()}`)
  }
  return async(k,v,form)=>{
    if(k==='periodicHome')return home(v)
    if(k==='periodicDesign'||k==='periodicEdit')return design(k==='periodicEdit')
    if(k==='periodicLessons')return lessonAction('lessonHome',student)
    if(k==='periodicBlueprint')return plan(form)
    if(k==='periodicPublish'){
      const fd=new FormData(form)
      if(!fd.has('dates'))return
      await api(k,{...draft,version:preview.version,confirmed:true,request,acceptGaps:fd.has('gaps'),dates:preview.segments.map(x=>x.day)})
      await home();say('已按确认的日程发布');return
    }
    if(k==='periodicSchedule')return schedule(find(v))
    if(k==='periodicMove'){
      const e=find(form.dataset.id)
      await api(k,{id:e.id,student,revision:e.revision,dates:new FormData(form).getAll('dates').map(day)})
      return home()
    }
    if(k==='periodicCancel'){
      if(!confirm('撤回本卷将清除草稿，已见材料不会重新作为独立测评。'))return
      await api(k,{student,id:v,revision:find(v).revision,confirmed:true})
      return home()
    }
    if(k==='periodicResult')return results(v)
    if(k==='periodicOpen')return open(v)
    if(k==='periodicResume'){await api(k,{id:v,revision:find(v).revision});return open(v)}
    if(k==='periodicTask'){await refresh();return openTask(v)}
    if(k==='periodicSave')return save(form)
    if(!['periodicPause','periodicFinish','periodicEarly','periodicPractice','periodicNext'].includes(k))return
    const mode={periodicFinish:'submit',periodicEarly:'early',periodicPractice:'practice'}[k]
    if(k==='periodicNext'&&!confirm('完成本段后，已存作答将锁定。下一段按约定日期开启。'))return
    if(mode&&!confirm(mode==='submit'?'确定交卷并查看结果？':'将结束整卷独立测评。已作答的题保留，未答题转为练习，不计错。确定继续？'))return
    await save(form)
    const {id,revision}=current
    if(!mode){await api(k,{id,revision,confirmed:true});return home()}
    if(mode==='submit'&&current.answered<current.size)return say('还有空题，请补答或选择提前结束。')
    await api('paperFinish',{id,revision,request:uid(),confirmed:true,mode})
    await refresh()
    return results(id)
  }
}
