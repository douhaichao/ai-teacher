import {hash,id,scoped} from '../db.mjs'
import {active,check,uuid} from '../validation.mjs'
import {context} from '../access.mjs'
import {learn,task} from '../learning.mjs'
import {currentSource} from '../study/release.mjs'
import {bindRound} from '../study/rounds.mjs'
import {taskPlan,teach} from './teaching.mjs'

const changed='原题或学习进度已变化，请返回作业重新打开。'
const expired='本次提示已过期，请返回原题。'
const subjectCode={'语文':'chinese','数学':'math','英语':'english'}

// Retain an opaque, short-lived link. A server restart loses no evidence and
// deliberately invalidates the link. No copy of a worksheet or its answer key.
export function questionLinks(app,clock,protectedWork){
  const entries=new Map()
  async function configure(q,c){
    await app.studyCatalog(q,c)
    check(c.study&&!c.owner,403)
    c.coachPaused=!!(await q.one('SELECT paused FROM study_preferences WHERE space=$1 AND student=$2',c.space,c.actor))?.paused
  }
  async function inspect(q,c,b){
    return scoped(q,c,async()=>{
      const row=await task(q,c,b)
      const item=row.course.questions[b.index],p=row.progress[b.index]
      const last=b.repeat?p?.retest:p,slot=String(b.index)+(b.repeat?'/'+p?.due:'')
      const help=row.progress.tutorHints?.[slot]
      check(row.student===c.actor&&row.grade_snapshot===c.grade&&currentSource(c,row.course),409,changed)
      check(help?.assisted&&help.previous===(b.previous??null)&&(last?.event??null)===help.previous&&
        (!last||last.result==='incorrect'),409,changed)
      if(b.repeat){
        bindRound(c,b,item,p)
        check(item.alt&&!item.reviewGate&&p?.due<=c.now&&!p.verified,409,changed)
      }
      const strand=row.course.strand
      let example
      if(strand){
        const topic=c.study.gradeBank?.()?.topics.get(strand.id)
        const policy=(await q.one('SELECT policy FROM study.grade_scope WHERE space=$1 AND student=$2 AND grade=$3',c.space,c.actor,c.grade))?.policy
        check(topic?.revision===strand.revision&&policy?.approved?.[strand.id]===strand.revision&&
          policy.epoch===(c.study.epochs?.get(c.actor)??null),409,changed)
        const separate=topic.verification?.example
        if(separate&&strand.goal)example=separate.prompt+' '+separate.explanation
      }
      const subject=subjectCode[row.course.subject]||'general'
      const prompt=b.repeat?item.alt.prompt:item.prompt
      const version=hash(JSON.stringify([row.bundle,c.grade,c.study.epochs?.get(c.actor),row.course.revision,
        strand?.revision,item.round,help.at,p?.event,p?.due,prompt,c.study.control?.revision,c.coachPaused]))
      return {version,subject,graded:!!strand,example,topic:strand?.goal?(c.grade===4?'units':'absolute'):taskPlan(subject,prompt,item.skill,help.code)}
    })
  }
  async function step(b,auth){
    const packet={id:uuid(b.id),index:b.index,repeat:b.repeat,previous:b.previous??null,round:b.round,request:b.request}
    if(b.request!==undefined)uuid(b.request)
    // Refreshing the form rotates its request id, but it is still the same attempt.
    const fingerprint=hash(JSON.stringify([packet.id,packet.index,packet.repeat,packet.previous,packet.round]))
    const now=clock()
    for(const [key,h] of entries)if(h.expires<=now)entries.delete(key)
    const result=await app.db.tx(async q=>{
      const c=await context(q,auth.sid,now,auth.stamp,false)
      active(c)
      await configure(q,c)
      // An explicit hint can convert its own exposed review to assisted practice.
      // Never change a different locked task, or an open independent paper.
      if(!packet.repeat)check(!await protectedWork(q,c),423,'请先完成独立测评。')
      const current=[...entries.values()].filter(h=>h.stamp===c.stamp&&h.actor===c.actor&&h.space===c.space)
      if(packet.request)check(!current.some(h=>h.packet.request===packet.request&&h.fingerprint!==fingerprint),409,'提问内容已变化，请重新打开原题。')
      const existing=current.find(h=>h.fingerprint===fingerprint)
      if(existing){
        check(!await protectedWork(q,c),423)
        const info=await inspect(q,c,packet)
        if(existing.version===info.version)return existing
        entries.delete(existing.hintId)
      }
      const value=await learn(q,c,'stepHint',packet)
      check(!await protectedWork(q,c),423,'请先完成独立测评。')
      const info=await inspect(q,c,packet)
      const paused=!!(c.coachPaused||c.study.control?.silent||value.text?.startsWith('今天先到这里'))
      // Keep authored graded hints and any active coaching card unchanged.
      if(!paused&&!info.graded&&info.topic&&!value.card&&!value.reply){
        value.text=teach({question:'',subject:info.subject,origin:info}).reply
      }
      await app.rememberShown(q,c,value.card?.ask||value.reply?.text||value.text)
      return {...info,packet,fingerprint,stamp:c.stamp,space:c.space,actor:c.actor,
        hintId:id(),text:value.card?.ask||value.reply?.text||value.text||'',value,
        expires:now+15*60000,paused}
    })
    if(entries.size>=512&&!entries.has(result.hintId))entries.delete(entries.keys().next().value)
    entries.set(result.hintId,result)
    return {...result.value,hintId:result.hintId,subject:result.subject,continuation:!result.paused}
  }
  async function resolve(q,c,hintId){
    const h=entries.get(uuid(hintId))
    check(h&&h.stamp===c.stamp&&h.space===c.space&&h.actor===c.actor&&h.expires>clock(),404,expired)
    await configure(q,c)
    const info=await inspect(q,c,h.packet)
    check(info.version===h.version,409,changed)
    return h
  }
  return {step,resolve,remove:key=>entries.delete(key),clear:()=>entries.clear()}
}
