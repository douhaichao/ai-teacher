const messages={
  issued:'今天已有一份小卷，接着做就好。',unconfirmed:'请家长先核对题目，勾选已经学过的知识点。',
  paused:'今天已暂停安排，原作业仍可继续。',exam:'今天先完成阶段测评。',existing:'请先完成已有作业、订正或到期复测。',
  finished:'今天已经学习过了，不用补做。',time:'留出订正时间后，今天不用再加题。',
  none:'当前没有需要追加的题目。下方可以查看等待验证和已掌握的知识点。'
}
const schedules={manual:'家长逐卷确认',self:'学生自主选练',daily:'每天优先练一个弱项',weekly:'每周一份个性化小卷'}
const tiers=['','基础','应用','迁移']
const label=x=>x?[x.edition,x.term,x.unit,x.lesson,x.page?'PDF 第 '+x.page+' 页':''].filter(Boolean).join(' · '):'独立专项'
const subjects=['语文','数学','英语']
const when=at=>new Date(at+28800000).toISOString().slice(5,16).replace('T',' ')
export function gradeDesk({api,modal,button,esc,grade,uid,state,dialog,refresh,paperAction,say}){
  let child,view,serial=0,request,chosen,settings
  const owner=state.owner
  let lessonPanel
  const arg=()=>owner?{student:child}:{}
  const topic=id=>view.topics.find(t=>t.id===id)
  function chapterPicker(t){
    const current=chosen.has(t.id)?chosen.get(t.id).chapter:t.chapter
    const links=view.lessons.filter(l=>l.subject===t.subject)
    const option=(key,title,on)=>`<option value="${esc(key)}" ${on?'selected':''}>${esc(title)}</option>`
    return `<section class="lesson-block gp-binding">
      <h3>关联教材章节</h3>
      ${t.reference?`<small>本机教材候选 · ${esc(label(t.reference))}</small><small>请与学校用书核对。目录或例句相关，授课进度以孩子实际情况为准。</small>`:'<small>本机未找到对应教材，可以关联已录课时或手动填写。</small>'}
      <label>学习范围<select name="source">
        ${option('none','独立专项（不关联教材）',!current)}
        ${t.reference?option('book','使用上方教材章节',current?.kind==='book'):''}
        ${links.map(x=>option(x.id,'我的课时 · '+label(x),current?.id===x.id)).join('')}
        ${option('manual','手动填写学校用书',current?.kind==='manual')}
      </select></label>
      <div class="lesson-grid" data-manual ${current?.kind==='manual'?'':'hidden'}>
        <label>教材版本<input name="edition" maxlength="60" value="${esc(current?.edition??'')}" placeholder="请填写出版社和版本"></label>
        <label>册次<select name="term">${['上册','下册','全册','全一册'].map(x=>option(x,x,x===current?.term)).join('')}</select></label>
        <label>单元或章节<input name="unit" maxlength="60" value="${esc(current?.unit??'')}" placeholder="如第三单元"></label>
        <label>课时（选填）<input name="lesson" maxlength="80" value="${esc(current?.lesson??'')}"></label>
      </div>
      ${t.added||t.pending?'<small>改绑章节会移除该知识点已补的题目，已布置作业不受影响。</small>':''}
    </section>`
  }
  function selection(t){
    const field=name=>dialog.querySelector('[name="'+name+'"]').value.trim()
    const mode=field('source')
    if(mode==='none')return null
    if(mode==='book')return {kind:'book',...t.reference}
    if(mode==='manual')return {kind:'manual',edition:field('edition'),term:field('term'),unit:field('unit'),lesson:field('lesson')}
    return view.lessons.find(x=>x.id===mode)
  }
  const taskBody=v=>({...arg(),version:view.scopeVersion,topic:v})
  async function supplement(v,tokenForPlan=''){
    const t=topic(v),token=++serial
    const {items}=await api('gradeDrafts',taskBody(v))
    if(token!==serial)return
    const pending=items.some(x=>x.state==='draft'),target=t.adaptive.target
    const able=t.refill&&!pending&&t.stock[target-1]<3
    modal('AI 补题 · '+t.skill,`<div class="lesson-desk grade-desk gp-drafts" data-topic="${t.id}" data-plan="${tokenForPlan}">
      <div class="flex">${button('gradeReturn','‹ 返回练习','text')}<small>仅家长可见题目与答案</small></div>
      <section class="lesson-block">
        <h3>${tokenForPlan?'按本次缺口生成变式 · ':''}${esc(t.adaptive.advice)}</h3>
        <p>${tiers[target]}题还剩 ${t.stock[target-1]} 道。${pending?'请先审核下方的新题。':t.count===2?'已掌握，无需补题。':t.needsSave?'请先进入设置已学范围，再次保存以启用补题。':!view.ai?'当前未启用云端补题，原练习照常使用。':!able?'当前不需要或暂时不能补题。':'可生成一道新的同类题。'}</p>
        ${able?`<small>确认后向豆包发送年级、学科、知识点和目标难度，消耗家庭 AI 额度。每天每位孩子最多请求 6 次。不会发送身份、作答、教材原文或其他题目。已授权自动审核时，符合条件的数学题会直接加入练习。</small>
        ${button('gradeGenerate','确认生成一道'+tiers[target]+'题','primary',v)}`:''}
      </section>
      ${items.map(x=>`<article class="lesson-block">
        <small>${x.state==='draft'?'待家长审核':x.auto?'自动审核通过 · 固定题型，已复算并查重':'已加入该孩子的练习'} · ${x.level}</small>
        <b>${esc(x.prompt)}</b>
        ${x.options?'<p>'+x.options.map((s,i)=>'ABCD'[i]+'. '+esc(s)).join('　')+'</p>':''}
        <p>答案 ${esc(x.answer)} · ${esc(x.explanation)}</p>
        <small>提示 · ${esc(x.hint)}</small>
        <small>${x.steps?'已核对算式结果，请核对题意、解法和难度。':'已检查选项格式，请核对答案唯一性和难度。'}</small>
        <div class="flex">${x.state==='draft'&&t.count!==2&&!['off','shadow'].includes(view.stage)?button('gradeApprove','已核对，加入练习','primary',x.request):''}
        ${button('gradeDismiss',x.state==='draft'?'弃用':'停止使用','outline',x.request)}</div></article>`).join('')}
      </div>`,true)
  }
  function reviewChecks(t,x){
    if(!x)return ''
    const enabled=chosen.get(t.id)?.checks??t.diagnosis?.enabled??false
    return `<section class="lesson-block gp-review">
      <h3>基础检查 · ${esc(x.focus)}</h3>
      <small>${x.parents.length?'关联知识 · '+x.parents.map(p=>esc(grade(p.grade)+' '+p.skill)).join('、'):'从这一小步开始'} → ${esc(t.skill)}</small>
      <small>错题旁可选做。不会自动布置低年级作业，不计分、不发豆。</small>
      ${x.questions.map((item,i)=>`<p><b>${i?'换题巩固':'检查原因'} · ${esc(item.prompt)}</b>
        <small>${item.options.map((s,j)=>'ABC'[j]+'. '+esc(s)).join('　')}</small>
        <small>答案 ${'ABC'[item.key]} · ${esc(item.explain)}</small></p>`).join('')}
      <label><input name="checks" type="checkbox" ${enabled?'checked':''}>已核对，允许孩子做这两道短练习</label>
    </section>`
  }
  function foundation(t){
    const d=t.diagnosis
    if(!d)return ''
    if(!d.enabled)return owner?'<small>短检查未开启，可在审看题目时勾选。</small>':''
    const parents=owner&&d.parents.length?d.parents.map(p=>esc(p.skill)).join('、')+' → ':''
    return `<div class="gp-insight"><small>${parents}${esc(d.focus)} → ${esc(t.skill)}</small>
      ${d.title?`<b>${esc(d.title)}</b><small>${esc(d.detail)}</small>
        ${d.clue&&d.guide!==d.clue?'<small>可能的错法 · '+esc(d.clue)+'</small>':''}
        ${d.report?'<small>'+esc(d.report)+'</small>':''}
        ${d.via?'<small>优先练习 · '+esc(d.via)+'</small>':''}
        ${!owner&&d.phase?`<div class="skill-check" data-topic="${t.id}" data-task="${d.task}">${button('skillOpen',d.phase==='probe'?'找找卡在哪里':'继续巩固','outline')}</div>`:''}`:''}
    </div>`
  }
  function memoryPanel(){
    const stats=v=>v.total?v.wins+' / '+v.total:'暂无'
    const date=at=>new Date(at+28800000).toISOString().slice(0,10)
    const name=state.students.find(s=>s.actor===child)?.label??state.name
    const detail=t=>{
      const x=t.memory,{total}=x
      const due=x.due&&owner
      return `<details class="memory-point" ${due?'open':''}>
        <summary><strong>${esc(t.skill)}</strong> <span>${esc(x.due&&!t.remaining?'已掌握，暂无回访新题':x.state)}</span></summary>
        <small>独立首答正确 ${stats(total.independent)}　提示后首答 ${total.assisted} 题　订正 ${total.corrected} 题</small>
        ${total.transfer.total?'<small>订正后换题独立答对 '+stats(total.transfer)+'</small>':''}
        ${x.advice&&!x.interval?'<small>这一点先试'+esc(x.advice.label)+'。'+esc(x.advice.reason)+'</small>':''}
        ${total.relapses?`<small>掌握后又答错 ${total.relapses} 次，重新掌握 ${total.recovered} 次</small>`:''}
        ${x.last?'<small>最近独立作答 · '+date(x.last)+'</small>':''}
        ${x.next?`<small>间隔 ${x.interval} 天 · ${date(x.next)} ${when(x.next).slice(-5)} 起可由家长安排回访</small>`:''}
        ${x.history.length?`<ol>${x.history.map(h=>`<li><time>${date(h.at)}</time>${esc(h.text)}</li>`).join('')}</ol>`:'<small>完成第一次练习后，这里会显示学习记录。</small>'}
        ${due?!t.remaining?'<small>暂无新题，保留掌握记录。</small>':!t.recall?'<small>先按原任务进度跟进。</small>':
          button('gradeMode','预览一道回访题','outline','recall-'+t.id):''}
      </details>`
    }
    const sections=view.memory.map(s=>{
      const {step,contrast}=s.outcomes
      const items=view.topics.filter(t=>t.allowed&&t.subject===s.name)
        .sort((a,b)=>Number(b.memory.due)-Number(a.memory.due))
      return `<section class="lesson-block memory-subject">
        <div class="flex memory-heading"><h3>${s.name} · 独立首答</h3><small class="push">累计答对 ${stats(s.total.independent)}　回访答对 ${stats(s.total.recall)}</small></div>
        <div class="memory-scores">${[['近 7 天',s.week],['前 7 天',s.previous],['近 30 天',s.month]].map(([label,value])=>
          `<div><small>${label}</small><b>${stats(value)}</b></div>`).join('')}</div>
        ${owner?`<div class="memory-effects"><b>订正后换题独立答对 · ${stats(s.total.transfer)}</b>
          <small>提示后换题独立答对</small>
          <small>近 90 天 · 拆步骤 ${stats(step)}　作对比 ${stats(contrast)}</small>
          <small>${s.advice?'这门课巩固时先试'+esc(s.advice.label)+'。'+esc(s.advice.reason):'暂不固定讲法，根据下一题的表现调整。'}</small></div>`:
          s.advice?`<p>下次巩固时试试${esc(s.advice.label)}。${esc(s.advice.reason)}</p>`:''}
        ${items.map(detail).join('')}
      </section>`
    })
    modal('学习记忆',`<div class="lesson-desk grade-desk gp-memory">
      <div class="flex">${button('gradeBackPlan','‹ 返回练习','text')}<b class="push">${esc(name)} · ${grade(view.grade)}</b></div>
      <small>按北京时间统计当前已学范围。数字表示答对题数 / 独立首答题数。点开知识点看最近六次记录。</small>
      <small>掌握后停止自动练习。回访由家长选做，间隔变长也会保留掌握记录。</small>
      ${sections.join('')||'<section class="lesson-block">先请家长确认已学范围。</section>'}
      ${owner?'<small>换题只看同知识点下一道新题的独立首答。订正统计从独立首错算起。讲法统计要求孩子实际用过该提示，且在 30 天内换题。题目难度可能不同，结果仅供参考。</small>':''}
    </div>`,true)
  }
  function reviewVariants(t,forms){
    if(!forms?.length)return ''
    const on=chosen.get(t.id)?.supply??t.supply?.enabled
    return `<section class="lesson-block gp-variants">
      <h3>本机变式 · ${forms.length} 道</h3>
      <small>${t.subject==='数学'?'已复算每个数值版本，请核对题意和解法。':'已检查选项、答案位置与题面重复，请确认只有一个合理答案。'}</small>
      ${forms.map(x=>`<div class="gp-variant">
        <b><span class="gp-level">${x.level}</span>${esc(x.prompt)}</b>
        ${x.options?'<p>'+x.options.map((v,i)=>'ABCD'[i]+'. '+esc(v)).join('　')+'</p>':''}
        <small>答案 ${esc(x.answer)} · ${esc(x.explanation)}</small></div>`).join('')}
      <label><input name="supply" type="checkbox" ${on?'checked':''}>我已核对，允许老师自动从这些变式中选题</label>
      <small>只对本次确认的孩子和知识点生效。取消勾选并保存即可停用。</small>
    </section>`
  }
  function inventory(){
    const ordered=view.teaching.need
    const sorted=view.topics.filter(x=>x.allowed).sort((a,b)=>
      (ordered.includes(a.id)?ordered.indexOf(a.id):100)-(ordered.includes(b.id)?ordered.indexOf(b.id):100))
    const name=state.students.find(x=>x.actor===child)?.label??state.name
    const active=sorted.filter(t=>t.count!==2)
    const amount=active.reduce((n,t)=>n+t.remaining,0)
    const suggestion=view.teaching.proposal
    const candidate=suggestion&&topic(suggestion.topic)
    const local=suggestion?.via==='local'
    const cloud=suggestion?.via==='model'
    const action=local?'gradePickExtras':cloud?'gradeSuggest':'gradeExtras'
    modal('题源与计划',`<div class="lesson-desk grade-desk gp-stock">
      <div class="flex">${button('gradeBackPlan','‹ 返回练习','text')}<b class="push">${esc(name)} · ${grade(view.grade)}</b></div>
      <section class="lesson-block">
        <h3>${esc(view.teaching.note)}</h3>
        <small>根据近 90 天内每个知识点最近 12 道新题的表现，本机自动找题、排除已见题，并优先匹配本次难度。不会自动调用付费模型。</small>
        <div class="gp-counts">${[['可选新题',amount],['建议补题',ordered.length],['待审草稿',sorted.reduce((n,t)=>n+t.pending,0)]].map(([s,n])=>`<div><b>${n}</b><small>${s}</small></div>`).join('')}</div>
        <small>可选新题不含已掌握的知识点。建议补题指当前目标难度剩余少于 2 题的知识点。已掌握的内容保持停练。</small>
      </section>
      ${candidate&&(!cloud||suggestion.token)?`<section class="lesson-block gp-suggestion">
        <h3>建议先补 · ${esc(candidate.skill)} · ${tiers[candidate.adaptive.target]}</h3>
        <small>${local?'本机有符合难度的新题，审核后即可加入。':cloud?'本机暂无匹配的待审变式，可确认后请豆包创作一道。':'已有待审题，先核对再决定是否加入。'}</small>
        ${button(action,local?'先审看本机变式':cloud?'查看 AI 补题建议':'查看待审题','primary',candidate.id)}
      </section>`:''}
      ${view.supplyError?'<p role="alert">本机变式校验失败，已隔离。仍可使用原有题库。</p>':''}
      ${sorted.map(t=>`<section class="lesson-block gp-origin">
        <div class="flex"><h3>${esc(t.subject)} · ${esc(t.skill)}</h3><small class="push">${esc(t.status)}</small></div>
        <small>基础 ${t.stock[0]}　应用 ${t.stock[1]}　迁移 ${t.stock[2]}　其中本机变式 ${t.supply?.remaining??0} 题</small>
        ${t.count===2?'<small>已停止自动加练。</small>':`<p>${esc(t.adaptive.reason??t.adaptive.advice)}</p>
          <small>目标 · ${tiers[t.adaptive.target]}　${t.source?'候选来源 · '+esc(t.source):'暂无合适新题，保留进度'}</small>`}
        ${t.controlled?'<small>'+esc(t.verification.note)+'</small>':`<div class="flex">
          ${t.supply?button('gradePickExtras',t.supply.enabled?'管理本机变式':'审看本机变式','outline',t.id):''}
          ${t.pending||t.added||t.needed?button('gradeExtras',t.pending?'审核 AI 草稿':t.refill?'AI 补题':'查看补题','text',t.id):''}</div>`}
      </section>`).join('')||'<small>请先设置孩子的已学范围。</small>'}
      ${button('gradeEdit','设置已学范围','outline')}
    </div>`,true)
  }
  function render(){
    const name=state.students.find(s=>s.actor===child)?.label??state.name
    const approved=view.topics.filter(t=>t.allowed)
    const due=approved.filter(t=>t.recall&&t.remaining).length
    const waiting=t=>t.allowed&&!t.blocked&&t.count<2&&t.verification?.reason
    const gap=approved.find(t=>waiting(t)&&['mix','weak',t.id,t.unitKey].includes(view.mode))
    const revisit=view.mode.startsWith('recall-')
    const total=approved.filter(t=>t.count===2).length
    const units=new Map(approved.filter(x=>x.unitKey).map(x=>[x.unitKey,x.subject+' · '+label({...x.chapter,lesson:'',page:0})]))
    if(!owner)for(const t of approved)if(t.unitKey)units.set(t.unitKey,t.subject+' · '+t.chapterName)
    const scheduled=schedules[view.schedule]+(view.schedule==='weekly'?' · 周'+view.weekdayName:'')
    const header=owner?`<div class="flex grade-switch">${state.students.map(s=>button('gradeHome',esc(s.label)+' · '+grade(s.grade),s.actor===child?'soft selected':'text',s.actor)).join('')}</div>`:''
    const action=view.selected.length?`<div class="gp-plan">${view.selected.map(x=>`<div><span class="gp-level">${x.level}</span><strong>${esc(x.subject)} · ${esc(x.skill)}</strong>
        <small>${esc(x.why)}</small>${x.adjusted?'<small>当前难度题量不足，已选相邻难度</small>':''}</div>`).join('')}</div>
        <div class="flex">${view.canPublish?button('gradeIssue',owner?(revisit?'确认布置回访':'确认布置'):'开始练习','primary'):'<small>仅供预览，请等待家长确认或计划日。</small>'}
        <small>${view.selected.length} 题 · 预计 ${view.seconds/60} 分钟</small></div>`:
      `<p role="status">${view.reason==='none'&&gap?'今天先到这里。等新题准备好，再从上次的进度继续。':messages[view.reason]??''}</p>${view.issued?button('paperFolder','查看今日小卷','primary',view.issued):''}`
    const grid=subjects.map(s=>{
      const rows=view.topics.filter(t=>t.subject===s)
      return rows.length?`<section><h3>${s}</h3>${rows.map(t=>`<div class="gp-topic">
        <strong>${esc(t.skill)}</strong>
        <small>${t.allowed?waiting(t)?'等待合适的新题':esc(t.status):t.stale?'关联课时已更新，请重新核对':'未加入范围'}</small>
        ${t.allowed?`${t.unitKey?'<small>'+esc(t.chapterName)+'</small>':''}
        <small>独立验证 ${t.count} / 2 · 首错 ${t.errors} 次 · 提示 ${t.assisted} 次</small>
        ${t.adaptive.attempts?`<small>最近 ${t.adaptive.attempts} 题独立答对 ${t.adaptive.independent} 题</small>`:''}
        <small class="gp-advice">${esc(t.adaptive.advice)}</small>
        ${foundation(t)}
        ${owner?`<small>可用 · 基础 ${t.stock[0]}　应用 ${t.stock[1]}　迁移 ${t.stock[2]}</small>`:''}
        ${owner&&!t.controlled&&(t.pending||t.added||t.count!==2)?button('gradeExtras',t.pending?'审核新题':t.needed?'AI 补题 · 建议补充':'AI 补题','text',t.id):''}
        ${t.next&&t.next>state.now?'<small>'+when(t.next)+' 起可练</small>':''}
        ${t.verification?'<small>'+esc(t.verification.note)+'</small>':!t.remaining&&t.count<2?'<small>未见题不足，保留进度</small>':''}
        ${!t.blocked&&t.remaining&&view.reason!=='issued'?button('gradeMode','单练这一点','text',t.id):''}`:''}</div>`).join('')}</section>`:''
    }).join('')
    modal('分级练习',`<div class="lesson-desk grade-desk">${header}
      <section class="lesson-block">
        <div class="flex"><h3>${esc(name)} · ${grade(view.grade)}</h3><small class="push">掌握 ${total} / ${approved.length} 项</small></div>
        <div class="flex"><small>${scheduled} · 每日预算 ${view.minutes} 分钟</small>${owner?button('gradeEdit','设置已学范围','outline push'):''}</div>
        <div class="flex gp-tabs">${button('gradeMode','个性化小卷',view.mode==='mix'?'selected soft':'text','mix')}${button('gradeMode','弱项单练',view.mode==='weak'?'selected soft':'text','weak')}${view.memory?button('gradeMemory','学习记忆'+(owner&&due?' · '+due+' 项可回访':''),'text'):''}${owner&&view.teaching?button('gradeInventory','题源与计划','text'):''}${state.teacherPrep?button('gradePrepare',owner?'老师备课':'我的课程','text'):''}</div>
        ${units.size?`<label class="gp-units">按章节练习<select name="focus"><option value="mix">全部已学范围</option>${[...units].map(([id,s])=>`<option value="${id}" ${view.mode===id?'selected':''}>${esc(s)}</option>`).join('')}</select></label>`:''}
        ${topic(view.mode)?'<h3>单练 · '+esc(topic(view.mode).skill)+'</h3>':''}
        ${revisit?'<h3>记忆回访 · '+esc(topic(view.mode.slice(7)).skill)+'</h3><small>单独布置一题，占用今天的小卷名额。只在独立首答出错时重新巩固。</small>':''}
        ${view.teaching&&view.selected.length?'<small class="gp-next">'+esc(view.teaching.note)+'</small>':''}
        ${action}
      </section>
      ${grid?'<div class="gp-grid">'+grid+'</div>':''}
      <small>在两个不同题目上独立首答正确，间隔至少七天，才算掌握。提示和订正会保留记录。整卷通过得 20 学习豆，每天和随堂小卷共用一个名额。</small>
      </div>`,true)
    const focus=dialog.querySelector('[name=focus]')
    if(focus)focus.onchange=()=>show(focus.value).catch(e=>say(e.message))
  }
  async function show(mode){
    const token=++serial
    const data=await api('gradePreview',{...arg(),mode})
    if(token!==serial)return
    view=data
    request=uid()
    render()
  }
  function edit(){
    const select=(key,items)=>`<select name="${key}">${Object.entries(items).map(([id,label])=>`<option value="${id}" ${String(settings[key])===id?'selected':''}>${label}</option>`).join('')}</select>`
    modal('设置已学范围',`<div class="lesson-desk grade-desk"><section class="lesson-block">
      <h3>${esc(state.students.find(s=>s.actor===child).label)} · ${grade(view.grade)}</h3>
      <p>这是本机的原创补充练习。请逐项审看题目和答案，选入孩子已学过的内容。仅对这个孩子生效。</p>
      <div class="lesson-grid"><label>安排方式${select('schedule',schedules)}</label><label>每周出卷日${select('weekday',['周日','周一','周二','周三','周四','周五','周六'])}</label></div>
      <small>自动模式在孩子当天打开学习桌时安排，优先处理已布置的作业。按周模式才使用出卷日。已开每日随堂安排时，分级练习优先。</small>
      ${subjects.map(s=>`<h3>${s}</h3>${view.topics.filter(t=>t.subject===s).map(t=>`<div class="lesson-row">
        <span class="lesson-main"><b>${esc(t.skill)}</b><small>${chosen.has(t.id)?chosen.get(t.id).checks?'已选 · 含短检查':'已选':'未选'}${chosen.get(t.id)?.supply?' · 含变式':''} · 还可用 ${t.remaining} 题</small><small>${chosen.has(t.id)?esc(label(chosen.get(t.id).chapter)):t.reference?'可核对 · '+esc(t.reference.unit):'可手动关联教材'}</small></span>
        ${chosen.has(t.id)?button('gradeRemove','移除','text',t.id):''}${button('gradeRead','审看题目','outline',t.id)}</div>`).join('')}`).join('')}
      <div class="flex">${button('gradeSave','确认已学并保存','primary')}${button('gradeCancel','取消','text')}</div></section></div>`,true)
    dialog.querySelectorAll('select').forEach(el=>el.onchange=()=>{settings[el.name]=el.value})
  }
  return async(k,v)=>{
    if(k==='gradeHome'){
      child=owner?(v||state.students[0]?.actor):state.actor
      if(!child)return say('请先添加孩子')
      return show('mix')
    }
    if(!view)return
    if(k==='gradeMode')return show(v)
    if(k==='gradePrepare'){
      const token=++serial,student=child
      const {planner}=await import('/teacher.mjs')
      if(token!==serial||!dialog.open)return
      lessonPanel=planner({api,modal,button,esc,grade:grade(view.grade),
        label:state.students.find(s=>s.actor===student)?.label??state.name,
        current:()=>serial===token&&dialog.open&&student===child})
      return lessonPanel('open')
    }
    if(k==='gradePlanReturn'){++serial;return show('mix')}
    if(k==='gradeMemory'&&view.memory)return memoryPanel()
    if(k==='gradeBackPlan')return render()
    if(k==='gradeReturnAfterCheck')return show('mix')
    if(k==='gradeIssue'){
      const paper=await api('gradePublish',{...arg(),mode:view.mode,version:view.version,request,confirmed:true})
      await refresh()
      return paperAction('paperFolder',paper.id)
    }
    if(!owner)return
    if(k==='gradeSuggest')return supplement(v,view.teaching.proposal.token)
    if(k==='gradeExtras')return supplement(v)
    if(k==='gradeReturn')return show('mix')
    if(k==='gradeGenerate'){
      const token=++serial,section=dialog.querySelector('.gp-drafts')
      const button=section.querySelector('[data-action=gradeGenerate]')
      button.disabled=true
      button.textContent='正在生成…'
      try{
        await api('gradeGenerate',{...taskBody(v),...(section.dataset.plan?{recommendation:section.dataset.plan}:{}),level:topic(v).adaptive.target,request:uid(),confirmed:true})
        if(token===serial&&section.isConnected)return supplement(v)
      }finally{button.disabled=false;button.textContent='确认生成一道新题'}
    }
    if(k==='gradeApprove'||k==='gradeDismiss'){
      const id=dialog.querySelector('.gp-drafts').dataset.topic
      await api('gradeReview',{...taskBody(id),request:v,confirmed:true,decision:k==='gradeApprove'?'approved':'rejected'})
      say(k==='gradeApprove'?'已加入这个孩子的练习':'已停止使用这道补题')
      return show('mix')
    }
    if(k==='gradeInventory')return inventory()
    if(k==='gradeEdit'||k==='gradePickExtras'){
      chosen=new Map(view.topics.filter(t=>t.allowed).map(t=>[t.id,{id:t.id,chapter:t.chapter,checks:!!t.diagnosis?.enabled,supply:!!t.supply?.enabled}]))
      settings={schedule:view.schedule,weekday:view.weekday}
      if(k==='gradeEdit')return edit()
      k='gradeRead'
    }
    if(k==='gradeRemove'){chosen.delete(v);if(!chosen.size)settings.schedule='manual';return edit()}
    if(k==='gradeCancel')return render()
    if(k==='gradeRead'){
      const section=await api('gradeInspect',{...arg(),topic:v})
      modal('审看 · '+topic(v).skill,`<div class="lesson-desk grade-desk">
        <div class="flex">${button('gradeBack','‹ 返回范围','text')}<small>仅家长可见答案</small></div>
        ${chapterPicker(topic(v))}
        ${reviewChecks(topic(v),section.checks)}
        ${reviewVariants(topic(v),section.variants)}
         ${section.prerequisite?'<small>先确认已学过'+esc(section.prerequisite)+'。独立验证题会留到首次独立答对满七天后使用。</small>':''}
        <p>提示 · ${esc(section.hint)}</p>
        ${section.items.map((x,i)=>`<article class="lesson-block"><span class="gp-level">${x.level}${x.purpose?' · '+esc(x.purpose):''}</span><b>${i+1}. ${esc(x.prompt)}</b>
          ${x.options?'<p>'+x.options.map((o,j)=>'ABCD'[j]+'. '+esc(o)).join('　')+'</p>':''}
          <small>答案 ${esc(x.answer)} · ${esc(x.explanation)}</small></article>`).join('')}
        <div class="flex">${button('gradeAccept','已核对，选入范围','primary',v)}${button('gradeBack','返回','outline')}</div></div>`,true)
      dialog.querySelector('[data-action=gradeAccept]').dataset.ticket=section.ticket
      const select=dialog.querySelector('[name=source]')
      select.onchange=()=>{dialog.querySelector('[data-manual]').hidden=select.value!=='manual'}
    }
    if(k==='gradeBack')return edit()
    if(k==='gradeAccept'){
      const chapter=selection(topic(v))
      if(chapter?.kind==='manual'&&(!chapter.edition||!chapter.unit))return say('请填写教材版本和单元名称')
      chosen.set(v,{id:v,chapter,supply:!!dialog.querySelector('[name=supply]')?.checked,checks:!!dialog.querySelector('[name=checks]')?.checked,ticket:dialog.querySelector('[data-action=gradeAccept]').dataset.ticket})
      return edit()
    }
    if(k==='gradeSave'){
      await api('gradeScope',{...arg(),schedule:chosen.size?settings.schedule:'manual',weekday:Number(settings.weekday),topics:[...chosen.values()],
        confirmed:true,grade:view.grade,version:view.scopeVersion})
      say(chosen.size?'已保存这个孩子的分级练习范围':'已清空范围，暂停分级练习安排')
      return show('mix')
    }
  }
}

// Changes only the independent check panel. Never replace the correction form or its draft.
export async function skillAction(btn,{api,button,esc,uid}){
  const box=btn.closest('.skill-check')
  if(!box||box.dataset.busy)return
  const {topic,task,phase,version,request}=box.dataset
  const answer=btn.dataset.action==='skillPick'
  const signal=box.querySelector('select')?.value??'unsure'
  box.dataset.busy='yes'
  try{
    const response=answer?await api('gradeRespond',{topic,task,phase,version,request,choice:Number(btn.dataset.value),signal}):
      await api('gradeCheck',{topic,task})
    if(!box.isConnected)return
    const {question,feedback,focus,guide}=response
    Object.assign(box.dataset,{version:response.version??'',phase:response.phase??'',request:uid()})
    box.innerHTML=`<section class="skill-step" aria-live="polite">
      <strong>${esc(focus)}</strong>
      ${feedback.map(f=>`<p>${f.correct?'答对了':'再想一步'} · ${esc(f.explain)}</p>`).join('')}
      ${question?`<small>${response.phase==='repair'?'换个例子巩固':'先试一道小题'} · 选做，不计分</small>
        ${response.phase==='probe'?`<label>刚才哪里最难？
         <select aria-label="刚才哪里最难"><option value="unsure">还不确定</option><option value="condition">没读清条件</option>
         <option value="rule">想不起规则</option><option value="steps">步骤或计算卡住</option></select></label>`:''}
        <b>${esc(question.prompt)}</b>
        ${question.options.map((x,i)=>button('skillPick','ABC'[i]+'　'+esc(x),'outline',String(i))).join('')}`:
        `<small>${esc(guide)}</small><small>短练习已结束，原题订正和七天验证单独记录。</small>`}
      ${box.closest('.gp-topic')?button('gradeReturnAfterCheck','更新练习建议','text'):''}
      </section>`
    box.querySelector('section').scrollIntoView({block:'nearest'})
  }finally{delete box.dataset.busy}
}
