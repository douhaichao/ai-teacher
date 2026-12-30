/* View preference stays on this device. No household information is stored. */
const themeKey='deeptutor-appearance'
function paintTheme(value){
  const dark=value==='dark'
  document.documentElement.dataset.appearance=dark?'dark':'light'
  document.querySelectorAll('[data-theme-toggle]').forEach(el=>{
    el.title=dark?'切换到浅色模式':'切换到深色模式'
    el.setAttribute('aria-label',el.title)
    el.setAttribute('aria-pressed',String(dark))
  })
}
try{paintTheme(localStorage.getItem(themeKey))}catch{paintTheme('light')}
function themeControl(){
  const on=document.documentElement.dataset.appearance==='dark',label=on?'切换到浅色模式':'切换到深色模式'
  return `<button class="appearance" data-theme-toggle type="button" title="${label}" aria-label="${label}" aria-pressed="${on}">
    <svg class="night-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 14a9.3 9.3 0 0 1-11-11A9.4 9.4 0 1 0 21 14Z"/></svg>
    <svg class="day-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/></svg>
  </button>`
}
document.addEventListener('click',event=>{
  if(!event.target.closest('[data-theme-toggle]'))return
  const next=document.documentElement.dataset.appearance==='dark'?'light':'dark'
  paintTheme(next)
  try{localStorage.setItem(themeKey,next)}catch{}
})
window.addEventListener('storage',e=>{if(e.key===themeKey)paintTheme(e.newValue)})
const $=s=>document.querySelector(s),root=$('#app')
const deployment=location.origin==='https://s.xiats.com'?'公网':'本机'
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const paths={
 search:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M16 16l6 6',
 gift:'M3 8h18v4H3z M5 12v9h14v-9 M12 8v13 M12 8C2 8 5 1 9 4Q11 5 12 8C22 8 19 1 15 4Q13 5 12 8',
 fold:'M3 5h18 M3 12h8 M3 19h18 M20 9l-3 3 3 3',
 overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 users:'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M12.5 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M16 3.5a4 4 0 0 1 0 7.4 M18 14.5a5 5 0 0 1 4 5V21',
 learning:'M12 5Q7 2 2 4v15q5-2 10 1 5-3 10-1V4q-5-2-10 1v15',
 reviews:'M20 11a8 8 0 1 0-2 6M20 5v6h-6 M9 12l2 2 4-5',
 teacher:'M3 15V4h18v11H9 M2 19h20 M12 19v3 M9 12l6-5',
 student:'M1 9l11-6 11 6-11 6z M5 12v5q7 5 14 0v-5 M22 10v7',
 home:'M2 11L12 3l10 8 M5 10v11h5v-7h4v7h5V10',
 growth:'M3 17l7-7 4 4 7-9 M14 5h7v7',
 shield:'M12 2L4 5v6q0 7 8 11 8-4 8-11V5z M8 11l3 3 5-5',
 refresh:'M20 10a8 8 0 1 0-1 6 M20 4v6h-6',
 download:'M12 3v12 M7 10l5 5 5-5 M4 15v5h16v-5',
 exit:'M10 4H4v16h6 M9 12h12 M16 7l5 5-5 5',
 chart:'M3 3v18h18 M8 16v-4 M13 16V6 M18 16V9',
 next:'M8 5l7 7-7 7',info:'M12 22a10 10 0 1 1 0-20 10 10 0 1 1 0 20 M12 11v5 M12 7v1',
 check:'M3 12l6 6L21 5',clock:'M12 22a10 10 0 1 1 0-20 10 10 0 1 1 0 20 M12 6v6l4 3'
}
const icon=k=>`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[k]}"/></svg>`
const sections={promotion:'推广效果',overview:'运营总览',users:'用户增长',learning:'学习情况',reviews:'错题与复测'}
const grade=g=>['未记录','一年级','二年级','三年级','四年级','五年级','六年级','初一','初二','初三'][g]
const sourceNames={formal:'正式作业',practice:'自主练习',legacy:'原版练习',island:'星芽岛',reading:'阅读与对话'}
const n=v=>v==null?'—':Number(v).toLocaleString('zh-CN')
const pc=(a,b)=>b?(a*100/b).toFixed(1)+'%':'—'
const time=(ms,length=16)=>new Date(ms+28800000).toISOString().slice(0,length).replace('T',' ')
const day=86400000
const delta=(value,previous)=>value==null||previous==null?'上期数据不足':previous===0?(value?'比上期多 '+n(value)+' 人':'与上期持平'):value===previous?'与上期持平':'较上期 '+(value>previous?'+':'')+n(value-previous)+'（'+((value/previous-1)*100).toFixed(1)+'%）'
const card=(label,body,right='',note='')=>`<section class="card"><div class="cardtop"><div><h2>${label}</h2>${note?'<small>'+note+'</small>':''}</div>${right}</div>${body}</section>`
const badge=(x,w=false)=>`<span class="badge ${w?'warning':''}">${x}</span>`
const empty=(msg,detail='',k='chart')=>`<div class="blank">${icon(k)}<b>${msg}</b>${detail?'<small>'+detail+'</small>':''}</div>`
const protectedText=()=>empty('细分数据已保护','当前分组或相关分组少于 5 位学生，仅显示可公开的汇总。','shield')
const table=(heads,rows)=>`<div class="tablebox"><table><thead><tr>${heads.map(h=>'<th scope="col">'+h+'</th>').join('')}</tr></thead><tbody>${rows.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`
const fold=(title,body)=>`<details class="table"><summary>${title}</summary>${body}</details>`
const mini=rows=>rows.map(([a,b,sm])=>`<div class="minirow"><span>${a}${sm?'<small>'+sm+'</small>':''}</span><strong>${b}</strong></div>`).join('')
const tile=(label,value,hint,k,color='',to='',lead=false)=>`<div class="tile ${lead?'lead':''}"><div class="row">${label}<span class="icon ${color}">${icon(k)}</span></div><strong>${value}</strong><small>${hint}</small>${to?`<a href="${url(to)}" data-page="${to}" aria-label="查看${label}"></a>`:''}</div>`
const cards=tiles=>`<div class="cards ${tiles.length===4?'four':''}">${tiles.join('')}</div>`
const kpis=rows=>`<div class="kpis">${rows.map(([a,b])=>`<div><small>${a}</small><strong>${b}</strong></div>`).join('')}</div>`
const bar=(label,value,total,color='#635bff',caption='')=>`<div><div class="barline"><span>${label}</span><b>${n(value)}<small>${caption||pc(value,total)}</small></b></div><svg viewBox="0 0 400 10" preserveAspectRatio="none" class="bar-svg" aria-hidden="true"><rect width="400" height="10" rx="5" fill="#eef1f7"/><rect width="${total?Math.min(400,value/total*400):0}" height="10" rx="5" fill="${color}"/></svg></div>`
const grid=(a,b,equal=false)=>`<div class="grid ${equal?'equal':''}">${a}${b}</div>`
const link=(to,text='查看详情')=>`<a href="${url(to)}" class="link" data-page="${to}">${text}${icon('next')}</a>`
let hasCases=false,privacyCases=null,caseRole='',inboxOffset=0
let hasMastery=false,masteryRule=null,hasSoloRisk=false,soloRisk=null,hasPromotion=false,hasPricing=false,hasGift=false
let hasTutorControl=false,controlState=null,quotaState=null,canSetQuota=false
const stages={off:'保护性停发',shadow:'只读对照',coach:'仅辅导',live:'按授权执行'}
const stops={repeat:'重复安排已掌握内容',rights:'分发权限不匹配',reading:'阅读自动复测',stale:'学习依据已过期',version:'发布版本不兼容',operator:'运营调整'}
let page='overview',f={},stamp='',allowed=false,hasContent=false,cache=null,serial=0,noticeTimer,alive=true,custom=false
const path=k=>k==='overview'?'/bos':'/bos/'+k
function url(k){
  const p=['today','growth'].includes(k)?'users':k
  const q=new URLSearchParams()
  for(const [key,val] of Object.entries(f)){
    if(val==null||val===''||val==='formal'||val==='all')continue
    if(['users','overview'].includes(p)&&['grade','subject','source'].includes(key)||p!=='learning'&&key==='source')continue
    if(p==='promotion'?!['start','end','channel'].includes(key):key==='channel')continue
    q.set(key,val)
  }
  if(k==='today'){q.set('start',time(Date.now(),10));q.set('end',time(Date.now(),10))}
  return path(p)+(q.size?'?'+q:'')+(hasGift&&['today','growth'].includes(k)?'#growth':'')
}
function route(){
  page=Object.keys(sections).find(k=>path(k)===location.pathname)||'overview'
  const q=new URLSearchParams(location.search)
  f={}
  for(const k of ['start','end','scope','subject','grade','source','channel'])if(q.has(k))f[k]=k==='grade'?Number(q.get(k)):q.get(k)
  custom=false
}
function spark(data,label){
  const W=innerWidth<=520?350:560,H=159,left=31,right=W-17,floor=H-27
  const top=Math.max(3,Math.ceil(Math.max(...data.map(x=>x.value||0))/3)*3)
  const X=i=>data.length===1?(left+right)/2:left+(right-left)*i/(data.length-1)
  const Y=v=>floor-(floor-10)*v/top
  const ticks=new Set(Array.from({length:Math.min(data.length,W<400?4:7)},(_,i)=>Math.round(i*(data.length-1)/Math.max(1,Math.min(data.length,W<400?4:7)-1))))
  let html=''
  for(let i=0;i<=3;i++){
    const v=i*top/3,y=Y(v)
    html+=`<path d="M${left} ${y}H${right}" stroke="#e6eaf2" stroke-dasharray="4 4"/><text x="${left-7}" y="${y+4}" text-anchor="end">${v}</text>`
  }
  const any=data.some(d=>d.value>0)
  data.forEach(({date,value},i)=>{
    const x=X(i),y=Y(value)
    if(ticks.has(i))html+=`<text x="${x}" y="${H-4}" text-anchor="middle">${date.slice(5).replace('-','/')}</text>`
    if(value==null)return
    if(i&&data[i-1].value!=null){
      const prev=X(i-1),py=Y(data[i-1].value)
      html+=`<path fill="#eeedff" d="M${prev} ${floor}V${py}L${x} ${y}V${floor}Z"/><path d="M${prev} ${py}L${x} ${y}" stroke="#635bff" stroke-width="2.5"/>`
    }
  })
  data.forEach(({date,value},i)=>{
    if(value!=null)html+=`<circle cx="${X(i)}" cy="${Y(value)}" r="${data.length>32?2.3:4}" fill="#fff" stroke="#635bff" stroke-width="2"><title>${date}　${label} ${value}</title></circle>`
  })
  return `<div class="chart"><svg role="img" aria-label="${label}趋势" class="spark" viewBox="0 0 ${W} ${H}">${html}</svg>${any?'':`<span class="chartNote">${data.some(d=>d.value!=null)?'本期暂无'+label:'暂无可用记录'}</span>`}</div>`
}
function people(r){
  const u=r.users
  return cards([
    tile('累计账号',n(u.total),'含存量账号 · 全平台','users','','users',true),
    tile('今日新增',n(r.growth.today),'本期新增 '+n(r.growth.added)+' · 全平台','growth','','today'),
    tile('家长',n(u.parent),'家庭 '+n(u.family)+' 个','home','orange','users'),
    tile('已核验老师',n(u.teacher),'机构 '+n(u.school)+' 个','teacher','violet','users'),
    tile('学生',n(u.student),'暂停关系 '+n(u.held)+' 条','student','blue','users')
  ])
}
function donut(u){
  const total=u.student+u.parent+u.teacher
  let offset=0
  const defs=[['学生',u.student,'#635bff',''],['家长',u.parent,'#ecac48','gold'],['老师',u.teacher,'#9b78da','purple']]
  const circles=defs.map(([name,value,color])=>{
    if(!value)return ''
    const pct=value/total*100
    offset+=pct
    return `<circle cx="90" cy="90" r="71" pathLength="100" stroke="${color}" fill="none" stroke-width="18" stroke-dasharray="${Math.max(0.05,pct-(pct===100?0:.6))} 100" stroke-dashoffset="${pct-offset}" transform="rotate(-90 90 90)"><title>${name} ${n(value)}</title></circle>`
  }).join('')
  return card('当前用户分布',`<div class="donutbox"><svg role="img" aria-label="当前用户与角色构成" viewBox="0 0 180 180"><circle cx="90" cy="90" r="71" fill="none" stroke-width="18" stroke="#eef1f7"/>${circles}<text x="90" y="91" fill="#0a2540" font-size="31" font-weight="650" text-anchor="middle">${n(u.current)}</text><text x="90" y="113" font-size="13" fill="#647086" text-anchor="middle">当前用户</text></svg>
  <div class="legend">${defs.map(([name,value,c,k])=>`<div><span class="dot ${k}"></span>${name}<b>${n(value)}</b></div>`).join('')}</div></div><div class="footstats"><span>家庭 <b>${n(u.family)}</b></span><span>机构 <b>${n(u.school)}</b></span></div><p class="hint">按角色分别去重，身兼多种角色时会有重叠。</p>`,badge('截至当前'))
}
function growth(r){
  const g=r.growth
  return card('新增用户趋势',kpis([['本期新增',n(g.added)],['上期新增',n(g.previous)],['同期比较',g.previous==null?'—':delta(g.added,g.previous)]])+spark(g.series,'新增用户')+
    (g.coverage!=='ready'?`<p class="hint">开户统计从 ${time(g.since)} 开始，之前的存量不计入新增。</p>`:'')+
    fold('按日查看',table(['日期','新增账号'],g.series.map(x=>[x.date,n(x.value)]))),page==='overview'?link('growth','用户增长'):badge('按开户日期'))
}
function userPage(r){
  const u=r.users,g=r.growth
  const dimension=(dict,items)=>dict?mini(items.map(([key,name])=>[name,n(dict[key])])):empty('统计尚未覆盖该时段')
  return people(r)+grid(growth(r),donut(u))+grid(
    card('开户方式',dimension(g.channels,[['register','家长注册'],['created','直建学生'],['invited','邀请学生开户'],['teacher','教师开户'],['other','其他已核实来源']]),badge('全平台')),
    card('开户时的角色',dimension(g.roles,[['parent','家长'],['teacher','老师'],['student','学生'],['unknown','未记录']])+'<p class="hint">后续新增的角色不会改变开户记录。</p>',badge('全平台')),true)+
    card('统计范围',mini([['开户日期未知',n(u.unknown),'平台已建账号，未计入每日新增'],['待核验机构',n(u.unconfirmed),'模拟和未核验的机构不计入正式机构数'],['暂停的学生关系',n(u.held),'仍保留在当前学生人数中']])+'<p class="hint">家长按家庭负责人统计。老师只统计已核验的机构负责人及有效教师授权，教师名册尚未完整接入。</p>')
}
function pipeline(p){
  return card('作业进度',`<div class="bars">${bar('已布置',p.published,p.published,'#b1c9f9','份')}${bar('已开始',p.started,p.published,'#5998f2')}${bar('已完成',p.finished,p.published)}</div>`+
  `<p class="hint">本期实际完成 ${n(p.actual)} 份，含之前布置、本期完成的作业。</p>`,page==='overview'?link('learning','学习情况'):badge('按布置日期'))
}
function quality(p){
  const rate=(a,b)=>pc(a,b)
  return card('作业质量',mini([['独立首答正确率',rate(p.right,p.answered),n(p.right)+' / '+n(p.answered)+' 题'],['错题订正率',rate(p.corrected,p.wrong),n(p.corrected)+' / '+n(p.wrong)+' 题'],['独立复测通过率',rate(p.verified,p.independent),n(p.verified)+' / '+n(p.independent)+' 轮']]),link('reviews','错题与复测'))
}
function followup(p){
  return card('待跟进',mini([['待复核',n(p.pending),'截至当前 · 题轮'],['未订正',n(p.wrong-p.corrected),'本期首错 · 题'],['到期未参加',n(p.due-p.joined),'本期复测 · 轮'],['待补复测题',n(p.missing),'截至当前 · 题']]),badge('正式作业'))
}
const catalogStates={'verified-cache':'已校验副本',disabled:'已停用',absent:'未接入',unavailable:'暂不可用'}
const sourceKind={current:'当前题组',focus:'专项练习',historical:'历史题组',other:'其他作业'}
function catalogPanel(r){
  const c=r.catalog
  if(!c)return ''
  const full=page==='learning'
  const tag=badge(catalogStates[c.source],!c.version)
  if(!c.version)return card('私有题库',mini([['可用题组','—','暂时无法统计题组覆盖。已有作业记录仍按原有口径统计。']]),tag)
  const version=`<span class="edition" title="${esc(c.version)}">版本 ${esc(c.version.slice(0,12))}</span>`
  const note=`<div class="catalog-meta">${tag}${version}</div>`
  if(!c.groups)return card('私有题库',empty('当前范围暂无可用题组','已排除未授权、撤回和过期的资料。'),note)
  const slots=c.rows.length+c.gaps.length
  const items=kpis([['年级学科覆盖',n(c.rows.length)+' / '+n(slots)],['可用题组',n(c.groups)],['正题',n(c.questions)],['复测变式',n(c.variants)],['本期已用题组',n(c.used)],['题组使用率',c.used==null?'—':pc(c.used,c.groups)]])
  const missing=[...new Set(c.gaps.map(x=>x.subject))].map(subject=>
    subject+'缺少'+c.gaps.filter(g=>g.subject===subject).map(g=>grade(g.grade)).join('、')+'的题组')
  const gapNote=missing.length?`<p class="gap-note">${icon('info')}<span>${missing.join('。')}。</span></p>`:''
  const extra=page==='overview'?link('learning','查看年级覆盖'):''
  const summary=`<div class="catalog-head">${items}${extra}</div>`
  const hint=`<p class="hint">${c.used==null?'样本不足，已隐藏使用量和布置来源。':c.used?'按本期布置过的当前版本原题组去重，专项练习单列。':'本期尚未布置当前版本的原题组。'} 覆盖范围限已授权家庭。</p>`
  return card(full?'各年级题库覆盖':'私有题库',summary+gapNote+(full?catalogGrid(c):'')+hint,note)
}
function catalogGrid(c){
  const subjects=f.subject?[f.subject]:['语文','数学','英语']
  const grades=f.grade===null?Array.from({length:9},(_,i)=>i+1):[f.grade]
  const byKey=new Map(c.rows.map(x=>[x.grade+x.subject,x]))
  const grid=grades.map(g=>`<div class="grade-band"><strong>${grade(g)}</strong>`+subjects.map(subject=>{
    const cell=byKey.get(g+subject)
    if(!cell)return '<span class="no-stock">未覆盖</span>'
    const {used,groups,questions,variants}=cell
    const tip=grade(g)+subject+' · 正题 '+questions+' 道 · 复测变式 '+variants+' 道'
    return `<button type="button" class="library-cell ${used?'in-use':''}" data-level="${g}" data-course="${subject}" aria-label="${tip}，查看本组作业" title="${tip}"><span>${n(used)} / ${n(groups)}</span><small>${n(questions)} 题</small>${icon('next')}</button>`
  }).join('')+'</div>').join('')
  const clear=f.grade!==null||f.subject?'<button data-act="allCourses" class="link">查看全部年级和学科</button>':''
  return `<div class="matrix-tools"><small>已用 / 可用题组 · 选择单元格查看作业</small>${clear}</div><div class="library-grid ${subjects.length===1?'single':''}"><div class="grade-band"><span></span>${subjects.map(x=>'<b>'+x+'</b>').join('')}</div>${grid}</div>`
}
function editionPanel(c){
  if(!c?.cohorts?.length)return ''
  return card('布置来源',table(['来源','题库版本','布置','已开始','已完成','开始率','完成率'],c.cohorts.map(g=>[
    sourceKind[g.kind],g.version?`<span class="edition" title="${esc(g.version)}">${esc(g.version.slice(0,12))}</span>`:'—',
    n(g.published),n(g.started),n(g.finished),pc(g.started,g.published),pc(g.finished,g.published)]))+
    '<p class="hint">按布置时的版本统计。其他作业包含手工题和无法核实来源的记录。</p>',badge('按布置日期'))
}
function retestSummary(p){
  return card('独立复测结果',kpis([['独立通过学生',n(p.passingStudents)+' 人'],['独立通过',n(p.verified)+' 轮'],['独立未通过',n(p.independent-p.verified)+' 轮'],['提示后提交',n(p.assisted)+' 轮'],['到期未参加',n(p.due-p.joined)+' 轮']])+
    '<p class="hint">学生按至少独立通过一轮去重。提示后提交和待复核不计入独立通过率。阅读自动复测暂缓，缺少变式的题目计入待补题。</p>',badge('按到期日期'))
}
function skillTable(rows){
  const compact=`<div class="skill-list">${rows.map(g=>`<details class="skill-item"><summary><strong>${esc(g.key)}</strong> <small>${grade(g.grade)} · ${esc(g.subject)}</small><span>未订正 ${n(g.unfixed)}</span></summary>${mini([
    ['首错 / 已订正',n(g.wrong)+' / '+n(g.corrected)+' 题'],
    ['到期 / 已参加',n(g.due)+' / '+n(g.joined)+' 轮'],
    ['提示后提交',n(g.assisted)+' 轮'],
    ['独立通过 / 可判',n(g.verified)+' / '+n(g.independent)+' 轮'],
    ['待补题',n(g.missing)+' 题']])}</details>`).join('')}</div>`
  return compact+'<div class="skill-grid">'+table(['年级','学科','考点','首错','订正','未订正','到期','参加','借助提示','独立可判','独立通过','待补题'],rows.map(g=>[
    grade(g.grade),esc(g.subject),esc(g.key),n(g.wrong),n(g.corrected),n(g.unfixed),n(g.due),n(g.joined),n(g.assisted),n(g.independent),n(g.verified),n(g.missing)]))+'</div>'+
    '<p class="hint">按发布时的年级、学科和考点汇总。无法核实的考点归入“未记录”。待补题是当前积压量。</p>'
}
function overview(r){
  const p=r.period
  return people(r)+catalogPanel(r)+grid(growth(r),donut(r.users))+(r.protected?protectedText():grid(
    card('学习参与',kpis([['活跃学生',n(p.active)],['布置作业',n(p.published)],['同批完成',n(p.finished)],['完成率',pc(p.finished,p.published)]])+
      spark(r.trend.map(x=>({...x,value:x.active})),'活跃学生')+fold('按日查看',daily(r)),link('learning','学习情况')),followup(p))+grid(pipeline(p),quality(p),true))
}
function daily(r){return table(['日期','活跃学生','布置份数','实际完成量'],r.trend.map(x=>[x.date,n(x.active),n(x.published),n(x.actual)]))}
const stateText={ready:'已接入',partial:'部分覆盖',error:'暂不可用',off:'未启用',absent:'暂无记录'}
function coverage(r){
  return card('数据来源',table(['来源','接入状态','统计起点或保留范围'],Object.entries(sourceNames).map(([k,v])=>[v,k==='reading'?'未接入':stateText[r.coverage[k]],k==='formal'?'已有作业记录':k==='island'?'近 30 个归档日及当天':r.since[k]?time(r.since[k]):'—']))+
  '<p class="hint">按已映射的参与者去重，无法对应到账号的记录不合并。题库阅读作业计入正式作业，独立阅读与对话暂不统计。</p>',badge(deployment))
}
function groupTable(label,rows,fn){
  return card(label,!rows?protectedText():!rows.length?empty('暂无正式作业'):table(['分组','参与','布置','开始','完成','完成率','实际完成','首答正确率'],rows.map(g=>[fn(g.key),n(g.active),n(g.published),n(g.started),n(g.finished),pc(g.finished,g.published),n(g.actual),pc(g.right,g.answered)])))
}
function learning(r){
  if(r.protected)return catalogPanel(r)+protectedText()+coverage(r)
  const p=r.period,k=f.source
  if(k!=='formal'){
    const e=r.extra[k]
    const data=!['ready','partial'].includes(r.coverage[k])?empty(stateText[r.coverage[k]],'此来源暂时没有可统计的记录。'):
      r.since[k]&&time(r.since[k],10)>f.end?empty('所选时段无历史记录'):!e?protectedText():mini([
      ['参与学生',n(e.active)],...(k==='island'?[['已学条目',n(e.count)],['完成小测',n(e.quizzes)]]:k==='legacy'?[['参与的作业',n(e.tasks)],['提交次数',n(e.count)],['已判正确',n(e.score)+' / '+n(e.judged)]]:[['有效检查轮次',n(e.rounds)],['首次检查题数',n(e.count)],['首次检查正确率',pc(e.score,e.count)]])])
    return card(sourceNames[k],data,badge(stateText[r.coverage[k]]))+coverage(r)
  }
  return cards([
    tile('作业活跃学生',n(p.active),delta(p.active,r.previous?.active),'student','','',true),
    tile('布置作业',n(p.published),'按学生份数','learning','blue'),
    tile('开始率',pc(p.started,p.published),n(p.started)+' 份已开始','chart','violet'),
    tile('完成率',pc(p.finished,p.published),n(p.finished)+' 份已通过','check'),
    tile('实际完成量',n(p.actual),'含跨期完成','clock','orange')])+
    grid(card('学习活跃趋势',spark(r.trend.map(x=>({...x,value:x.active})),'活跃学生')+fold('按日查看',daily(r)),badge('按提交日期')),pipeline(p))+
    catalogPanel(r)+editionPanel(r.catalog)+
    grid(groupTable('各学科作业',r.subjects,esc),groupTable('各年级作业',r.grades,grade),true)+
    card('提交概况',kpis([['首次提交',n(p.first)],['后续提交',n(p.retry)],['复测提交',n(p.retest)],['各来源去重参与',n(r.combined)]])+'<p class="hint">来源缺失、人数过少时显示“—”。仅统计有记录的参与者。</p>')+coverage(r)
}
function observationPanel(c){
  if(!c)return ''
  const panel=body=>card('数学订正后的首次复测','<div class="observation">'+body+'</div>',badge('按订正日'),
    '家庭数学练习 · 只看首次独立作答出错后已订正的题')
  if(c.status==='protected')return panel(protectedText())
  if(c.status==='empty')return panel(empty('本期暂无符合条件的订正','更改日期范围可查看其他批次。','clock'))
  const reminder=c.next?'下一批于 '+esc(c.next)+' 到期。':''
  const summary=c.independent?`独立通过 <strong>${n(c.passed)} / ${n(c.independent)} 题</strong>（${pc(c.passed,c.independent)}）`:
    c.due?'暂无可独立判定的复测结果。':c.upcoming?'这批订正尚未满七天。':'这批题还需补充复测题。'
  const segments=[['未到期',c.upcoming,'future'],['待补题',c.missing,'gap'],['同类已覆盖',c.covered,'future'],['同类合并',c.combined,'future'],['到期未提交',c.absent,'open'],
    ['求助待处理',c.help,'help'],['提交待复核',c.disputed,'pending'],['提示后作答',c.assisted,'hinted'],
    ['独立未通过',c.failed,'retry'],['独立通过',c.passed,'pass']]
  const used=segments.filter(([,v])=>v)
  let offset=0
  const strip=used.map(([label,v,k])=>{
    const rect=`<rect class="seg-${k}" x="${offset}" y="0" width="${v}" height="12"><title>${label} ${n(v)} 题</title></rect>`
    offset+=v
    return rect
  }).join('')
  return panel(`<div class="observation-summary"><span>${summary}</span><span>${reminder}</span></div>
    <div class="observation-counts">${[['有效订正',c.corrected],['满七天可复测',c.due],['已提交',c.joined],['独立可判',c.independent]].map(([label,v])=>`<div>${label}<b>${n(v)} 题</b></div>`).join('')}</div>
    <svg class="observation-bar" aria-hidden="true" viewBox="0 0 ${c.corrected} 12" preserveAspectRatio="none">${strip}</svg>
    <div class="observation-key">${used.map(([label,v,k])=>`<span><i class="seg-${k}"></i>${label} <b>${n(v)}</b></span>`).join('')}</div>
    <p class="hint">只看所选日期内订正的题。未到期、待补题和已由同类题处理的记录不计入可复测数。其他复测指标按到期日统计，包含后续轮次。</p>`)
}
function teachingPanel(v){
  const names={model:'AI 选卡',fallback:'模型回退',local:'本地讲解',none:'无干预记录'}
  const rows=(v.byPath??[]).map(x=>[x.grade+' 年级',esc(x.skill),x.difficulty??'未记录',esc(x.edition?.slice(0,12)??'未记录'),names[x.path],
    x.first.started?x.first.pass+' / '+x.first.started:'—',x.later?.independent?x.later.pass+' / '+x.later.independent:'—',x.all.independent?x.all.pass+' / '+x.all.independent:'—',
    x.all.started+' / '+x.all.due,x.mixed])
  const s=v.service,yuan=amount=>amount==null?'—':'¥'+(amount/1e7).toFixed(7)
  return '<h3 class="teaching-head">讲解后的复测表现</h3><p class="hint">按订正前最后一次讲法归组。只比较同年级、考点、难度和版本，缺少条件时不作对照。混合计入所属组，结果仅供观察。</p>'+
    (rows.length?table(['年级','考点','难度','题库版本','讲法','首次通过 / 开始','后续通过 / 独立','全部通过 / 独立','参与 / 到期','其中混合'],rows):'<p class="hint">暂无到期记录</p>')+
    '<h3 class="teaching-head">教学模型用量与费用</h3><p class="hint">按请求日统计所有家庭的全科选卡费用，包含回退。复测按到期日统计，费用可能发生在更早的日期。仅统计已返回的 Token，不含编题和批改。</p>'+
    (s?table(['请求','已知输入','已知输出','用量缺失','已结算','每次均价','待核笔数','待核预留','超预留'],[
      [s.calls??'—',s.input??'—',s.output??'—',s.unknown??'—',yuan(s.settled),yuan(s.average),s.waiting,s.waiting?yuan(s.pending):'—',s.overrun??'—']]):'')
}
function freshPanel(v){
  if(!v)return ''
  const panel=body=>card('新题独立表现',body,badge('家庭数学 · V1'))
  if(v.status!=='ready')return panel(protectedText())
  const s=v.service
  const ratio=(a,b)=>b?n(a)+' / '+n(b):'—'
  const row=(title,x)=>[title,ratio(x.pass,x.started),ratio(x.started,x.due),ratio(x.pass,x.independent),n(x.assisted),n(x.fail),n(x.absent),n(x.missing),n(x.covered??0),n(x.combined??0),n(x.pending),n(x.legacy)]
  return panel(table(['统计范围','独立通过 / 开始','参与 / 到期','通过 / 独立','辅助','未通过','缺席','缺题','已覆盖','已合并','待判','旧记录'],
    [row('首次 · 订正日',v.first),...(v.later?[row('后续 · 到期日',v.later)]:[]),row('全部 · 到期日',v.all)])+'<p class="hint">待判和旧记录另列。缺题、已覆盖和合并保留在到期数内，均不计作独立通过。</p>'+
    teachingPanel(v)+(s?'<p class="hint">同期家庭全科 · 活跃 '+(s.ms?(s.ms/60000).toFixed(1)+' 分钟':'未记录')+' · 成人复核 '+s.adult+' · 本地教学 '+s.local+' · 模型采纳 '+s.model+' · 回退 '+s.fallback+' · 教学费用 '+(s.cost==null?'待核或未记录':'¥'+(s.cost/1e7).toFixed(7))+'</p>':protectedText()))
}
function reviews(r){
  if(r.protected)return catalogPanel(r)+protectedText()
  const p=r.period
  const fraction=(a,b)=>n(a)+' / '+n(b)
  return cards([
    tile('独立首答正确率',pc(p.right,p.answered),fraction(p.right,p.answered)+' 题','check','','',true),
    tile('首答错题',n(p.wrong),'先求助 '+n(p.helped)+' 题另列','learning','orange'),
    tile('订正率',pc(p.corrected,p.wrong),fraction(p.corrected,p.wrong)+' 题','reviews','blue'),
    tile('复测参与率',pc(p.joined,p.due),fraction(p.joined,p.due)+' 轮','users','violet'),
    tile('独立复测通过率',pc(p.verified,p.independent),fraction(p.verified,p.independent)+' 轮','student')])+
    grid(card('七天复测进度',`<div class="bars">${bar('复测到期',p.due,p.due,'#88afd9','轮')}${bar('已参加',p.joined,p.due,'#9b78da')}${bar('独立可判',p.independent,p.due,'#5998f2')}${bar('独立通过',p.verified,p.independent)}</div><p class="hint">到期日归组，未参加不计错，借助提示不计独立通过。</p>`,badge('按到期日')),followup(p))+
    freshPanel(r.fresh)+observationPanel(r.observation)+(r.catalog?retestSummary(p):'')+
    card('需要巩固的考点',!r.skills?protectedText():!r.skills.length?empty('暂无考点样本','已有作业产生独立作答或复测后显示。'):
    r.catalog?skillTable(r.skills):table(['考点','样本题数','首错','未订正','独立复测未通过'],r.skills.map(g=>[esc(g.key),n(g.count),n(g.wrong),n(g.unfixed),n(g.failed)])),badge('按未订正量排序'))+catalogPanel(r)
}
function field(key,label,choices,value){
  return `<label>${label}<select data-filter="${key}">${Object.entries(choices).map(([k,v])=>`<option value="${k}" ${k===String(value)?'selected':''}>${v}</option>`).join('')}</select></label>`
}
const currency=new Intl.NumberFormat('zh-CN',{style:'currency',currency:'CNY',minimumFractionDigits:2})
const yuan=fen=>currency.format(fen/100)
function collectionSummary(p){
  const amount=(label,value,detail)=>`<div><span>${label}</span><strong>${value}</strong><small>${detail}</small></div>`
  return card('收款情况',`<div class="cash-strip">
    ${amount('净收款',yuan(p.netFen),'收款减去已记录退款')}
    ${amount('收款金额',yuan(p.grossFen),n(p.orders)+' 笔付款')}
    ${amount('付款用户',n(p.buyers),'按账号去重')}
    ${amount('已记录退款',yuan(p.refundFen),n(p.refunds)+' 笔退款')}
    </div><p class="hint">按已确认的个人套餐付款统计，不含赠送、模拟和待支付订单。退款以系统记录为准，金额未扣渠道手续费。</p>`+
    fold('每日收款明细',table(['日期','付款笔数','收款金额','退款笔数','已记录退款','净收款'],
      [...p.days].reverse().map(d=>[d.date,n(d.orders),yuan(d.grossFen),n(d.refunds),yuan(d.refundFen),yuan(d.netFen)]))),
    badge(deployment+' · 人民币'),f.start+' 至 '+f.end)
}
function planBreakdown(p){
  return card('套餐收款分布',`<div class="cash-plans">${p.plans.map(x=>`<div>
    <div class="cash-line"><span>${x.label}</span><strong>${yuan(x.grossFen)}</strong></div>
    <progress max="${p.grossFen||1}" value="${x.grossFen}" aria-label="${x.label}收款占比"></progress>
    <div class="cash-line"><small>${n(x.orders)} 笔${x.refunds?' · 退款 '+yuan(x.refundFen):''}</small>
    <small>${pc(x.grossFen,p.grossFen)}</small></div>
    </div>`).join('')}</div>`,badge('按收款金额'),
    p.orders?'按付款时的套餐归类':'所选日期内暂无确认收款')
}
function individualPage(r){
  const {users:u,growth:g,activity:a,receipts:p}=r
  const summary=cards([
    tile('累计用户',n(u.total),'当前用户 '+n(u.current),'users','','users'),
    tile('今日新增',n(g.today),'北京时间 0 点起','growth','','today'),
    tile('本期新增',n(g.added),delta(g.added,g.previous),'chart','violet','growth'),
    tile('权益有效用户',n(u.entitled),'含试用和后台赠送','shield','blue')
  ])
  const activity=card('对话学习',a?kpis([['对话用户',n(a.active)],['已回复轮次',n(a.turns)],
      ['人均轮次',a.active?(a.turns/a.active).toFixed(1):'—']]):'<p class="hint">本期对话用户不足 5 人，已隐藏学习数据。</p>',
    link('learning','学习情况'),'统计所选日期内收到 AI 回复的用户')
  return summary+(p?collectionSummary(p)+grid(growth(r),planBreakdown(p))+activity:grid(growth(r),activity))
}
const promoLabels={douyin:'抖音',tiktok:'TikTok',youtube:'YouTube',direct:'直接 / 其他',unknown:'未归因'}
const promoNotes=`<p>访问量按可见页面加载次数计。访客按北京时间每天、每渠道、每个浏览器去重，区间合计为各渠道每日访客数之和。同一人跨设备、跨渠道或跨天访问可计多次。</p>
<p>推广链接优先，其次识别来源网站。浏览器保留最近一次可识别的渠道 30 天，之后的直接回访沿用这个渠道。没有识别到平台的访问归入「直接 / 其他」。历史账号、停用跟踪等缺少来源的记录归入「未归因」。</p>
<p>下载量按官网完整发送的 Windows 安装包计，重复下载分别计数。自动更新、分段下载和未传完的文件不计。无法据此判断软件安装次数。</p>
<p>注册率按当日有注册的访客数除以访客数计算，同一访客注册多个账号仅转化一次。付费率按所选日期注册的账号中，截至现在有过正式实付的占比计算。首付数按实际首笔付款日期统计，可能来自更早的注册。</p>
<p>只认已核实的正式月卡、年卡收款，剔除退款、赠送、试用、模拟和演示。续费率按已到期付费周期中，提前或到期后 7 天内再次实付的比例计算。近 7 天的结果仍会更新。无样本或未采集显示「—」。</p>`
function promotion(r){
  const x=r.total,since=time(r.started),label=promoLabels[f.channel]||'全部渠道'
  const pct=v=>v==null?'—':n(v)+'%'
  const ratio=(v,a,b)=>pct(v)+(b?'<small>'+n(a)+' / '+n(b)+'</small>':'')
  const data=y=>[n(y.pv),n(y.uv),n(y.downloads),n(y.registrations),
    ratio(y.registerRate,y.converters,y.uv),n(y.firstPaid),
    ratio(y.payRate,y.buyers,y.registrations),ratio(y.renewRate,y.renewed,y.due)]
  const heads=['访问量','访客','下载量','注册账号','注册率','首付账号','付费率','续费率']
  const metric=(title,key)=>card(title,spark(r.days.map(x=>({date:x.date,value:x[key]})),title),badge(label))
  const links=['douyin','tiktok','youtube'].map(k=>
    '<label><b>'+promoLabels[k]+'</b><input readonly aria-label="'+promoLabels[k]+'推广链接" value="https://s.xiats.com/learn?utm_source='+k+'"><button type="button" class="btn" data-act="copySource" aria-label="复制'+promoLabels[k]+'推广链接">复制链接</button></label>').join('')
  return '<div class="filters row promo-filter">'+field('channel','推广渠道',{all:'全部渠道',...promoLabels},f.channel)+
    '<small class="push">'+(f.start<=since.slice(0,10)?'访问和下载从 '+since+' 起统计，之前的账号未归因。':'')+' 最近 7 天续费仍在观察中。</small></div>'+
    (!r.downloadsReady?'<p class="alert">下载记录暂不可用，其他指标不受影响。</p>':'')+
    cards([tile('访问量',n(x.pv),'访客 '+n(x.uv)+' 人次','chart','', '',true),
      tile('下载量',n(x.downloads),'完整发送安装包','download','blue'),
      tile('注册率',pct(x.registerRate),'注册访客 '+n(x.converters)+' / '+n(x.uv),'users','violet'),
      tile('付费率',pct(x.payRate),'已付费 / 注册 '+n(x.buyers)+' / '+n(x.registrations),'check'),
      tile('续费率',pct(x.renewRate),'已续费 / 到期 '+n(x.renewed)+' / '+n(x.due),'clock','orange')])+
    grid(metric('访问量','pv'),metric('下载量','downloads'),true)+
    card('每日明细',table(['日期',...heads],r.days.slice().reverse().map(y=>[y.date,...data(y)])),badge(label),
      '首付账号按付款日统计，付费率按注册日追踪。比率旁显示分子与分母。')+
    card('渠道对比',table(['渠道',...heads],r.channels.map(y=>[y.channel===f.channel?badge(promoLabels[y.channel]):promoLabels[y.channel],...data(y)])),badge('全部渠道'),'同一日期范围，按注册来源追踪后续付费和续费。')+
    card('推广链接','<div class="promo-links">'+links+'</div>','','发布视频时，复制对应平台的链接。访客可先试做例题，再下载或注册。')
}
function content(r){
  if(page==='promotion')return promotion(r)
  if(r.individual)return individualPage(r)
  if(r.unavailable){
    const block=card('学习数据暂不可用',empty('暂时无法汇总作业记录','可以继续查看用户增长，稍后重试。'),'<button class="btn" data-act="refresh">重新加载</button>')
    return (page==='overview'?people(r)+grid(growth(r),donut(r.users)):'')+block
  }
  return {overview,users:userPage,learning,reviews}[page](r)
}
let grantEnabled=false
const directoryOpen=()=>hasGift&&page==='users'&&location.hash!=='#growth'
const pricingOpen=()=>hasPricing&&page==='reviews'&&location.hash==='#pricing'
function navigation(){
  const active=pricingOpen()?'pricing':page
  const item=(key,text,href=url(key),symbol=key)=>`<a href="${href}" data-page="${key}" title="${text}" aria-label="${text}" ${active===key?'class="active" aria-current="page"':''}>${icon(symbol)}<span>${text}</span></a>`
  const group=title=>`<div class="nav-heading">${title}</div>`
  return `<nav class="nav" aria-label="运营导航">
    ${group('运营管理')+item('overview',sections.overview)+(hasPromotion?item('promotion',sections.promotion,url('promotion'),'chart'):'')+item('users',hasGift?'用户管理':sections.users)}
    ${hasPricing?item('pricing','套餐与额度','/bos/reviews#pricing','gift'):''}
    ${group('学习分析')+item('learning',sections.learning)+item('reviews',sections.reviews)}
    ${hasContent?'<a href="/bos/content" title="出题管理">'+icon('teacher')+'<span>出题管理</span></a>':''}
    ${caseRole?'<a href="/bos/privacy" title="隐私工作台">'+icon('shield')+'<span>隐私工作台</span></a>':''}
    </nav>`
}
function userTabs(){
  if(page!=='users'||!hasGift)return ''
  const link=(title,hash,on)=>`<a data-page="users" href="${url('users')+hash}" ${on?'aria-current="page"':''}>${title}</a>`
  return `<nav class="user-tabs" aria-label="用户管理">${link('用户列表','',directoryOpen())}${link('用户增长','#growth',!directoryOpen())}</nav>`
}
function render(r){
  const end=time(Date.now(),10),show=['learning','reviews'].includes(page),native=['legacy','island'].includes(f.source)
  const selected=[1,7,30].find(x=>f.end===end&&f.start===time(Date.now()-(x-1)*day,10))
  if(!selected)custom=true
  const label=pricingOpen()?'套餐与额度':page==='users'&&hasGift?'用户管理':sections[page]
  document.title=label+' · 知伴-AI私教'
  const alert=r.status==='stale'?'<p class="alert">刷新未完成，当前显示上次成功的快照。请稍后重试。</p>':''
  const shell=`<aside><a class="brand" href="/bos" data-page="overview"><img src="/mark.svg" alt=""><span>知伴-AI私教<small>运营后台</small></span></a>
    ${navigation()}
    <div class="sidebottom"><div class="sidehint"><span class="badge">${deployment} · 正式数据</span></div>
    </div></aside>
    <main><div class="bos-bar">
      <button type="button" class="fold" data-act="fold" aria-label="切换侧栏宽度" aria-expanded="${!document.body.classList.contains('compact')}">${icon('fold')}</button>
      <div class="crumb">学习运营管理<i>/</i><b>${label}</b></div>
      <div class="sidefoot">${themeControl()}<span class="avatar">${icon('shield')}</span><span class="words">运营管理员<small>${allowed?'查看与导出':'只读访问'}</small></span><button class="btn exit" data-act="exit" title="退出并切换账号" aria-label="退出并切换账号">${icon('exit')}退出</button></div>
    </div><div class="wrap">`
  if(directoryOpen()||pricingOpen()){
    root.innerHTML=shell+`<header class="titlebar"><div><h1>${label}</h1></div>${userTabs()}</header>
      <div class="stack">${directoryOpen()?giftPanel():pricingPanel(soloRisk?.pricing)+soloPanel(soloRisk)}</div></div></main>`
    if(directoryOpen())mountGift(document.getElementById('gift'))
    return
  }
  root.innerHTML=shell+`<header class="titlebar"><div><h1>${label}</h1><p class="sub">${r.individual&&!r.receipts?f.start+' 至 '+f.end+'　·　':''}北京时间　更新至 ${time(r.asOf)}</p></div>
    <div class="controls"><div class="seg">${[[1,'今天'],[7,'近 7 天'],[30,'近 30 天'],[0,'自定义']].map(([k,v])=>`<button data-days="${k}" aria-pressed="${k===0?custom:!custom&&k===selected}">${v}</button>`).join('')}</div>
    <button class="btn" data-act="refresh" aria-label="刷新" title="刷新报表">${icon('refresh')}<span>刷新</span></button>
    ${allowed&&page!=='promotion'&&r.status==='ready'?`<button class="btn primary" data-act="export" aria-label="导出 CSV" title="导出汇总 CSV">${icon('download')}<span>导出 CSV</span></button>`:''}
    </div></header>
    ${userTabs()}
    <form class="period row" ${custom?'':'hidden'}><label>从<input name="start" type="date" max="${end}" required value="${f.start}"></label><label>至<input name="end" type="date" required max="${end}" value="${f.end}"></label><button>应用</button><small>最多 90 天</small></form>
    ${r.individual?'':`<div class="filters row">${field('scope','范围',native?{all:'全部范围',family:'家庭'}:{all:'全部范围',family:'家庭',school:'机构'},f.scope)}
    ${page==='learning'?field('source','来源',Object.fromEntries(Object.entries(sourceNames).slice(0,4)),f.source):''}
    ${show&&!native?field('subject','学科',{'':'全部学科',语文:'语文',数学:'数学',英语:'英语',未记录:'未记录'},f.subject):''}
    ${show?field('grade','年级',{'':'全部年级',...Object.fromEntries(Array.from({length:10},(_,i)=>[i,grade(i)]))},f.grade??''):''}
    <small class="push">${f.start} 至 ${f.end}</small></div>`}
    <div class="stack">${alert}${page==='users'?privacyPanel(privacyCases):''}${page==='reviews'?practiceSummary(soloRisk?.practice)+(hasPricing?'':soloPanel(soloRisk))+masteryPanel(masteryRule)+quotaPanel(quotaState)+tutorControl(controlState)+oversight(r.supervision)+trialPanel(r):''}${content(r)}</div>
    <footer class="foot row"><details><summary>查看统计口径与数据范围</summary>
    ${page==='promotion'?promoNotes:r.individual?`<p>累计用户按学习账号去重，首次加入日期用于统计新增。排除演示账号和已排除空间。当前用户与有效权益截至报表更新时间，今日新增按北京时间统计。</p>`:`<p>累计账号及新增始终按本部署正式账号去重，用户和角色规模截至当前快照。家庭与机构按空间去重。模拟角色和演示空间不纳入正式统计。今日对比上日同时段。</p>
    <p>活跃指提交过答案，开始率与完成率以本期布置的作业份数为基数。首答按首次尝试日期，复测按到期日期，均按当前有效判定重算。待复核与待补题为当前积压。无样本显示“—”，低于 5 人的细分组会受到保护。</p>`}</details>
    <small>汇总数据　·　口径 v${r.metricVersion}</small></footer></div></main>`
}
const bus='BroadcastChannel' in window?new BroadcastChannel('island-session'):null
function notice(msg){
  const node=$('#notice')
  node.hidden=false;node.textContent=msg;clearTimeout(noticeTimer)
  noticeTimer=setTimeout(()=>{node.hidden=true},4000)
}
function leave(){
  if(!alive)return
  alive=false;serial++;stamp='';cache=null;root.replaceChildren()
  location.replace('/')
}
async function request(key,data={}){
  const res=await fetch('/bos/api/'+key,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','X-Session-Stamp':stamp},body:JSON.stringify(data)})
  if(!res.ok){
    if([401,403,404].includes(res.status))leave()
    throw Object.assign(Error((await res.json().catch(()=>({}))).error||'报表暂不可用'),{status:res.status})
  }
  return key==='export'?res.blob():res.json()
}
async function access(){
  const x=await request('access')
  if(stamp&&x.stamp!==stamp){leave();throw Error('会话已变更')}
  grantEnabled=!!x.grantEnabled;stamp=x.stamp;allowed=x.export;hasContent=!!x.content;hasTutorControl=!!x.tutorControl;canSetQuota=!!x.reasonQuota;hasMastery=!!x.mastery;hasSoloRisk=!!x.soloRisk;hasPricing=!!x.pricing;hasGift=!!x.gift;hasPromotion=!!x.promotion;hasCases=!!x.privacyCases;caseRole=x.caseRole||''
  return x.snapshotId
}
async function load(refresh=false){
  const seq=++serial
  root.setAttribute('aria-busy','true')
  try{
    if(!stamp)await access()
    if(!alive||seq!==serial)return
    if(directoryOpen()||pricingOpen()){
      if(pricingOpen())soloRisk=await request('soloRisk',{action:'status'})
      if(!alive||seq!==serial)return
      cache=null
      render({})
      return
    }
    const b={filters:f}
    if(refresh)b.refresh=true
    else if(page!=='promotion'&&cache?.snapshotId)b.snapshotId=cache.snapshotId
    let r
    try{r=await request(page,b)}catch(e){
      if(e.status!==409||seq!==serial)throw e
      await access();r=await request(page,{filters:f})
    }
    if(!alive||seq!==serial)return
    const policy=page==='reviews'&&hasTutorControl?await request('tutorRelease',{action:'status'}):null
    if(!alive||seq!==serial)return
    const goal=page==='reviews'&&hasMastery?await request('mastery',{action:'status'}):null
    if(!alive||seq!==serial)return
    masteryRule=goal
    const risk=page==='reviews'&&hasSoloRisk?await request('soloRisk',{action:'status'}):null
    if(!alive||seq!==serial)return
    soloRisk=risk
    const inbox=page==='users'&&hasCases?await request('privacyCases',{action:'list',offset:inboxOffset}):null
    if(!alive||seq!==serial)return
    privacyCases=inbox
    const quota=page==='reviews'&&canSetQuota?await request('reasonQuota',{action:'status'}).catch(e=>{
      if(e.status===503)return {unavailable:true}
      throw e
    }):null
    if(!alive||seq!==serial)return
    quotaState=quota
    controlState=policy
    cache=r;f=r.filters;render(r);history.replaceState(null,'',url(page)+(page==='users'&&hasGift?'#growth':''))
    if(refresh&&r.status==='ready')notice('已更新报表')
  }catch(e){
    if(seq!==serial||!alive)return
    cache=null
    root.innerHTML=`<div class="loading" role="alert">${esc(e.status?e.message:'暂时无法读取报表')}　<button class="btn" data-act="retry">重试</button>　<a href="/bos">返回总览</a></div>`
  }finally{if(seq===serial)root.removeAttribute('aria-busy')}
}
function go(href){
  history.pushState(null,'',href);route();window.scrollTo(0,0);load()
}
root.addEventListener('click',async e=>{
  const a=e.target.closest('[data-act],[data-page],[data-days],[data-level]')
  if(!a||e.ctrlKey||e.metaKey||e.shiftKey)return
  e.preventDefault()
  if(a.dataset.act==='fold'){
    const compact=document.body.classList.toggle('compact')
    a.setAttribute('aria-expanded',String(!compact))
    return
  }
  if(a.dataset.page)return go(a.href)
  if(a.dataset.level||a.dataset.act==='allCourses'){
    f={...f,grade:a.dataset.level?Number(a.dataset.level):null,subject:a.dataset.course||''}
    return go(url('learning'))
  }
  if(a.dataset.days){
    const d=Number(a.dataset.days)
    if(!d){custom=true;render(cache);$('.period input').focus();return}
    f={...f,start:time(Date.now()-(d-1)*day,10),end:time(Date.now(),10)}
    return go(url(hasGift&&page==='users'?'growth':page))
  }
  const act=a.dataset.act
  if(act==='copySource'){
    const input=a.parentElement.querySelector('input')
    try{await navigator.clipboard.writeText(input.value);notice('已复制推广链接')}
    catch{input.focus();input.select();notice('已选中链接，请复制')}
    return
  }
  if(act==='retry'||act==='refresh')return load(act==='refresh')
  a.disabled=true
  try{
    if(act==='casesPage'&&hasCases){inboxOffset=Number(a.dataset.offset);return load()}
    if(act==='privacyCase'&&hasCases){
      const {ticket,previous,action}=a.dataset
      const hint=action==='verified'?'仅在已核实申请人身份、监护关系及权益后选择。核验通过后，用户仍须自己最终确认。':action==='resolved'?'请先在线下完成核验和实际办理，再标记办结。':''
      if(!confirm(hint+'确认'+a.textContent+'此工单？'))return
      await request('privacyCases',{ticket,previous,action,confirmed:true})
      return load(false)
    }
    if(act==='priceSave'&&hasPricing&&soloRisk?.pricing){
      const box=a.closest('#pricing'),read=k=>box.querySelector('[name="'+k+'"]')
      const data={action:'publish',revision:soloRisk.pricing.revision,trial_percent:Number(read('trial_percent').value)}
      for(const k of ['trial','month','year']){
        const value=read(k).value.trim()
        if(!/^\d{1,4}(\.\d{1,2})?$/.test(value)||Number(value)<=0){
          read(k).focus();notice('请输入 0.01 至 9999.99 元，最多两位小数。');return
        }
        data[k]=Math.round(Number(value)*100)
        data[k+'_on']=read(k+'_on').checked
      }
      if(!Number.isInteger(data.trial_percent)||data.trial_percent<1||data.trial_percent>100){
        read('trial_percent').focus();notice('试用比例请填 1 到 100 的整数。');return
      }
      const saved=await request('soloRisk',data)
      if(!box.isConnected||page!=='reviews')return
      soloRisk.pricing=saved
      box.outerHTML=pricingPanel(saved)
      notice('套餐已更新，仅对新订单生效。')
      return
    }
    if(act==='riskSave'&&soloRisk){
      const box=a.closest('section'),read=n=>box.querySelector('[name="'+n+'"]')
      const rule={daily:Number(read('soloDay').value),cycle:Number(read('soloCycle').value),platform:Number(read('soloPlatform').value),enabled:read('soloOn').checked}
      if(!confirm('此规则将立即影响所有个人学习号的新 AI 请求。确认保存？'))return
      const saved=await request('soloRisk',{...rule,action:'update',revision:soloRisk.revision,confirmed:true})
      if(!box.isConnected||page!=='reviews')return
      soloRisk=saved
      box.outerHTML=soloPanel(saved)
      notice('官方套餐的 AI 保护规则已生效。')
      return
    }
    if(act==='masterySave'&&masteryRule){
      const box=a.closest('section'),goal=Number(box.querySelector('[name=masteryGoal]').value)
      if(!confirm('新一轮错题需要在 '+goal+' 个不同学习日独立答对，再等七天换题复测。确认保存？'))return
      const saved=await request('mastery',{action:'update',goal,revision:masteryRule.revision,confirmed:true})
      if(!box.isConnected||page!=='reviews')return
      masteryRule=saved
      box.outerHTML=masteryPanel(saved)
      notice('已保存，新收错题和新一轮巩固使用新规则。')
      return
    }
    if(act==='quotaSave'&&quotaState&&!quotaState.unavailable){
      const box=a.closest('.quota-box')
      const read=name=>box.querySelector('[name="'+name+'"]').value.trim()
      const mode=read('quotaMode'),limited=mode==='limited'
      const cents=value=>{
        if(!/^(0|[1-9]\d?)(?:\.\d{1,2})?$/.test(value))return null
        return Math.round(Number(value)*100)
      }
      const dailyFen=limited?cents(read('quotaDay')):null,cycleFen=limited?cents(read('quotaCycle')):null
      if(limited&&!(dailyFen>0&&cycleFen>=dailyFen&&cycleFen<=quotaState.maxFen))return notice('请检查金额，每日上限不能超过本期上限')
      const data={action:'update',mode,dailyFen,cycleFen,revision:quotaState.revision,confirmed:true}
      if(!confirm('确定修改全部已授权家庭的豆包追问规则？'+quotaSummary(data)))return
      try{
        const saved=await request('reasonQuota',data)
        if(!box.isConnected||page!=='reviews')return
        quotaState=saved
        box.closest('section').outerHTML=quotaPanel(saved)
        notice('已保存到 MySQL，从下一次追问生效')
      }catch(e){
        if(e.status===409)await load()
        throw e
      }
      return
    }
    if(act==='release'&&controlState){
      const box=a.closest('.release-box'),field=name=>box.querySelector('[name="'+name+'"]')
      const scope=field('scope').value,stage=field('stage').value
      if(!confirm('确认将本机自动辅导调整为“'+stages[stage]+'”并保存范围及云端设置？'))return
      const data={action:'update',revision:controlState.revision,confirmed:true,stage,scope,cloud:field('cloud').checked}
      if(scope==='list')data.spaces=field('spaces').value.trim().split(/\s+/)
      await request('tutorRelease',data)
      cache=null
      await load()
      notice('辅导配置已更新')
      return
    }
    if(act==='exit'){await request('logout');bus?.postMessage('switch');leave()}
    if(act==='export'&&allowed&&cache){
      if(root.hasAttribute('aria-busy')||cache.section!==page)return
      const seq=serial,data=await request('export',{section:cache.section,snapshotId:cache.snapshotId,filters:cache.filters})
      if(seq!==serial||!alive)return
      const el=document.createElement('a')
      el.href=URL.createObjectURL(data);el.download='知伴-AI私教-'+sections[page]+'-'+f.end+'.csv';el.click()
      setTimeout(()=>URL.revokeObjectURL(el.href),12000)
    }
  }catch(e){
    if(e.status===409&&act==='priceSave'){
      await load();notice('其他管理员已修改价格，请重新核对。')
    }else if(e.status===409&&act==='export'){
      await load();notice('快照已更新，请核对后重新导出')
    }else notice(e.status?e.message:'操作失败，请稍后再试')
  }
  finally{a.disabled=false}
})
root.addEventListener('change',e=>{
  if(e.target.name==='quotaMode'){
    e.target.closest('.quota-box').querySelector('.quota-caps').hidden=e.target.value!=='limited'
    return
  }
  if(e.target.name==='scope'&&e.target.closest('.release-box')){
    e.target.closest('.release-box').querySelector('.space-list').hidden=e.target.value!=='list'
    return
  }
  const k=e.target.dataset.filter,v=e.target.value
  if(!k)return
  f={...f,[k]:k==='grade'?(v===''?null:Number(v)):v}
  if(['legacy','island'].includes(f.source)){f.subject='';if(f.scope==='school')f.scope='all'}
  go(url(hasGift&&page==='users'?'growth':page))
})
root.addEventListener('submit',e=>{
  e.preventDefault()
  const {start,end}=Object.fromEntries(new FormData(e.target))
  if(end<start||Date.parse(end)-Date.parse(start)>=90*day)return notice('请选取连续 1 到 90 天')
  f={...f,start,end};go(url(hasGift&&page==='users'?'growth':page))
})
async function checkSession(){
  if(!alive||!stamp||document.hidden)return
  try{
    const current=await access()
    if(directoryOpen()||pricingOpen())return
    if(document.getElementById('gift')||document.getElementById('pricing')){await load();return}
    if(alive&&cache&&(page!=='promotion'&&current!==cache.snapshotId||Date.now()-cache.asOf>300000))await load()
  }catch{if(alive)leave()}
}
if(bus)bus.onmessage=leave
addEventListener('popstate',()=>{route();load()})
addEventListener('pagehide',()=>{serial++;root.replaceChildren();cache=null})
addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
document.addEventListener('visibilitychange',checkSession)
setInterval(checkSession,25000)
route();load()

function trialPanel(r){
  if(!r.trial)return ''
  const part=(n,d)=>d?n+' / '+d:'暂无可判定样本'
  const rows=[]
  for(const [name,x] of [['原错题',r.fresh?.original],['分级验证',r.trial]]){
    if(!x&&!r.fresh)continue
    rows.push(!x||x.status==='protected'?[name,'样本不足，已保护',...'—'.repeat(8)]:
      [name,part(x.joined,x.due),part(x.pass,x.judged),x.pending,x.assisted,x.missing,x.deferred,x.absent,x.blocked,
        x===r.trial?part(x.transferred,x.transfer):'—'])
  }
  return card('到期复测 · V2',table(['类型','到期覆盖','七天保持','待判','辅助','缺题','顺延','未交','阻断','独立迁移'],rows)+
    '<p class="hint">按到期日统计。待复核仅计入参与，使用提示计入已判定。迁移按辅导后首道新题的作答日统计。</p>')
}
function oversight(v){
  if(!v)return ''
  return card('自动辅导监控',v.status!=='ready'?protectedText():
    table(['学生','学生日','新任务','继续原题','到期验证','有选做','预计用时'],[[v.students,v.days,v.daily,v.resume,v.review,v.optional,(v.seconds/60).toFixed(1)+' 分钟']])+
    '<p class="hint">按领取日统计，同一个孩子当天只记一次。预计用时不含选做和收尾，实际活跃时间另列。</p>')
}
function tutorControl(v){
  if(!v)return ''
  const allowed=Object.keys(stages).slice(0,Object.keys(stages).indexOf(v.stage)+2)
  return card('自动辅导发布控制',`<div class="release-box">
    ${v.issue?'<p class="alert" role="alert">'+esc(stops[v.issue]??'请核查授权')+'，已停止派发。核查后从只读对照逐级恢复。</p>':''}
    <p>当前 · <b>${stages[v.stage]}</b>　${v.limited?'指定家庭':'全部本机家庭'}　${v.cloud?'沿用云端授权':'已关闭云端选卡'}　${esc(v.protocol)}</p>
    <p class="hint">停发保留原作业及批改。只读对照可在家长报告预览，仅辅导允许家长手动确认，自动安排仍需各家庭单独开启。</p>
    <details><summary>调整发布范围和阶段</summary>
    <div class="row"><label>阶段<select name="stage">${allowed.map(k=>'<option value="'+k+'" '+(k===v.stage?'selected':'')+'>'+stages[k]+'</option>').join('')}</select></label>
    <label>范围<select name="scope"><option value="keep">保留原范围</option><option value="list">替换指定名单</option><option value="all">全部本机家庭</option></select></label>
    <label><input type="checkbox" name="cloud" ${v.cloud?'checked':''}> 允许已授权的云端选卡</label></div>
    <label class="space-list" hidden>已获准的家庭空间 ID，逐行填写<textarea name="spaces" rows="3" autocomplete="off"></textarea></label>
    <p class="hint">扩大范围前请先切回仅辅导。恢复时先只读对照，再仅辅导，确认后再执行。</p>
    <button class="btn primary" data-act="release">确认调整</button></details>
    <details><summary>发布与拦截记录</summary>${v.history.length?table(['时间','动作','入口','策略','结果'],v.history.map(h=>[time(h.at),esc(stops[h.reason]??'安全拦截'),esc(h.entry),esc(h.protocol)+' · '+esc(h.revision.slice(0,8)),esc(stages[h.stage])])):'<p>暂无变更记录。</p>'}</details>
    </div>`,badge('本机管理'))
}

function quotaSummary(v){
  if(v.mode==='paused')return '暂停所有豆包追问'
  if(v.mode==='family')return '仅使用家庭共享额度，不设学生个人限额'
  return '每人每日 ¥'+(v.dailyFen/100).toFixed(2)+'，每人本期 ¥'+(v.cycleFen/100).toFixed(2)
}
function masteryPanel(v){
  if(!v)return ''
  return card('知识点掌握标准',`<div class="quota-box">
    <p>在不同学习日独立答对新题后暂停日练。七天后换题复测，通过后停练，首次掌握获得 1 颗学习豆。</p>
    <div class="actions"><label>独立答对天数 <select name="masteryGoal">${[2,3,4,5].map(n=>`<option value="${n}" ${v.goal===n?'selected':''}>${n} 天</option>`).join('')}</select></label>
    <button class="btn primary" data-act="masterySave">保存掌握标准</button></div>
    <p class="hint">复测答错后重新开始巩固。只影响新收录或再次失分的知识点，已有进度和复测日期保留。</p></div>`,badge('当前 '+v.goal+' 天'))
}
function quotaPanel(v){
  if(!v)return ''
  const title='豆包追问额度'
  if(v.unavailable)return card(title,'<p class="alert" role="status">未能读取 MySQL 规则，付费追问暂时停止。本机引导和其他报表仍可用。</p><button class="btn" data-act="refresh">重新读取</button>',badge('暂不可用'))
  const val=n=>n===null?'':(n/100).toFixed(2)
  const modes={family:'仅家庭共享额度',limited:'统一设置每位学生上限',paused:'暂停追问'}
  return card(title,`<div class="quota-box">
    <p><strong>${esc(quotaSummary(v))}</strong></p>
    <small>全部已授权家庭 · 规则版本 ${v.revision} · ${time(v.savedMs)} 更新</small>
    <p class="hint">每个家庭本期共用 AI 额度 ¥${val(v.maxFen)}。当天按北京时间统计，本期按套餐周期统计。已有用量和待核预留照常计入。</p>
    <details><summary>调整追问额度</summary>
      <div class="row quota-controls">
        <label>管理方式<select name="quotaMode">${Object.entries(modes).map(([k,n])=>`<option value="${k}" ${v.mode===k?'selected':''}>${n}</option>`).join('')}</select></label>
        <div class="quota-caps" ${v.mode==='limited'?'':'hidden'}>
          <label>每人每日上限（元）<input inputmode="decimal" maxlength="5" name="quotaDay" placeholder="例如 0.03" value="${val(v.dailyFen)}"></label>
          <label>每人本期上限（元）<input inputmode="decimal" maxlength="5" name="quotaCycle" placeholder="例如 0.50" value="${val(v.cycleFen)}"></label>
        </div>
        <button class="btn primary" data-act="quotaSave">保存规则</button>
      </div>
      <p class="hint">下一次追问生效。已发出的请求按原规则结算。不会开启家庭授权或自动补题，报表日期和年级筛选不影响设置范围。</p>
    </details>
  </div>`,badge(v.source==='rds-ssh'?'阿里云 RDS · SSH':v.source==='pipe'?'本机 MySQL':'MySQL'))
}

function pricingPanel(p){
  if(!p)return ''
  const list=[['trial','新用户试用','30 天'],['month','月卡','30 天'],['year','年卡','365 天 · 12 期']]
  return `<div id="pricing">${card('套餐与价格',`<div class="price-grid">${list.map(([id,title,time])=>`
    <div><label class="price-title"><input type="checkbox" name="${id}_on" ${p[id+'_on']?'checked':''}>${title}上架</label>
    <small>${time}</small><label>售价（元）<input type="number" min="0.01" max="9999.99" step="0.01" name="${id}" value="${(p[id]/100).toFixed(2)}" required></label></div>`).join('')}</div>
    <div class="actions"><label>试用额度占月额度（%）<input type="number" min="1" max="100" step="1" name="trial_percent" value="${p.trial_percent}" required></label>
    <button class="btn primary" data-act="priceSave">保存套餐</button></div>
    <p class="hint">试用仅限未付费学习号一次。取消上架并保存即可停售。已创建的订单保留原价和权益。</p>`,badge('版本 '+p.revision))}</div>`
}
function practiceSummary(p){
  return p?card('每日练习 · 近七天',`<div class="quota-box">
      <p>当前订阅 ${p.subscribers} 人，个性化 ${p.personalized} 人，近七天取消 ${p.cancelled} 次。</p>
      <p>生成 ${p.delivered} 张卡片，已送达页面 ${p.shown}，开始 ${p.opened}，完成 ${p.finished}，当天关闭 ${p.dismissed}。换题复测 ${p.retests} 次，答案正确 ${p.passed} 次。</p>
      <p>从提醒确认发起的调用（含验题） · 官方 ${p.official} 次，预估及预留 ¥${p.yuan.toFixed(4)}，个人 Key ${p.own} 次。</p>
    </div>`):''
}
function soloPanel(v){
  if(!v)return ''
  const input=(name,label,value,max)=>`<label>${label} <input type="number" min="1" max="${max}" name="${name}" value="${value}" required></label>`
  return card('官方套餐 · AI 用量保护',`<div class="quota-box">
    <p>按北京时间统计，今日 ${v.calls} 次调用，预估消耗及预留合计 ¥${(v.spentFen/100).toFixed(4)}，待核对 ${v.pending} 次。</p>
    <div class="actions">${input('soloCycle','单号每期（分）',v.cycle,400)}${input('soloDay','单号每天（分）',v.daily,400)}${input('soloPlatform','全部学习号每天（分）',v.platform,1000000)}</div>
    <div class="actions"><label class="solo-switch"><input name="soloOn" type="checkbox" ${v.enabled?'checked':''}> 允许拍题和答疑</label>
    <button class="btn primary" data-act="riskSave">保存用量规则</button></div>
    <p class="hint">金额单位为分。每号同时 1 个请求，每分钟最多 6 次、每天 120 次。按模型用量结算，未返回用量的请求保留预估成本。达到限额或暂停后仍可使用错题本与本地小卷。</p></div>`,badge(v.enabled?'已开启':'已暂停'))
}

function privacyPanel(v){
  if(!v)return ''
  const kinds={close:'账号注销',guardian:'监护核验',restrict:'限制处理',delete:'删除',appeal:'异议',correct:'更正',withdraw:'撤回',copy:'资料副本'}
  const states={open:'待受理',handling:'办理中',verified:'待本人确认'}
  return card('隐私与授权工单',`<p class="hint"><a class="btn" href="/bos/privacy">进入隐私工作台</a>　仅列未结束的工单，每页 60 条。请通过客服渠道核验工单号与身份，不索取密码、密钥或完整证件照片。</p>${v.offset?'<button class="btn" data-act="casesPage" data-offset="'+(v.offset-60)+'">上一页</button>':''}${v.more?'<button class="btn" data-act="casesPage" data-offset="'+(v.offset+60)+'">下一页</button>':''}${v.items.length?
    table(['提交时间','申请','工单号','进度','操作'],v.items.map(t=>{
      const btn=(action,label)=>`<button class="btn" data-act="privacyCase" data-ticket="${esc(t.id)}" data-action="${action}" data-previous="${esc(t.status)}">${label}</button>`
      const controls=t.status==='open'?btn('handling','受理'):t.status==='handling'?(['close','delete'].includes(t.kind)?btn('verified','核验通过'):btn('resolved','办结'))+btn('declined','退回'):'等待用户操作'
      return [time(Number(t.created)),esc(kinds[t.kind]),esc(t.id),esc(states[t.status]),controls]
    })):'<p>暂无待处理申请</p>'}`)
}

// User queries stay in this privileged view, never in URL, storage or export filters.
function giftPanel(){
  return `<section id="gift" class="card bos-gift" aria-label="用户列表">
    <div class="cardtop"><div class="row"><h2>用户列表</h2><span class="badge" data-count>查询中</span></div>
      <button type="button" class="btn" data-directory="reload">${icon('refresh')}刷新</button></div>
    <form class="lookup-form" autocomplete="off">
      <label class="lookup-input">${icon('search')}<input name="login" type="search" maxlength="32" aria-label="查询账号" placeholder="输入完整账号或部分文字" autocapitalize="none" spellcheck="false"></label>
      <button type="submit" class="btn primary">查询</button><button type="reset" class="btn">重置</button>
    </form>
    <p role="status" data-message></p><div data-directory-items></div>
    <div class="directory-bottom"><small>仅限个人学习号开通。赠送不计入收款，日期按北京时间显示。</small><div class="row" data-pager></div></div>
    <dialog aria-labelledby="grant-title" class="grant-dialog">
      <div class="cardtop"><h2 id="grant-title">开通权益</h2><button type="button" class="btn" data-close aria-label="关闭">×</button></div>
      <div data-gift-result></div><p role="alert" data-alert></p>
    </dialog>
  </section>`
}
function mountGift(panel){
  const find=sel=>panel.querySelector(sel),search=find('.lookup-form'),input=search.elements.login
  const dialog=find('dialog'),body=find('[data-gift-result]'),alert=find('[data-alert]')
  const list=find('[data-directory-items]'),pager=find('[data-pager]'),message=find('[data-message]')
  const plans={custom:'指定日期',month:'月卡',year:'年卡'},reasons={gift:'用户赠送',support:'服务补偿',campaign:'活动奖励'}
  const expiry=end=>end?time((end+28800000)%day===0?end-1:end):'—'
  let entries=[],offset=0,sequence=0,current=null,working=false,timer
  const connected=()=>panel.isConnected&&alive&&directoryOpen()
  function markLoading(){
    entries=[]
    list.setAttribute('aria-busy','true')
    for(const button of list.querySelectorAll('button'))button.disabled=true
    pager.replaceChildren()
  }
  async function loadList(next=0,success=''){
    clearTimeout(timer)
    const token=++sequence
    offset=next
    message.textContent=success
    markLoading()
    try{
      const query=input.value.trim()
      const data=await request('gift',{action:'list',query,offset})
      if(token!==sequence||!connected())return
      if(!data.items.length&&offset)return loadList(0,success)
      const {total,limit}=data
      entries=data.items
      find('[data-count]').textContent=n(total)+' 位用户'
      list.innerHTML=total?`<table class="account-table"><thead><tr><th>登录账号</th><th>注册时间</th><th>登录次数 / 最近登录</th><th>到期时间</th><th>操作</th></tr></thead><tbody>
        ${entries.map((item,i)=>{
          const {login,joined,until}=item
          return `<tr>
            <td><div class="account-name"><span class="account-icon">${icon('users')}</span><b>${esc(login)}</b></div></td>
            <td data-label="注册时间">${time(joined)}</td>
            <td data-label="登录">${n(item.logins)} 次 · ${item.last_login?time(item.last_login):'—'}</td>
            <td data-label="到期时间">${item.pending_workspace?'待创建个人空间':expiry(until)}</td>
            <td><button type="button" class="btn" data-login-control="${i}">${item.blocked?'恢复登录':'停用登录'}</button>
              ${grantEnabled&&!item.pending_workspace?`<button type="button" class="btn grant-open" data-person="${i}" aria-label="${esc(login)} 开通权益">${until>data.now?'延长权益':'开通权益'}</button>`:''}</td>
          </tr>`
        }).join('')}</tbody></table>`:empty(query?'没有找到匹配的用户':'暂无符合条件的用户','可以更换关键词或重置筛选条件。','search')
      if(total>limit)pager.innerHTML=`<button class="btn" data-offset="${offset-limit}" ${offset?'':'disabled'}>上一页</button>
        <span>${offset/limit+1} / ${Math.ceil(total/limit)}</span>
        <button class="btn" data-offset="${offset+limit}" ${offset+limit<total?'':'disabled'}>下一页</button>`
    }catch(e){
      if(token!==sequence||!connected())return
      find('[data-count]').textContent='—'
      list.replaceChildren()
      message.textContent=(success?success+'　':'')+(e.status?e.message:'列表暂时不可用，请刷新。')
    }finally{if(token===sequence)list.removeAttribute('aria-busy')}
  }
  search.addEventListener('submit',e=>{e.preventDefault();e.stopPropagation();loadList()})
  search.addEventListener('reset',()=>queueMicrotask(()=>loadList()))
  input.addEventListener('input',()=>{
    sequence++;clearTimeout(timer)
    markLoading()
    timer=setTimeout(()=>{if(connected())loadList()},400)
  })
  find('[data-directory=reload]').onclick=()=>loadList(offset)
  pager.onclick=e=>{
    const button=e.target.closest('[data-offset]')
    if(button&&!button.disabled)loadList(Number(button.dataset.offset))
  }
  list.onclick=async e=>{
    const toggle=e.target.closest('[data-login-control]')
    if(toggle&&!working){
      const item=entries[Number(toggle.dataset.loginControl)]
      if(!item||!confirm((item.blocked?'恢复登录':'停用登录并退出所有会话')+' · '+item.login+'？'))return
      working=true
      try{
        await request('loginControl',{login:item.login,joined:item.joined,blocked:!item.blocked,confirmed:true})
        await loadList(offset,'登录权限已更新。')
      }catch(err){message.textContent=err.message}
      finally{working=false}
      return
    }
    const button=e.target.closest('[data-person]')
    if(!button||working)return
    const item=entries[Number(button.dataset.person)]
    if(item)openGrant(item.login)
  }
  function showGrant(x){
    const start=x.until??x.now
    const notes=['学习档案与在线授权由用户在本机管理。',
      x.pending?'有未完成订单，后续付款将顺延。':''].filter(Boolean)
    body.innerHTML=`<div class="grant-account"><div class="account-name"><span class="account-icon">${icon('users')}</span><b>${esc(x.login)}</b></div>
      <p>${x.until?'现有权益至 '+expiry(x.until):'暂无有效权益，开通后立即生效'}</p></div>
      <form class="grant-form" autocomplete="off">
        <label>开通方式<select name="plan"><option value="custom">指定结束日期</option><option value="month">月卡 · 30 天</option><option value="year">年卡 · 365 天</option></select></label>
        <label data-date>结束日期（含当天）<input type="date" name="endDate" required min="${time(start,10)}"></label>
        <label>开通原因<select name="reason">${Object.entries(reasons).map(([k,label])=>`<option value="${k}">${label}</option>`).join('')}</select></label>
        <div class="grant-summary" aria-live="polite"></div>
        ${notes.length?`<small class="grant-notes">${notes.join(' ')}</small>`:''}
        ${x.recent.length?`<details><summary>最近赠送记录（${x.recent.length}）</summary>${x.recent.map(g=>`<p>${plans[g.plan]} · ${reasons[g.reason]}　至 ${expiry(g.ends)}</p>`).join('')}</details>`:''}
        <small>不扣款，不自动续费。仅开通官方服务，保留现有权限和配置。</small>
        <div class="grant-actions"><button type="button" class="btn" data-close>取消</button>
          <button type="submit" class="btn primary" data-gift="issue">确认开通</button></div>
      </form>`
    const form=find('.grant-form'),{plan,reason,endDate}=form.elements
    const preview=()=>{
      const custom=plan.value==='custom'
      find('[data-date]').hidden=!custom
      endDate.disabled=!custom
      const end=custom?(endDate.value?Date.parse(endDate.value+'T00:00:00+08:00')+day:0):start+(plan.value==='year'?365:30)*day
      endDate.setCustomValidity(custom&&endDate.value&&!(end>start)?'请选择能延长现有权益的日期。':'')
      find('.grant-summary').textContent=end>start
        ?(x.until?'原权益到期后接续':'立即生效')+'，有效至 '+expiry(end)+'（北京时间）'
        :'请选择结束日期，权益覆盖所选日期全天。'
      find('[data-gift=issue]').disabled=!(end>start)
    }
    form.oninput=preview
    form.onchange=preview
    form.onsubmit=e=>{
      e.preventDefault();e.stopPropagation()
      if(working||current!==x)return
      const data={action:'issue',login:x.login,preview:x.preview,request:x.request,confirmed:true,
        plan:plan.value,reason:reason.value,...(plan.value==='custom'?{endDate:endDate.value}:{})}
      issue(data)
    }
    preview()
    endDate.focus()
  }
  async function openGrant(login){
    current=null
    alert.textContent=''
    body.textContent='正在核对当前权益…'
    dialog.showModal()
    const token=++sequence
    try{
      const x=await request('gift',{action:'lookup',login})
      if(!connected()||!dialog.open||token!==sequence)return
      current=x
      showGrant(x)
    }catch(e){
      if(dialog.open&&token===sequence){body.replaceChildren();alert.textContent=e.status?e.message:'暂时无法核对权益，请稍后重试。'}
    }
  }
  async function issue(data){
    if(working)return
    working=true
    alert.textContent=''
    for(const el of dialog.querySelectorAll('input,select,button'))el.disabled=true
    const button=find('[data-gift=issue]')
    button.textContent='正在开通…'
    try{
      const result=await request('gift',data)
      if(!connected())return
      dialog.close()
      await loadList(offset,result.login+' 已开通至 '+expiry(result.ends)+(result.repeated?'（未重复发放）':''))
    }catch(e){
      if(!connected())return
      const retry=!e.status||e.status>=500||e.status===429
      alert.textContent=retry?'暂时无法确认开通结果。可重试同一笔操作，或关闭后刷新列表。':e.message
      if(retry){
        button.disabled=false;button.textContent='重试开通'
        button.type='button';button.onclick=()=>issue(data)
      }else button.textContent='请重新查询'
      alert.scrollIntoView({block:'nearest'})
    }finally{
      working=false
      for(const el of dialog.querySelectorAll('[data-close]'))el.disabled=false
    }
  }
  dialog.oncancel=e=>{if(working)e.preventDefault()}
  dialog.onclick=e=>{if(!working&&e.target.closest('[data-close]'))dialog.close()}
  dialog.onclose=()=>{current=null;body.replaceChildren();alert.textContent=''}
  loadList()
}
