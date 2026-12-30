import {readFileSync,statSync} from 'node:fs'
import {currentVerification} from './verification.mjs'
import {personalInventory} from './pool.mjs'
import {localDay} from '../tutor/policy.mjs'
import {hash,scoped} from '../db.mjs'
import {check} from '../validation.mjs'
import {verifyPair} from '../tutor/verify.mjs'
import {solveTopic} from './math.mjs'
import {marker,revisionOf} from './support.mjs'

export const roles=['diagnostic1','diagnostic2','example','transfer','review1','review2']
const labels={4:'小数位值',7:'绝对值'}
const valid=s=>typeof s==='string'&&s.trim().length>0&&s.length<=1500
const numericShape=s=>marker(s.replace(/[0-9０-９]+/gu,'#'))
export function mapping(grade,subject,prompt){
  const match=subject==='数学'&&solveTopic(prompt)
  return match&&match[0]===grade?'G'+grade+'-M1':null
}
export function pairFor(group,x,y){
  return {grade:group.grade,kind:'number',skill:labels[group.grade],prompt:x.prompt,answer:x.answer,
    repeat:{prompt:y.prompt,answer:y.answer}}
}
// Input comes from an operator-controlled file, never from a portal POST.
export function inspectGroup(group){
  const {grade,subject,topic,items}=group
  check(Number.isInteger(grade)&&grade>=1&&grade<=9&&['数学','语文','英语'].includes(subject)&&
    valid(topic)&&topic.startsWith('G'+grade+'-'+({数学:'M',语文:'C',英语:'E'})[subject])&&
    Array.isArray(items)&&items.length===roles.length,422,'题目位置不完整')
  const shapes=new Set(),forms=new Set()
  const ordered=roles.map(role=>{
    const x=items.find(x=>x.role===role)
    check(x&&[x.prompt,x.answer,x.reason,x.form,x.source].every(valid)&&[1,2,3].includes(x.difficulty)&&
      !shapes.has(numericShape(x.prompt))&&!forms.has(x.form),422,'缺少依据或与其他位置实质重复')
    shapes.add(numericShape(x.prompt));forms.add(x.form)
    if(subject==='数学'){
      const solved=solveTopic(x.prompt)
      check(solved&&mapping(grade,subject,x.prompt)===topic&&solved[1]===x.form&&solved[2]===x.answer&&
        !x.passage,422,'数学小点、表征或独立验算不符')
    }else{
      check(valid(x.passage)&&valid(x.quote)&&x.passage.includes(x.quote)&&valid(x.rubric)&&
        valid(x.distractors)&&!shapes.has(numericShape(x.passage)),422,'缺原文、证据句、评分依据、干扰原因或重复材料')
      shapes.add(numericShape(x.passage))
    }
    return {...x,marks:[marker(x.prompt),...(x.passage?[marker(x.passage)]:[])]}
  })
  if(subject==='数学')for(const i of [0,1])check(verifyPair(pairFor(group,ordered[i],ordered[i+4])),422,'正题与保留题验算失败')
  if(group.origin)check(/^[a-f0-9]{64}$/.test(group.origin),422,'原题映射版本不合法')
  const watermark=hash(JSON.stringify([grade,subject,topic,group.revision,group.origin??null,ordered]))
  return {...group,items:ordered,watermark}
}

export function releaseFor(c){
  if(c.studyGroups)return c.studyGroups
  const file=c.study?.release
  if(!file)return []
  try{
    if(statSync(file).size>4*1024*1024)return []
    const raw=JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))
    if(!Number.isSafeInteger(raw.generation)||raw.generation<1||!Array.isArray(raw.groups))return []
    const tag=hash(JSON.stringify(raw))
    const prev=(c.study.sourceConfig??c.study).last
    if(prev&&(raw.generation<prev.generation||raw.generation===prev.generation&&tag!==prev.tag))return []
    const cfg=c.study.sourceConfig??c.study
    cfg.last={generation:raw.generation,tag}
    const groups=[],history=new Set(),seen=new Set(),origins=new Set()
    for(const g of raw.groups){
      if(g.state==='active'){
        if(seen.has(g.topic))return []
        seen.add(g.topic)
      }
      if(!['active','history'].includes(g.state)||!valid(g.revision)||!valid(g.reviewer)||!valid(g.publisher)||!valid(g.license)||
          !Array.isArray(g.spaces)||!g.spaces.includes(c.space)||!Number.isSafeInteger(g.from)||g.from>c.now||
          !(g.until===null||Number.isSafeInteger(g.until)&&c.now<g.until))continue
      const checked=inspectGroup(g)
      if(checked.watermark===g.approvedHash){
        if(g.state==='history'){
          history.add(checked.watermark)
          continue
        }
        if(g.origin&&origins.has(g.origin))return []
        if(g.origin)origins.add(g.origin)
        if(!c.study.allowedCodes||c.study.allowedCodes.has(g.topic))groups.push(checked)
      }
    }
    c.studyHistory=history
    return groups
  }catch{return []}
}
export async function available(q,c,member,groups){
  const used=new Set((await q.all('SELECT mark FROM study.stock WHERE space=$1 AND student=$2',c.space,member.actor)).map(x=>x.mark))
  if(!groups.length)return []
  const tasks=await q.all('SELECT assigned_content(id) AS course FROM assignments WHERE space=$1 AND student=$2',c.space,member.actor)
  for(const {course} of tasks){
    for(const value of [course?.passage,...(course?.questions??[]).flatMap(x=>[x.prompt,x.alt?.prompt])])if(value)used.add(marker(value))
  }
  const extra=await q.all('SELECT entry FROM variants WHERE space=$1 AND student=$2',c.space,member.actor)
  for(const r of extra)if(r.entry.prompt)used.add(marker(r.entry.prompt))
  const result=groups.filter(g=>g.grade===member.grade).map(g=>({...g,items:g.items.filter(x=>!x.marks.some(m=>used.has(m)))}))
  return c.study?.personalized?personalInventory(q,c,member,result):result
}
export async function hold(q,c,student,items,allocation){
  for(const x of items)for(const mark of x.marks){
    const row=await q.one(`INSERT INTO study.stock VALUES($1,$2,$3,$4,false,$5)
      ON CONFLICT(space,student,mark) DO UPDATE SET allocation=excluded.allocation
      WHERE study.stock.allocation=excluded.allocation AND NOT study.stock.seen RETURNING mark`,
      c.space,student,mark,allocation,c.now)
    check(row,409,'题目已使用，请重新选择')
  }
}
export async function fallback(q,c,member,proposal){
  const item=proposal.task.questions[proposal.focus.index]
  const topic=mapping(member.grade,'数学',item.prompt)
  if(!topic)return
  const current=c.studyPacks.get(proposal.task.pack)
  if(!current||current.grade!==member.grade||current.questions[proposal.focus.index]?.prompt!==item.prompt)return
  const {epoch}=await q.one("SELECT max(id) AS epoch FROM audit WHERE space=$1 AND actor=$2 AND action LIKE 'grade.changed.%'",c.space,member.actor)
  return scoped(q,{...c,students:[member]},async()=>{
    const allowed=await q.one(`SELECT id,revision FROM study.lessons WHERE space=$1 AND student=$2 AND grade=$3 AND subject='数学'
      AND detail->>'topic'=$4 AND detail->>'pack'=$5 AND detail->>'mappedRevision'=$6`,
      c.space,member.actor,member.grade,topic,proposal.task.pack,revisionOf(current))
    if(!allowed)return
    const today=localDay(c.now)
    const pick=await q.one('SELECT selection,version FROM study.choices WHERE space=$1 AND student=$2 AND grade=$3 AND today=$4',
      c.space,member.actor,member.grade,today)
    if(pick&&(pick.selection.epoch!==epoch||pick.selection[allowed.id]!==allowed.revision))return
    const groups=await available(q,c,member,releaseFor(c))
    const g=groups.find(g=>g.topic===topic)
    if(!g)return
    for(const suffix of ['1','2']){
      const x=g.items.find(x=>x.role==='diagnostic'+suffix),y=g.items.find(x=>x.role==='review'+suffix)
      if(x&&y){
        const token=hash(JSON.stringify([proposal.token,g.watermark,suffix,allowed.revision,pick?.version,today,epoch]))
        return {...proposal,token,pair:pairFor(g,x,y),held:[x,y],proof:{topic,release:g.watermark}}
      }
    }
  })
}

// Enforce withdrawal on reads as well as new publication, including after a restart.
export function canUseLesson(c,course){
  if(course?.strand?.goal&&!currentVerification(c,course))return false
  if(!course?.lessonProof)return true
  const stamp=course.lessonProof.release
  return releaseFor(c).some(g=>g.watermark===stamp)||!!c.studyHistory?.has(stamp)
}

// Pin content grants to an increasing local generation, so a stale file cannot restore a withdrawal.
export async function readGrants(q,c){
  if(!c.study?.release)return
  const groups=releaseFor(c),history=c.studyHistory,last=(c.study.sourceConfig??c.study).last
  c.studyGroups=[]
  c.studyHistory=null
  if(!last)return
  const prior=await q.one('SELECT generation,tag FROM study.policy WHERE singleton')
  if(prior&&(last.generation<prior.generation||last.generation===prior.generation&&last.tag!==prior.tag))return
  if(!prior||last.generation>prior.generation){
    await q.run('INSERT INTO study.grant_versions VALUES($1,$2,$3)',last.generation,last.tag,c.now)
    await q.run(`INSERT INTO study.policy VALUES(true,$1,$2)
      ON CONFLICT(singleton) DO UPDATE SET generation=excluded.generation,tag=excluded.tag`,last.generation,last.tag)
  }
  c.studyGroups=groups
  c.studyHistory=history
}

// A historical grant permits reading the old assignment, never deriving a new exercise.
export function currentSource(c,course){
  if(course?.strand?.goal&&!currentVerification(c,course))return false
  if(!c.study?.personalized)return true
  if(course.pack&&c.catalog&&c.catalog.packs.get(course.pack)?.revision!==course.revision)return false
  return !course.lessonProof||releaseFor(c).some(g=>g.watermark===course.lessonProof.release)
}
