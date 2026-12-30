const ratio=(a,b)=>b?a+' / '+b:'—'
const sample=(n,d)=>d?ratio(n,d):'暂无可判定样本'
const money=v=>v==null?'待核或未记录':(v/1e7).toFixed(7)
function observationRows(o){
  if(!o?.phases)return []
  const rows=[['家庭观察 · 全科',o.decision.reason,'开始',o.start,'最早复查',o.earliest,'每天目标（分钟）',o.goal]]
  o.phases.forEach((p,i)=>{
    const name=i?'后续观察':'原使用基线'
    if(!p)return rows.push([name,'尚未开始'])
    const b=p.budget
    rows.push([name,p.from,p.through,'记录天数',p.days,'陪同分钟',p.minutes??'未填','活跃分钟',p.activeMs?(p.activeMs/60000).toFixed(1):'未采集','能说清方法',sample(p.method.yes,p.method.days),'成人复核',p.adult],
      [name,'作品提交',p.submitted,'家长点评',p.reviewed,'分级独立迁移',sample(p.graded.transferred,p.graded.transfer)],
      [name,'全科用量账笔数',b.calls,'已结算（元）',money(b.settled),'待核笔数',b.waiting,'待核预占（元）',money(b.pending),'全额（元）',money(b.cost),'辅导超时',b.timeout,'辅导回退',b.fallback,'超预留',b.overrun,'已知输入',b.input??'未采集','已知输出',b.output??'未采集','用量未返回',b.unknown])
    for(const [label,x] of [['原错题',p.original],['分级',p.graded]])rows.push([name,label,'到期覆盖',sample(x.joined,x.due),'七天保持',sample(x.pass,x.judged),'待复核',x.pending,'缺题',x.missing,'顺延',x.deferred,'未交',x.absent,'暂缓',x.blocked])
  })
  for(const x of o.pairs)rows.push(['可比迁移',x.subject,x.skill,sample(x.before.transferred,x.before.transfer),sample(x.after.transferred,x.after.transfer)])
  return rows
}
function briefRows(b){
  if(!b)return []
  const rows=[['独立完成',b.independent],['还需巩固',b.challenge],['下次安排',b.next],
    ['家长待处理事项',b.actions],['陪同分钟（全科）',b.minutes??'未记录','记录天数',b.days],
    ['到期复测 V2','到期覆盖','七天保持','待复核','辅助','缺题','顺延','未交','暂缓','独立迁移']]
  for(const [title,x] of [['原错题',b.original],['分级验证',b.graded]])
    rows.push([title,sample(x.joined,x.due),sample(x.pass,x.judged),x.pending,x.assisted,x.missing,x.deferred,x.absent,x.blocked,
      x===b.graded?sample(x.transferred,x.transfer):'—'])
  return rows
}
function weeklyRows(w){
  if(!w)return []
  return [['学习周报',w.from,w.through,'北京时间 · 含今天'],
    ['学科','作答题数','独立首答正确 / 独立首答','用过提示','完成订正','待复核'],
    ...w.subjects.map(s=>[s.name,s.attempted,ratio(s.independent,s.first),s.assisted,s.corrected,s.pending]),
    ['换情境做对 / 已作答',ratio(w.transferred,w.transfer),'复测独立通过 / 独立作答',ratio(w.review.pass,w.review.independent),'下次预计复测',w.next??'—'],
    ['家长可以做',w.tip]]
}
function elapsedText(x){
  if(x.elapsed==null)return ''
  const hours=Math.floor(x.elapsed/3600000)
  const duration=hours>=24?Math.floor(hours/24)+' 天 '+(hours%24)+' 小时':hours?hours+' 小时':'不足 1 小时'
  return (x.proof?'从首次遇到困难到独立通过':'从本轮首次遇到困难至今')+' '+duration+'，含等待时间'
}
export function followRows(v){
  if(!v)return []
  const s=v.service,f=v.focus
  return [
    ...briefRows(v.brief),
    ...observationRows(v.brief?.observation),
    ...weeklyRows(v.week),
    ...(v.changes?.rows??[]).map(x=>['本周变化',x.subject,x.skill,x.result,x.why,x.next,elapsedText(x)]),
    ...(f?[['下次只做一件事',f.skill,f.why,f.step,f.stop]]:[]),
    ...(v.insight?[['学习过程',v.insight.subject,v.insight.skill],...v.insight.parts]:[]),
    ...v.exceptions.map(x=>['需跟进',x.skill,x.reason]),
    ['新题核验 V1','独立通过 / 开始','参与 / 到期','通过 / 独立','辅助','未通过','缺席','缺题','同类已覆盖','同类合并','待判','旧记录'],
    ...[['首次 · 订正日',v.first],...(v.later?[['后续 · 到期日',v.later]]:[]),['全部 · 到期日',v.all]].map(([name,x])=>[name,ratio(x.pass,x.started),ratio(x.started,x.due),ratio(x.pass,x.independent),x.assisted,x.fail,x.absent,x.missing,x.covered??0,x.combined??0,x.pending,x.legacy]),
    ['教学模型请求',s.calls??0,'已知输入 Token',s.input??'—','已知输出 Token',s.output??'—','用量未返回',s.unknown??0],
    ['同期个人全科','活跃分钟',s.ms?(s.ms/60000).toFixed(1):'未记录','成人复核',s.adult,'本地教学',s.local,'模型采纳',s.model,'回退',s.fallback,'教学费用（元）',s.cost==null?'待核或未记录':(s.cost/1e7).toFixed(7),'待核',s.waiting]
  ]
}
export function studentStep(v,button,esc){
  const f=v?.focus
  if(!f||v.day)return profilePanel(v,esc)
  return `<section class="panel flex next-study"><div><small>下一步 · ${esc(f.subject)}</small><h3>${esc(f.skill)}　${esc(f.step)}</h3>
    <small>${esc(f.why)}${esc(f.stop)}</small></div>
    ${f.actionable||f.drill?`<div class="actions push">
      ${f.drill?button('followPractice','换个情境试试','primary',f.drill):''}
      ${f.actionable?button('followOpen',f.drill?'回到原题':'去练这一步',f.drill?'soft':'primary',f.id):''}
      ${button('followSkip','今天先跳过','text')}</div>`:''}</section>`+profilePanel(v,esc)
}

function profilePanel(v,esc){
  const p=v?.profile
  if(!p)return ''
  const rows=p.subjects
  const memory=x=>{
    if(!x)return ''
    const n=v=>v.total?v.wins+' / '+v.total:'暂无'
    return `<div class="progress-point profile-memory"><b>分级练习 · 学习记忆</b>
      <small>独立首答正确 / 独立首答题数</small>
      <small>近 7 天 ${n(x.week)}　前 7 天 ${n(x.previous)}</small>
      <small>近 30 天 ${n(x.month)}　累计 ${n(x.total.independent)}</small>
      ${x.total.transfer.total?`<small>独立首错订正后，换题答对 ${n(x.total.transfer)}</small>`:''}
      ${x.total.recall.total?`<small>回访答对 ${n(x.total.recall)}　重新掌握 ${x.total.recovered} 次</small>`:''}
      ${x.topics.filter(t=>t.next||t.state.includes('重新巩固')).map(t=>`<small>${esc(t.skill)} · ${esc(t.state)}${t.next?' · '+when(t.next)+' 起':''}</small>`).join('')}
    </div>`
  }
  const count=rows.reduce((n,x)=>n+x.mastered,0)
  const when=t=>new Date(t+28800000).toISOString().slice(5,16).replace('T',' ')
  const tip=(x)=>{
    if(x.practice?.status==='待复核')return '请等原题复核后再看学习记录'
    if(x.practice?.status==='待订正')return '先完成原题订正'
    if(x.verifiedAt)return '独立通过 · '+when(x.verifiedAt)+'，已停止同类加练'
    if(x.practice)return '分级练习 · 独立验证 '+x.practice.success+' / 2'+(x.next?' · '+when(x.next)+' 起可练':'')
    if(x.stage==='waiting'&&x.next)return when(x.next)+' 起独立复测'
    if(x.stage==='pending')return '等批改后再更新'
    if(x.stage==='manual')return '阅读与表达可自行回顾'
    if(x.stage==='unknown')return '先核对题型，暂不自动安排'
    if(x.stage==='due')return '有合适的新题时，独立试一次'
    const notes=[x.errors?'近 30 天有 '+x.errors+' 种题面首次独立做错':'',x.assisted?'用过提示':'',
      x.next?'下次跟进 '+when(x.next).slice(0,5):''].filter(Boolean)
    return notes.join(' · ')||'已经完成这一步'
  }
  return `<details class="panel learner-profile"><summary><b>我的学习进度</b>
    <span>${count?'独立掌握 '+count+' 项':'按科目查看'}　</span></summary>
    <div class="progress-subjects">${rows.map(s=>`<section><h3>${esc(s.name)}</h3>
      <small>${s.course.length?'已完成 '+s.completed+' / '+s.course.length+' 个确认课时':'还没有确认课时'}</small>
      ${s.nextLesson?`<p>接下来 · ${esc(s.nextLesson)}</p>`:''}
      ${memory(s.memory)}
      ${(s.checks??[]).map(d=>`<div class="progress-point"><b>${esc(d.skill)} · 错因跟进</b>
        <small>${esc(d.focus)}　${esc(d.detail)}</small>
        ${d.report?'<small>'+esc(d.report)+'</small>':''}
        <small>下一步 · ${esc(d.guide)}</small></div>`).join('')}
      ${s.points.map(x=>`<div class="progress-point"><b>${esc(x.skill)}</b>
        <span>${esc(x.status)}</span><small>${esc(tip(x))}</small></div>`).join('')||'<p>完成练习后会在这里记录。</p>'}
    </section>`).join('')}</div><small>按当前年级记录。课时完成和独立掌握分别统计，时间按北京时间显示。</small></details>`
}
