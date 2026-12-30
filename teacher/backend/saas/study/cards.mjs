import {mapping} from './release.mjs'
import {assess} from '../../practice/grading.mjs'
import {hint} from './support.mjs'

// No answer key, full passage, or free-form model text is part of any rendered card.
export function cardOf(row,i,repeat=false){
  const x=row.course.questions[i],subject=row.course.subject,grade=row.grade_snapshot
  const prompt=repeat?x.alt?.prompt:x.prompt
  const code=mapping(grade,subject,x.prompt)
  if(code){
    const fourth=grade===4
    const quantities=fourth?[]:((prompt??'').match(/[0-9]+/g)??[])
    const nums=fourth?[6,3,7,4,8,5,2]:[8,5,9,6,7,3,4]
    const n=nums.sort((a,b)=>Number(quantities.includes(String(a)))-Number(quantities.includes(String(b)))).find(v=>[x.rule,x.alt?.rule].filter(Boolean)
      .every(r=>[v,-v,'0.00'+v].every(a=>assess(String(a),r).result!=='correct')))
    if(!n)return
    return fourth?{code,ask:'0.00'+n+' 里有几个千分之一？',choices:[String(n),'0.00'+n],correct:0,
      yes:'辨别题的单位找对了。回到原题，圈出问的是“几个”还是“表示多少”。',no:'每小格是 0.001。数涂色的格子，再想想该写个数还是写数值。',visual:'grid',n,
      actions:['check-unit-count','place-grid'],hypothesis:'unit_count'}:
      {code,ask:'数轴上，−'+n+' 到零的距离是多少？',choices:['−'+n,String(n)],correct:1,
        yes:'距离找对了。把每个绝对值先写成距离，圈出中间的运算符再计算。',no:'从左边的点一步一步走到 0。数一数一共走了几步，距离会是负数吗？',visual:'line',n,
        actions:['check-operator','number-line'],hypothesis:'distance'}
  }
  if(subject==='语文'){
    if(x.activity==='poem')return {code:'poem',ask:'先用自己的话说一说场景，最想表达的是什么感情？',
      choices:['能说清场景和感情','还不太确定'],correct:0,yes:'选一句贴合的诗，检查字词，再说说哪个意象能表达这种心情。',no:'先找人物、地点和发生的事。想一想人物此刻的感受，再找能表达它的一句诗。',actions:['link','scene'],hypothesis:'context'}
    if(x.activity==='dictate')return {code:'dictate',ask:'结合语境，能判断这个词的意思吗？',choices:['知道意思','有同音词'],correct:0,
      yes:'检查偏旁和词义是否一致。订正时说明你改了哪个字，为什么这样写。',no:'请成人再读一遍完整的句子。遇到多种写法可以请成人复核。',actions:['radical','context'],hypothesis:'sound'}
    if(!row.course.passage)return
    const cause=grade===7
    return {code:cause?'G7-C1':'G4-C1',ask:cause?'这句话能作为原因的证据吗？先找条件。':'找出人物的动作，再想一想为什么这样做。',
      choices:['找到了原文依据','我还在猜测'],correct:0,
      yes:'用“文中写了……，所以我认为……”把证据和结论连起来。再检查答案有没有超出原文。',no:cause?'把变化和不变的条件分成两列。分清“可能”和“一定”。':'圈出动作前后的环境变化。先说人物做了什么，再试着解释目的。',
      evidence:true,actions:['link','evidence'],hypothesis:'evidence'}
  }
  if(subject==='英语'&&row.course.passage){
    const timed=/this week|usually|today|临时|本周|这周/i.test(prompt+' '+row.course.passage)
    const person=/\bwho\b|谁/i.test(prompt)
    const time=/\bwhen\b|几点|时间/i.test(prompt)
    return {code:timed?'G7-E1':'G4-E1',ask:timed?'先辨一辨，哪个词组表示本周？':person?'Who 要找哪一类信息？':time?'When 要找哪一类信息？':'Where 要找哪一类信息？',
      choices:timed?['usually','this week']:['人物',time?'时间':'地点'],correct:person&&!timed?0:1,
      yes:timed?'回到原文，只读符合题目时间范围的那句话，再核对人物和地点。':hint(subject,prompt),
      no:timed?'I usually walk. This week I ride. 划出平时和这周各自的动作。':'Amy reads at home at six. 分别圈出人物、地点和时间。再对照题干。',actions:['locate','contrast'],hypothesis:'limit'}
  }
}
export const askCard=v=>v?{code:v.code,ask:v.ask,choices:v.choices,evidence:v.evidence}:undefined
export function branch(card,choice,evidence,link,passage){
  const supported=!card.evidence||typeof evidence==='string'&&evidence.trim().length>=2&&passage?.includes(evidence.trim())
  const connected=!card.evidence||typeof link==='string'&&link.trim().length>=4&&link.trim()!==evidence?.trim()
  const right=choice===card.correct&&supported&&connected
  return {action:card.actions[right?0:1],text:right?card.yes:card.no,
    ...(card.evidence?{checklist:[supported?'已定位原文':'还要摘录原文中的动作或条件',connected?'已填写理由，含义可请成人复核':'再用自己的话解释联系']}:{}),
    ...(!right&&card.visual?{visual:card.visual,n:card.n}:{})}
}
export const dictationPhrase=reference=>reference.split(/[\r\n；;]/)[0].trim()
export function openResponse(activity,answer,reference){
  const clean=s=>s.replace(/[\s，。；！？、：“”]/gu,'')
  if(activity==='dictate'){
    const a=[...clean(answer.split(/[\n；]/)[0])],b=[...clean(dictationPhrase(reference))]
    const diff=a.flatMap((ch,i)=>ch===b[i]?[]:[i+1])
    return {result:'needs_review',reason:(diff.length?'请核对第 '+diff.slice(0,8).join('、')+' 个字。':a.length===b.length?'字形与参考一致。':'请核对字数。')+'请成人结合语境确认同音词和订正依据。'}
  }
  const [line,...rest]=answer.split(/[\n；]/)
  const known=reference.split(/[\n；]/).some(s=>clean(s)===clean(line))
  return {result:'needs_review',reason:['情境需核对',known?'诗句与参考一致':'诗句可有多解，请成人核对用字',rest.join('').trim()?'已填写解释，需核对联系':'还需说明意象与情境的联系'].join(' · ')}
}

// Each alternative changes a single representation. Only these fixed texts may be rendered.
const alternatives={
  'G4-M1':['place-table','把小数点右边三格依次写成十分位、百分位、千分位。只看所问那一列，先说单位，再决定写个数还是小数。',['十分位','百分位','千分位']],
  'G7-M1':['ordered-columns','两栏都从零开始量。把第一个距离写在左边，第二个写在右边，按题目要求核对相减顺序。',['第一个距离','第二个距离']],
  'G4-C1':['intent-pair','把“他做了什么”和“这样能帮到谁”分开写。用一句话说清动作怎样达到了目的。',['看见的动作','可能的用意']],
  'G7-C1':['fact-pair','把文中能直接观察的事放在左边，把推测放在右边。换一种可能的解释，看原文能不能排除它。',['可观察的事实','推测的原因']],
  'G4-E1':['place-pair','先遮住选项。写下要找的物品，再从同一句里抄出地点，核对它们是否配对。',['物品 · What','地点 · Where']],
  'G7-E1':['week-pair','按时间把两个动作分开，先指一指题目问的是哪一栏，再回到对应的句子。',['平时 · usually','本周 · this week']]
}
export const cardRevision='steps-1'
export function stepBranch(card,choice,quote,link,passage,previous,change=false){
  const reply=branch(card,choice,quote,link,passage)
  const understood=reply.action===card.actions[0]
  const other=alternatives[card.code]
  const alternative=other&&(change||!understood&&previous===reply.action)
  if(alternative){
    const [action,text,columns]=other
    return {action,text,columns,step:true,changed:true}
  }
  return {...reply,step:true,canChange:!!other&&!change&&!understood,
    ...(understood?{counter:true}:{})}
}
