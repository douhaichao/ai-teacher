import {check,uuid} from '../validation.mjs'
import {scoped} from '../db.mjs'
import {policy,fields} from './policy.mjs'
import {evidence} from './evidence.mjs'
import {stopped} from './plan.mjs'
import {cardFor,showCard} from './cards.mjs'

// Keep the assistance marker in the same assignment row as the next submit. It must
// survive a feature shutdown. Never copy private markers to student snapshots.
async function available(q,c,config){
  if(c.owner||config.cards!=='synthetic-v1')return null
  const member={actor:c.actor,grade:c.grade}
  const p=await policy(q,c,member,config)
  if(!p.covered||p.paused||p.mode==='off'||p.daily?.skipped)return null
  const data=await evidence(q,c,member)
  if(stopped(data.items,p.start))return null
  return data
}
function contextFor(c,data,item,repeat){
  const row=data.tasks.find(t=>t.id===item.id)
  if(!row||item.pending||c.catalog.packs.get(row.course.pack)?.revision!==row.course.revision)return
  const progress=row.progress[item.index]??{}
  const x=row.course.questions[item.index]
  if(repeat&&(progress.awaitingNew||!x.alt||!progress.due||progress.due>c.now||progress.verified||progress.result!=='correct'))return
  if(!repeat&&(item.action==='due'||progress.verified))return
  const prev=repeat?progress.retest:progress
  const after=prev?.result==='correct'
  const key=String(item.index)+(repeat?'/'+progress.due:'')
  const card=cardFor(row.grade,x)
  const saved=row.progress.tutorHints?.[key]
  return card&&{row,card,after,key,previous:prev?.event??null,saved}
}
export async function toolsFor(q,c,config){
  const data=await available(q,c,config)
  if(!data)return []
  const links=[]
  for(const item of data.items){
    const repeat=item.action==='due'
    const ctx=contextFor(c,data,item,repeat)
    if(ctx)links.push({id:item.id,index:item.index,repeat,after:ctx.after,started:!!ctx.saved&&ctx.saved.previous===ctx.previous})
  }
  return links
}
export async function tutorCard(q,c,config,b){
  check(!c.owner)
  fields(b,['id','index','repeat','previous','step','choice','round'])
  const task=uuid(b.id)
  check(typeof b.repeat==='boolean'&&Number.isInteger(b.index)&&['ask','example','reply','unsure'].includes(b.step),422,'请选择提示方式')
  const data=await available(q,c,config)
  const item=data?.items.find(x=>x.id===task&&x.index===b.index)
  const ctx=item&&contextFor(c,data,item,b.repeat)
  check(ctx,404,'今天的提示已结束，可以继续原作业或请家长帮忙')
  const {row,key,card,previous,saved,after}=ctx
  if(b.repeat&&row.course.questions[item.index].round)check(b.round===row.course.questions[item.index].round,409,'请重新打开复测')
  check(previous===(b.previous??null),409,'已经有新作答，请刷新')
  const replay=saved?.previous===previous
  if(replay&&(saved.stage!=='ask'||b.step==='ask'))return showCard(card,saved.stage)
  if(b.step==='reply'||b.step==='unsure'){
    check(replay&&saved.stage==='ask',409,'请先打开小问题')
    if(b.step==='reply')check(card.choices.includes(b.choice),422,'请选择给出的选项')
  }
  const stage=b.step==='ask'?'ask':b.step==='reply'&&b.choice===card.right?'return':'example'
  // An already-correct independent answer stays independent. New help never resolves an adult review.
  const hints=row.progress.tutorHints??={}
  hints[key]={previous,stage,assisted:!after,at:c.now}
  await scoped(q,c,()=>q.run('UPDATE assignments SET progress=$1 WHERE space=$2 AND student=$3 AND id=$4',
    JSON.stringify(row.progress),c.space,c.actor,task))
  return showCard(card,stage)
}
