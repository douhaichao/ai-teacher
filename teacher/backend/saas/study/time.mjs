export const subjects=['数学','语文','英语']
export const readingCost=text=>!text?0:[...text.trim()].length<=160?60:240
export const estimate=course=>120*course.questions.length+readingCost(course.passage)
export function budgetFor(minutes,usedMs,items){
  let cost=0
  const read=new Set()
  for(const v of items){
    cost+=v.seconds
    if(v.material&&!read.has(v.material)){
      read.add(v.material)
      cost+=v.readSeconds
    }
  }
  const left=Math.max(0,minutes*60-Math.ceil((usedMs??0)/1000)-cost)
  return {minutes,usedMs,reserved:cost,left}
}
export function choose(candidates,left){
  // Highest priority that fits, then the most distinct subjects. Keep stable order on ties.
  const room=left-120,first=candidates.find(x=>x.seconds<=room)
  if(!first)return []
  let best=[first]
  const rest=subjects.filter(s=>s!==first.subject).map(s=>candidates.filter(x=>x.subject===s&&x.seconds+first.seconds<=room))
  for(const list of rest){
    if(list[0]&&best.length===1)best=[first,list[0]]
  }
  for(const a of rest[0])for(const b of rest[1])if(first.seconds+a.seconds+b.seconds<=room)return [first,a,b]
  return best
}

// Existing work is already included in reserved. A continuation only needs its own
// slice plus the closing buffer, whereas every extra exercise must fit after all work.
export function portion(time,seconds,optional=false){
  const available=Math.max(0,time.minutes*60-Math.ceil((time.usedMs??0)/1000)-120)
  const count=seconds>0&&seconds<=available?1:0
  return {minutes:time.minutes,seconds:count?seconds:0,count,
    optional:count&&optional&&time.left>=240?1:0,remaining:Math.max(0,time.left-120)}
}
