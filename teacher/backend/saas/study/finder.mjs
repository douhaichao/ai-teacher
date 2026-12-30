import {day,hash} from '../db.mjs'
import {itemMarks} from '../quality/overlap.mjs'
import {rankPool} from './adapt.mjs'

// A small, local beta-binomial model. Each learner supplies the observations.
// No group averages or names. The shape of an already seen question gets no vote.
function observations(g,now){
  const seen=new Set(),out=[]
  const past=g?.events??[]
  for(const e of past){
    const p=e.point
    if(!p.current||p.pending||p.reviewed||p.first?.event!==e.event||seen.has(p.mark)||
      e.at>now||e.at<now-90*day||p.recall)continue
    seen.add(p.mark)
    if(e.first||e.assisted)out.push({level:p.level,win:e.first&&e.correct,help:!!e.assisted,at:e.at})
  }
  return out.slice(-12)
}
export function fit(group,now){
  const rows=observations(group,now)
  const levels=[1,2,3].map(level=>{
    // Two prior successes and one prior miss. Older observations decay by half per month.
    let a=2,b=1
    for(const r of rows){
      const weight=2**(-(now-r.at)/(30*day))
      if(r.level===level){if(r.win)a+=weight;else b+=weight}
    }
    return {level,p:a/(a+b),n:rows.filter(x=>x.level===level).length}
  })
  const recent=rows.slice(-3)
  const struggle=recent.length>=2&&recent.slice(-2).every(x=>!x.win)
  return {levels,rows,struggle,recent:recent.length,hits:recent.filter(x=>x.win).length}
}

export function nextPlan(g,now,detail,base,diagnosis){
  const model=fit(g,now)
  const {recent,hits,struggle}=model
  const normal={...base,pace:'normal',recent,hits}
  if(detail.count||diagnosis?.signal||!recent)return normal
  if(struggle)return {...normal,target:1,pace:'focus',reason:'最近两道新题都需要帮助，先做一道基础题。'}
  // With enough evidence, select the nearest attainable level. Do not escalate on a miss.
  const last=model.rows.at(-1)
  const max=Math.min(last.level+(last.win?1:0),3)
  const tiers=model.levels.filter(x=>x.level<=max&&x.n>=2)
  if(tiers.length&&tiers.every(x=>x.p<.5)&&!last.win)
    return {...normal,pace:'focus',target:1,reason:'这一层独立通过较少，先把基础步骤做稳。'}
  return normal
}

export const channel=x=>x.source==='local'?'本机变式':typeof x.position==='string'?'已审 AI 题':'原题库'
export function unseen(items,blocked){
  return items.filter(x=>!itemMarks(x).some(mark=>blocked.has(mark)))
}
export function findBest(pool,plan,g,now,seed){
  const fallback=rankPool(pool,plan,seed)
  if(!fallback.item||!g||plan.method==='recall'||g.goal||plan.method==='foundation')return fallback
  const {levels,rows}=fit(g,now)
  // Prefer a different framing when the child is stuck. The target has priority,
  // and a S11 diagnostic keeps its own question format preference.
  if(!rows.length||!['step','contrast','transfer'].includes(plan.method))return fallback
  const exact=pool.some(x=>x.level===plan.target)
  const desired=plan.method==='transfer'?.68:.78
  const rank=x=>{
    const tier=levels[x.level-1]
    const distance=Math.abs(x.level-plan.target)
    const tierPenalty=distance*(exact?2:.45)
    // Save one fresh scenario for a second miss when a regular basic item is still available.
    const sourceBonus=x.source!=='local'?0:plan.pace==='focus'?.18:plan.target===1?-.04:0
    const tie=parseInt(hash(seed+'/'+x.position).slice(0,6),16)/0x1000000
    return tierPenalty+Math.abs(desired-tier.p)+(x.level>plan.target?.09:0)-sourceBonus+tie*.01
  }
  const eligible=plan.pace==='focus'&&pool.some(x=>x.level<3)?pool.filter(x=>x.level<3):pool
  const item=eligible.map(x=>[rank(x),x]).sort((a,b)=>a[0]-b[0])[0][1]
  return {...fallback,item}
}

export function lessonPlan(rows,selected,reason){
  const first=selected[0]
  const focus=first?.adaptive.pace==='focus'
  const need=rows.filter(t=>t.allowed&&t.count!==2&&!t.controlled&&t.stock[t.adaptive.target-1]<2)
    .sort((a,b)=>a.remaining-b.remaining||a.priority-b.priority||a.id.localeCompare(b.id))
  const note=!first?reason==='none'&&need.some(x=>!x.remaining)?'没有合适的新题，保留学习进度。':'今天不追加新题。':
    first.count===1?'优先验证上周学过的内容。':first.foundation?'先补基础，再回到原来的难点。':
    first.adaptive.method==='recall'?'只回访这一个知识点。':
    focus?first.adaptive.reason:first.priority<3?'优先巩固近期卡住的知识点。':'先独立作答，了解今天的起点。'
  const actions=need.flatMap(t=>{
    if(t.pending)return [{topic:t.id,via:'review'}]
    if(t.supply?.match&&!t.supply.enabled)return [{topic:t.id,via:'local'}]
    if(t.refill&&!t.blocked&&!t.deferTo)return [{topic:t.id,via:'model'}]
    return []
  })
  const proposal=actions.find(a=>a.via!=='model')??actions[0]??null
  return {note,focus:!!focus,limit:selected.length,need:need.map(t=>t.id),proposal}
}
