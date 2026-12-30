import {scoped,day,id,hash} from '../db.mjs'
import {check} from '../validation.mjs'

export const revisionOf=p=>p.revision||hash(JSON.stringify([p.pack,p.grade,p.subject,p.questions]))
export const marker=value=>hash(value.normalize('NFKC').replace(/[\s，。？！,.?!]/gu,'').replaceAll('−','-'))
export const shapeOf=prompt=>marker(prompt.normalize('NFKC').replace(/[−+\-]?\d+(?:\.\d+)?/gu,'#'))
export const modelKey=(p,i)=>hash(JSON.stringify([p.pack,revisionOf(p),i]))
const keyFor=(c,p,round)=>hash(JSON.stringify([c.space,c.actor,c.stamp,revisionOf(p),round]))

export function hint(subject,prompt){
  if(subject==='英语'){
    if(/\b(where|place|location)\b|哪里|地点/i.test(prompt))return '先圈出问句里的人或物，再回到原文找和它对应的地点。注意 in、on、at 后面的词。'
    if(/\b(when|time|day)\b|时间|几点/i.test(prompt))return '找出问句限定的日期或时间。文中说的是平时安排，还是这一次的变化？'
    return '先找问句的主语和疑问词，带着它回到原文。选项里的人物、时间、动作能和同一句话对上吗？'
  }
  if(subject==='语文')return '回到原文，找到题目里提到的人或事。圈出动作和前后发生的变化，再排除没有原文依据的说法。'
  if(/千分之一|千分位/.test(prompt))return '从小数点向右数三位。题目问的是有几个这样的单位，还是它们合起来有多大？'
  if(/[∣|].+[∣|]/.test(prompt))return '把每个绝对值看成到零的距离。先分别算出距离，再检查两个距离之间的运算符。'
  return '圈出要找的量和单位，写下已知条件。先列一步算式，再估一估结果应该大于还是小于原数。'
}

export async function consent(q,c,student){
  return await q.one('SELECT consent,version FROM study.preferences WHERE space=$1 AND student=$2',c.space,student)??{consent:false,version:null}
}
export async function setConsent(q,c,student,b){
  check(c.owner&&c.kind==='family'&&typeof b.enabled==='boolean',403,'自练线索只能由家庭监护人开启或关闭')
  const previous=await consent(q,c,student)
  check(b.version===previous.version,409,'设置有变化，请刷新')
  const version=id()
  await q.run(`INSERT INTO study.preferences VALUES ($1,$2,$3,$4)
    ON CONFLICT(space,student) DO UPDATE SET consent=excluded.consent,version=excluded.version`,c.space,student,b.enabled,version)
  if(!b.enabled)await q.run('DELETE FROM study.signals WHERE space=$1 AND student=$2',c.space,student)
  return {consent:b.enabled,version}
}
export async function openRound(q,c,p,round){
  const pool=c.study.rounds
  for(const [k,v] of pool)if(v.until<=c.now)pool.delete(k)
  if(pool.size>=4096)pool.delete(pool.keys().next().value)
  await scoped(q,c,async()=>{
    const pref=await consent(q,c,c.actor)
    pool.set(keyFor(c,p,round),{until:c.now+2*3600000,version:pref.consent?pref.version:null})
    // Exposure protects the independence of later assessments; it carries no answer.
    const marks=[...new Set([p.passage,...p.questions.map(x=>x.prompt)].filter(Boolean).map(marker))]
    await q.run(`INSERT INTO study.stock SELECT $1::uuid,$2::uuid,unnest($3::text[]),'practice',true,$4::bigint
      ON CONFLICT(space,student,mark) DO UPDATE SET seen=true`,c.space,c.actor,marks,c.now)
  })
}
export async function saveSignals(q,c,p,round,results){
  const key=keyFor(c,p,round),r=c.study.rounds.get(key)
  check(r&&r.until>c.now,409,'请重新打开练习')
  return scoped(q,c,async()=>{
    if(!r.version||r.version!==(await consent(q,c,c.actor)).version)return
    for(const [i,a] of results.entries()){
      if(!['correct','incorrect'].includes(a.result))continue
      await q.run(`INSERT INTO study.signals VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT DO NOTHING`,c.space,c.actor,c.grade,p.pack,revisionOf(p),i,key,a.result==='incorrect',c.now)
    }
  })
}
export async function signals(q,c,member,packs){
  const pref=await consent(q,c,member.actor)
  if(!pref.consent)return {...pref,items:[]}
  const data=await q.all(`SELECT DISTINCT ON (revision,idx) pack,revision,idx,wrong,at
     FROM study.signals WHERE space=$1 AND student=$2 AND grade=$3 AND at>$4
     ORDER BY revision,idx,at DESC,round DESC`,c.space,member.actor,member.grade,c.now-30*day)
  const items=[]
  for(const row of data){
    const p=packs.get(row.pack)
    if(!row.wrong||!p||revisionOf(p)!==row.revision||p.grade!==member.grade||!p.questions[row.idx])continue
    items.push({key:modelKey(p,row.idx),pack:p.pack,revision:p.revision,index:row.idx,subject:p.subject,skill:p.questions[row.idx].skill,at:row.at})
  }
  return {...pref,items:items.sort((a,b)=>b.at-a.at)}
}

// Until the next release can allocate a different item, a spent variant must not pass as new.
export function spent(p){
  return !!(p?.lastReview&&!p.verified&&!p.retest&&p.due>p.lastReview.due)
}
export function lightweight(row,b,c){
  check(c.study&&!c.owner&&row.grade_snapshot===c.grade&&typeof b.repeat==='boolean')
  const p=row.progress[b.index],previous=b.repeat?p?.retest:p,x=row.course.questions[b.index]
  if(b.repeat)check(x.alt&&p?.result==='correct'&&p.due&&p.due<=c.now&&!p.verified&&(x.round||!spent(p)),409,'暂无可用复测题')
  check((previous?.event??null)===(b.previous??null)&&(!previous||previous.result==='incorrect'),409,'进度有变化，请刷新后继续')
  const key=String(b.index)+(b.repeat?'/'+p.due:'')
  const hints=row.progress.tutorHints??={}
  const current=hints[key]
  if(!current||current.previous!==(previous?.event??null))
    hints[key]={previous:previous?.event??null,stage:'ask',assisted:true,at:c.now}
  return {text:row.course.strand?x.hint:hint(row.course.subject,b.repeat?x.alt.prompt:x.prompt),assisted:true}
}
