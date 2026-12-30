import {check,text,option} from '../validation.mjs'
import {fields} from '../tutor/policy.mjs'
import {id} from '../db.mjs'

export function catalogueInfo(v){
  const levels=v.levels??v.items.map((_,i)=>1+Math.floor(3*i/v.items.length)).join('')
  check(typeof levels==='string'&&levels.length===v.items.length&&/^[123]+$/.test(levels)&&['1','2','3'].every(k=>levels.includes(k)),422)
  let reference=null
  if(v.reference){
    const {book,sha,edition,term,page,unit}=v.reference
    check(typeof sha==='string'&&/^[a-f0-9]{64}$/.test(sha)&&book==='book-'+sha.slice(0,16)&&Number.isInteger(page)&&page>0&&page<=2000,422)
    reference={book,sha,edition:text(edition,60),term:option(term,['上册','下册','全册','全一册']),unit:text(unit,60),page}
  }
  return {levels,reference}
}

export async function lessonsFor(q,c,m){
  const rows=await q.all('SELECT id,revision,subject,detail FROM study.lessons WHERE space=$1 AND student=$2 AND grade=$3 ORDER BY updated DESC,id',c.space,m.actor,m.grade)
  return rows.filter(r=>r.detail?.edition&&r.detail.unit).map(({id,revision,subject,detail:x})=>({
    kind:'lesson',id,revision,subject,edition:x.edition,term:x.term,unit:x.unit,lesson:x.lesson
  }))
}
export const chapterLabel=x=>x?[x.edition,x.term,x.unit,x.lesson,x.page?'PDF 第 '+x.page+' 页':''].filter(Boolean).join(' · '):'独立专项'
export function chapterFor(policy,t,lessons){
  const old=policy.chapters?.[t.id]
  if(!old)return null
  if(old.kind==='lesson')return lessons.find(r=>r.id===old.id&&r.revision===old.revision&&r.subject===t.subject)??null
  if(old.kind==='book')return old.sha===t.reference?.sha&&old.unit===t.reference?.unit&&old.page===t.reference?.page&&old.term===t.reference?.term&&old.edition===t.reference?.edition?old:null
  return old
}
export function bindTopic(input,t,lessons,prior){
  if(input===undefined)return prior??null
  if(!input)return null
  if(input.kind==='book'){
    check(t.reference,409,'这本教材已变化，请重新核对')
    return {kind:'book',...t.reference}
  }
  if(input.kind==='lesson'){
    const row=lessons.find(r=>r.id===input.id&&r.revision===input.revision&&r.subject===t.subject)
    check(row,409,'关联课时已变化，请重新核对')
    return row
  }
  fields(input,['kind','edition','term','unit','lesson'])
  check(input.kind==='manual',422)
  return {kind:'manual',edition:text(input.edition,60),term:option(input.term,['上册','下册','全册','全一册']),
    unit:text(input.unit,60),lesson:text(input.lesson??'',80,true)}
}
export function grantFor(old,t,chapter){
  // No resurrection of accepted supplements after a removal, topic update or re-binding.
  const prior=old.chapters?.[t.id]??null
  const same=JSON.stringify(prior,Object.keys(prior??{}).sort())===JSON.stringify(chapter,Object.keys(chapter??{}).sort())
  return old.approved[t.id]===t.revision&&same&&old.grants?.[t.id]||id()
}
