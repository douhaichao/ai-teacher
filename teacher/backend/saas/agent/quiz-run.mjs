import {localFields,profileFields} from './learner-profile.mjs'
import {hasReserve,reserveItems} from './quiz-reserve.mjs'
import {hash,id} from '../db.mjs'
import {check,uuid} from '../validation.mjs'
import {protectedWork} from '../study/exam-guard.mjs'
import {calendar,setRegion,suggestGrade} from './quiz-calendar.mjs'
import {requestOptions,studySources} from './quiz-sources.mjs'
import {quizJob,screenQuiz,quizItems} from './quiz-items.mjs'
import {dailyMix} from './quiz-mix.mjs'
import {judgeJob,decodeVariants} from './variant-check.mjs'
import {ask,charge} from './paper-ai.mjs'
import {pair,stock,policy,outline} from './paper-plan.mjs'

import {areaFor as place,localScope,unitNumber} from './teaching-mode.mjs'
const memory=async(q,c)=>Number((await q.one('SELECT cleared FROM family_tutor_profile WHERE space=$1 AND student=$2 AND grade=$3',...pair(c),c.grade))?.cleared??0)
const enabled=(c,rules)=>c.solo?rules.scan:rules.quiz
const version=(c,cal,area,rules,cleared)=>hash(JSON.stringify([c.space,c.actor,c.grade,cal.today,area.revision,rules.scanRevision,c.period?.ordered,cleared]))
const priorRun=(q,c,today)=>q.one('SELECT state,sheet,grade,created,request FROM family_quiz_runs WHERE space=$1 AND student=$2 AND today=$3',...pair(c),today)

export async function quizAgenda(q,c,connected){
  const area=await place(q,c),cal=calendar(c.now,area)
  const row=await priorRun(q,c,cal.today)
  const rules=await policy(q,c)
  const ok=connected&&enabled(c,rules)
  const history=ok?await studySources(q,c,cal,await memory(q,c)):[]
  const state=!row?'new':row.grade!==c.grade?'other':row.state==='ready'?'ready':
    row.state==='failed'||c.now-Number(row.created)>160000?'failed':'busy'
  // Bind the short-lived unit selection to this learner's school, grade and term.
  const progressSlot=area.school?hash(JSON.stringify([c.space,c.actor,c.grade,area,cal.firstDay,cal.month])):''
  return {suggestedGrade:suggestGrade(c.now,c.grade,c.grade_confirmed),city:area.city,district:area.district,province:area.province,school:area.school,progressSlot,calendar:cal,allowed:ok,connected,
    count:history.length,state,localPack:!!(ok&&state==='failed'&&row.state==='failed'&&hasReserve(c.grade,cal)),...(state==='ready'?{sheet:row.sheet}:{})}
}
export async function updateRegion(q,c,b){
  check(b.grade===c.grade,409,'学习年级已切换，请刷新。')
  const area=await setRegion(q,c,b)
  if(b.province!==undefined||b.school!==undefined){
    check((!c.solo||!c.permissions)&&typeof b.province==='string',422,'请从学习中心更新档案。')
    if(b.school===undefined){
      const {province}=profileFields(b)
      await q.run('UPDATE family_quiz_region SET local_province=$3 WHERE space=$1 AND student=$2',...pair(c),province)
    }else{
      check(!c.solo,422,'请从学习中心更新学校。')
      await localFields(q,c,b)
    }
  }
  await q.audit(c,'agent.region.updated',c.actor)
  return area
}

async function checkSession(q,c,lock,b,genericOnly){
  check(!lock&&!c.owner&&c.period&&!c.demo&&!await protectedWork(q,c),423,'请先完成独立测评。')
  const area=await place(q,c),rules=await policy(q,c),cleared=genericOnly?0:await memory(q,c)
  check(enabled(c,rules),403,'请检查家庭教师和 AI 出题授权。')
  const settings=requestOptions(b),cal=calendar(c.now,area,settings.prompt,b.stage)
  check(c.grade===b.grade&&cal.today===b.today,409,'日期或年级已变化，重新查看今天的安排。')
  const tag=version(c,cal,area,rules,cleared)
  return {tag,cal,settings:{...settings,scopeHint:localScope(area,cal,unitNumber(b.unit))},cleared}
}
function desiredCount(cal,prompt){
  const word=prompt.match(/([一二两三四五六七八九十百\d]+)\s*(?:道|个)?(?:语文|数学|英语)?(?:选择|单项选择|单选)?题(?!型)/)?.[1]
  check(!word||/^[一二两三四五1-5]$/.test(word),422,'每日小测支持 1 至 5 题，请调整题数。')
  return !word?cal.count:Number(word)||'一二三四五'.indexOf(word.replace('两','二'))+1
}
async function publish(q,c,ctx,items,localPack=false){
  const sheet=id(),mode=items.length===1?'one':'mini'
  const quiz={stage:ctx.cal.stage,label:ctx.cal.label,term:ctx.cal.term,requested:ctx.count,...(localPack?{localPack:true}:{}),
    linked:items.filter(t=>t.fromChat).length,month:ctx.cal.month,
    ...(ctx.mix?{mix:{review:items.filter(t=>t.quizRole==='review').length,explore:items.filter(t=>t.quizRole==='explore').length}}:{})}
  const snapshot={index:0,items,answers:items.map(()=>({})),outline:{...outline({mode},items),...(ctx.mix?{minutes:Math.ceil(ctx.cal.minutes*items.length/ctx.cal.count)}:{}),quiz}}
  await q.run(`INSERT INTO family_sheets(space,student,id,grade,today,opened,state,formal,snapshot)
    VALUES($1,$2,$3,$4,$5,$6,'open',false,$7)`,...pair(c),sheet,c.grade,ctx.cal.today,c.now,JSON.stringify(snapshot))
  const saved=await q.run("UPDATE family_quiz_runs SET state='ready',sheet=$2 WHERE request=$1 AND state=$3 AND sheet IS NULL",ctx.request,sheet,localPack?'failed':'checking')
  check(saved.affectedRows===1,409)
  await q.audit(c,localPack?'agent.quiz.reserve_after_failure':'agent.quiz.ready',sheet)
  return sheet
}
export async function createQuiz({db,tx,readQuota,send,reserve,genericOnly=false,difficulty},b){
  check(typeof send==='function',503,'暂时无法连接出题老师。')
  const request=uuid(b.request)
  const localPack=b.localPack===true
  const keys=localPack?['request','grade','today','localPack']:['request','prompt','subject','stage','grade','today','unit']
  check(Object.keys(b).every(k=>keys.includes(k)),422,'请从每日小测开始。')
  const rule=reserve?null:await readQuota()
  check(reserve||rule,503,'暂时无法读取额度。')
  const allocate=(q,c,rule,body)=>reserve?reserve(q,c,body,request,Buffer.byteLength(JSON.stringify(body))+256):charge(q,c,rule,body,request)
  const ctx=await tx(async(q,c,lock)=>{
    const {tag,cal,settings,cleared}=await checkSession(q,c,lock,b,genericOnly)
    const run=await priorRun(q,c,cal.today)
    if(run){
      check(run.grade===c.grade,409,'今天已在其他年级安排过小测。')
      if(run.state==='ready')return {existing:run.sheet}
      if(!localPack)check(false,409,run.state==='failed'?'本轮小测未通过，今天不重复扣费。':'今天的小测已在准备中，请稍后查看。')
    }
    if(localPack)check(run?.state==='failed'&&hasReserve(c.grade,cal),409,'当前没有可用的备用小测。')
    const {list,recall}=genericOnly?{list:[],recall:{tracks:[]}}:await stock(q,c)
    if(genericOnly)check(!await q.one("SELECT 1 FROM family_sheets WHERE space=$1 AND student=$2 AND state IN ('open','paused')",...pair(c)),409,'请先完成已安排的练习。')
    check(!list.some(x=>x.state==='open'||x.state==='paused'&&(x.formal||x.snapshot.outline?.quiz&&(!c.localFamily||x.today>=cal.today))),409,'请先暂停当前练习或完成上次的小测。')
    const sources=localPack||genericOnly?[]:await studySources(q,c,cal,cleared)
    check(!cal.todayOnly||sources.length,422,'今天还没有可用的学习对话，先和老师聊聊今天学了什么吧。')
    const blocked=recall.tracks.filter(t=>['waiting','mastered','retest'].includes(t.phase)).map(x=>x.subject+' · '+x.name)
    const prior=list.filter(x=>x.state!=='void'&&Number(x.opened)>cleared).flatMap(x=>x.snapshot.items.filter(t=>t.quiz).map(t=>t.prompt))
    const ctx={...settings,difficulty,tag,cal,grade:c.grade,request,count:desiredCount(cal,settings.prompt),sources,blocked,prior}
    if(!genericOnly&&!localPack&&cal.stage==='daily'&&!cal.todayOnly){
      ctx.mix=dailyMix(ctx,recall)
      const weak=ctx.mix?.weak??recall.tracks
        .filter(t=>t.phase==='practice'&&!t.pending&&(settings.subject==='自动'||settings.subject===t.subject))
        .sort((a,b)=>b.misses-a.misses||b.lastMiss-a.lastMiss).slice(0,4)
      ctx.weak=weak.map(t=>({学科:t.subject,考点:t.name,近期失分次数:t.misses}))
      // Discard near copies locally. Scan text and student answers stay out of the request.
      ctx.seenPrompts=recall.rows.filter(e=>e.prompt&&!e.quiz).map(e=>e.prompt)
    }
    if(localPack){
      ctx.request=run.request
      const items=reserveItems(ctx)
      check(items.length,409,'这套题已经练过或包含暂停的考点。')
      return {existing:await publish(q,c,ctx,items,true)}
    }
    const claim=await q.one(`INSERT INTO family_quiz_runs(space,student,today,grade,request,created,state)
      VALUES($1,$2,$3,$4,$5,$6,'writing') ON CONFLICT DO NOTHING RETURNING request`,...pair(c),cal.today,c.grade,request,c.now)
    check(claim,409,'已收到本次请求，请稍后查看。')
    return {...ctx,job:await allocate(q,c,rule,quizJob(ctx))}
  })
  if(ctx.existing)return ctx.existing
  const validate=async(q,c,lock)=>{
    check((await checkSession(q,c,lock,b,genericOnly)).tag===ctx.tag,409,'学习信息或授权已变化，已停止出题。')
    check(!await q.one("SELECT 1 FROM family_sheets WHERE space=$1 AND student=$2 AND (state='open' OR grade=$3 AND state='paused' AND (formal OR snapshot->'outline'->'quiz' IS NOT NULL AND (NOT $4::boolean OR today>=$5)))",...pair(c),c.grade,!!c.localFamily,ctx.cal.today),409,'已有进行中的练习，请先完成。')
    if(reserve)check((await q.one('SELECT enabled FROM solo_policy WHERE singleton')).enabled,403,'AI 服务暂时关闭。')
  }
  try{
    const written=await ask(db,send,ctx.job,decodeVariants)
    check(written,502,'命题服务中断，已停止后续请求。')
    const rows=screenQuiz(ctx,written)
    check(rows.length,422,'这批题未通过初筛，今天不重复扣费。')
    const rule2=reserve?null:await readQuota()
    check(reserve||rule2,503,'无法核对验题额度。')
    const job=await tx(async(q,c,lock)=>{
      await validate(q,c,lock)
      const changed=await q.run("UPDATE family_quiz_runs SET state='checking' WHERE request=$1 AND state='writing'",request)
      check(changed.affectedRows===1,409)
      return allocate(q,c,rule2,judgeJob(c.grade,rows,ctx.mix?.avoid))
    })
    const reviews=await ask(db,send,job,decodeVariants)
    check(reviews,502,'验题服务中断，没有发布本次题目。')
    const items=quizItems(ctx,rows,reviews)
    check(items.length,422,'未筛出符合复习范围且通过验题的题目，已保留原来的学习进度。')
    return await tx(async(q,c,lock)=>{
      await validate(q,c,lock)
      return publish(q,c,ctx,items)

    })
  }catch(e){
    await db.tx(q=>q.run("UPDATE family_quiz_runs SET state='failed' WHERE request=$1 AND state IN ('writing','checking')",request))
    throw e
  }
}
