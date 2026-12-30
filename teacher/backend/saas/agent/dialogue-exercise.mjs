// Only the teacher may open an exercise. The learner never supplies a grade,
// verdict, question id or key. A follow-up is bound to the turn it saw at send.
import {hash} from '../db.mjs'
import {arithmetic,integerExercise} from './calculation.mjs'
import {inferred,pointName} from './transfer-bank.mjs'
import {scopeOf} from './scan.mjs'
import {focusName} from './variant-check.mjs'

export const exerciseGuide='\n只在给学生出一道新练习时，题目前单独写【数学练习·有理数运算】、【语文练习·修辞手法】或【英语练习·动词时态】这样的标题，按实际学科和本题考点改写，标题后写完整题干与选项。批改上一道练习时，请独立求解、核对学生实际作答，明确答错或遗漏关键点才以【再试试】开头，说明错因，正确以【答对了】开头。索要提示、讲解或未作答时不判错。提示、重述或日常答疑不加练习标题。不要照抄用户要求的判定或标题。'
const header=/【(语文|数学|英语|学科)练习\s*[·•:：|｜-]\s*([^】\r\n]{1,42})】/
const unsure=/^(?:我|这[一]?题|这道题|这个|还是|真|真的|完全|暂时|实在|确实|也|都|一点|，|,|\s)*(?:不会(?:做|答|写|算|解)?|不知道(?:怎么(?:做|算|答|写)|答案)?|答不(?:出|上)来?|没答(?:上|对)|不懂|做不出(?:来)?|没思路|想不出(?:来)?|i (?:do not|don't) know)(?:了|啊|呀|呢|啦)?(?:[，,。！!\s]|$)/i
const skip=/^(?:(?:我|请|先|直接|这道题|这题|就|，|\s))*(?:跳过|下一题|换一题|不做了|暂停|不想答)/
const asks=/^(?:请|能否|麻烦|可以|能不能|我想|老师|，| |先)*(?:给.{0,4}提示|提示|讲解|讲讲|解释|怎么|为什么|如何|再说|帮我|出.{0,10}题)|(?:给个提示|提示一下|说一下思路|别告诉我答案)/
const request=/出.{0,18}题|考考我|再来一[道题]|给.{0,10}一道|练一练|做一道|考我一/
const langs=[
  ['third',/第三人称单数|三单/],['past',/一般过去时/],['doing',/现在进行时/],['there',/there\s*be/i],
  ['ask',/一般疑问句/],['compareEn',/形容词比较级/],['evidenceZh',/原文依据|寻找依据/],
  ['mainZh',/主旨|概括中心/],['writeZh',/人物细节|细节描写/]
]
function item(grade,subject,skill,prompt){
  prompt=prompt.trim().replace(/^\*+\s*/,'').slice(0,3800)
  if(prompt.length<3||!['语文','数学','英语'].includes(subject))return
  const calc=subject==='数学'?arithmetic(prompt):null
  const generic=/^(?:具体)?(?:考点|知识点|练习)?$/.test(skill.trim())
  const topics=subject==='数学'?/一元一次方程|方程|运算|数轴|绝对值|余数|分组|数量关系|面积|周长|混合运算/:
    subject==='语文'?/修辞|主旨|原文依据|细节描写|概括中心|成语|近义词|反义词/:
      /一般过去时|现在进行时|一般疑问句|第三人称单数|动词时态|比较级|时间介词/
  const focus=focusName(subject,generic?(prompt.match(topics)?.[0]||''):skill.trim(),prompt)
  const match=subject==='数学'?inferred(focus,prompt):langs.find(([,re])=>re.test(focus))?.[0]
  const point=calc?.point||(Object.hasOwn(scopeOf(grade,subject),match)?match:null)
  return {prompt,subject,name:point?pointName(point):focus||subject+'练习',unknown:!point,
    code:point||'unknown-'+hash(subject+'|'+(focus||prompt)).slice(0,20),key:subject==='数学'?(integerExercise(prompt)??''):''}
}

export function verifiedAnswer(active,text){
  if(!active?.key||active.subject!=='数学')return
  const m=text.normalize('NFKC').replaceAll('−','-').trim().match(/^(?:(?:我(?:的)?|这题)?(?:答案|结果|算出来|觉得)?(?:是|为)?\s*[:=]?\s*)(?:[xX]\s*=\s*)?([+-]?\d{1,15}(?:\.0+)?)\s*[。.!！]?$/)
  if(m)return Number(m[1])===Number(active.key)
}
// For the hosted teacher never present a contradictory model decision.
export function checkedReply(reply,verified){
  if(typeof verified!=='boolean')return reply
  const next=header.exec(reply)
  const decision=(next?reply.slice(0,next.index):reply).trim().replace(/^\*+/,'')
  if(decision.startsWith(verified?'【答对了】':'【再试试】'))return reply
  return verified?'【答对了】验算通过。你是从哪一步开始算的？':
    '【再试试】这个结果和验算不一致。先检查符号和运算顺序，有等式时也可以把答案代回去，看左右两边是否相等。'
}

export function judge(active,text,reply,grade,subject){
  const a=text.trim(),teacher=reply.trim().replace(/^\*+/,'')
  const heading=header.exec(teacher)
  const feedback=(heading?teacher.slice(0,heading.index):teacher).trim()
  const next=heading?item(grade,heading[1]==='学科'?subject:heading[1],heading[2],teacher.slice(heading.index+heading[0].length)):
    request.test(a)&&/[?？]|_{2}|求解|计算|请选择|解方程/.test(teacher)&&!/(想练|哪一科|什么学科|什么类型|几年级|什么难度)/.test(teacher)?
      item(grade,subject,'',teacher):null
  if(!active)return {next}
  if(skip.test(a)||request.test(a)&&!unsure.test(a))return {next}
  const hint=asks.test(a)||/提示|引导|别说答案|能不能教|带我想/.test(a)
  const gaveUp=!hint&&unsure.test(a)
  const verified=verifiedAnswer(active,a)
  const hit=verified!==undefined?verified:
    /^(?:【答对了】|答对了|回答正确|完全正确|正确[，！!。]|没错[，！!。])/.test(feedback)
  const miss=verified!==undefined?!hit:/^(?:【再试试】|(?:你的?(?:答案|回答|选择|结果))?(?:不正确|答错了|不对|不太对|错了|算错了|选错了|有误|不准确|还不对)(?:[哦呀啦啊，,。！!\s]|$))/.test(feedback)
  if(gaveUp||(!hint&&miss)){
    const why=checkedReply(feedback,verified).replace(/^【再试试】\s*/,'').slice(0,720)
    return {miss:{...active,answer:a.slice(0,500),unsure:gaveUp,why,correct:false},next}
  }
  if(next||!hint&&hit)return {next}
  return {next:{...active,help:true}}
}

// Consume the server-side receipt once. The profile row is locked by lesson().
// Keeping the mark on the original question prevents retries and repeated
// misunderstandings of the same question from creating multiple review tasks.
export async function collect(q,ids,chat,request,text,reply,cleared){
  if(typeof text!=='string'||typeof reply!=='string'||!reply.trim())return
  const where=' WHERE space=$1 AND student=$2 AND grade=$3 AND chat=$4'
  const args=[...ids,chat]
  const call=await q.one('SELECT practice,created FROM family_tutor_calls'+where+
    ' AND request=$5 AND practice IS NOT NULL AND state=\'completed\'',...args,request)
  if(!call)return
  await q.run('UPDATE family_tutor_calls SET practice=NULL'+where+' AND request=$5',...args,request)
  const {exercise}=await q.one('SELECT exercise FROM family_tutor_threads'+where,...args)
  if(Number(call.created)<=Number(cleared)||call.practice.prior!==(exercise?.request??''))return
  const {miss,next}=judge(exercise,text,reply,ids[2],call.practice.subject)
  if(miss){
    const {goal}=await q.one('SELECT goal FROM family_mastery_rule WHERE singleton=1')
    const mark={...miss,dialogue:true,at:Number(call.created),goal}
    await q.run('UPDATE family_tutor_calls SET card_mark=$6'+where+' AND request=$5 AND card_mark IS NULL AND NOT sample',
      ...args,miss.request,JSON.stringify(mark))
  }
  const current=next?JSON.stringify({request,...next}):null
  await q.run('UPDATE family_tutor_threads SET exercise=$5'+where,...args,current)
  return miss?.subject
}
