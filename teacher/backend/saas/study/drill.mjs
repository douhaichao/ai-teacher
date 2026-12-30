import {hash} from '../db.mjs'
import {check,text} from '../validation.mjs'
import {localDay} from '../tutor/policy.mjs'
import {assess,makeRule} from '../../practice/grading.mjs'
import {cardOf,askCard,branch} from './cards.mjs'
import {cardOn} from './rollout.mjs'
import {available,releaseFor,hold} from './release.mjs'
import {settingsFor,usageTime,tasksFor,obligations} from './paper.mjs'
import {budgetFor} from './time.mjs'
import {marker} from './support.mjs'

// Voluntary, ungraded scaffolding. One shared slot per learning day. No review question,
// raw answer, points, new assignment, AI request or change to the independent retest clock.
export async function practiceStep(q,c,m,plan,focus,request=null){
  const g=plan.groups.get(focus?.key),today=localDay(c.now)
  if(!g||c.study.control?.silent||!c.study.coaching||!['G4-M1','G7-M1'].includes(g.code)||!cardOn(c,g.code)||
      g.mastered||plan.quiet||plan.exam||g.stopped||g.target.pending||localDay(g.target.at)>=today||
      !(g.stage==='waiting'&&(g.failed||g.target.p.lastReview?.assisted)||focus.actionable&&focus.mode!=='due'))return
  const args=[c.space,m.actor,today]
  if(await q.one("SELECT 1 FROM study.coaching WHERE space=$1 AND student=$2 AND local_day=$3 AND (kind='transfer' OR kind='agenda' AND (state->>'id'<>$4 OR (state->>'index')::int<>$5))",...args,focus.id,focus.index))return
  const saved=await q.one("SELECT state FROM study.coaching WHERE space=$1 AND student=$2 AND local_day=$3 AND kind='support' AND target='personal'",...args)
  const key=hash(JSON.stringify([g.version,c.study.epochs.get(m.actor),plan.version]))
  if(saved?.state.key&&saved.state.key!==key)return
  if(saved?.state.done&&!request)return
  const settings=await settingsFor(q,c,m)
  const used=await usageTime(q,c,m)
  const {list}=await tasksFor(q,c,m)
  const source=list.find(t=>t.id===focus.id)?.course
  if(!source||source.paper&&await q.one('SELECT 1 FROM study.papers WHERE space=$1 AND student=$2 AND id=$3 AND paused',c.space,m.actor,source.paper))return
  if(budgetFor(settings.minutes,used,obligations(list,c.now,plan)).left<240)return
  const grants=releaseFor(c)
  const group=grants.find(r=>r.topic===g.code)
  let item,card
  if(saved?.state.grant){
    if(group?.watermark!==saved.state.grant)return
    item=group.items.find(v=>v.role===saved.state.role&&/^diagnostic[12]$/.test(v.role))
    if(!item)return
  }else if(!saved&&group){
    const [pool]=await available(q,c,m,[group])
    item=pool.items.find(v=>/^diagnostic[12]$/.test(v.role))
  }
  if(!item){
    // Use the existing local conceptual question only if it wasn't already shown.
    const z=g.target
    card=cardOf({grade_snapshot:m.grade,course:source},z.index)
    if(!card||card.code!==g.code)return
    if(!saved&&await q.one('SELECT 1 FROM study.stock WHERE space=$1 AND student=$2 AND mark=$3',c.space,m.actor,marker(card.ask)))return
  }
  const version=hash(JSON.stringify([key,item?[group.watermark,item.role]:card.ask]))
  if(!request)return {version}
  check(request.version===version,409,'可练内容已变化，请刷新学习进度')
  if(saved?.state.done){
    const ok=saved.state.done.ok
    return {ok,explanation:item?item.reason:ok?card.yes:card.no}
  }
  if(!saved){
    check(request.answer==null,409,'请先打开这一步')
    const marks=item?.marks??[marker(card.ask)]
    await hold(q,c,m.actor,[{marks}],'support/'+today)
    await q.run('UPDATE study.stock SET seen=true WHERE space=$1 AND student=$2 AND mark=ANY($3::text[])',c.space,m.actor,marks)
    const record={key,version,...(item?{grant:group.watermark,role:item.role}:{})}
    await q.run("INSERT INTO study.coaching VALUES($1,$2,'personal',$3,'support',$4,$5)",...args,JSON.stringify(record),c.now)
  }
  if(request.answer==null)return {version,...(item?{ask:item.prompt}:askCard(card))}
  let ok,explanation
  if(item){
    const result=assess(text(request.answer,48),makeRule({kind:'number',answer:item.answer}))
    check(result.result!=='needs_review',422,'请检查数字格式')
    ok=result.result==='correct'
    explanation=item.reason
  }else{
    check(['0','1'].includes(request.answer),422,'请选择一个答案')
    ok=Number(request.answer)===card.correct
    explanation=branch(card,Number(request.answer)).text
  }
  const done={ok,explanation}
  await q.run("UPDATE study.coaching SET state=$4,updated=$5 WHERE space=$1 AND student=$2 AND local_day=$3 AND kind='support' AND target='personal'",
    ...args,JSON.stringify({...saved.state,done:{ok}}),c.now)
  return done
}
