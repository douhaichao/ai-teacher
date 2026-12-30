// Shared by the browser's offline importer and the server's model adapter.
export const maxPaper=40
export const keyFor=s=>s.normalize('NFKC').toLowerCase().replace(/[\s，。？?!、]/gu,'')
const str=v=>['number','string'].includes(typeof v)?String(v).trim():''
const numeric=/^[+-]?\d{1,16}(?:\.\d{1,12}|\/\d{1,12})?$/
const letter=/^[A-D]$/i
export function choices(raw){
  const hits=[...raw.matchAll(/(?:^|\s)([A-D])[.．、:：)）]\s*/g)]
  if(hits.length<2||hits.length>4||hits.some((x,i)=>x[1]!=='ABCD'[i]))return
  const prompt=raw.slice(0,hits[0].index).trim()
  const options=hits.map((x,i)=>raw.slice(x.index+x[0].length,hits[i+1]?.index).trim())
  if(!prompt||options.some(x=>!x||x.length>160)||new Set(options).size!==options.length)return
  return {prompt,options}
}
function ordinary(raw){
  let text=raw.replace(/\r/g,'').replace(/\*\*/g,'').trim()
  const numbered=/^\s*(?:第\s*\d+\s*题\s*[:：、.]?|\d{1,3}[.．、)）](?!\d)|[（(]\d{1,3}[）)])\s*/gm
  // Only join a separate answer key when every printed question number matches.
  const header=/\n[ \t#]*(?:【?(?:参考答案|答案汇总|答案)】?)[ \t]*[:：]?\s*(?=1[.．、)）](?!\d))/.exec(text)
  const keys=[]
  if(header){
    const tail=text.slice(header.index+header[0].length)
    const labels=[...tail.matchAll(/(?:^|[\s;；])(\d{1,3})[.．、)）](?!\d)\s*/g)]
    const before=text.slice(0,header.index),qs=[...before.matchAll(numbered)]
    if(!labels.length||labels.length!==qs.length||labels.some((l,i)=>Number(l[1])!==i+1||Number(qs[i][0].match(/\d+/)[0])!==i+1))
      throw Error('题号和卷末答案没有一一对应，请检查后再导入。')
    for(const [i,l] of labels.entries())keys.push(tail.slice(l.index+l[0].length,labels[i+1]?.index).trim().replace(/[；;]$/,''))
    text=before
  }
  const points=[...text.matchAll(numbered)]
  const prefix=points.length?text.slice(0,points[0].index).trim():''
  const blocks=points.length?points.map((m,i)=>text.slice(m.index+m[0].length,points[i+1]?.index)):
    text.split(/\n\s*\n/).flatMap(x=>x.split('\n').every(l=>l.includes('|')||l.includes('\t'))?x.split('\n'):[x])
  const questions=blocks.map((part,i)=>{
    part=part.trim()
    if(keys.length)part+='\n答案：'+keys[i]
    const row=part.trim().replace(/^\||\|$/g,'').split(/\s*(?:\||\t)\s*/)
    if(row.length>=2&&row.length<=4&&!part.includes('\n')&&!/\|[^|]+\|\s*(?:[=？?]|$)/.test(part.replace(/^\||\|$/g,''))){
      const [prompt,answer,skill,kind]=row
      if(/^(题目|题干|prompt)$/i.test(prompt)||row.every(x=>/^:?-+:?$/.test(x)))return
      return {prompt,answer,skill,kind}
    }
    const match=part.match(/(?:^|\s|[？?。])(?:【?(?:参考答案|正确答案|答案|答|answer)】?\s*[:：]|【(?:参考答案|答案)】)\s*/i)
    const prompt=match?part.slice(0,match.index+(/^[？?。]/.test(match[0])?1:0)):part
    const tail=match?part.slice(match.index+match[0].length):''
    const [answer,skill]=tail.split(/\s*(?:考点|知识点)\s*[:：]/)
    return {prompt,answer:answer?.split(/(?:\n|\s)(?:解析|解答|说明)\s*[:：]/)[0],skill}
  }).filter(Boolean)
  return {questions,...(prefix.length>48?{passage:prefix}:{title:prefix})}
}
export function parsePaper(raw,subject,model=false){
  const src=raw.trim().replace(/^```(?:json|text|markdown)?\s*/i,'').replace(/\s*```$/,'')
  let doc
  if(model||src.startsWith('{')||src.startsWith('[')){
    try{doc=JSON.parse(src)}catch{throw Error('格式不完整，请分段导入或用豆包整理。')}
  }else doc=ordinary(src)
  const list=Array.isArray(doc)?doc:doc?.questions??doc?.题目
  if(!Array.isArray(list)||!list.length)throw Error('未找到题目，请换一张清晰的照片，或检查粘贴格式。')
  if(list.length>maxPaper)throw Error('每份最多 40 题，请分两份导入。')
  const seen=new Set(),questions=[]
  let duplicate=0
  for(const [i,x] of list.entries()){
    let prompt=str(x?.prompt??x?.question??x?.题目??x?.题干)
    const skill=str(x?.skill??x?.考点??x?.知识点)
    let answer=str(x?.answer??x?.答案??x?.参考答案)
    const provided=x?.options??x?.选项
    if(provided&&!choices(prompt)){
      const opts=Array.isArray(provided)?provided:Object.values(provided)
      if(opts.length)prompt+='\n'+opts.map((o,k)=>('ABCDEFGH'[k]||'·')+'. '+str(o).replace(/^[A-D][.．、:：)]\s*/, '')).join('\n')
    }
    if(!prompt||prompt.length>500||skill.length>40||answer.length>300||/(?:参考答案|正确答案|【答案】|答案\s*[:：]|解题过程\s*[:：])/i.test(prompt))
      throw Error('第 '+(i+1)+' 题缺少题干、含答案或过长，请拆开材料和题目后再试。')
    const key=keyFor(prompt)
    if(seen.has(key)){duplicate++;continue}
    seen.add(key)
    const options=choices(prompt)?.options
    const type=str(x.kind??x.type??x.类型)
    const uncertain=!!(x.uncertain||x.存疑||x.needsReview)||!answer||/需.{0,3}复核|无法识别|图略|见图|如图|不清晰|待确认|缺图|□{3}/.test(prompt+answer)
    let kind='manual'
    if(!uncertain&&!['manual','简答','主观题','人工'].includes(type)){
      const n=answer.normalize('NFKC').replaceAll('−','-')
      if(options&&letter.test(n)&&options['ABCD'.indexOf(n.toUpperCase())]){kind='choice';answer=n.toUpperCase()}
      else if(!options&&numeric.test(n)&&! /\/0+$/.test(n)&&!['choice','单选','单选题'].includes(type))kind='number'
      else if(!options&&['word','拼写','词语'].includes(type)&&answer.length<=40)kind='word'
    }
    questions.push({prompt,answer,skill:skill||subject+'综合',kind,uncertain})
  }
  const passage=str(doc.passage??doc.材料??doc.原文)
  if(passage.length>3000||/(?:参考答案|答案\s*[:：]|【答案】)/.test(passage))throw Error('阅读材料含答案或超过 3000 字，请检查材料。')
  return {title:str(doc.title??doc.标题).slice(0,48),passage,questions,duplicate,partial:doc.partial===true}
}
