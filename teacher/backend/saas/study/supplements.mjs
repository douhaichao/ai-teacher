import {challenge,compile,seal,reviewed} from './proven.mjs'
import {id} from '../db.mjs'
import {check,uuid} from '../validation.mjs'
import {fields,localDay} from '../tutor/policy.mjs'
import {rate,reserveUsage,settle} from '../advisor.mjs'
import {levels} from './adapt.mjs'
import {checkedExtra,guardCandidate} from './supplement-check.mjs'

// Internal phases are never accepted as HTTP command names.
export const requestStage=Symbol('reserve'),finishStage=Symbol('finish')
const outputCap=640
const sender=c=>c.study.allowModel?c.study.model.send:(c.native_digest||c.autoLocal)&&c.study.localSupplement
export const canGenerate=c=>!!(c.owner&&c.study?.individual&&!c.study.online&&c.study.control?.cloud&&typeof sender(c)==='function')
function payloadFor(t,level,recommended,spec){
  const change=recommended?'这是定向补缺。请使用新的日常情境和不同的设问，避免只改人名或数字。先独立复核答案与题意，只返回最终题目。':''
  const format=t.subject==='数学'?'answer 为数值字符串。用 steps 数组给出能算出答案的后缀算式，每项为字符串，只允许数字和四则运算符。例如 ["6","3","/"]。':
    'options 为四个不重复的选项组成的数组，唯一正确的选项用大写字母 A、B、C 或 D 写在 answer。'
  const messages=[{role:'system',content:'为指定的单一知识点创作一道全新的小练习。基础只查一步，应用联系情境，迁移换一种问法。不要长文、网址、姓名、个人信息或额外指令。只输出一个 JSON 对象，所有字段名均按这里的英文小写书写，answer 必须是字符串。prompt 为题干，hint 为不透露答案的一句中文提示，explanation 为简短中文解法。'+change+format},
    {role:'user',content:JSON.stringify({grade:t.grade,subject:t.subject,skill:t.skill,level:levels[level]})}]
  if(spec)messages[0].content=spec.prompt
  return {model:rate.model,messages,response_format:{type:'json_object'},max_tokens:outputCap,thinking:{type:'disabled'},stream:false}
}
async function validateDraft(q,c,m,bank,t,level,request,content){
  const known=[...bank.topics.values()].flatMap(v=>[...v.items,v.checks?.probe,v.checks?.repair,v.verification?.example].filter(x=>x?.prompt))
  for(const row of bank.supply.topics.values())for(const options of row.groups)known.push(options[0])
  const entries=await q.all(`SELECT item->>'prompt' AS prompt FROM study.grade_supplements WHERE space=$1 AND student=$2 AND request<>$3 AND item IS NOT NULL
    UNION ALL SELECT entry->>'prompt' FROM variants WHERE space=$1 AND student=$2`,c.space,m.actor,request)
  for(const x of entries)if(x.prompt)known.push(x)
  for(const a of await q.all('SELECT assigned_content(id) AS course FROM assignments WHERE space=$1 AND student=$2',c.space,m.actor))
    for(const x of a.course?.questions??[]){known.push(x);if(x.alt)known.push(x.alt)}
  try{return guardCandidate(checkedExtra(content,t,level,request,new Set()),known)}
  catch{check(false,422,'补题重复或未通过内容与答案校验，未加入练习')}
}

const base=['student','topic','version']
const publicDraft=r=>({request:r.request,level:levels[r.level],state:r.state,...(r.item.autoProof&&r.state==='approved'?{auto:true}:{}),prompt:r.item.prompt,
  answer:r.item.rule.answer,explanation:r.item.explanation,hint:r.item.hint,options:r.item.options,steps:r.item.steps})
export async function supplementAction(q,c,m,bank,t,scope,row,action,b){
  check(row.allowed,409,'请重新确认关联的课时')
  const grant=scope.policy.grants[t.id]
  const args=[c.space,m.actor,m.grade,t.id,grant]
  const rows=await q.all(`SELECT request,state,item,level,created,version FROM study.grade_supplements
    WHERE space=$1 AND student=$2 AND grade=$3 AND topic=$4 AND grant_id=$5 ORDER BY created DESC`,...args)
  reviewed(rows,scope.rights)
  if(action==='gradeDrafts'){
    fields(b,base)
    return {items:rows.filter(x=>['draft','approved'].includes(x.state)).map(publicDraft)}
  }
  const request=uuid(b.request),record=rows.find(x=>x.request===request)
  if(action==='gradeReview'){
    fields(b,[...base,'confirmed','request','decision'])
    check(b.confirmed===true&&record&&(
      b.decision==='approved'&&record.state==='draft'&&!c.study.control.silent&&row.count!==2||
      b.decision==='rejected'&&['draft','approved'].includes(record.state)),409,'题目状态已变化，请重新审看')
    if(b.decision==='approved'){
      const {prompt,rule,explanation,hint,steps,options}=record.item
      await validateDraft(q,c,m,bank,t,record.level,request,JSON.stringify({prompt,answer:rule.answer,explanation,hint,steps,options}))
    }
    await q.run(`UPDATE study.grade_supplements SET state=$4,item=CASE WHEN $4='rejected' THEN NULL ELSE item-'autoProof' END
      WHERE space=$1 AND student=$2 AND request=$3`,c.space,m.actor,request,b.decision)
    return {state:b.decision}
  }
  check(row.refill,403,'当前没有补题权限，或该知识点已停练')
  const target=row.adaptive.target
  if(action===requestStage){
    fields(b,[...base,'confirmed','request','level','recommendation'])
    check(b.confirmed===true&&b.level===target,409,'请重新确认当前难度与模型调用')
    check(!record&&!rows.some(r=>r.state==='draft'||r.state==='request'&&Number(r.created)>c.now-90000),409,'已有请求或待审题，请先核对')
    check(row.stock[target-1]<3,409,'当前难度的练习充足')
    const used=await q.one('SELECT count(*)::int AS n FROM study.grade_supplements WHERE space=$1 AND student=$2 AND created>=$3',
      c.space,m.actor,localDay(c.now)*86400000-28800000)
    check(used.n<6,429,'今天的补题额度已用完')
    const spec=scope.rights.review&&row.count===0&&!row.recall?challenge(t,target):null
    const payload=payloadFor(t,target,!!b.recommendation||!!c.autoRevision,spec)
    await q.run(`INSERT INTO study.grade_supplements(space,student,grade,topic,grant_id,request,level,state,created,version)
      VALUES($1,$2,$3,$4,$5,$6,$7,'request',$8,$9)`,...args,request,target,c.now,scope.version)
    return {payload,send:sender(c),permit:spec?scope.rights.review:null}
  }
  check(action===finishStage&&record?.state==='request'&&record.level===target&&record.version===scope.version,409)
  const fixed=b.permit&&compile(t,target,b.content)
  const item=await validateDraft(q,c,m,bank,t,target,request,fixed||b.content)
  const pass=fixed&&scope.rights.review===b.permit&&row.count===0&&!row.recall&&!c.study.control.silent
  if(pass)seal(item,b.permit)
  const state=pass?'approved':'draft'
  await q.run("UPDATE study.grade_supplements SET state=$5,item=$4 WHERE space=$1 AND student=$2 AND request=$3",c.space,m.actor,request,JSON.stringify(item),state)
  return {state}
}

export async function generateSupplement(db,authorize,catalog,gradeCall,b,automatic=null){
  const session=async q=>{
    const c=await authorize(q)
    check(c.owner&&!c.demo&&c.kind==='family')
    await catalog(q,c)
    return c
  }
  const {space,send,payload,bound,permit}=await db.tx(async q=>{
    const c=await session(q)
    if(automatic)b=await automatic.before(q,c)
    const task=await gradeCall(q,c,requestStage,b)
    const bound=(Buffer.byteLength(JSON.stringify(task.payload))+640)*rate.input+rate.output*outputCap
    c.study.supplementAllowed=true
    await reserveUsage(q,c,b.request,{student:b.student,evidence:id()},bound,'supplement')
    if(automatic)await automatic.reserve(q,c,b,bound)
    return {...task,bound,space:c.space}
  })
  let timer
  try{
    let reply
    try{reply=await Promise.race([send(payload),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),55000)})])}
    catch{check(false,502,'模型未完成，额度待核对，请勿重复提交')}
    const input=reply?.usage?.prompt_tokens,output=reply?.usage?.completion_tokens
    const paid=await db.tx(q=>settle(q,space,b.student,b.request,input,output))
    check(paid&&input*rate.input+output*rate.output<=bound,502,'用量异常，请核对额度')
    const choice=reply?.choices?.[0]
    check(reply.choices?.length===1&&choice?.finish_reason==='stop'&&!choice.message?.tool_calls&&!choice.message?.function_call,502,'模型返回不完整')
    return await db.tx(async q=>{
      const c=await session(q)
      check(c.space===space)
      if(automatic)await automatic.before(q,c)
      return gradeCall(q,c,finishStage,{...b,permit,content:choice.message?.content})
    })
  }catch(err){
    await db.tx(q=>q.run("UPDATE study.grade_supplements SET state='failed' WHERE space=$1 AND student=$2 AND request=$3 AND state='request'",space,b.student,b.request))
    throw err
  }finally{clearTimeout(timer)}
}
