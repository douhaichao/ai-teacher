import {hash,id,day} from '../db.mjs'
import {check} from '../validation.mjs'
import {localDay} from '../tutor/policy.mjs'
import {protectedWork} from '../study/exam-guard.mjs'
import {balance} from '../solo/meter.mjs'
import {due} from '../live/schedule.mjs'
import {pair,stock,outline,policy} from './paper-plan.mjs'
import {originalPool} from './daily-bank.mjs'
import {pointOf,pointName} from './transfer-bank.mjs'
import {latestMistake,reasonFor} from './transfer.mjs'
import {subjectFor} from './scan.mjs'
import {sourceOf} from './variant-check.mjs'
import {calendar} from './quiz-calendar.mjs'
import {prepareVariants} from './variant-run.mjs'
import {createQuiz} from './quiz-run.mjs'

const bands=['','基础','适中','挑战']
const decorate=t=>({...t,subject:t.subject??subjectFor(pointOf(t)),title:t.title??pointName(pointOf(t))})
const canon=v=>String(v??'').normalize('NFKC').replace(/\s/g,'')
export const payment=c=>c.localFamily?'family':c.personalKey?'personal':'official'
export function requirePayment(c,b){
  check(b.confirmed===true&&b.billing===payment(c),409,'请核对当前计费方式并确认后再生成。')
}
function choose(c,p,cal,date,evidence){
  const selected=[],seed=Math.floor(Date.parse(date)/day)
  const seen=new Set(evidence?.list.flatMap(r=>r.snapshot.items.map(t=>t.shape)))
  const prompts=new Set(evidence?.recall.rows.map(e=>canon(e.prompt)))
  const pool=originalPool(c.grade).filter(t=>pointOf(t)&&!seen.has(t.shape)&&!prompts.has(canon(t.prompt))&&!evidence?.recall.blocked.has(pointOf(t))).map(decorate)
  for(const subject of p.subjects){
    const recent=evidence?.events.filter(t=>t.fresh&&!t.help&&(t.subject??subjectFor(pointOf(t)??''))===subject).slice(-4)??[]
    const auto=recent.length>=2&&recent.every(x=>x.correct)?3:recent.filter(x=>!x.correct).length>=2?1:
      cal.stage==='final'?3:cal.stage==='daily'&&c.grade<4?1:2
    const goal=({basic:1,normal:2,hard:3})[p.level]??auto
    const rank=t=>Math.abs(t.level-goal)
    const available=pool.filter(t=>t.subject===subject).sort((a,b)=>rank(a)-rank(b))
    if(!available.length)continue
    const best=available.filter(t=>rank(t)===rank(available[0]))
    // Rotate points before variants, so a large set of arithmetic templates cannot crowd out other topics.
    const points=[...new Set(best.map(pointOf))]
    const offset={daily:0,mid:1,final:2,break:3}[cal.stage]
    const topic=points[(seed+offset)%points.length]
    const group=best.filter(t=>pointOf(t)===topic)
    selected.push(group[(Math.floor(seed/points.length)+offset)%group.length])
  }
  return selected
}

async function proposal(q,c,alternative,connected){
  check(c.practice&&(c.solo||c.localFamily),404)
  const slot=await due(q,c)
  if(!slot||!c.permissions?.ai||await protectedWork(q,c))return null
  const {p,current,slot:{date}}=slot,settings=p.settings,today=localDay(c.now)
  const rules=await policy(q,c)
  if(rules.rest)return null
  const args=pair(c)
  const run=await q.one('SELECT state FROM family_quiz_runs WHERE space=$1 AND student=$2 AND today=$3',...args,today)
  if(!current&&run&&run.state!=='failed')return null
  const area=await q.one('SELECT city FROM family_quiz_region WHERE space=$1 AND student=$2',...args)
  const cal=calendar(c.now,area??{},'',settings.stage)
  const personal=p.personal&&!alternative
  const tag=hash(JSON.stringify([...args,c.grade,c.permissions.revision,c.period.ordered,p.version,date,today,cal.stage,personal]))
  let items=[],target,code,kind,reason,canGenerate=false
  const advice={personal,date,stage:cal.label,term:cal.term}
  if(current){
    kind='continue'
    reason='还有一份练习没完成，先从上次停下的地方继续。'
    advice.sheet=current.id
    advice.paused=current.state==='paused'
  }else{
    // The generic branch has no path to notebook, scanned questions or tutor messages.
    const data=personal?await stock(q,c):null
    const track=data?.recall.tracks.find(t=>t.gap!==undefined&&settings.subjects.includes(t.subject))
    if(track){
      const item=data.recall.offers.find(x=>x.target.code===track.code)
      if(item){
        target=item.target
        items=[decorate(item.item)]
        kind=target.mode
        reason=reasonFor(target)
      }else{
        kind='gap'
        code=track.code
        reason=track.name+'暂时没有合适的新题，保留复习进度。'
        canGenerate=!!sourceOf(latestMistake(data.recall.rows,code))&&
          !await q.one('SELECT 1 FROM family_variant_runs WHERE space=$1 AND student=$2 AND today=$3',...args,today)
      }
    }else{
      items=choose(c,settings,cal,date,data)
      kind=items.length?'daily':'gap'
      reason=items.length?(personal?'没有到期复测，按近期表现避开已做和停练的考点。':'按年级和所选范围轮换原创练习。'):'这个范围暂无合适的新题，今天可以休息。'
      if(items.length&&items.length<settings.subjects.length)reason+='其他科目暂缺合适题目。'
      // A generic alternative is a deliberate user action, not an implicit use of private history.
      canGenerate=!personal&&!run
    }
    advice.subjects=items.length?[...new Set(items.map(t=>t.subject))]:track?[track.subject]:settings.subjects
    advice.levels=[...new Set(items.map(t=>bands[Math.min(t.level,3)]))]
    advice.alternative=personal&&kind==='gap'
  }
  const token=hash(JSON.stringify([tag,kind,code,current?.id,items.map(t=>t.shape),target]))
  const card={...advice,token,kind,reason,count:items.length,canGenerate:!!(c.solo&&connected&&rules.scan&&canGenerate)}
  if(card.canGenerate){
    card.billing=payment(c)
    card.balance=c.personalKey?null:await balance(q,c)
    card.generateSubject=code?card.subjects[0]:settings.subjects[0]
  }
  return {card,date,settings,tag,items,target,code,today,grade:c.grade}
}
async function opened(q,c,date,sheet){
  const ok=await q.run(`UPDATE learner_notices SET opened=COALESCE(opened,$4),sheet=$5
    WHERE space=$1 AND student=$2 AND local_date=$3 AND NOT dismissed`,...pair(c),date,c.now,sheet)
  check(ok.affectedRows===1,409)
}
export async function reminders(options,b){
  const {tx,send}=options
  const {action,alternative=false}=b
  check(['read','dismiss','start','generate'].includes(action)&&typeof alternative==='boolean'&&!b.student&&!b.space&&!b.actor,422)
  const result=await tx(async(q,c)=>{
    const p=await proposal(q,c,alternative,!!send)
    if(action==='read'){
      if(p)await q.run('UPDATE learner_notices SET shown=$4 WHERE space=$1 AND student=$2 AND local_date=$3 AND shown IS NULL',...pair(c),p.date,c.now)
      return {response:p?.card??null}
    }
    check(p&&p.card.token===b.token,409,'今日安排已更新，请重新查看。')
    const {date,card,items,target,today}=p
    if(action==='dismiss'){
      await q.run('UPDATE learner_notices SET dismissed=true WHERE space=$1 AND student=$2 AND local_date=$3',...pair(c),date)
      return {response:{dismissed:true}}
    }
    if(action==='generate'){
      requirePayment(c,b)
      check(card.canGenerate,409,'今天暂时不能生成，请选用现有练习。')
      return p
    }
    let sheet=card.sheet
    if(!sheet){
      check(items.length,409,'暂时没有可开始的题。')
      const formal=target?.mode==='retest'
      if(formal)check(!await q.one("SELECT 1 FROM family_tutor_calls WHERE space=$1 AND student=$2 AND state='running' AND created>$3",...pair(c),c.now-120000),409,'请先等老师回复完成。')
      sheet=id()
      const snapshot={target,items,index:0,answers:items.map(()=>({})),
        outline:{...outline({mode:items.length===1?'one':'mini'},items),scheduled:date}}
      await q.run(`INSERT INTO family_sheets(space,student,id,grade,today,opened,state,formal,snapshot)
        VALUES($1,$2,$3,$4,$5,$6,'open',$7,$8)`,...pair(c),sheet,c.grade,today,c.now,formal,JSON.stringify(snapshot))
      await q.audit(c,'schedule.started',sheet)
    }
    await opened(q,c,date,sheet)
    return {response:{sheet,paused:card.paused,formal:target?.mode==='retest'}}
  })
  if('response' in result)return result.response
  const {date,settings,today,grade,code,card}=result
  const guarded=fn=>tx(async(q,c,lock)=>{
    const slot=await due(q,c)
    check(slot&&!slot.current&&slot.slot.date===date&&grade===c.grade&&localDay(c.now)===today&&c.permissions.ai,409,'订阅或学习日期已变更。')
    requirePayment(c,b)
    return fn(q,c,lock)
  })
  // Associate confirmed provider reservations (including interrupted checks) with the card, never the prompt.
  const reserve=async(q,c,...args)=>{
    const job=await options.reserve(q,c,...args)
    await q.run('INSERT INTO learner_notice_calls VALUES($1,$2,$3,$4,$5,$6)',job.ref,...pair(c),date,!!c.personalKey,c.now)
    return job
  }
  if(code){
    const status=await prepareVariants({...options,tx:guarded,reserve,onlyCode:code})
    check(status==='ready',status==='budget'?429:409,status==='budget'?'额度不足，已停止补题。':'这次没有可发布的新题，已保留复习进度。')
    return {ready:true}
  }
  const difficulty=({basic:'基础',normal:'应用',hard:'综合迁移'})[settings.level]??'按年级适配'
  const sheet=await createQuiz({...options,tx:guarded,reserve,genericOnly:true,difficulty},
    {request:b.request,grade,today,subject:card.generateSubject,stage:settings.stage,prompt:'一道题，难度'+difficulty})
  await tx((q,c)=>opened(q,c,date,sheet))
  return {sheet}
}
