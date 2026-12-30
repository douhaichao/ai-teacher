// Local, fixed teaching actions. No task text, learner answers or model output is rendered here.
// Avoid using a worked number that also solves this task or its future retest.
import {assess} from '../../practice/grading.mjs'
export function cardFor(grade,x){
  const rules=[x.rule,x.alt?.rule].filter(Boolean)
  const safe=v=>rules.every(r=>assess(String(v),r).result!=='correct')
  const decimal=grade===4
  const allowed=n=>decimal?[n,'0.'+n,'0.0'+n].every(safe):[n,-n,'1/'+n,'-1/'+n].every(safe)
  const numbers=(decimal?[7,3,5,2,4,6,8,9]:[4,3,8,2,7,9,5,6]).filter(allowed)
  const [ask,show]=numbers
  if(!show)return null
  const right=decimal?'0.'+ask:String(ask)
  const wrong=decimal?'0.0'+ask:'−'+ask
  return {
    action:decimal?'ask_tenths':'ask_distance',
    prompt:decimal?ask+' 个十分之一写成小数是多少？':'数轴上，−'+ask+' 离零有几个单位？',
    choices:ask%2?[right,wrong]:[wrong,right],right,
    retry:decimal?'回到原题，检查小数点后第一位。':'回到原题，想一想距离会不会小于零。',
    example:decimal?{type:'grid',n:show,text:'把 1 平均分成 10 份，涂色的 '+show+' 份表示 0.'+show+'。看清十分位再试。'}:
      {type:'line',n:show,text:'从 −'+show+' 到 0 要走 '+show+' 个单位。用这段距离理解绝对值。'}
  }
}
export function showCard(card,stage){
  if(stage==='ask')return {stage,prompt:card.prompt,choices:card.choices}
  if(stage==='example')return {stage,...card.example}
  return {stage:'return',text:card.retry}
}
