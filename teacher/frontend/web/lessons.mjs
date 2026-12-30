// Private lesson data lives only as long as the dialog. No browser storage.
export function lessonDesk({api,modal,esc,button,submit,say,state,openPractice,grade}){
  let selected,view,materials
  const subjects=['数学','语文','英语']
  const slot={diagnostic1:'诊断一',diagnostic2:'诊断二',example:'讲解',transfer:'迁移',review1:'核验一',review2:'核验二'}
  const option=(id,label,pick=false)=>`<option value="${esc(id)}" ${pick?'selected':''}>${esc(label)}</option>`
  const back=()=>button('lessonHome','‹ 返回','text',selected)
  const title=state.owner?'课程与资料':'今天学了什么'
  const box=(caption,html)=>modal(caption,'<div class="lesson-desk">'+html+'</div>',true)
  const learner=()=>state.students.find(x=>x.actor===selected)
  const choices=(rows,active)=>rows.map(x=>option(x.id,x.title,x.id===active)).join('')
  const details=d=>[d.edition||'自选专项',d.term,d.unit,d.lesson!==d.skill?d.lesson:null,d.page?'第 '+d.page+' 页':null].filter(Boolean).map(esc).join(' · ')
  async function home(student){
    selected=state.owner?student||state.students[0]?.actor:state.actor
    if(!selected)return files()
    view=await api('lessonOverview',{student:selected})
    const {lessons,personal,inventory}=view
    const gaps=inventory?.student.gaps??[]
    const pending=[['M','数学'],['C','语文'],['E','英语']].map(([code,label])=>
      label+' '+gaps.filter(id=>id.includes('-'+code)).length+' 个').join('、')
    const status=inventory?.student.total?`<details class="lesson-stock"><summary>专项教学材料已备齐　${inventory.student.complete} / ${inventory.student.total}</summary>
      <p>本空间已获授权 ${inventory.space.complete} / ${inventory.space.total} 个完整考点。每个考点需要两道诊断题、一个讲解例子、一道迁移题和两道核验题。已看过或已留给其他作业的材料不计入个人可用量。原来的单组练习仍可单独使用。</p>
      <div class="step-columns">${[['M','数学'],['C','语文'],['E','英语']].map(([code,name])=>`<span>${name}<br>${inventory.student.total/3-gaps.filter(k=>k.includes('-'+code)).length} / ${inventory.student.total/3} 备齐</span>`).join('')}</div>
      <p>数学订正满七天再用新题核验。阅读由家长安排，缺题时不会用旧题代替。</p>
      ${gaps.length?'<small>本年级待补　'+pending+'</small>':''}</details>`:''
    const tabs=state.owner?`<div class="lesson-tabs">${state.students.map(u=>button('lessonHome',esc(u.label)+' · '+grade(u.grade),selected===u.actor?'primary':'soft',u.actor)).join('')}</div>`:''
    const links=lessons.map(({id,source:doc,detail:d,subject})=>{
      const chosen=view.selected.includes(id)
      const stock=view.stock?.find(s=>s.id===id)
      const tags=stock?`<small>${stock.complete?'已备齐 6 个位置':stock.left?'可用 '+stock.left+' / 6 · 待补 '+stock.missing.map(k=>slot[k]).join('、'):'专项材料待补，仍可布置普通作业'}</small>`:''
      const body=`<span class="lesson-main"><b>${esc(subject)}　${esc(d.skill)}</b><small>${details(d)}</small>${tags}</span>`
      const extras=(view.clips?.[id]?button('lessonExcerpt','查看摘录','outline',id):'')+
        (d.guided?button('lessonGuide','跟老师学','outline',id):'')
      return state.owner?`<div class="lesson-row">${body}${doc&&view.clips?button('lessonSource',view.clips[id]?'原页与分享':'核对原页','outline',id):''}${chosen?'<span class="tag">今天学过</span>':''}${button('lessonEdit','修改','text',id)}${button('lessonRemove','移除','text',id)}</div>`:
        `<label class="lesson-row"><input type="checkbox" name="selected" value="${id}" ${chosen?'checked':''}>${body}</label>${extras?`<div class="lesson-actions">${extras}</div>`:''}`
    }).join('')
    const notes=personal.items.map((x,i)=>`<div class="lesson-row"><span class="lesson-main"><b>${x.subject} · ${esc(x.skill)}</b><small>自练中遇到困难，待确认</small></span>${button('lessonPractice',state.owner?'查看题组':'再练一遍','outline',String(i))}</div>`).join('')
    box(title,`${tabs}<section class="lesson-block">
      <div class="flex"><h3>${state.owner?'已确认的课时':'勾选今天学过的内容'}</h3><small class="push" id="lesson-count">已选 ${view.selected.length} / ${lessons.length}</small></div>
      <p>${state.owner?'先确认学过的内容。教材版本还没确定时，可以直接添加专项。':'没学过的先不选，可以随时修改。今天不想练也可以跳过。'}</p>
      ${view.unavailable?'<div class="hint">有 '+view.unavailable+' 个课时的题源已更新或暂停，暂不列入今天的范围。</div>':''}
      ${status}
      <form data-form="lessonChoose">${links||'<div class="lesson-empty">'+(state.owner?'还没有确认课时，先添加一个小考点。':'等家长或老师确认课程后，就能在这里选择。')+'</div>'}
      <div class="lesson-actions">${state.owner?button('lessonEdit','＋ 确认课时','primary')+button('lessonFiles','管理私有资料','outline'):links?submit('保存今日选择')+button('lessonSkip','今天跳过','text'):''}</div></form>
      </section>${fieldMenu()}<section class="lesson-block" ${state.kind==='school'?'hidden':''}><div class="flex"><h3>自练线索</h3>
      ${state.owner&&state.kind==='family'?button('lessonConsent',personal.consent?'关闭并清除':'为此学生开启',personal.consent?'text push':'outline push'):''}</div>
      <p>${personal.consent?'仅保留近 30 天的练习判定，供自己和家长核对。不影响正式成绩和学习豆。':state.owner?'尚未开启。开启后保留本学生近 30 天的自练判定，不保存原答案，不计入正式成绩。':'尚未开启。练习后仍然能看到即时反馈。'}</p>
      ${personal.consent?notes||'<small>暂时没有需要确认的练习。</small>':''}</section>`)
    const choose=document.querySelector('[data-form=lessonChoose]')
    if(!state.owner)choose.onchange=()=>{
      document.getElementById('lesson-count').textContent='已选 '+new FormData(choose).getAll('selected').length+' / '+lessons.length
    }
  }
  function fieldMenu(){
    if(!view.fieldwork?.length)return ''
    return `<section class="lesson-block"><h3>动手与观察</h3>
      <p>${state.owner?'选择孩子学过的内容。提交后，请在这里点评。':'说说你发现了什么。可以先想一想，等准备好再提交。'} 只看过程，不打分。</p>
      ${view.fieldwork.map(x=>`<div class="lesson-row"><span class="lesson-main"><b>${esc(x.subject)} · ${esc(x.title)}</b>
        <small>${x.feedback?'已点评':x.work?'等待家长点评':x.id?'待完成':'可布置'}</small></span>
        ${button('lessonFieldOpen',x.feedback?'看点评':x.work&&state.owner?'去点评':x.id?'查看任务':'预览','outline',x.code)}</div>`).join('')}</section>`
  }
  function fieldOpen(code){
    const x=view.fieldwork.find(v=>v.code===code)
    const pair=(labels,values)=>labels.map((s,i)=>`<div><b>${esc(s)}</b><p class="field-text">${esc(values[i])}</p></div>`).join('')
    const notes=[x.subject==='劳动'?'我看到了你的做法':'我看到了你的依据','下一步可以试试']
    const edit=labels=>`<form class="stack" data-form="${state.owner?'lessonFieldReview':'lessonFieldSubmit'}" data-id="${esc(x.id)}">
      ${labels.map((s,i)=>`<label>${esc(s)}<textarea name="${i?'second':'first'}" rows="3" maxlength="300" required></textarea></label>`).join('')}
      <small>只在本机家庭内查看。不用写姓名或联系方式，也不用拍照和录音。提交后不可修改。</small>
      ${submit(state.owner?'发送点评':'提交给家长')}</form>`
    box(x.subject+' · '+x.title,`${back()}<section class="lesson-block field-task"><h3>观察任务</h3><p>${esc(x.prompt)}</p>
      ${state.owner?`<small>给家长的提示　${esc(x.guide)}</small>`:state.lessonAudio?
        `<div class="lesson-actions lesson-sound">${button('fixedAudio','▷ 听任务','outline',JSON.stringify({field:x.id,kind:'field',index:0}))}${button('fixedStop','停止','text')}<small role="status"></small></div>`:''}
      ${x.work?pair(x.labels,x.work):state.owner?`<p>${x.labels.map(esc).join(' · ')}</p><div class="lesson-actions">${x.id?
        button('lessonFieldWithdraw','撤回未交任务','outline',x.id):button('lessonFieldAssign','确认已学并布置','primary',x.code)}</div>`:edit(x.labels)}
      ${x.feedback?pair(notes,x.feedback):x.work?state.owner?edit(notes):'<small>已交给家长，点评会显示在这里。</small>':''}</section>`)
  }
  async function files(){
    materials=await api('lessonMaterials')
    const entries=materials.files.map(f=>`<div class="lesson-row"><span class="lesson-main"><b>${esc(f.title)}</b><small>${f.pages} 页 · ${f.reference?'已有私有库引用':'本空间私有 PDF'}</small></span>${button('lessonView','核对目录','outline',f.id)}${button('lessonDrop','删除','text',f.id)}</div>`).join('')
    box('私有资料',`${selected?back():''}<section class="lesson-block"><h3>导入教材或练习</h3><p>仅本空间可用。资料目录需手工核对，不会自动发布题目。</p>
      <form data-form="lessonUpload" class="lesson-actions"><input aria-label="选择 PDF" name="file" type="file" accept="application/pdf,.pdf" required>${submit('导入 PDF')}</form>
      <small>直接上传单份最多 6 MB、180 页。扫描页需手工确认页码。</small>
      ${materials.references.length?`<form data-form="lessonImport" class="lesson-actions">
        <input type="search" aria-label="筛选已有资料" placeholder="通州 初一 英语 上册 期末">
        <select aria-label="已有资料" name="reference" required>${choices(materials.references)}</select>${submit('引用已有资料')}</form>
        <small role="status" id="reference-count">共 ${materials.references.length} 份已有资料，可输入多个关键词筛选。</small>`:''}
      </section><section class="lesson-block"><h3>资料目录 · ${materials.files.length}</h3>${entries||'<p>还没有导入资料。</p>'}</section>`)
    const form=document.querySelector('[data-form=lessonImport]')
    if(form){
      const input=form.querySelector('input'),list=form.elements.reference
      input.oninput=()=>{
        const words=input.value.trim().replace(/初([一二三])/g,(_,n)=>'七八九'['一二三'.indexOf(n)]+'年级').split(/\s+/)
        const rows=materials.references.filter(r=>words.every(w=>(r.title+' '+r.subject).includes(w)))
        list.innerHTML=choices(rows,list.value)
        form.querySelector('button').disabled=!rows.length
        document.getElementById('reference-count').textContent='匹配 '+rows.length+' 份已有资料'
      }
    }
  }
  async function outline(key){
    const f=await api('lessonOutline',{id:key})
    box('核对目录',`${button('lessonFiles','‹ 资料目录','text')}<section class="lesson-block"><h3>${esc(f.title)} · ${f.pages} 页</h3>
    <p>核对标题和页码后再关联课时。看不到文字时，请以原件为准。</p>
    ${f.outline.map(r=>`<div class="lesson-row"><span class="lesson-main">${r.page?'第 '+r.page+' 页　':''}${esc(r.title||'未提取到文字')}${r.uncertain?'<small>需人工核对</small>':''}</span>
    ${materials.preview&&r.page?button('lessonPage','看原页','text',key+':'+r.page):''}
    ${selected?button('lessonLink','关联课时','text',key+':'+(r.page||'')):''}</div>`).join('')||'<small>目录待核，可手工选择页码。</small>'}
    ${selected?button('lessonLink','手工填写页码','outline',key+':'):''}</section>`)
  }
  async function edit(key='',source='',page=''){
    materials=await api('lessonMaterials')
    const row=view.lessons.find(x=>x.id===key),d=row?.detail??{}
    const field=(name,label,value='',other='')=>`<label>${label}<input name="${name}" value="${esc(value)}" maxlength="60" ${other}></label>`
    box(key?'修改课时':'确认课时',`${back()}<form class="lesson-block" data-form="lessonConfirm" data-id="${key}">
      <p>${esc(learner().label)} · ${grade(view.grade)}　只添加已经学过的内容。</p>
      <div class="lesson-grid"><label>学科<select name="subject">${subjects.map(s=>option(s,s,s===row?.subject)).join('')}</select></label>
      <label>考点<select name="key"></select></label>
      ${field('skill','自填考点',d.key?'':d.skill,'placeholder="未选题库考点时填写"')}
      ${field('lesson','课时名称',d.lesson,'placeholder="默认使用考点名称"')}
      ${field('edition','教材版本',d.edition,'placeholder="未核实时留空，按专项练习"')}
      <label>学期<select name="term">${['上册','下册','全册'].map(t=>option(t,t,t===d.term)).join('')}</select></label>
      ${field('unit','单元',d.unit,'placeholder="有教材版本时必填"')}
      ${field('prerequisite','前置知识',d.prerequisite)}
      <label>资料来源<select name="source">${option('','不关联资料')+choices(materials.files,source||row?.source)}</select></label>
      ${field('page','原件页码',page||d.page,'type="number" min="1" step="1"')}</div>
      ${view.workshops?.length?`<label>随课示范（选填）<select name="workshop"></select></label>
      <label class="check" hidden><input type="checkbox" name="workshopConfirmed">已确认孩子学过这一示范点，英语请确认学过过去时</label>`:''}
      <label class="check"><input type="checkbox" name="confirmed" required>已核对教材、页码和已学范围</label>
      <div class="lesson-actions">${submit('保存课时')}</div></form>`)
    const f=document.querySelector('[data-form="lessonConfirm"]'),el=f.elements
    const update=()=>{
      if(el.workshop){
        el.workshop.innerHTML=option('','不添加示范')+view.workshops.filter(x=>x.subject===el.subject.value)
          .map(x=>option(x.id,x.title,x.id===d.workshop)).join('')
        el.workshopConfirmed.checked=false
      }
      el.key.innerHTML=option('','自填专项')+view.options.filter(o=>o.subject===el.subject.value)
      .map(o=>option(o.key,o.skill+' · '+o.title,o.key===d.key)).join('');sync()}
    const sync=()=>{
      if(el.workshop){
        el.workshopConfirmed.closest('label').hidden=!el.workshop.value
        el.workshopConfirmed.required=!!el.workshop.value
      }
      el.skill.disabled=!!el.key.value;el.skill.required=!el.key.value
      el.unit.required=!!el.edition.value.trim()
      el.page.required=!!el.source.value;el.page.disabled=!el.source.value
    }
    if(el.workshop)el.workshop.onchange=()=>{
      el.workshopConfirmed.checked=false
      const demo=view.workshops.find(x=>x.id===el.workshop.value)
      if(demo&&!el.key.value&&!el.skill.value)el.skill.value=demo.title
      sync()
    }
    f.oninput=sync;el.subject.onchange=update;update()
  }

  let currentGuide=null
  async function guide(key,move){
    const r=await api('lessonGuide',{student:selected,version:view.version,id:key,
      ...(move?{move,day:currentGuide.day,previous:currentGuide.step}:{})})
    currentGuide={...r,key}
    const go=(value,name,style='outline')=>button('lessonMove',name,style,value)
    const actions=[go('first','看个例子','primary'),go('another','还没懂，换个讲法')+go('try','换题试试','primary'),
      go('try','换题试试','primary'),go('help','这一步还需要帮助')+go('clear','已试着说出思路','primary'),'']
    const english=r.subject==='英语'&&/[a-z]{2}/i.test(r.example+r.question)&&
      window.speechSynthesis?.getVoices().some(v=>v.localService&&v.lang.startsWith('en'))
    box(r.title,`${back()}<section class="lesson-block guide-example"><b>${esc(r.label)}</b>
      <p>${esc(r.example)}</p><div class="hint">${esc(r.question)}</div>
      <small>${esc(r.note)}</small><div class="lesson-actions">${actions[r.step]}
      ${english?button('lessonSpeak','听英文','text'):''}${button('lessonHome',r.step===4?'完成':'先停一下','text',selected)}</div></section>`)
  }
  async function source(key,rawPage){
    const v=rawPage?await api('lessonPage',{id:key,page:rawPage}):
      await api('lessonSource',{student:selected,id:key,version:view.version})
    const tags=v.meta?[v.meta.area,v.meta.grade,v.meta.subject,v.meta.term,v.meta.kind,v.meta.edition,
      '来源第 '+v.meta.original+' 页',v.meta.ocr?'OCR 待核':'',v.meta.warning].filter(Boolean).join(' · '):'家庭上传 · 仅成人可见原页'
    box('核对原页',`${rawPage?button('lessonView','‹ 资料目录','text',key):back()}
      <section class="lesson-block lesson-page"><h3>第 ${v.page} 页${rawPage?'':'　·　'+esc(learner().label)}</h3>
      <small>${esc(tags)}</small><canvas role="img" aria-label="第 ${v.page} 页原件"></canvas>
      <p>${esc(v.reason)}${v.figures?' 请对照图表逐项核对。':''}</p>
      ${rawPage?(selected?button('lessonLink','关联此页','primary',key+':'+v.page):''):v.token?
        `<div class="lesson-actions">${button('lessonCandidate','核对出题资格','outline',key)}${button('lessonRevoke','撤回分享','text',key)}</div>`:
        v.options.length?`<form data-form="lessonShare" data-id="${key}">
        <label>只向 ${esc(learner().label)} 分享一行文字<select name="line" required><option value="">选择完整、无需配图的一行</option>
        ${v.options.map(x=>`<option value="${x.number}" data-stamp="${x.stamp}">${x.number} · ${esc(x.value)}</option>`).join('')}</select></label>
        <p class="hint" data-clip-preview>先选择要分享的文字。</p>
        <label class="check"><input name="rights" type="checkbox" required>我有权将此文字分享给所选孩子</label>
        <label class="check"><input name="checked" type="checkbox" required>已逐字核对，内容完整，不依赖图表，不含答案或个人信息</label>
        <div class="lesson-actions">${submit('仅分享所选文字')}</div></form>`:''}
      </section>`)
    // Decode a local bitmap without adding data/blob image sources to the site policy.
    const canvas=document.querySelector('.lesson-page canvas')
    const bytes=Uint8Array.from(atob(v.preview),ch=>ch.charCodeAt(0))
    const image=await createImageBitmap(new Blob([bytes],{type:'image/png'}))
    if(!canvas.isConnected){image.close();return}
    canvas.width=image.width;canvas.height=image.height
    canvas.getContext('2d').drawImage(image,0,0)
    image.close();canvas.dataset.ready='true'
    const picker=document.querySelector('[data-form=lessonShare] select')
    if(picker)picker.onchange=()=>{document.querySelector('[data-clip-preview]').textContent=
      v.options.find(x=>x.number===Number(picker.value))?.value||'先选择要分享的文字。'}
  }

  async function action(k,v,f){
    const target={student:selected,version:view?.version}
    if(k==='lessonFieldOpen')return fieldOpen(v)
    if(k.startsWith('lessonField')){
      const data=k==='lessonFieldAssign'?{code:v,confirmed:true}:k==='lessonFieldWithdraw'?{id:v}:
        {id:f.dataset.id,first:f.elements.first.value,second:f.elements.second.value}
      await api(k,{...target,...data})
      await home(selected)
      return say(({lessonFieldAssign:'已布置',lessonFieldWithdraw:'已撤回',lessonFieldSubmit:'已提交给家长',lessonFieldReview:'已发送点评'})[k])
    }
    if(k==='lessonPage'){
      const [file,page]=v.split(':')
      return source(file,Number(page))
    }
    if(k==='lessonSource')return source(v)
    if(k==='lessonGuide')return guide(v)
    if(k==='lessonMove')return guide(currentGuide.key,v)
    if(k==='lessonSpeak'){
      const speech=window.speechSynthesis
      const voice=speech?.getVoices().find(x=>x.localService&&x.lang.startsWith('en'))
      if(voice){
        const line=[currentGuide.example,currentGuide.question].find(v=>/[a-z]{2}/i.test(v))
        const utterance=new SpeechSynthesisUtterance(line.replace(/_+/g,' … '))
        utterance.voice=voice;utterance.lang=voice.lang;utterance.rate=.86
        speech.cancel();speech.speak(utterance)
      }
      return
    }
    if(k==='lessonShare'){
      const picker=f.elements.line
      await api(k,{...target,id:f.dataset.id,line:Number(picker.value),stamp:picker.selectedOptions[0].dataset.stamp,
        rights:f.elements.rights.checked,checked:f.elements.checked.checked,confirmed:true})
      say('所选孩子可以查看这行文字')
      return home(selected)
    }
    if(k==='lessonExcerpt'){
      const x=await api(k,{...target,id:v,token:view.clips[v]})
      box('课时摘录',`${back()}<section class="lesson-block"><small>${esc(x.subject)} · 第 ${x.page} 页 · 第 ${x.line} 行</small>
        <p class="hint">${esc(x.text)}</p><small>由家长选取，仅供阅读。</small></section>`)
      return
    }
    if(k==='lessonRevoke'){
      if(confirm('撤回后，孩子不能再查看这段文字。已发作业记录保留。')){
        await api(k,{...target,id:v,token:view.clips[v],confirmed:true})
        say('已撤回本次分享')
        return home(selected)
      }
      return
    }
    if(k==='lessonCandidate'){
      const x=await api(k,{...target,id:v,token:view.clips[v],confirmed:true})
      box('核对出题资格',`${back()}<section class="lesson-block"><p>${esc(x.note)}</p>
        <small>仅限 ${esc(learner().label)} · 不向外部模型发送原件</small><div class="lesson-actions">
        ${button('lessonSource','回到原页','outline',v)}${x.status==='approved'?button('lessonAssignClip','确认布置','primary',v+':'+x.ticket):''}</div></section>`)
      return
    }
    if(k==='lessonAssignClip'){
      const [id,ticket]=v.split(':')
      await api(k,{...target,id,ticket,token:view.clips[id],confirmed:true})
      say('已布置给当前孩子')
      return home(selected)
    }
    if(k==='lessonHome')return home(v)
    if(k==='lessonEdit')return edit(v)
    if(k==='lessonLink')return edit('',...v.split(':'))
    if(k==='lessonView')return outline(v)
    if(k==='lessonFiles')return files()
    if(k==='lessonPractice'){
      const item=view.personal.items[Number(v)]
      return openPractice(item.pack,null,item.revision)
    }
    if(k==='lessonConsent'){
      if(view.personal.consent&&!confirm('关闭后会清除这名学生的自练线索。正式作业不受影响。'))return
      await api(k,{student:selected,enabled:!view.personal.consent,version:view.personal.version})
    }else if(k==='lessonRemove'){
      if(!confirm('从已学范围移除这个课时？历史作业会保留。'))return
      await api(k,{...target,id:v})
    }else if(k==='lessonDrop'){
      if(!confirm('删除此空间的资料、目录和关联课时？外部资料库的原件不会删除。'))return
      await api('lessonRemoveFile',{id:v,confirmed:true})
      return files()
    }else if(k==='lessonChoose'||k==='lessonSkip'){
      await api('lessonChoose',{...target,selected:k==='lessonSkip'?[]:new FormData(f).getAll('selected')})
      say(k==='lessonSkip'?'已跳过今天的选择':'已保存今日选择')
    }else if(k==='lessonConfirm'){
      const body=Object.fromEntries(new FormData(f))
      await api(k,{...body,...target,id:f.dataset.id||undefined,page:Number(body.page),confirmed:body.confirmed==='on',workshopConfirmed:body.workshopConfirmed==='on'})
      say('已更新课时')
    }else if(k==='lessonUpload'||k==='lessonImport'){
      const payload=new FormData(f),file=payload.get('file')
      if(file&&file.size>6*1024*1024)throw Error('请选择不超过 6 MB 的 PDF')
      const data=file?await new Promise((resolve,reject)=>{
        const reader=new FileReader()
        reader.onload=()=>resolve(reader.result.split(',')[1])
        reader.onerror=()=>reject(Error('未能读取文件，请重新选择'))
        reader.readAsDataURL(file)
      }):null
      if(!f.isConnected)return
      const reply=await api('lessonUpload',file?{title:file.name,data}:{reference:payload.get('reference')})
      say(reply.replayed?'已找到相同资料':'已导入，待核对')
      return outline(reply.id)
    }else return
    return home(selected)
  }
  return action
}
