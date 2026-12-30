import {reasonInfo,reasoningSource} from './reasoning.mjs'
import {hash,day} from '../db.mjs'
import {check,uuid} from '../validation.mjs'
import {fields} from '../tutor/policy.mjs'
import {chapterFor} from './curriculum.mjs'
import {groupKey} from './individual.mjs'
import {protectedWork} from './exam-guard.mjs'
import {checkPermission} from './diagnostics.mjs'

// Replies are processed only here. Persist the learning signal, never the text.
const signals={condition:'没读清题意',rule:'想不起规则',steps:'中间步骤卡住',unsure:'还不确定',ready:'想好了'}
const prompts={
  数学:['先说说题目要找的量和它的单位。','哪条关系把已知量和要找的量联系起来？','下一步准备怎么算？想好以后怎样检查？'],
  语文:['题目让你判断字词、句意，还是表达方式？','哪一个词或哪一处上下文支持你的判断？','把你的选择放回句中，原意通顺吗？'],
  英语:['先读整句。题目要你辨认什么，或补上什么？','找一个能决定用法的线索，例如主语、时间词或上下文。','读一遍完整的句子。意思和用法都合适吗？']
}
const supports={
  数学:{condition:'把已知量和要求的量分两行列出来。',rule:'先画一幅小图，给每个量写上单位。',steps:'每行只写一个变化，再倒着算一次。',unsure:'先只圈出题目中最后一个问题。'},
  语文:{condition:'重读题目最后半句，圈出要求。',rule:'把要判断的地方遮起来，先说原意。',steps:'分别代入两个最像的选项，找出意思变了的地方。',unsure:'先用自己的话讲一遍这句话。'},
  英语:{condition:'先说整句大意，再看空格前后。',rule:'先判断这里需要哪类词，再比较词形。',steps:'把选项逐个读进句子，查意思、搭配和词形。',unsure:'圈一个认识的词，从它附近开始读。'}
}
const patterns=[
  ['condition',/题意|看错|看漏|条件|单位|没读懂|没看懂|问什么|读不懂|理解不了|看不懂/],
  ['rule',/概念|规则|公式|词义|词性|语法|不记得|忘了|记不住|想不起|用法|时态/],
  ['steps',/顺序|粗心|检查|算错|计算|步骤|运算|过程|漏掉|进位|符号|拼写|代入/],
  ['unsure',/不会|不知道|不明白|不懂|没懂|不确定|还没|没想好|不清楚/],
  ['ready',/明白了|想好了|我会了|试一试|我知道了|懂了/]
]
export function interpret(reply){
  check(typeof reply==='string'&&reply.trim().length>0&&reply.length<=120,422,'请选一种想法，或用一句话说说难点')
  const text=reply.normalize('NFKC').replace(/\s+/g,'')
  return patterns.find(([,re])=>re.test(text))?.[0]??'unsure'
}
export const guideRows=(q,c,m)=>q.all(`SELECT * FROM (
  SELECT topic,task,grant_id,source,step,signal,method,request,created FROM study.guide_steps WHERE space=$1 AND student=$2 AND grade=$3
  UNION ALL SELECT NULL,task,grant_id,source,turn,signal,'doubao',request,created FROM study.reason_turns
  WHERE space=$1 AND student=$2 AND state='shown') AS turns ORDER BY created,step`,c.space,m.actor,m.grade)
const attempts=(g,now)=>g?.events.filter(e=>e.point.current&&e.point.first?.event===e.event&&!e.point.reviewed&&!e.point.pending&&!e.point.recall&&e.at<=now&&e.at>=now-90*day)??[]
const valid=x=>['rule','steps','condition'].includes(x)
const labels={condition:'题意与条件',rule:'概念与规则',steps:'解题步骤',unsure:'需要再观察',assisted:'依赖提示'}
export function analyze(g,diagnosis,rows,grant,now){
  if(!g||g.goal||g.mastered||g.practice?.success)return null
  const history=attempts(g,now).slice(-6)
  const last=history.at(-1)
  if(!last||last.correct&&!last.assisted)return null
  const current=rows.filter(x=>x.grant_id===grant&&x.source===last.event)
  const reported=current.findLast(x=>valid(x.signal))
  const signal=diagnosis?.gap?'rule':valid(diagnosis?.signal)?diagnosis.signal:reported?.signal??(last.assisted?'assisted':'unsure')
  const misses=history.filter(x=>x.first&&!x.correct).length
  const assisted=history.filter(x=>x.assisted).length
  const reason=diagnosis?.gap?'短检查提示需要补基础':valid(diagnosis?.signal)?'来自短检查或典型错法':
    reported?(reported.method==='doubao'?'豆包根据本次思路推测':reported.method==='phrase'?'根据这次描述推测':'来自孩子的选择'):last.assisted?'借助提示完成或尝试':'还没有足够线索'
  return {signal,label:labels[signal],reason,misses,assisted,sample:history.length,turns:current.length,
    repeated:misses>=2&&history.slice(-2).every(x=>!x.correct),
    strategy:signal==='assisted'?'先独立尝试，再决定是否看提示。':supports[g.subject]?.[signal]??'先换一道题验证。'}
}
export function applyCause(plan,cause,diagnosis){
  if(!cause||diagnosis?.signal||!valid(cause.signal))return plan
  return {...plan,method:cause.signal,advice:cause.strategy,hint:cause.strategy+' '+plan.hint,
    ...(cause.repeated?{target:1,pace:'focus',reason:'连续首答有误，换一种方法，只练一步。'}:{})}
}
function dialogue(t,rows){
  const log=[],lines=prompts[t.subject],focus=t.checks?.focus??t.skill
  log.push({teacher:'一起看「'+t.skill+'」。'+lines[0]})
  for(const {signal,method,step} of rows){
    const strategy=signal==='ready'?'把你的想法先留在草稿里。':supports[t.subject][signal]
    const scaffold=step===1?'留意「'+focus+'」。':step===2?t.hint:''
    const next=step<3?lines[step]:'回原题独立订正，做完再用不同的题检查。'
    log.push({response:method==='phrase'?'你的描述 · '+(signal==='unsure'?'再找线索':signals[signal]):signals[signal],teacher:strategy+scaffold+next})
  }
  return log
}
export async function guide(q,c,m,scope,bank,action,b,plan){
  check(!c.owner&&c.study.control.live&&c.study.papersOn&&!plan.quiet&&!plan.exam&&!await protectedWork(q,c),403,'现在先独立完成任务')
  const write=action==='gradeTurn'
  fields(b,write?['task','version','request','choice','reply']:['task'])
  const task=uuid(b.task)
  const row=await q.one('SELECT assigned_content(id) AS course FROM assignments WHERE space=$1 AND student=$2 AND id=$3 AND grade_snapshot=$4',c.space,m.actor,task,m.grade)
  const strand=row?.course?.strand,t=bank.topics.get(strand?.id)
  const grant=scope.policy.grants?.[t?.id]
  check(t&&!t.verification&&!strand.recall&&grant&&strand.revision===t.revision&&scope.policy.approved[t.id]===t.revision&&
    (!scope.policy.chapters?.[t.id]||chapterFor(scope.policy,t,scope.lessons)),409,'请检查已学范围')
  const g=plan.groups.get(groupKey(m.grade,t.subject,{strand:t.id,strandVersion:t.revision}))
  const last=attempts(g,c.now).at(-1)
  check(last?.point.id===task&&last.first&&!last.correct&&last.point.p.result==='incorrect'&&!g.mastered,409,'请从尚未订正的错题进入')
  const source=last.event
  const cloud=!strand.verify&&!last.point.p.assisted?await reasonInfo(q,c,m,scope,t,row.course.questions[0],source,grant,task):null
  if(action===reasoningSource)return cloud
  const rows=(await guideRows(q,c,m)).filter(r=>r.source===source&&r.method!=='doubao')
  check(rows.every(r=>r.grant_id===grant),409,'课时已变更，请回到原题')
  const version=n=>hash(JSON.stringify([scope.version,source,grant,task,n]))
  if(write){
    const request=uuid(b.request),method=b.choice===undefined?'phrase':'choice'
    check(method==='choice'?b.reply===undefined&&typeof b.choice==='string'&&Object.hasOwn(signals,b.choice):typeof b.reply==='string',422)
    const signal=method==='phrase'?interpret(b.reply):b.choice
    const prev=rows.find(x=>x.request===request)
    if(prev)check(prev.signal===signal&&prev.method===method&&version(prev.step-1)===b.version,409,'这一步已经提交')
    else{
      check(rows.length<3&&b.version===version(rows.length),409,'请重新打开这一步')
      await q.run('INSERT INTO study.guide_steps VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
        c.space,m.actor,m.grade,t.id,grant,task,source,rows.length+1,signal,method,request,c.now)
      rows.push({step:rows.length+1,signal,method})
    }
  }
  const finished=rows.length===3
  return {...(cloud?{cloud:cloud.view}:{}),log:dialogue(t,rows),step:rows.length,version:finished?null:version(rows.length),
    options:finished?{}:signals,checkAvailable:!!(strand.checking&&checkPermission(scope.policy,t))}
}
