import {date,requireThat} from '../metrics/model.mjs'
const names={total:'累计账号',current:'当前用户',parent:'家长',teacher:'已核验老师',student:'学生',family:'家庭',school:'机构',held:'暂停学生关系',unknown:'未记录',unconfirmed:'待核验机构',today:'今日新增',added:'本期新增',previous:'上期新增',register:'家长注册',created:'直接建学生',invited:'邀请建学生',other:'其他',active:'活跃学生',published:'布置份数',started:'已开始',finished:'同批完成',actual:'实际完成',first:'首次提交',retry:'后续提交',retest:'复测提交',pending:'待复核',helped:'首题求助',answered:'独立可判',right:'首答正确',wrong:'首错',corrected:'已订正',missing:'待补新题',due:'复测到期',joined:'参加复测',independent:'独立复测可判',verified:'独立复测通过',assisted:'提示后提交',passingStudents:'独立通过学生',count:'样本量',failed:'独立未通过',unfixed:'未订正',rounds:'轮次',score:'正确数',tasks:'作业数',judged:'可判题数',quizzes:'完成小测'}
export function quote(value){
  let s=String(value??'—')
  if(/^[\s\u0000-\u001f]*[=+@-]/.test(s))s="'"+s
  return '"'+s.replaceAll('"','""')+'"'
}
// Amounts come only from integer fen. Preserve negative numbers for spreadsheet sums.
const cashCell=fen=>({fen})
function individualRows(r,rows){
  const {users,growth,activity,receipts}=r
  rows.push(['学习用户','累计用户','当前用户','权益有效','今日新增','本期新增','上期新增'],
    ['个人账号',users.total,users.current,users.entitled,growth.today,growth.added,growth.previous],
    ['对话学习','活跃用户','完成对话轮次'],[activity?'本期':'小样本已保护',activity?.active,activity?.turns])
  if(receipts){
    const headers=['付款笔数','收款金额（元）','退款笔数','已记录退款（元）','净收款（元）']
    const cells=x=>[x.orders,cashCell(x.grossFen),x.refunds,cashCell(x.refundFen),cashCell(x.netFen)]
    rows.push(['个人套餐','付款用户',...headers],['本期合计',receipts.buyers,...cells(receipts)],
      ['按套餐',...headers],...receipts.plans.map(x=>[x.label,...cells(x)]),
      ['日期','新增用户',...headers],...receipts.days.map((x,i)=>[x.date,growth.series[i].value,...cells(x)]),
      ['按已确认支付和已记录退款的发生日期统计，未扣除渠道手续费，不含赠送和模拟订单。'])
  }else rows.push(['日期','新增用户'],...growth.series.map(x=>[x.date,x.value]))
}
export function csv(r){
  const rows=[['报表',r.section,'口径版本',r.metricVersion,'快照',r.snapshotId],['北京统计截止',new Date(r.asOf+8*3600000).toISOString().replace('T',' ').slice(0,19),'状态',r.status],
    ['统计时区',r.timezone],['开始',r.filters.start,'结束',r.filters.end,'范围',r.filters.scope],['学科',r.filters.subject||'全部','年级',r.filters.grade??'全部','来源',r.filters.source],
    ['统计项','指标','数值','分子','分母']]
  if(r.individual){
    rows.splice(4)
    individualRows(r,rows)
    return encode(rows)
  }
  function stats(label,obj){
    if(obj==null){rows.push([label,'无可用数据或样本受保护']);return}
    for(const [k,v] of Object.entries(obj))if(Object.hasOwn(names,k)&&(v===null||typeof v!=='object'))rows.push([label,names[k],v])
    for(const [name,a,b] of [['开始率','started','published'],['完成率','finished','published'],['独立首答正确率','right','answered'],['订正率','corrected','wrong'],['参与率','joined','due'],['独立复测通过率','verified','independent']]){
      if(obj[a]!==undefined&&obj[b]!==undefined)rows.push([label,name,obj[b]?(100*obj[a]/obj[b]).toFixed(1)+'%':'—',obj[a],obj[b]])
    }
  }
  if(['overview','users'].includes(r.section)){
    stats('用户规模',r.users);stats('用户增长',r.growth)
    if(r.section==='users'){stats('开户方式',r.growth.channels);stats('初始身份',r.growth.roles)}
    for(const d of r.growth.series)rows.push([d.date,'新增',d.value])
  }
  if(r.catalog){
    const c=r.catalog
    const state={'verified-cache':'已校验副本',absent:'未接入',disabled:'已停用',unavailable:'暂不可用'}
    rows.push(['题库来源',state[c.source]],['上线版本',c.version],['使用口径','本期布置过的当前版本原题组去重，专项题单列'])
    if(c.version){
      const library=(label,g)=>rows.push([label,'可用题组',g.groups],[label,'正题',g.questions],[label,'复测变式',g.variants],
        [label,'已用题组',g.used],[label,'题组使用率',g.used!=null&&g.groups?(100*g.used/g.groups).toFixed(1)+'%':'—',g.used,g.groups])
      library('题库',c)
      const slots=c.rows.length+c.gaps.length
      rows.push(['题库','年级学科覆盖',slots?c.rows.length+' / '+slots:'—',c.rows.length,slots])
      for(const g of c.gaps)rows.push([g.grade+' 年级 '+g.subject,'未覆盖','暂无可用题组'])
      if(r.section==='learning'){
        for(const g of c.rows)library(g.grade+' 年级 '+g.subject,g)
        const kind={focus:'专项练习',current:'当前题组',historical:'历史题组',other:'其他作业'}
        if(!c.cohorts)rows.push(['布置来源','样本不足，已保护'])
        else for(const g of c.cohorts)stats(kind[g.kind]+' '+(g.version||'未记录'),g)
      }
    }
    rows.push(['日期口径','按布置日统计开始率与完成率，实际完成量按完成日，首错按首答日，复测按到期日'],
      ['阅读复测','自动复测暂缓，缺变式单列'])
    const sourceNames={formal:'正式作业',practice:'自主练习',legacy:'原版练习',island:'星芽岛'}
    const states={ready:'已接入',partial:'部分覆盖',error:'暂不可用',off:'未启用',absent:'暂无记录'}
    for(const [k,v] of Object.entries(r.coverage))rows.push(['来源状态',sourceNames[k]??k,states[v]??v])
  }
  if(r.trial){
    rows.push(['到期复测 V2','到期','参与','可判定','独立通过','未通过','辅助','待判','缺题','顺延','未交','阻断','迁移独立通过','迁移尝试'])
    for(const [title,x] of [['原错题',r.fresh?.original],['分级验证',r.trial]]){
      if(!x&&!r.fresh)continue
      if(!x||x.status==='protected')rows.push([title,'样本不足，已保护'])
      else rows.push([title,x.due,x.joined,x.judged,x.pass,x.fail,x.assisted,x.pending,x.missing,x.deferred,x.absent,x.blocked,
        x===r.trial?x.transferred:'',x===r.trial?x.transfer:''])
    }
  }
  if(r.supervision){
    const v=r.supervision
    rows.push(v.status!=='ready'?['自动辅导','样本不足，已保护']:['自动辅导','学生人数','学生日','新增','续学','核验','提供选做','预计秒数'])
    if(v.status==='ready')rows.push(['家庭',v.students,v.days,v.daily,v.resume,v.review,v.optional,v.seconds])
  }
  if(r.fresh){
    const v=r.fresh
    if(v.status!=='ready')rows.push(['新题独立表现 V1','样本不足，已保护'])
    else{
      for(const [name,x] of [['首次 · 订正日',v.first],...(v.later?[['后续 · 到期日',v.later]]:[]),['全部 · 到期日',v.all]]){
        for(const [label,a,b] of [['独立通过 / 开始',x.pass,x.started],['参与 / 到期',x.started,x.due],['通过 / 独立',x.pass,x.independent]])
          rows.push(['新题 V1 '+name,label,b?(100*a/b).toFixed(1)+'%':'—',a,b])
        for(const [k,label] of Object.entries({assisted:'辅助',fail:'未通过',absent:'缺席',missing:'缺题',covered:'同类已覆盖',combined:'同类合并',pending:'待判',legacy:'旧记录'}))rows.push([name,label,x[k]])
      }
      const paths={model:'AI 选卡',fallback:'模型回退',local:'本地讲解',none:'无干预记录'}
      rows.push(['讲解后的复测表现（仅观察）','年级','考点','难度','题库版本','讲法','首次通过','首次开始','后续通过','后续独立','全部通过','全部独立','参与','到期','其中混合'])
      for(const x of v.byPath??[])rows.push(['家庭数学',x.grade,x.skill,x.difficulty??'未记录',x.edition??'未记录',paths[x.path],x.first.pass,x.first.started,x.later?.pass??0,x.later?.independent??0,x.all.pass,x.all.independent,x.all.started,x.all.due,x.mixed])
      const s=v.service
      const yuan=n=>n==null?'—':(n/1e7).toFixed(7)
      if(s)rows.push(['教学模型费用','按请求日 · 全科 · 含回退 · 不含批改和编题'],['教学选卡请求',s.calls],['已知输入 Token',s.input??'—'],['已知输出 Token',s.output??'—'],['用量缺失',s.unknown],['已结算（元）',yuan(s.settled)],['每次均价（元）',yuan(s.average)],['待核预留（元）',s.waiting?yuan(s.pending):'—'],['超预留',s.overrun])
      if(s)rows.push(['同期家庭全科','活跃毫秒',s.ms],['成人复核',s.adult],['本地教学',s.local],['模型采纳',s.model],['回退',s.fallback],['待核',s.waiting],['教学费用（元）',s.cost==null?null:(s.cost/1e7).toFixed(7)])
      else rows.push(['同期家庭全科','样本不足，已保护'])
    }
  }
  if(r.observation){
    const m=r.observation,label='家庭数学首次复测（按订正日）'
    if(m.status!=='ready')rows.push([label,m.status==='protected'?'样本不足，已保护':'本期暂无符合条件的订正'])
    else{
      for(const [k,name] of Object.entries({corrected:'有效订正',upcoming:'未到期',missing:'待补题',...(m.covered?{covered:'同类已覆盖'}:{}),...(m.combined?{combined:'同类合并'}:{}),due:'满七天可复测',joined:'已提交',
        absent:'到期未提交',help:'求助待处理',disputed:'提交待复核',assisted:'提示后作答',independent:'独立可判',failed:'独立未通过',passed:'独立通过',next:'下一批到期日'}))
        rows.push([label,name,m[k]])
      rows.push([label,'首次独立通过率',m.independent?(100*m.passed/m.independent).toFixed(1)+'%':'—',m.passed,m.independent])
    }
  }
  if(r.protected)rows.push(['学习表现','样本不足，已保护'])
  else if(r.period){
    if(r.filters.source!=='formal')stats('所选来源',r.extra[r.filters.source])
    else{
      stats('正式作业',r.period);stats('上期',r.previous)
      if(r.catalog)rows.push(['正式作业','未订正',r.period.wrong-r.period.corrected],['正式作业','到期未参加',r.period.due-r.period.joined])
      if(r.section!=='reviews')for(const d of r.trend)stats(d.date,d)
      if(r.section==='learning')for(const [k,label] of [['grades','年级'],['subjects','学科']]){
        if(!r[k])stats(label,null)
        for(const g of r[k]||[])stats(label+' '+g.key,g)
      }
      if(r.section==='reviews'){
        if(!r.skills)stats('考点',null)
        if(r.catalog&&r.skills?.length){
          rows.push(['年级','学科','考点','样本题数','首错','已订正','未订正','到期','参加','提示后提交','独立可判','独立通过','独立未通过','待补题'])
          for(const g of r.skills)rows.push([g.grade,g.subject,g.key,g.count,g.wrong,g.corrected,g.unfixed,g.due,g.joined,g.assisted,g.independent,g.verified,g.failed,g.missing])
        }else for(const g of r.skills||[])stats(g.key,g)
      }
    }
  }
  return encode(rows)
}
function encode(rows){
  requireThat(rows.length<=2500,422)
  return '\ufeff'+rows.map(row=>row.map(x=>Number.isSafeInteger(x?.fen)?'"'+(x.fen/100).toFixed(2)+'"':quote(x)).join(',')).join('\r\n')+'\r\n'
}
