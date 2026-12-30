import {individualFor} from './study/profile.mjs'
import {groupKey} from './study/individual.mjs'
import {shadowPool} from './study/pool.mjs'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {checkOverlap} from './study/exam-guard.mjs'
import {estimate} from './study/time.mjs'
import {active,check,grade,text} from './validation.mjs'
import {hint,openRound,saveSignals} from './study/support.mjs'
import {scoped,hash,id} from './db.mjs'
import {content,learn} from './learning.mjs'
import {assess} from '../practice/grading.mjs'

// Private files never enter the static web root. Validate each grade as a unit.
export function readBank(root){
  const packs=new Map()
  if(!root)return packs
  for(let n=1;n<=9;n++){
    try{
      const rows=JSON.parse(readFileSync(join(root,'专项练习','g'+n+'.json'),'utf8').replace(/^\uFEFF/,''))
      check(Array.isArray(rows)&&rows.length<=300)
      const pending=new Map()
      for(const row of rows){
        check(row.grade===n&&typeof row.id==='string'&&/^g[1-9]-[a-z]+-\d{1,4}$/.test(row.id)&&row.id[1]===String(n)&&!pending.has(row.id))
        const course=content(row,true),reading=course.subject!=='数学'
        check(Boolean(course.passage)===reading&&course.questions.every(x=>x.rule.kind===(reading?'choice':'number')))
        pending.set(row.id,{grade:n,...course})
      }
      for(const [id,course] of pending)packs.set(id,course)
    }catch(err){
      if(err.code!=='ENOENT')console.warn('请检查专项练习文件 g'+n+'.json，已跳过该年级')
    }
  }
  return packs
}
export function availableGrades(packs,c){
  return c.period?[...new Set(Array.from(packs.values(),x=>x.grade).filter(n=>c.owner||n===c.grade))]:[]
}
function brief(p){
  return {pack:p.pack,grade:p.grade,subject:p.subject,title:p.title,count:p.questions.length,
    ...(p.revision?{revision:p.revision}:{}),minutes:estimate(p)/60,
    skills:p.questions.map(x=>x.skill)}
}
async function confirmOnce(q,c,b,pack,students){
  if(!c.study?.individual||b.reviewOnce===true)return
  await scoped(q,{...c,students},async()=>{
    for(const m of students){
      const plan=await individualFor(q,c,m)
      check(!pack.questions.some(x=>plan.groups.get(groupKey(pack.grade,pack.subject,x))?.mastered),
        412,'这组包含已独立掌握的题型。仍要手动选择这一次吗？')
    }
  })
}
export async function practice(q,c,action,b,packs){
  active(c)
  if(action==='practiceList'){
    const n=grade(b.grade)
    check(c.owner||c.grade===n)
    return {items:[...packs.values()].filter(p=>p.grade===n).map(brief)}
  }
  const p=packs.get(b.pack)
  check(p&&(c.owner||p.grade===c.grade),404,'找不到本年级的练习')
  if(c.catalog)check(b.revision===p.revision,409,'练习已更新，请重新打开题组')
  if(action==='practiceAssign'){
    check(c.owner)
    check(Array.isArray(b.students)&&b.students.length&&b.students.every(id=>c.students.some(s=>s.actor===id&&s.grade===p.grade)),422,'请勾选对应年级的学生')
    await confirmOnce(q,c,b,p,c.students.filter(v=>b.students.includes(v.actor)))
    const {grade:level,...course}=p
    if(c.catalog){
      check(b.confirmed===true,422,'请确认孩子已学过这些考点')
      course.catalogVersion=c.catalog.version
      course.questions=course.questions.map((item,i)=>({...item,
        questionId:hash(JSON.stringify([p.pack,p.revision,i])),
        skillId:hash(JSON.stringify([level,p.subject,item.skill.normalize('NFKC').trim()]))}))
    }
    return learn(q,c,'assign',b,course)
  }
  if(!c.owner){
    await scoped(q,c,()=>checkOverlap(q,c,[c.actor],p))
    // A pending homework submission takes priority over a free practice attempt.
    const pending=await scoped(q,c,async()=>{
      const rows=await q.all(`SELECT id,assigned_content(id)->>'revision' AS revision FROM assignments WHERE space=$1 AND student=$2
        AND completed IS NULL AND assigned_content(id)->>'pack'=$3 AND assigned_content(id)->>'targetRef' IS NULL
        AND NOT EXISTS (SELECT 1 FROM assignments alt WHERE alt.space=assignments.space AND alt.student=assignments.student
          AND assigned_content(alt.id)->>'replaces'=assignments.id::text) ORDER BY created DESC`,c.space,c.actor,p.pack)
      return rows.find(r=>!c.catalog||c.catalog.canRead({pack:p.pack,revision:r.revision}))
    })
    if(pending)return {task:pending.id}
  }
  if(action==='practiceOpen'){
    if(!c.owner)await confirmOnce(q,c,b,p,[{actor:c.actor,grade:c.grade}])
    if(!c.owner&&c.study?.stockObserver)await scoped(q,c,()=>shadowPool(q,c,{actor:c.actor,grade:c.grade},'single',
      p.questions.map(x=>({...x,grade:p.grade,subject:p.subject,passage:p.passage}))))
    const key=q.bos?.issue(c,p)
    const round=c.catalog?c.catalog.issue(p,key):key??(c.study?id():undefined)
    if(c.study&&!c.owner)await openRound(q,c,p,round)
    return {...brief(p),round,passage:p.passage,questions:p.questions.map(x=>({
      skill:x.skill,prompt:x.prompt,options:x.options,kind:x.rule.kind,
      ...(c.owner?{answer:x.rule.answer,explanation:x.explanation,
        ...(x.alt?{repeat:x.alt.prompt,repeatAnswer:x.alt.rule.answer,repeatExplanation:x.alt.explanation}:{})}:{})
    }))}
  }
  check(action==='practiceCheck'&&!c.owner)
  if(c.catalog)check(c.catalog.validRound(p,b.round),409,'本次练习已过期，请重新打开')
  check(Array.isArray(b.answers)&&b.answers.length===p.questions.length,422,'请先答完所有题目')
  const results=p.questions.map((x,i)=>{
    const {result,reason}=assess(text(b.answers[i],100),x.rule)
    return {result,reason,...(result==='correct'?{explanation:x.explanation}:c.study?{hint:hint(p.subject,x.prompt)}:{})}
  })
  if(c.study)await saveSignals(q,c,p,b.round,results)
  await q.bos?.checked(q,c,p,b.round,results)
  return {results}
}
