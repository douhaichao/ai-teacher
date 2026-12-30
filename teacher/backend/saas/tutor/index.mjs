import {active,check,uuid} from '../validation.mjs'
import {evidence,publicEvidence,target} from './evidence.mjs'
import {policy,settings,pulse,preferenceChanged,fields} from './policy.mjs'
import {prepare} from './publish.mjs'
import {report} from '../reports.mjs'
import {tutorCard} from './session.mjs'

export async function guidedReport(q,c,config,action,b){
  const member=c.students.find(u=>u.actor===b.student)
  if(!permitted(config,c)||!c.owner||!member||!target(member.grade))return report(q,c,b,action)
  if(action==='studyPreference'){
    const answer=await report(q,c,b,action)
    await preferenceChanged(q,c,member,answer.paused)
    return answer
  }
  const matches=(!b.subject||b.subject==='数学')&&(b.grade==null||b.grade===member.grade)
  if(!matches&&action==='report')return report(q,c,b,action)
  return report(q,c,b,action,await prepare(q,c,member,config))
}

export const permitted=(config,c)=>!!(config?.spaces instanceof Set&&config.spaces.has(c.space)&&c.period&&!c.demo&&c.kind==='family'&&c.catalog)
export async function tutorCall(q,c,config,action,b){
  check(permitted(config,c),404,'当前未开放辅导')
  active(c)
  const who=c.owner?uuid(b.student):c.actor
  check(c.owner||b.student==null||b.student===c.actor,404,'无法查看')
  const member=c.owner?c.students.find(u=>u.actor===who):{actor:c.actor,grade:c.grade}
  check(member,404,'无法查看')
  if(action==='tutorCard')return tutorCard(q,c,config,b)
  if(action==='tutorPulse')return pulse(q,c,b)
  if(action==='tutorSettings')return settings(q,c,member,b,await policy(q,c,member,config))
  if(action==='tutorEvidence'){
    check(c.owner)
    check(Object.keys(b).every(k=>k==='student'),422,'仅选择孩子')
    return publicEvidence(await evidence(q,c,member),c.now)
  }
  if(['tutorToday','tutorPreview','tutorPublish','tutorStart','tutorSkip'].includes(action)){
    const keys=c.owner?['student']:[]
    if(action!=='tutorToday')keys.push('version')
    if(action==='tutorPublish')keys.push('confirmed')
    fields(b,keys)
    const {view,pair,publish,skip}=await prepare(q,c,member,config)
    if(action==='tutorToday')return view
    if(action==='tutorSkip')return skip(b.version)
    if(action==='tutorPreview'){
      check(c.owner)
      check(pair&&b.version===view.version,409,'请查看最新计划')
      return {version:view.version,prompt:pair.prompt,answer:pair.answer}
    }
    if(action==='tutorPublish')check(c.owner&&b.confirmed===true)
    if(action==='tutorStart')check(!c.owner)
    return publish(b.version)
  }
  check(false,404,'未开放的辅导操作')
}
