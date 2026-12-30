// A signal is the first submitted answer to a new item. Repeated corrections on one
// exercise must not lower the level repeatedly or inflate apparent improvement.
export const levels=['','基础','应用','迁移']
const guides={
  数学:['先写出已知量和要找的量，再列一个关系式。','把条件画成小图或表格，算完代回题意核对。'],
  语文:['圈出句中决定含义的字词，试着换成自己的话。','把两个最接近的选项分别放回原句，指出哪里不合适。'],
  英语:['先找到主语和时间词，再看空格需要什么词。','把句子读两遍，比较两个候选词在这个语境里的区别。']
}
export function strategy(group,detail,subject,preference){
  const seen=new Set(),history=[]
  for(const e of group?.events??[]){
    if(!e.point.current||seen.has(e.point.mark))continue
    seen.add(e.point.mark)
    history.push({level:e.point.level??2,method:e.point.method,independent:e.first&&e.correct&&!e.assisted&&!e.point.reviewed,
      assisted:!!e.assisted,miss:!e.correct,reviewed:e.point.reviewed})
  }
  const recent=history.slice(-4),last=recent.at(-1)
  const struggles=recent.filter(v=>!v.independent).length
  const verify=detail.count===1
  const harder=verify&&last?.independent
  const retry=last&&!last.independent
  const target=harder?Math.min(3,last.level+1):retry?Math.max(1,last.level-1):detail.misses?1:2
  const base=detail.count===2?'stop':verify?'transfer':retry&&struggles>=2?
    (last.method==='contrast'?'step':'contrast'):retry||detail.misses?'step':'diagnose'
  const use=['step','contrast'].includes(base)&&preference
  const method=use?preference.method:base
  const advice=use?'试试'+preference.label+'。'+preference.reason:{
    diagnose:'先独立试一道应用题，了解起点',
    transfer:'上次独立答对，隔周换情境验证',
    step:last?.assisted?'上次用了提示，先做基础步骤再独立试':'先拆成一步，做完再检查',
    contrast:'最近多次需要帮助，换成对比讲法',
    stop:'两次独立验证通过，停止安排'
  }[method]
  const hint=method==='step'?guides[subject][0]:method==='contrast'?guides[subject][1]:''
  return {target,method,advice,hint,attempts:recent.length,independent:recent.filter(x=>x.independent).length,
    lastLevel:last?.level??null}
}
export function rankPool(pool,plan,seed){
  const {target}=plan
  const byLevel=[1,2,3].map(n=>pool.filter(v=>v.level===n))
  // Prefer the nearest easier tier if a tie. Never recycle an exposed question.
  const order=[1,2,3].sort((a,b)=>Math.abs(a-target)-Math.abs(b-target)||a-b)
  const tier=order.find(n=>byLevel[n-1].length)
  const tierPool=tier?byLevel[tier-1]:[]
  // Only prefer a matching format when it actually exists at the chosen level.
  const suited=tierPool.filter(item=>{
    if(plan.method==='condition')return /[，。；：]|(?:[a-z]+\s+){3}/i.test(item.prompt)
    if(plan.method==='steps')return item.rule.kind==='number'&&/[＋+×÷=＝−]/u.test(item.prompt)
    if(plan.method==='rule')return /属于|表示|结构|词性|用法|意思|意义|读音|选出/.test(item.prompt)
    return false
  })
  const group=suited.length?suited:tierPool
  return {item:group.length?group[seed%group.length]:null,stock:byLevel.map(a=>a.length)}
}
