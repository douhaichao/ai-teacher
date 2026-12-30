import {maxPaper,choices,keyFor} from '../../frontend/web/worksheet-format.mjs'
import {id,hash,day,scoped} from './db.mjs'
import {check,uuid,text,option,active} from './validation.mjs'
import {checkOverlap} from './study/exam-guard.mjs'
import {assess,makeRule} from '../practice/grading.mjs'
import {beginCard,transferGate} from './study/coaching.mjs'
import {cardOf,openResponse} from './study/cards.mjs'
import {mapping,releaseFor} from './study/release.mjs'
import {groupAttempts,needsPractice} from './attempts.mjs'

export const goods={meal:{cost:10,name:'鲜鱼饭'},treat:{cost:5,name:'小饼干'},bed:{cost:25,name:'软垫'},
  hut:{cost:40,name:'树屋'},wave:{cost:30,name:'挥爪'}}

function question(x,bank=false){
  check(x&&typeof x==='object',422,'请填写题目')
  const prompt=text(x.prompt,500), answer=text(x.answer??'',300,x.kind==='manual')
  const skill=text(x.skill,40)
  const activity=!bank&&['poem','dictate'].includes(x.kind)?x.kind:null
  if(activity)check(!x.repeat&&answer,422,'请为开放题填写成人复核依据，不添加自动复测')
  const rule=activity?makeRule({kind:'manual',answer}):x.kind==='word'?{kind:'word',answer}:makeRule({...x,answer})
  const alt=x.repeat?{prompt:text(x.repeat.prompt,500),rule:rule.kind==='word'?{...rule,answer:text(x.repeat.answer,300)}:makeRule({...rule,answer:x.repeat.answer??''})}:null
  if(alt)check(alt.prompt!==prompt,422,'复测请换一道题')
  const item={prompt,skill,rule,alt,...(activity?{activity}:{})}
  if(bank){
    item.explanation=text(x.explanation,350)
    if(rule.kind==='choice'){
      check(!alt&&Array.isArray(x.options)&&x.options.length===4&&/^[A-D]$/.test(answer),422,'请检查阅读题选项')
      item.options=x.options.map(v=>text(v,160))
      check(new Set(item.options).size===4,422,'选项重复')
    }else{
      check(rule.kind==='number'&&alt,422,'数学小测须提供复测题')
      alt.explanation=text(x.repeat.explanation,350)
    }
  }
  return item
}
function mark(answer,rule){
  if(rule.kind==='word'){
    const norm=s=>s.normalize('NFKC').trim().toLowerCase()
    return norm(answer)===norm(rule.answer)?{result:'correct',reason:'拼写正确'}:{result:'incorrect',reason:'请核对拼写和词形'}
  }
  return assess(answer,rule)
}
export function content(b,bank=false){
  const sheet=!bank&&b.worksheet===true&&!b.replaces
  const limit=sheet?maxPaper:12
  check(Array.isArray(b.questions)&&b.questions.length>=1&&b.questions.length<=limit,422,'每次可布置 1–'+limit+' 题')
  if(sheet)check(b.reviewed===true,422,'请先核对试卷和参考答案')
  const questions=b.questions.map(x=>question(x,bank))
  if(sheet){
    check(new Set(questions.map(x=>keyFor(x.prompt))).size===questions.length,422,'有重复题目，请检查后再布置')
    for(const x of questions){
      if(x.rule.kind!=='choice')continue
      const parsed=choices(x.prompt)
      if(parsed){
        check(parsed.options['ABCD'.indexOf(x.rule.answer.toUpperCase())],422,'单选答案超出选项范围')
        Object.assign(x,parsed)
      }
    }
  }
  return {...(sheet?{worksheet:true,passage:text(b.passage??'',3000,true)}:{}),...(b.edition?{edition:text(b.edition,60)}:{}),subject:option(b.subject,['语文','数学','英语']),title:text(b.title,48),questions,
    ...(bank?{pack:b.id,...(b.passage?{passage:text(b.passage,3000)}:{})}:{})}
}
const valid=(c,student)=>c.owner?c.students.some(x=>x.actor===student):c.actor===student

// All competing operations in the family hold the same space lock through context().
async function replaced(q,c,student,taskId){
  return q.one(`SELECT id FROM assignments WHERE space=$1 AND student=$2
    AND assigned_content(id)->>'replaces'=$3 LIMIT 1`,c.space,student,taskId)
}
async function assign(q,c,b,course=content(b)){
  check(c.owner)
  const req=uuid(b.request)
  check(Array.isArray(b.students)&&b.students.length>0,422,'请选择学生')
  const students=[...new Set(b.students.map(uuid))]
  if(c.catalog){
    students.sort()
    check(students.every(s=>valid(c,s)),422,'请选择有有效席位的学生')
  }
  let pack=await q.one('SELECT * FROM bundles WHERE space=$1 AND request=$2',c.space,req)
  if(b.replaces!=null){
    check(c.catalog&&!course.pack&&students.length===1,422,'请为原学生单独补一份作业')
    const replaces=uuid(b.replaces)
    const old=await q.one(`SELECT id,completed,progress,assigned_content(id) AS course FROM assignments
      WHERE space=$1 AND student=$2 AND id=$3 FOR UPDATE`,c.space,students[0],replaces)
    check(old?.course&&!old.progress?.tutorWithdrawn&&c.catalog.canReplace(old.course),404,'这份作业当前不可替换')
    check(!old.completed,409,'已完成的作业无需替换')
    if(!pack)check(!await replaced(q,c,students[0],replaces),409,'已经为这份作业换过题')
    course={...course,replaces}
    if(old.course.paper){
      check(course.subject===old.course.subject&&course.questions.length===1,422,'请按原科目替换一道题')
      course.paper=old.course.paper
    }
  }
  if(!pack)await checkOverlap(q,c,students,course)
  // Keep existing bank fingerprints and the local partial-delivery protocol compatible.
  const fingerprint=hash(JSON.stringify(course.paper?[course,students]:course.targetRef?[course.recommendToken,students]:
    course.revision?[course.revision,students]:c.catalog?[course,students]:course))
  if(pack){
    const legacy=c.catalog&&!course.revision&&!course.replaces&&pack.fingerprint===hash(JSON.stringify(course))
    if(legacy){
      const previous=await q.all('SELECT student FROM assignments WHERE space=$1 AND bundle=$2 ORDER BY student',c.space,pack.id)
      check(JSON.stringify(previous.map(r=>r.student))===JSON.stringify(students),409,'同一发布编号不能更改学生')
    }else check(pack.fingerprint===fingerprint,409,'同一发布编号不能更改题目或学生')
  }else pack=await q.one('INSERT INTO bundles VALUES($1,$2,$3,$4,$5,$6) RETURNING *',c.space,id(),req,fingerprint,JSON.stringify(course),c.now)
  const results=[]
  for(const student of students){
    if(!valid(c,student)){results.push({student,denied:true});continue}
    const row=await q.one(`INSERT INTO assignments(space,student,id,bundle,created,grade_snapshot) VALUES($1,$2,$3,$4,$5,$6)
      ON CONFLICT(space,student,bundle) DO NOTHING RETURNING id`,c.space,student,id(),pack.id,c.now,c.students.find(u=>u.actor===student).grade)
    const known=row??await q.one('SELECT id FROM assignments WHERE space=$1 AND student=$2 AND bundle=$3',c.space,student,pack.id)
    if(row&&course.paper&&course.replaces){
      const head=await header(q,c,{student,course})
      const part=head?.parts.find(v=>v.task===course.replaces)
      check(part,409,'此题已经替换')
      part.task=row.id
      await q.run('UPDATE study.papers SET parts=$1 WHERE space=$2 AND student=$3 AND id=$4',JSON.stringify(head.parts),c.space,student,head.id)
    }
    results.push({student,id:known.id})
  }
  return {results,bundle:pack.id}
}

export async function seed(q,c){
  const tasks=[
    ['数学','小数有多大？',[{skill:'小数位值',prompt:'3.45 中，数字 4 表示几个十分之一？只写数字。',kind:'integer',answer:'4',
      repeat:{prompt:'8.72 中，数字 7 表示几个十分之一？只写数字。',answer:'7'}},
      {skill:'保留小数位',prompt:'将 1/2 写成小数，保留两位小数。',kind:'decimal',places:2,answer:'0.50',
      repeat:{prompt:'将 1/4 写成小数，保留两位小数。',answer:'0.25'}}]],
    ['英语','在图书馆问路',[{skill:'地点词汇',prompt:'Where is the ____? 请补全“图书馆”的英文单词。',kind:'word',answer:'library',
      repeat:{prompt:'We read books at the ____. 请填入“图书馆”。',answer:'library'}}]],
    ['语文','藏在诗里的乡愁',[{skill:'诗词运用',prompt:'夜晚，在外地看见明月，想起了家乡。请写一句能表达此情此景的诗，说说你的理解。',kind:'manual',
      answer:'可用“举头望明月，低头思故乡”。重点看能否说清明月和思乡之间的联系。'}]]
  ]
  await scoped(q,c,async()=>{
    for(const [i,[subject,title,questions]] of tasks.entries())await assign(q,c,{subject,title,questions,request:id(),
      students:c.students.filter(s=>i===2||s.grade===(i===0?4:7)).map(s=>s.actor)})
  })
}
export async function task(q,c,b){
  const row=await q.one(`SELECT *,assigned_content(id) AS course FROM assignments WHERE space=$1 AND id=$2 FOR UPDATE`,c.space,uuid(b.id))
  check(row&&row.course&&canUseLesson(c,row.course)&&!row.progress.tutorWithdrawn&&valid(c,row.student)&&(!c.catalog||c.catalog.canRead(row.course)),404,'找不到这份作业')
  await writablePart(q,c,row)
  if(row.course.revision)check(!await replaced(q,c,row.student,row.id),404,'找不到这份作业')
  check(Number.isInteger(b.index)&&row.course.questions[b.index],422,'题目编号无效')
  const extra=await q.one('SELECT entry FROM variants WHERE space=$1 AND student=$2 AND task=$3 AND question=$4',
    c.space,row.student,row.id,b.index)
  if(extra)row.course.questions[b.index].alt=extra.entry
  if(b.repeat===true)await resolveRound(q,c,row,b.index)
  return row
}
async function addVariant(q,c,b){
  check(c.owner)
  const row=await task(q,c,b)
  const item=row.course.questions[b.index]
  check(row.progress[b.index]?.trouble&&!item.alt,409,'该考点不需要补题或已设置复测')
  check(!row.course.strand,409,'分级练习由知识点进度安排换题')
  const variant=question({...item.rule,skill:item.skill,prompt:item.prompt,repeat:b.repeat}).alt
  if(variant)await checkOverlap(q,c,[row.student],{questions:[variant]})
  check(variant,422,'请填写复测题和答案')
  await q.run('INSERT INTO variants VALUES($1,$2,$3,$4,$5,$6)',c.space,row.student,row.id,b.index,JSON.stringify(variant),c.now)
  return {ok:true}
}
export async function forAdvice(q,c,b){
  check(c.owner)
  const r=await task(q,c,b)
  const state=r.progress[b.index]
  check(state&&state.answer&&state.result==='needs_review',409,'仅可对待复核的作答获取建议')
  const item=r.course.questions[b.index]
  return {student:r.student,evidence:state.event,prompt:item.prompt,answer:state.answer,reference:item.rule.answer}
}
async function complete(q,c,row){
  if(!row.course.questions.every((_,i)=>row.progress[i]?.result==='correct'))return null
  if(row.course.paper)return row.completed??c.now
  await q.run(`INSERT INTO beans(space,student,request,product,delta,created) VALUES($1,$2,$3,'reward',20,$4)
    ON CONFLICT DO NOTHING`,c.space,row.student,row.course.replaces??row.id,c.now)
  return row.completed??c.now
}
import {settlePaper,attachHeaders,writablePart,header} from './study/settlement.mjs'
import {currentSource,canUseLesson} from './study/release.mjs'
import {resolveRound,bindRound,markRound} from './study/rounds.mjs'
import {lightweight,spent} from './study/support.mjs'
// Only called after readingCall verifies the model response against the saved rubric.
export async function learnWriting(q,c,taskId,previous,attemptData){
  active(c)
  const {answer,result,score,explain,practice}=attemptData
  const reason=(result==='needs_review'?'待复核 · ':'')+'简答 '+score+'/2 分。'+explain+(practice?'　针对练习 · '+practice:'')
  return scoped(q,c,()=>attempt(q,c,'submit',{id:taskId,index:3,request:id(),answer,previous},{result,reason}))
}
async function attempt(q,c,action,b,writingMark){
  const row=await task(q,c,b)
  if(action==='stepHint'){
    bindRound(c,b,row.course.questions[b.index],row.progress[b.index])
    const response=await beginCard(q,c,row,b,lightweight(row,b,c))
    // A planned method alone does not count. Attribute only the requested, unmodified hint.
    if(row.course.strand&&!b.repeat){
      const saved=row.progress.tutorHints[b.index]
      const method=row.course.strand.method
      if(['step','contrast'].includes(method)&&!response.card&&!response.reply&&response.text===row.course.questions[b.index].hint)
        saved.gradeMethod=method
      else delete saved.gradeMethod
    }
    if(b.repeat&&row.course.questions[b.index].round)await q.run(
      'UPDATE study.rounds SET assisted=true,updated=$4 WHERE space=$1 AND student=$2 AND round=$3 AND first_event IS NULL',
      c.space,row.student,row.course.questions[b.index].round,c.now)
    await q.run('UPDATE assignments SET progress=$1 WHERE space=$2 AND student=$3 AND id=$4',
      JSON.stringify(row.progress),c.space,row.student,row.id)
    return response
  }
  const adult=action==='decide'
  check(c.owner===adult)
  const key=uuid(b.request),i=b.index,question=row.course.questions[i]
  const old=row.progress[i]??{},repeat=b.repeat===true
  const contest=repeat&&action==='appeal'&&!old.retest&&old.due>c.now&&old.lastReview?.result==='incorrect'&&
    old.lastReview.event===b.previous&&old.lastReview.due<=c.now
  const prev=repeat?(contest?old.lastReview:old.retest??{}):old
  const fp=hash(JSON.stringify([action,row.id,i,b.answer,b.result,b.feedback,b.previous,repeat]))
  const hit=await q.one('SELECT fingerprint FROM evidence WHERE space=$1 AND student=$2 AND request=$3',c.space,row.student,key)
  if(hit){check(fp===hit.fingerprint,409,'重复编号的内容不匹配');return {replayed:true}}
  check((b.previous??null)===(prev.event??null),409,'这道题已有新记录，请刷新')
  bindRound(c,b,question,old,contest)
  if(repeat&&!contest)check(!question.reviewGate,409,'同类复测已合并、暂停或已掌握，请刷新进度')
  if(repeat&&(c.study||old.awaitingNew)&&!contest)check(question.round||!spent(old),409,'这道题已练过，等待新的复测题')
  if(repeat)check(old.result==='correct'&&question.alt&&old.due&&(old.due<=c.now||contest),409,'尚未到复测时间')
  if(contest){
    question.round=prev.round
    question.position=prev.position
    delete old.awaitingNew
    old.due=prev.due
    old.relapses=Math.max(0,(old.relapses??1)-1)
    delete old.lastReview
  }
  const rule=repeat?question.alt.rule:question.rule
  const event={event:id(),action,repeat,at:c.now,answer:prev.answer??'',assisted:Boolean(prev.assisted||c.classroomHint&&(!repeat||Number(c.classroomHint.due)===Number(old.due)))}
  if(q.personalGuard&&action==='submit'&&!repeat&&row.course.subject==='数学'){
    event.practiceGoal=(await q.one('SELECT goal FROM family_mastery_rule')).goal
  }
  if(repeat&&question.round)Object.assign(event,{round:question.round,position:question.position})
  if(row.course.practiceOnly&&!repeat)event.assisted=true
  if(adult){
    check(prev.event,409,'还没有收到答案')
    event.result=option(b.result,['correct','incorrect'])
    check(event.answer||event.result==='incorrect',409,'尚无学生作答，请先给提示并退回')
    event.reason=text(b.feedback,300)
  }else if(action==='appeal'){
    check(prev.event&&prev.result!=='needs_review',409,'请等待复核')
    event.result='needs_review';event.reason='申请复核 · '+text(b.feedback,180)
  }else{
    check(!['correct','needs_review'].includes(prev.result),409,'当前无需再次作答')
    if(action==='help'){
      event.result='needs_review';event.assisted=true;event.answer='';event.reason='学生请求帮助，请给一个提示'
    }else{
      check(action==='submit',404,'不支持的作答操作')
      const guidance=row.progress.tutorHints?.[String(i)+(repeat?'/'+old.due:'')]
      if(guidance?.assisted&&guidance.previous===(prev.event??null))event.assisted=true
      event.answer=text(b.answer,1000)
      if(question.written&&!repeat){
        check(writingMark&&row.course.reading,409,'请打开阅读作业，按采分点订正简答题')
        Object.assign(event,writingMark)
      }else Object.assign(event,question.activity?openResponse(question.activity,event.answer,rule.answer):mark(event.answer,rule))
      if(c.study){
        if(guidance?.gradeMethod&&guidance.previous===(prev.event??null)&&!guidance.mixed&&!guidance.reply&&
          guidance.gradeMethod===row.course.strand?.method)event.gradeMethod=guidance.gradeMethod
        const cue=row.course.strand?.cue
        if(cue&&!prev.event&&!event.assisted&&event.result==='incorrect'&&assess(event.answer,{...rule,answer:cue.value}).result==='correct'){
          event.cue={tip:cue.tip,signal:cue.signal}
          event.reason='可以先查这一步 · '+cue.tip
        }
        event.target=hash(JSON.stringify([row.grade_snapshot,row.course.subject,mapping(row.grade_snapshot,row.course.subject,question.prompt)??question.skill]))
        if(guidance?.reply&&guidance.previous===(prev.event??null)){
          event.teaching=guidance.reply.action;event.response=guidance.result
          if(guidance.version)event.cardVersion=guidance.version
          event.teachingPath=guidance.path??'local'
          if(guidance.mixed)event.mixed=true
        }
      }
    }
  }
  await q.run(`INSERT INTO evidence(space,student,task,question,request,fingerprint,id,entry,created)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,c.space,row.student,row.id,i,key,fp,event.event,JSON.stringify(event),c.now)
  if(repeat){
    await markRound(q,c,question,event)
    old.retest=event
    old.verified=event.result==='correct'&&!event.assisted
    // An adult returning a hint does not consume a retest. Keep that question open.
    if(event.answer&&event.result!=='needs_review'){
      if(event.result==='incorrect')old.relapses=(old.relapses??0)+1
      old.lastReview={...event,due:old.due}
      if(!old.verified){
        if(c.study)old.awaitingNew=true
        old.due=c.now+7*day
        old.retest=null
      }
    }
  }else{
    let trouble=!!(old.trouble||event.assisted||event.result==='incorrect')
    // An overturned first answer is not a mistake. Keep other genuine errors and requests for help.
    if(action==='decide'||action==='appeal'){
      const rows=await q.all(`SELECT entry FROM evidence WHERE space=$1 AND student=$2 AND task=$3 AND question=$4
        AND entry->>'repeat'='false' ORDER BY seq`,c.space,row.student,row.id,i)
      trouble=needsPractice(groupAttempts(rows.map(r=>r.entry)))
    }
    const keep=trouble&&event.result==='correct'&&old.result==='correct'
    const due=!row.course.strand&&trouble&&event.result==='correct'&&(!c.study||row.course.subject==='数学')?(keep&&old.due||c.now+7*day):null
    row.progress[i]={...(keep?old:{}),...event,trouble,due}
    if(c.study?.newRounds&&due)row.progress[i].correction=keep&&old.correction||event.event
  }
  const completed=await complete(q,c,row)
  await q.run('UPDATE assignments SET progress=$1,completed=$2 WHERE space=$3 AND student=$4 AND id=$5',JSON.stringify(row.progress),completed,c.space,row.student,row.id)
  if(row.course.paper)await settlePaper(q,c,row)
  return {result:event.result,completed}
}
async function buy(q,c,b){
  check(!c.owner)
  const key=uuid(b.request),product=option(b.product,Object.keys(goods))
  // context() holds the space row lock for the full transaction; serialize spends with awards.
  const old=await q.one('SELECT product FROM beans WHERE space=$1 AND student=$2 AND request=$3',c.space,c.actor,key)
  check(!await q.one('SELECT 1 FROM assignments WHERE space=$1 AND student=$2 AND id=$3',c.space,c.actor,key),409,'请使用新的购买编号')
  if(old){check(old.product===product,409,'购买编号已使用');return {replayed:true}}
  const balance=await q.one('SELECT sum(delta) AS balance FROM beans WHERE space=$1 AND student=$2',c.space,c.actor)
  check(Number(balance.balance)>=goods[product].cost,409,'学习豆不足，先去完成作业吧')
  if(c.study)check(!await q.one('SELECT 1 FROM study.papers WHERE space=$1 AND student=$2 AND id=$3',c.space,c.actor,key),409,'请使用新的购买编号')
  if(['bed','hut','wave'].includes(product))check(!await q.one('SELECT 1 FROM beans WHERE student=$1 AND product=$2',c.actor,product),409,'已经解锁')
  await q.run('INSERT INTO beans VALUES($1,$2,$3,$4,$5,$6)',c.space,c.actor,key,product,-goods[product].cost,c.now)
  return {ok:true}
}
export async function learn(q,c,action,b,course){
  active(c)
  return scoped(q,c,async()=>{
    if(action==='assign')return assign(q,c,b,course)
    if(action==='worksheetSubmit'){
      check(!c.owner)
      const row=await task(q,c,{id:b.id,index:0})
      check(row.course.worksheet&&Array.isArray(b.answers)&&b.answers.length===row.course.questions.length,422,'请完整填写试卷')
      const results=[]
      for(const [index,x] of b.answers.entries()){
        check(x&&typeof x==='object',422,'请完整填写试卷')
        results.push(await attempt(q,c,'submit',{id:b.id,index,request:x.request,answer:x.answer,previous:null}))
      }
      return {results}
    }
    if(action==='variant')return addVariant(q,c,b)
    if(action==='buy')return buy(q,c,b)
    return attempt(q,c,action,b)
  })
}
export async function snapshot(q,c,planning=false){
  if(!c.period&&!c.grace)return {tasks:[],wallets:[],goods}
  return scoped(q,c,async()=>{
    const rows=await q.all(`SELECT id,student,created,completed,grade_snapshot,progress,assigned_content(id) AS course
      FROM assignments WHERE space=$1 ORDER BY created DESC,id`,c.space)
    const taskMap=new Map(rows.map(r=>[r.id,r]))
    for(const extra of await q.all('SELECT task,question,entry FROM variants WHERE space=$1',c.space)){
      const question=taskMap.get(extra.task)?.course.questions[extra.question]
      if(question)question.alt=extra.entry
    }
    const trail=new Map()
    for(const entry of await q.all('SELECT task,question,entry FROM evidence WHERE space=$1 ORDER BY seq',c.space)){
      const key=entry.task+':'+entry.question
      if(!trail.has(key))trail.set(key,[])
      trail.get(key).push(entry.entry)
    }
    const retired=new Set(rows.map(r=>r.course.replaces).filter(Boolean))
    const kept=rows.filter(r=>canUseLesson(c,r.course)&&!r.progress.tutorWithdrawn&&!retired.has(r.id))
    const visible=c.catalog?kept.filter(r=>c.catalog.canRead(r.course)):kept
    const replacements=c.catalog&&c.owner?kept.filter(r=>!r.completed&&c.catalog.canReplace(r.course))
      .map(({id,student,created,grade_snapshot})=>({id,student,created,grade:grade_snapshot})):[]
    await attachHeaders(q,c,visible)
    for(const row of visible){
      for(const i of row.course.questions.keys())await resolveRound(q,c,row,i)
      delete row.progress.tutorHints
    }
    const extra=visible.some(r=>r.course.subject==='数学'&&r.course.questions.some((_,i)=>r.progress[i]?.result==='correct'))?
      await transferGate(q,c):()=>false
    const tasks=visible.map(({course,...row})=>({...row,title:course.title,subject:course.subject,edition:course.edition??null,
      ...(course.worksheet?{worksheet:true,passage:course.passage}:{}),
      ...(course.reading?{reading:course.reading,passage:course.passage}:{}),
      ...(course.strand?{gradedPractice:true}:{}),
      ...(course.pack?{pack:course.pack,passage:course.passage}:{}),
      ...(course.replaces?{replacement:true}:{}),
      ...(course.exam?{exam:true,practiceOnly:!!course.practiceOnly}:{}),
      ...(!currentSource(c,course)?{historyOnly:true}:{}),
      ...(course.targetRef?{targeted:true}:{}),
      ...(planning&&c.owner?{revision:course.revision,catalogVersion:course.catalogVersion,targetRef:course.targetRef,recommendToken:course.recommendToken}:{}),
      questions:course.questions.map((x,i)=>{
        const s=row.progress[i],blocked=s?.awaitingNew||!x.round&&c.study&&spent(s)||s?.correction&&!c.study
        const transfer=c.study?.coaching&&!c.owner&&!x.reviewGate&&s?.result==='correct'&&extra(row.id,i,s)&&currentSource(c,course)&&
          (!c.study.personalized||s.trouble&&s.correction&&!s.verified&&!s.lastReview&&s.due>c.now&&!course.practiceOnly)&&releaseFor(c).some(g=>g.topic===mapping(row.grade_snapshot,course.subject,x.prompt))
        return {skill:x.skill,prompt:x.prompt,kind:x.rule.kind,...(course.strand?{gradedPractice:true,...(!c.owner&&!course.strand.goal&&!course.strand.recall?{guideAvailable:true}:{}),...(!c.owner&&course.strand.checking?{checkTopic:course.strand.id}:{})}:{}),...(x.reviewGate?{reviewGate:x.reviewGate}:{}),...(transfer?{transfer:true}:{}),...(x.activity?{activity:x.activity}:{}),hasRepeat:!!x.alt||!!s?.lastReview,...(x.legacy?{unknownExposure:true}:{}),...(x.round?{round:x.round,position:x.position}:{}),...(blocked?{awaitingNew:true}:{}),
          ...(planning&&c.owner?{reserved:x.alt?.prompt}:{}),
          ...(x.written?{written:true}:{}),...(x.options?{options:x.options}:{}),
          ...(x.explanation&&(c.owner||s?.result==='correct'||course.exam)?{explanation:x.explanation}:{}),
          ...(!x.reviewGate&&!blocked&&x.alt?.explanation&&(c.owner||s?.retest?.result==='correct')&&s?.due&&s.due<=c.now?{repeatExplanation:x.alt.explanation}:{}),
          history:trail.get(row.id+':'+i)??[],...(c.owner?{answer:x.rule.answer,places:x.rule.places}:{}),
          ...(!x.reviewGate&&!blocked&&x.alt&&s?.due&&s.due<=c.now?{repeat:x.alt.prompt,...(c.owner?{repeatAnswer:x.alt.rule.answer}:{})}:{})}
      })}))
    for(const t of tasks)for(const x of t.questions)for(const e of x.history)delete e.target
    const wallets=await q.all(`SELECT student,product,sum(delta)::int AS delta,count(*)::int AS quantity
      FROM beans WHERE space=$1 GROUP BY student,product ORDER BY product`,c.space)
    return {tasks,wallets,goods,...(visible.length!==kept.length?{unavailableTasks:kept.length-visible.length}:{}),
      ...(replacements.length?{replacements}:{})}
  })
}
export async function exportData(q,c){
  check(c.period||c.grace)
  const data=await snapshot(q,c)
  const history=await scoped(q,c,()=>q.all('SELECT task,student,question,created,entry FROM evidence ORDER BY seq'))
  const visible=new Set(data.tasks.map(t=>t.id))
  return {...data,history:history.filter(entry=>visible.has(entry.task)),space:c.label,exportedAt:c.now}
}
