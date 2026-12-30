import {keyFor} from './worksheet-format.mjs'

const wrong=(q,p)=>p?.trouble&&!p.verified&&(
  p.result==='incorrect'||p.lastReview?.result==='incorrect'||q.history?.some(e=>e.result==='incorrect'&&e.answer))
export function frequent(state,student,subject){
  const member=state.students.find(m=>m.actor===student),groups=new Map()
  for(const t of state.tasks){
    if(!member||t.student!==student||t.subject!==subject||t.grade_snapshot!==member.grade||t.historyOnly)continue
    t.questions.forEach((x,i)=>{
      if(!wrong(x,t.progress[i]))return
      const key=keyFor(x.skill)
      const group=groups.get(key)??{skill:x.skill,total:0,mistakes:0,t,i}
      group.total++
      group.mistakes+=Math.max(1,x.history?.filter(e=>e.action==='submit'&&e.result==='incorrect').length??0)
      groups.set(key,group)
    })
  }
  return [...groups.values()].sort((a,b)=>b.total-a.total||b.mistakes-a.mistakes)
}
export function renderSheet(t,{esc,uid,submit,optionRows,readingText}){
  return `<form data-form="worksheetSubmit" data-id="${t.id}" class="online-sheet">
    <div class="capture-head"><strong>${t.subject} · 共 ${t.questions.length} 题</strong><span data-answered>已答 0 题</span></div>
    ${readingText(t)}
    ${t.questions.map((x,i)=>`<section class="turn" data-answer="${i}" data-request="${uid()}">
      <small>第 ${i+1} 题 · ${esc(x.skill)}</small><strong class="prompt">${esc(x.prompt)}</strong>
      ${x.options?optionRows(x,'item'+i):`<label>我的答案<textarea name="item${i}" rows="2" required maxlength="1000"></textarea></label>`}</section>`).join('')}
    ${submit('提交整张试卷')}</form>`
}
