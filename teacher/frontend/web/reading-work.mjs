const pages=(a,b)=>'第 '+a+(a===b?'':'–'+b)+' 页'
const subject=b=>b.lang==='zh'?'语文':'英语'
const levels=['简单','适中','较难']
const lengthText=b=>b.size?' · '+b.size+(b.lang==='zh'?' 字':' 词'):''
const progressText=(j,today)=>{
  const p=j.progress
  if(j.unavailable)return '请重新安排读本'
  if(j.date>today)return '未到日期'
  if(p.completed)return '已通过'
  if(p.task)return '已答题 · 待订正或复核'
  if(p.finished)return '已读完 · 待答题'
  if(p.reached)return '已读到第 '+(j.start+p.reached-1)+' 页'
  return j.date<today?'待补读':'未开始'
}

export function readingDesk(s,{esc,button}){
  const work=s?.readWork
  if(!work)return null
  const {jobs,today}=work
  const labels={time:'今天的学习时间优先留给已有作业。',exhausted:'本年级暂无合适的新篇，专项进度保留。重读旧文不算复测。',
    reserved:'为七天复测预留了新篇，今天可以自由阅读其他文章。',
    retry:'暂时没能安排阅读，稍后可以刷新学习桌。',continue:'先完成上次阅读或等待复核。'}
  function pointProgress(p,detail=false){
    const states=(p.points??[]).filter(x=>detail||x.phase!=='observe')
    if(!states.length)return ''
    const text=x=>{
      switch(x.phase){
        case 'practice':return (x.failed?'复测后再练':'换篇练习')+' · 连续命中 '+x.streak+'/2 天'
        case 'waiting':return '连续命中 2 天 · '+x.due+' 起换篇复测'
        case 'retest':return '已到复测日 · '+x.due+' 起换篇独立作答'
        case 'mastered':return x.mastered+' 复测通过 · 已停练'
        default:return x.misses?'观察中 · 再读新篇':'观察中'
      }
    }
    return `<div class="rw-points">${states.map(x=>`<div class="rw-point" data-phase="${esc(x.phase)}">
      <strong>${detail?'简答':subject(p)} · ${esc(x.name)}</strong>
      <span>${esc(text(x))}</span>${detail?`<small>${x.phase==='mastered'?'通过后不再安排专项':('最近 '+Math.min(4,x.window??x.days)+' 个练习日丢分 '+x.misses+' 天')}${x.failed?' · 复测未通过 '+x.failed+' 次':''}</small>`:''}
    </div>`).join('')}</div>`
  }
  function row(j){
    const p=j.progress
    const action=p.writing?.canRetry?button('readStart','订正简答','primary',j.job):p.task?button('task',p.completed?'查看作答':'去订正','outline',p.task):
      j.unavailable?'':button('readStart',p.finished?'做理解题':p.reached?'继续阅读':'开始阅读','primary',j.job)
    return `<div class="rw-row"><div><strong>${esc(j.title)}</strong>
      <small>${j.date===today?'今天':j.date} · ${subject(j)}${lengthText(j)} · ${pages(j.start,j.end)}</small>
      ${j.teacher?`<small class="rw-plan-note">AI 家庭教师 · ${levels[j.teacher.level]}　${esc(j.teacher.reason)}</small>`:''}</div>
      <div class="rw-state">${progressText(j,today)}${p.score!=null?'<small>选择首答 '+p.score+'/3</small>'+(p.writing?'<small>简答 '+p.writing.first+'/2 分'+(p.writing.count>1?' → '+p.writing.score+'/2 分':'')+'</small>':''):''}</div>${action}</div>`
  }
  function board(){
    const mine=jobs
    const due=mine.filter(j=>j.date<=today&&!j.progress.completed).sort((a,b)=>Number(!!a.progress.task)-Number(!!b.progress.task)||b.date.localeCompare(a.date))
    const done=mine.filter(j=>j.date===today&&j.progress.completed)
    const later=mine.filter(j=>j.date>today)
    const points=(work.guides?.[0]?.profiles??[]).map(p=>pointProgress(p)).join('')
    if(!points&&!due.length&&!done.length&&!labels[work.reason])return ''
    const active=[...due,...done]
    const notices=Object.entries(work.slots??{}).filter(([,status])=>labels[status])
      .map(([lang,status])=>subject({lang})+' · '+labels[status])
    return `<section class="panel rw-block"><div class="rw-head"><h2>阅读作业</h2>
      <small>语文、英语各一篇 · 每篇通过得 20 学习豆</small></div>
      ${notices.length?notices.map(text=>'<p>'+text+'</p>').join(''):labels[work.reason]?'<p>'+labels[work.reason]+'</p>':''}
      ${points?`<details class="rw-recall" open><summary>简答题 · 我的专项进度</summary>${points}</details>`:''}
      ${active.slice(0,3).map(row).join('')}
      ${active.length>3?'<details><summary>其余 '+(active.length-3)+' 份作业</summary>'+active.slice(3).map(row).join('')+'</details>':''}
      ${later.length?'<details><summary>后续安排 · '+later.length+' 份</summary>'+later.map(row).join('')+'</details>':''}
      </section>`
  }
  return {board}
}
