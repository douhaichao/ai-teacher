import {day,hash} from '../db.mjs'
import {groupAttempts} from '../attempts.mjs'
import {localDay} from '../tutor/policy.mjs'
import {currentSource,mapping} from './release.mjs'
import {marker} from './support.mjs'

export const pointKey=(grade,subject,x)=>hash(JSON.stringify([grade,subject,mapping(grade,subject,x.prompt)??x.skill]))
export const gradeStart=(c,m)=>c.study.since?.get(m.actor)??0
const methods={
  'check-unit-count':'核对计数单位','place-grid':'数千分格','place-table':'对照数位表',
  'check-operator':'圈出运算符','number-line':'画到零的距离','ordered-columns':'分栏写出先后顺序',
  link:'联系原文和结论',evidence:'找原文证据',contrast:'对照两个条件',locate:'定位关键词',
  'intent-pair':'对照动作与目的','fact-pair':'区分事实与推测','place-pair':'对照物品与地点','week-pair':'比较平时与本周',
  scene:'描述情境',context:'核对语境',radical:'核对字形'
}
const date=at=>new Date(at+28800000).toISOString().slice(5,16).replace('T',' ')
// Input has already passed the caller's family, publication and replacement filters.
// Derive each cycle anew. Never persist a label or copy the child's answer to a profile.
export function replay(tasks,grade,now,history=[],since=0){
  const groups=new Map(),today=localDay(now)
  for(const t of tasks){
    if(t.grade_snapshot!==grade||t.created<since||t.practiceOnly||t.historyOnly||t.progress.tutorWithdrawn)continue
    t.questions.forEach((x,index)=>{
      const p=t.progress[index]
      if(!p)return
      const key=pointKey(grade,t.subject,x)
      const g=groups.get(key)??{key,points:[],events:[],closed:0}
      const primary=groupAttempts(x.history.filter(e=>!e.repeat)),rounds=groupAttempts(x.history.filter(e=>e.repeat))
      const pending=p.result==='needs_review'||p.retest?.result==='needs_review'
      const point={key,index,id:t.id,skill:x.skill,subject:t.subject,p,x,pending,at:x.history.at(-1)?.at??p.at}
      g.points.push(point)
      for(const e of [...primary,...rounds]){
        if(e.action!=='submit'||e.at>now||e.result==='needs_review'||pending)continue
        const fresh=!!(e.repeat&&e.round&&p.correction&&!x.unknownExposure&&!e.assisted)
        if(fresh&&e.result==='correct'&&p.verified)g.closed=Math.max(g.closed,e.markedAt)
        if(e.at<now-30*day)continue
        g.events.push({at:e.at,event:e.event,first:primary[0]===e&&!e.assisted,mark:marker(x.prompt),
          correct:e.result==='correct',fresh,teaching:e.teaching,response:e.response,assisted:e.assisted})
      }
      groups.set(key,g)
    })
  }
  for(const [key,g] of groups){
    g.points.sort((a,b)=>b.at-a.at)
    g.events.sort((a,b)=>a.at-b.at)
    const active=g.events.filter(e=>e.at>g.closed)
    g.errors=new Set(active.filter(e=>e.first&&!e.correct).map(e=>e.mark))
    g.failed=active.some(e=>e.fresh&&!e.correct)
    g.strong=g.errors.size>=2||g.failed
    g.at=active.at(-1)?.at??g.closed
    const pair=active.slice(-2)
    g.stopped=pair.length===2&&pair.every(e=>!e.correct&&localDay(e.at)===today)
    const teaching=active.findLast(e=>e.teaching)
    g.switchFrom=teaching&&!teaching.correct&&teaching.response!=='supports'?teaching.teaching:null
    g.probe=history.find(v=>v.kind==='probe'&&v.target===key&&g.points.some(z=>
      z.id===v.state.task&&z.index===v.state.index&&z.p.event===v.state.previous&&!z.pending&&z.p.result==='incorrect'))?.state
    g.counter=(g.probe??teaching)?.response==='supports'
    g.transfer=history.find(v=>v.target===key&&v.kind==='transfer'&&v.state.done&&
      g.points.some(p=>v.state.task===p.id&&p.p.result==='correct'&&(!v.state.correction||v.state.correction===p.p.correction)))
    g.held=g.stopped||g.closed>0&&localDay(g.closed)===today||g.transfer?.local_day===today
    g.version=hash(JSON.stringify([key,g.closed,g.points.map(z=>[z.id,z.index,z.p.event,z.p.retest?.event,z.p.lastReview?.event,z.p.due]).sort(),g.transfer?.local_day]))
  }
  return groups
}

// Lightweight projection used by the scheduler and coach, inside their existing student transaction.
export async function studySignals(q,c,m,list){
  const args=[c.space,m.actor]
  const since=gradeStart(c,m)
  const history=await q.all("SELECT target,local_day,kind,state FROM study.coaching WHERE space=$1 AND student=$2 AND kind='transfer' AND local_day>=$3 ORDER BY local_day DESC",...args,localDay(c.now)-30)
  const events=await q.all(`SELECT task,question,entry-'answer'-'reason' AS fact FROM evidence
    WHERE space=$1 AND student=$2 AND created>=$3 ORDER BY seq`,...args,since)
  const map=new Map()
  for(const e of events){
    const key=e.task+'/'+e.question
    if(!map.has(key))map.set(key,[])
    map.get(key).push(e.fact)
  }
  return replay(list.filter(t=>currentSource(c,t.course)).map(t=>({...t,subject:t.course.subject,practiceOnly:t.course.practiceOnly,
    questions:t.course.questions.map((x,i)=>({...x,history:map.get(t.id+'/'+i)??[]}))})),m.grade,c.now,history,since)
}
function timeline(g,z,now){
  const {p,x,subject}=z
  const closed=p.verified&&g.closed&&z.at<=g.closed
  const start=closed?0:g.closed
  const teaching=g.probe??g.events.findLast(e=>e.at>start&&methods[e.teaching])
  const wrong=new Set(g.events.filter(e=>e.at>start&&e.first&&!e.correct).map(e=>e.mark)).size
  const review=p.lastReview
  const result=z.pending?'等待成人复核':closed?'未见题已独立通过':p.result!=='correct'?'先完成原题订正':
    subject!=='数学'?'阅读由家长安排再练':!p.due?'等待安排':p.due>now?date(p.due)+' 起独立复测':
    x.awaitingNew||!x.repeat?'已到期，待补未见题':'已到期，可以独立复测'
  const parts=[
    ['发现',wrong?'近 30 天有 '+wrong+' 道题首次独立作答时答错':'暂缺独立首错证据'],
    ['讲解',teaching?methods[teaching.teaching]+(teaching.response==='supports'?'，辨因题已答对，撤回原猜测':closed?'，后来已独立通过':'，还需独立确认'):'未使用分步讲解'],
    ['订正',z.pending?'待判':p.result==='correct'?(p.assisted?'提示后订正':'已订正'):'尚未订正'],
    ['迁移',g.transfer?g.transfer.state.done.result==='correct'?(closed?'当堂换情境答对':'新情境答对，仍需延迟验证'):(closed?'当堂换情境未通过':'新情境未通过，先停一下'):'未参加，不计错'],
    ['复测',(review&&!closed?(review.assisted?'上轮有辅助，':review.result==='incorrect'?'上轮未通过，':''):'')+result]
  ]
  return {id:z.id,index:z.index,subject,skill:z.skill,parts}
}
export function personalizedPlan(tasks,grade,now,history=[],since=0,prereqs=new Map()){
  const groups=replay(tasks,grade,now,history,since),queue=[],exceptions=[],held=new Set(),reports=[]
  for(const [key,g] of groups){
    if(g.held)held.add(key)
    const open=g.points.filter(z=>!z.p.verified&&(z.at>g.closed||z.pending||z.p.due||z.p.result==='incorrect')&&(z.at>=now-30*day||z.p.due||z.pending))
    const pending=open.find(z=>z.pending)
    const due=open.find(z=>!z.pending&&z.p.due&&z.p.due<=now&&z.x.repeat)
    const z=due??pending??open.find(z=>z.p.result==='incorrect')??open.find(z=>z.p.trouble)
    const last=z??g.points.find(v=>v.p.verified&&v.at>=now-30*day)
    if(!last)continue
    reports.push({at:last.at,info:timeline(g,last,now)})
    if(!z)continue
    const base=({id,index,subject,skill})=>({key,id,index,subject,skill,version:g.version})
    if(pending)exceptions.push({...base(pending),review:true,reason:'需要复核作答'})
    else if(g.stopped&&!history.some(h=>h.kind==='handled'&&h.target===key&&h.state.version===g.version))
      exceptions.push({...base(z),review:false,reason:'连续两次仍未解决'})
    const waiting=z.p.result==='correct',prior=prereqs.get(key)
    const blocked=g.held||z.pending
    const mode=z.pending?'help':g.stopped?'stop':due?'due':waiting?(z.p.due&&z.p.due<=now?'missing':'wait'):
      g.switchFrom&&prior?'back':g.switchFrom||g.strong?'change':'check'
    const step={help:'等大人看一看',stop:'今天先到这里',due:'试一道没做过的题',missing:'等新题补齐',
      wait:z.subject==='数学'?(z.p.lastReview?'七天后换一道新题再试':'订正满七天再独立试'):'下次阅读时再观察',back:'先复习「'+prior+'」',
      change:g.counter?'重新核对题意':g.switchFrom?'换个方法，只练这一步':'先弄清卡在哪一步',check:g.counter?'检查读题和单位':'先确认这一步'}[mode]
    const why=z.pending?'这题正在等复核。':g.stopped?'今天已经连续两次遇到困难。':due?'订正已满七天，没参加不算错。':
      waiting?(z.p.lastReview?(z.p.lastReview.assisted?'上轮使用了提示，还要独立确认。':'上轮换题还没独立做对。'):
        g.transfer?.state.done.result==='correct'?'换个情境也做对了。':'原题已订正。'):
      g.counter?'刚才的小问题答对了，再看看题目要求。':g.failed?'上次换题还没独立做对。':
      g.strong?'近 30 天有两道不同的题首次独立答错。':'先试一个小问题，看看是哪一步。'
    const actionable=!blocked&&(!!due||!waiting)
    queue.push({...base(z),mode,step,why,actionable,priority:due&&!blocked?0:actionable?g.strong?1:2:z.pending?3:4,
      at:z.at,stop:actionable?'完成这一步就可以停。':'今天不再追加同类练习。',strengthen:g.strong})
  }
  queue.sort((a,b)=>a.priority-b.priority||b.at-a.at)
  const focus=queue[0]??null
  const insights=reports.sort((a,b)=>b.at-a.at).map(v=>v.info)
  const insight=insights.find(v=>v.id===focus?.id&&v.index===focus.index)??insights[0]??null
  return {focus,exceptions,held,insight}
}
