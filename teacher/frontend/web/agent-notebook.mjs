// All keys below are issued by the server, including the scoring-part revision.
const date=d=>new Date(d*86400000).toISOString().slice(5,10).replace('-',' 月 ')+' 日'
const when=(d,today)=>d===today?'今天':d===today+1?'明天':date(d)
const labels={pending:'待核对',miss:'已收录',pass:'已通过',skip:'已跳过'}
export function notebookPanel(data,_legacy,esc,button,solo=false,subject='全部'){
  if(!data)return ''
  const {today}=data
  const courses=['全部','语文','数学','英语']
  const course=e=>e.subject||'数学'
  const match=e=>subject==='全部'||subject===course(e)
  const tracks=data.tracks.filter(match)
  const all=data.entries
  const entries=all.filter(match)
  const pending=entries.filter(e=>e.status==='pending').length
  const tabs=`<div class="nb-subjects" role="group" aria-label="按学科查看错题">${courses.map(name=>{
    const count=all.filter(e=>e.status==='miss'&&(name==='全部'||name===course(e))).length
    return `<button type="button" data-action="nbSubject" data-value="${name}" aria-pressed="${name===subject}">${name} <span>${count}</span></button>`
  }).join('')}</div>`
  const pill=x=>`<span class="nb-tag">${esc(x)}</span>`
  function plan(x){
    if(x.pending)return '正在核对复测答案，先不用做新题。'
    if(x.gap)return '回家庭教师点“复习错题”，验题通过后再练。'
    if(x.phase==='mastered')return date(x.mastered)+' 独立通过了新题，已经停练。'
    if(x.phase==='waiting')return '已经在 '+x.goal+' 天独立做对，'+when(x.due,today)+' 换题复测。'
    if(x.phase==='retest')return '已到复测时间，下次可学习时独立试一道新题。'
    return (x.next<=today?'下次学习时':when(x.next,today))+'换道同类题。'+(x.streak?'再有 '+(x.goal-x.streak)+' 天独立做对，就可以休息七天。':'先试着独立完成。')
  }
  const detail=e=>{
    const pending=e.status==='pending',readonly=e.part==='task'||e.status==='skip'
    const token=[e.ref,e.index,e.part,e.revision].join('/')
    const help=e.help?' · 用过帮助':''
    const can=solo&&!readonly&&(e.part==='scan'||e.part==='dialogue')
    const source=e.mode==='dialogue'?'对话练习':e.mode==='scan'?(e.origin==='text'?'上传试题':'拍题')+' · 试卷 '+(e.no||''):e.quizRole==='explore'?'随堂测验 · 新方向':e.quizRole==='review'?'随堂测验 · 错题巩固':e.mode==='quiz'?'每日小测':e.mode==='retest'?'七天复测':e.mode==='practice'?'同类巩固':e.mode==='reading'?'阅读首答':e.mode==='card'?'对话题卡':e.mode==='homework'?'原作业':'今日练习'
    return `<details class="nb-entry"><summary>${pill(labels[e.status])}${pill(course(e))}<b>${esc(e.name)}</b><small>${date(e.day)} · ${esc(source)}${help}</small></summary>
      <p>${esc(e.prompt)}</p>
      ${e.part==='task'?'<small>在下方原作业中查看答案、订正或申请核对。</small>':`<p>我的回答　${esc(e.answer||'未填写')}${e.key?'<br>参考　'+esc(e.key):''}</p>`}
      <p>${esc(e.observation)} ${e.part!=='steps'?esc(e.why):''}</p>
      ${e.example?'<p class="nb-evidence"><b>范例与解析</b><br>'+esc(e.example)+'</p>':''}
      ${e.unknown?'<small>已保留原题。复习时只练通过核对的同类题。</small>':''}
      ${e.suggestion?`<p class="nb-evidence"><b>豆包建议${e.suggestion.cause?' · 可能是'+esc(e.suggestion.cause)+'问题':''}</b><br>「${esc(e.suggestion.evidence)}」<br>${esc(e.suggestion.comment)}</p>`:''}
      ${e.ruling?`<p>${solo?'我的核对':pending?'原说明':'历史复核'}　${esc(e.ruling.reason)}</p>`:''}
      ${e.prompt&&e.part!=='reading'?button('nbTeach','请'+esc(e.subject||'数学')+'老师讲这道题','soft',token):''}
      ${can?`<div class="nb-edit"><label>${e.part==='dialogue'?'核对老师的判断':'核对原卷识别结果'}<input maxlength="160" placeholder="写下判断依据"></label>
      <div class="flex">${button('nbPass','判为正确','primary',token)+button('nbMiss','确认失分','outline',token)}</div></div>`:''}
    </details>`
  }
  const header='我的复习计划'
  return `<section class="nb-book" data-notebook>
    <div class="flex"><h2>${header}</h2>${button('nav','回家庭教师','text push','chat')}</div>
    ${tabs}
    ${tracks.map(x=>`<article class="nb-track"><div class="flex">${pill(course(x))}<b>${esc(x.name)}</b>
      ${pill(x.phase==='mastered'?'已掌握':x.gap?'待补题':x.pending?'待复核':x.phase==='practice'?(x.repeat?'重点巩固':'巩固')+' · '+x.streak+'/'+x.goal:x.phase==='waiting'?'等待复测':'到期复测')}</div>
      <p>${plan(x)}${x.awarded?'　首次掌握已获 1 颗学习豆。':''}</p><small>近 ${x.sample} 次独立作答失分 ${x.misses} 次 · 用过帮助 ${x.assisted} 次${x.test?' · '+date(x.test.at)+(x.test.pass?' 复测通过':' 复测后重新巩固'):''}</small></article>`).join('')}
    ${!tracks.length&&data.math&&!entries.length?'<p>暂无需要巩固的题型。拍题、练习和对话中答错的题会自动收录。选“不会”会收录，跳过不记错。</p>':''}
    <div class="flex"><h3>作答记录</h3>${pending?pill('待核对 '+pending+' 项'):''}</div>
    <small>${'数字为已收录的错题数。点开记录看原题和讲解。新一轮须在 '+data.goal+' 个不同学习日独立答对，七天后换题复测。'}</small>
    ${entries.length?entries.map(detail).join(''):'<p>暂时没有记录。</p>'}
  </section>`
}
