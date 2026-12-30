import {methodFor,chooseMethod} from './method.mjs'
import {day} from '../db.mjs'
import {learnerPlan} from './profile.mjs'
import {ref} from './individual.mjs'
import {cardOn} from './rollout.mjs'
import {reservedDay} from './exam-guard.mjs'
import {active,check,text} from '../validation.mjs'
import {hash,scoped} from '../db.mjs'
import {localDay,fields} from '../tutor/policy.mjs'
import {task} from '../learning.mjs'
import {usageTime,settingsFor,tasksFor,obligations} from './paper.mjs'
import {budgetFor} from './time.mjs'
import {studySignals} from './personalized.mjs'
import {cardRevision,stepBranch,cardOf,branch,askCard} from './cards.mjs'
import {bindRound} from './rounds.mjs'
import {protectedWork} from './exam-guard.mjs'
import {guide} from './workshops.mjs'
import {dailyWords} from './words.mjs'
import {currentSource,releaseFor,available,hold,mapping} from './release.mjs'
import {marker} from './support.mjs'
import {assess,makeRule} from '../../practice/grading.mjs'

export const member=c=>({grade:c.grade,actor:c.actor})
export async function room(q,c){
  const m=member(c),p=await settingsFor(q,c,m)
  const {list}=await tasksFor(q,c,m)
  const due=obligations(list,c.now,await learnerPlan(q,c,c.actor))
  const scheduled=await reservedDay(q,c,m.actor,localDay(c.now))
  if(scheduled)due.push({seconds:scheduled.seconds})
  const time=budgetFor(p.minutes,await usageTime(q,c,m),due)
  return {p,time}
}
// Unclaimed extra work may never produce a second goal or consume closing time.
export async function lessonGuide(q,c,current,b){
  fields(b,['student','version','id','move','day','previous'])
  check(c.study?.individual&&!c.owner&&c.study.control?.live&&c.study.coaching,403,'自主辅导已暂停')
  check(!await protectedWork(q,c),423,'请先完成独立测评')
  const row=current.lessons.find(x=>x.id===b.id)
  check(row?.detail.workshop&&current.version===b.version,409,'已学范围已变化，请重新进入')
  const plan=await learnerPlan(q,c,c.actor)
  const {time}=await room(q,c)
  check(!plan.quiet&&!plan.exam&&time.left>=240,409,'今天先到这里，保留休息和订正时间。')
  return guide(q,c,row,b)
}
export async function transferGate(q,c){
  if(!c.study?.individual||c.owner)return ()=>true
  const {p,time}=await room(q,c),today=localDay(c.now)
  const plan=await learnerPlan(q,c,c.actor)
  if(c.study.control?.silent||plan.quiet||plan.exam||time.left<240)return ()=>false
  const taken=await q.all(`SELECT kind,state FROM study.coaching WHERE space=$1 AND student=$2 AND local_day=$3
    AND kind IN ('transfer','agenda','support')`,c.space,c.actor,today)
  return (task,index,progress)=>localDay(progress.at)===today&&
    !taken.some(r=>r.kind==='transfer'?r.state.task!==task||r.state.correction!==progress.correction||r.state.done:
      r.kind==='support'?p.daily:r.state.id!==task||r.state.index!==index)
}
export async function coachContext(q,c,b){
  const row=await task(q,c,b),x=row.course.questions[b.index],p=row.progress[b.index]
  check(row.grade_snapshot===c.grade&&typeof b.repeat==='boolean')
  check(currentSource(c,row.course),409,'材料已转为历史记录，请刷新')
  bindRound(c,b,x,p)
  const current=b.repeat?p?.retest:p,prev=current?.event??null
  check(prev===(b.previous??null),409,'作答已更新，请刷新')
  if(b.repeat)check(x.alt&&p?.due<=c.now&&!p.awaitingNew&&!p.verified,409,'复测已结束')
  const candidate=cardOf(row,b.index,b.repeat)
  const card=candidate&&cardOn(c,candidate.code)?candidate:null
  const key=String(b.index)+(b.repeat?'/'+p.due:'')
  const saved=row.progress.tutorHints?.[key]
  const target=hash(JSON.stringify([c.grade,row.course.subject,mapping(c.grade,row.course.subject,x.prompt)??x.skill]))
  return {row,x,p,card,saved,key,prev,current,target}
}
export async function signalFor(q,c,target){
  if(!c.study.personalized)return
  const m=member(c),{list}=await tasksFor(q,c,m)
  const signal=(await studySignals(q,c,m,list)).get(target)
  if(c.study.individual){
    const plan=await learnerPlan(q,c,c.actor)
    if(c.study.control?.silent||plan.quiet||plan.exam||plan.groups.get(target)?.stopped)return {...signal,stopped:true}
    const pref=await methodFor(q,c,m,await settingsFor(q,c,m))
    if(pref)return {...signal,preference:pref,version:hash(JSON.stringify([signal?.version,pref.version]))}
  }
  return signal
}
export async function stoppedToday(q,c,target){
  const rows=await q.all(`SELECT entry FROM evidence WHERE space=$1 AND student=$2 AND created>=$3 AND entry->>'target'=$4
    AND entry->>'action'='submit' AND entry->>'result' IN ('incorrect','correct') ORDER BY seq DESC LIMIT 2`,
    c.space,c.actor,localDay(c.now)*86400000-28800000,target)
  return rows.length===2&&rows.every(r=>r.entry.result==='incorrect')
}
export async function coachCall(q,c,action,b){
  active(c)
  check(c.study?.coaching&&!c.owner&&!c.demo)
  const paused=await q.one('SELECT paused FROM study_preferences WHERE space=$1 AND student=$2',c.space,c.actor)
  check(!paused?.paused,409,'辅导已暂停，可以继续原作业')
  const today=localDay(c.now),m=member(c)
  return scoped(q,c,async()=>{
    const {p:policy,time}=await room(q,c)
    if(c.study.individual)time.left=Math.max(0,time.left-120)
    if(action==='coachWords'||action==='coachWordDone'){
      fields(b,action==='coachWords'?[]:['index','today'])
      check(policy.words&&c.kind==='family')
      const target='words/'+c.grade
      const get=()=>q.one(`SELECT state FROM study.coaching WHERE space=$1 AND student=$2 AND target=$3 AND kind='words' AND local_day=$4`,c.space,c.actor,target,today)
      let row=await get()
      if(!row){
        const last=await q.one(`SELECT state FROM study.coaching WHERE space=$1 AND student=$2 AND target=$3 AND kind='words' ORDER BY local_day DESC LIMIT 1`,c.space,c.actor,target)
        const start=last?(last.state.start+last.state.done)%20:0
        row={state:{start,done:0,limit:Math.min(10,Math.floor(time.left/60))}}
        if(row.state.limit)await q.run("INSERT INTO study.coaching VALUES($1,$2,$3,$4,'words',$5,$6)",c.space,c.actor,target,today,JSON.stringify(row.state),c.now)
      }
      const v=row.state
      if(action==='coachWordDone'){
        check(b.today===today&&Number.isInteger(b.index)&&b.index>=0&&b.index<=v.done&&b.index<v.limit,409,'请重新开始今天的词表')
        if(b.index===v.done){
          v.done++
          await q.run("UPDATE study.coaching SET state=$5,updated=$6 WHERE space=$1 AND student=$2 AND target=$3 AND local_day=$4 AND kind='words'",c.space,c.actor,target,today,JSON.stringify(v),c.now)
        }
      }
      const capacity=Math.min(v.limit-v.done,Math.floor(time.left/60))
      return {today,index:v.done,remaining:capacity,audio:policy.audio,entry:capacity?dailyWords(v.start+v.done,1)[0]:null}
    }
    const transfer=action==='coachTransfer',change=action==='coachChange'&&c.study.personalized
    fields(b,['id','index','repeat','previous','round','request',...(transfer?['answer']:['choice','quote','link'])])
    const ctx=await coachContext(q,c,b)
    const {row,card,current,saved,prev,target}=ctx
    const signal=await signalFor(q,c,target)
    if(transfer){
      if(c.study.individual){
        const entry=(await learnerPlan(q,c,c.actor)).byRef.get(ref(row.id,b.index))
        check(entry&&!entry.gate&&!entry.g.stopped&&localDay(current?.at)===today,409,'本轮已经结束，请查看学习进度')
      }
      if(c.study.personalized)check(current?.trouble&&current?.correction&&!current.verified&&!current.lastReview&&current.due>c.now&&!row.course.practiceOnly,409,'请先完成订正，复测到期后不再加练')
      check(!b.repeat&&current?.result==='correct'&&card&&row.course.subject==='数学'&&time.left>=120,409,'今天可以先结束')
      check(!(c.study.personalized?signal?.stopped:await stoppedToday(q,c,target)),409,'今天先休息，明天再试')
      const args=[c.space,c.actor,target,today]
      const record=await q.one("SELECT state FROM study.coaching WHERE space=$1 AND student=$2 AND target=$3 AND local_day=$4 AND kind='transfer'",...args)
      const groups=releaseFor(c)
      const g=groups.find(g=>g.topic===card.code)
      check(g&&(!record||record.state.grant===g.watermark),409,'暂无合适的新情境')
      const v=g.items.find(v=>v.role==='transfer')
      if(!record){
        if(c.study.individual)check((await transferGate(q,c))(row.id,b.index,current),409,'今天已经练过一步，先休息吧')
        check(!b.answer)
        if(c.study.personalized){
          const prior=await q.one("SELECT 1 FROM study.coaching WHERE space=$1 AND student=$2 AND target=$3 AND kind='transfer' AND state->>'correction'=$4",c.space,c.actor,target,current.correction)
          check(!prior&&!signal?.held,409,'本次订正已练过，等待复测')
        }
        const [pool]=await available(q,c,m,[g])
        check(pool.items.some(x=>x.role==='transfer'),409,'这一题已经见过')
        await hold(q,c,c.actor,[v],row.id+'/transfer')
        await q.run("INSERT INTO study.coaching VALUES($1,$2,$3,$4,'transfer',$5,$6)",...args,JSON.stringify({grant:g.watermark,task:row.id,correction:current.correction}),c.now)
      }else{
        check(record.state.task===row.id&&(!c.study.personalized||record.state.correction===current.correction),409,'今天已安排过同一考点')
        if(record.state.done)return record.state.done
        if(b.answer){
          const verdict=assess(text(b.answer,48),makeRule({kind:'number',answer:v.answer}))
          check(verdict.result!=='needs_review',422,'请检查数字格式')
          const done={result:verdict.result,reason:v.reason}
          await q.run("UPDATE study.coaching SET state=$5,updated=$6 WHERE space=$1 AND student=$2 AND target=$3 AND local_day=$4 AND kind='transfer'",...args,JSON.stringify({...record.state,done}),c.now)
          return done
        }
      }
      return {prompt:v.prompt}
    }
    check((action==='coachReply'||change)&&card&&saved?.previous===prev&&saved.assisted&&(!current||current.result==='incorrect'),409,'先打开一步提示')
    if(c.study.personalized){
      check(saved.version===cardRevision&&saved.proof===(signal?.version??null)&&saved.code===card.code,409,'学习记录已更新，请重新打开提示')
      check(!signal?.stopped&&time.usedMs<time.minutes*60000,409,'今天先到这里')
    }
    if(saved.reply&&(!change||saved.reply.changed))return saved.reply
    if(change)check(saved.reply?.canChange,409,'请先回答小问题')
    else check(Number.isInteger(b.choice)&&[-1,0,1].includes(b.choice))
    check(b.quote==null||typeof b.quote==='string'&&b.quote.length<=150)
    check(b.link==null||typeof b.link==='string'&&b.link.length<=150)
    const stop=!c.study.personalized&&(await stoppedToday(q,c,target)||time.usedMs>=time.minutes*60000)
    let reply=c.study.personalized?stepBranch(card,b.choice,b.quote,b.link,row.course.passage,c.study.individual?null:signal?.switchFrom,change):
      branch(card,b.choice,b.quote,b.link,row.course.passage)
    if(c.study.individual&&change&&saved.reply.columns){
      reply={...stepBranch(card,-1,null,null,null,null),changed:true,canChange:false}
    }else if(c.study.individual&&!change&&reply.canChange){
      const alt=stepBranch(card,-1,null,null,null,null,true)
      const g=(await learnerPlan(q,c,c.actor)).byRef.get(ref(row.id,b.index))?.g
      const events=g?.events.filter(e=>e.point.current&&e.at>=c.now-30*day).map(e=>({
        ...e,fresh:e.real,mark:e.point.mark
      }))
      const preference=signal?.preference
      const pick=chooseMethod({events,switchFrom:signal?.switchFrom},reply.action,alt.action,
        preference?.subject===row.course.subject?preference.method:null)
      if(pick)reply={...(pick.columns?alt:reply),changed:false,why:pick.why,canChange:true}
    }
    if(stop)reply.stop='今天先到这里，已交的答案会保留。'
    saved.reply=reply;saved.result=reply.action===card.actions[0]?'supports':'uncertain'
    if(c.study.personalized&&!b.repeat&&prev){
      // A diagnostic reply can contradict our hypothesis even before the original is retried.
      const probe={task:row.id,index:b.index,previous:prev,teaching:reply.action,response:saved.result,version:saved.version}
      await q.run(`INSERT INTO study.coaching VALUES($1,$2,$3,$4,'probe',$5,$6)
        ON CONFLICT(space,student,target,local_day,kind) DO UPDATE SET state=excluded.state,updated=excluded.updated`,
        c.space,c.actor,target,today,JSON.stringify(probe),c.now)
    }
    if(!change)saved.choice=b.choice
    saved.code=card.code
    if(change||saved.path&&saved.path!=='local')saved.mixed=true
    saved.path='local'
    if(c.study.allowModel&&policy.model.includes(row.course.subject)&&!stop&&row.course.pack&&
       (!c.study.personalized||reply.canChange&&!reply.why&&!change&&time.left>=5&&card.code.startsWith('G'+c.grade+'-'))){
      saved.consent=policy.revision
      reply.suggest=true
    }
    await q.run('UPDATE assignments SET progress=$1 WHERE space=$2 AND student=$3 AND id=$4',JSON.stringify(row.progress),c.space,c.actor,row.id)
    return reply
  })
}
export async function beginCard(q,c,row,b,result){
  if(!c.study.coaching||c.coachPaused||!currentSource(c,row.course))return result
  const candidate=cardOf(row,b.index,b.repeat)
  const card=candidate&&cardOn(c,candidate.code)?candidate:null
  if(!card)return result
  const p=row.progress[b.index],key=String(b.index)+(b.repeat?'/'+p.due:'')
  const saved=row.progress.tutorHints[key]
  if(!c.study.personalized&&saved.reply&&!saved.version)return {...result,reply:saved.reply}
  if(!c.study.personalized&&saved.version){
    delete saved.reply;delete saved.version;delete saved.proof
  }
  const {p:policy,time}=await room(q,c)
  const x=row.course.questions[b.index]
  const goal=hash(JSON.stringify([c.grade,row.course.subject,mapping(c.grade,row.course.subject,x.prompt)??x.skill]))
  const signal=await signalFor(q,c,goal)
  if(time.usedMs>=policy.minutes*60000||(c.study.personalized?signal?.stopped:await stoppedToday(q,c,goal)))return {...result,text:'今天先到这里。已交的答案会保留，可以请成人帮忙。'}
  if(c.study.personalized){
    const proof=signal?.version??null
    if(saved.version===cardRevision&&saved.code===card.code&&saved.proof===proof&&saved.reply)return {...result,reply:saved.reply}
    delete saved.reply;delete saved.result
    Object.assign(saved,{version:cardRevision,proof,code:card.code})
  }
  const shown=askCard(card)
  if(c.study.personalized)shown.step=true
  await q.run(`INSERT INTO study.stock VALUES($1,$2,$3,'example',true,$4) ON CONFLICT(space,student,mark) DO UPDATE SET seen=true`,
    c.space,c.actor,marker(shown.ask),c.now)
  return {...result,card:shown}
}
