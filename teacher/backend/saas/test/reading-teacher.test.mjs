import test from 'node:test'
import assert from 'node:assert/strict'
import {day,id,hash} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'
import {fixture} from './tutor-fixture.mjs'
import {profileFor,chooseReading,skills} from '../study/reading-path.mjs'
import {gradeShelf,readingPayload,validateQuestions} from '../study/reading.mjs'

const child={actor:id(),grade:4}
const fact=(n,wrong=-1,range=n)=>({
  student:child.actor,grade:4,book:'zh-race',edition:'v1',created:n*day,submitted:n*day+1000,scheduled:n,
  first_page:range,last_page:range,quiz:[0,1,2].map(()=>({answer:'A'})),answers:[0,1,2].map(i=>i===wrong?'B':'A')
})
test('按语言、学生和年级独立跟踪，重复读同一片段不能刷掌握',()=>{
  for(let skill=0;skill<3;skill++){
    const rows=[fact(1,skill),fact(2,skill)]
    const profile=()=>profileFor(rows,child)[0]
    assert.equal(profile().level,0)
    assert.deepEqual(profile().skills.slice(0,2),[skill,skill])
    assert.equal(profileFor(rows,child)[1].attempts,0)
    assert.equal(profileFor(rows,{...child,actor:id()})[0].attempts,0)
    assert.equal(profileFor(rows,{...child,grade:7})[0].attempts,0)
    assert.equal(profileFor(rows,child,day*3)[0].attempts,0)
    rows.push(fact(3),fact(3,-1,8),fact(4,-1,3),fact(5,-1,3))
    assert.equal(profile().measures[skill].streak,1)
    assert.equal(profile().focus,skill)
    rows.push(fact(6),fact(7))
    assert.equal(profile().level,2)
    assert.equal(profile().focus,null)
    assert.deepEqual(profile().skills,[0,1,2])
    rows.push(fact(8,skill),fact(9,skill))
    assert.equal(profile().focus,skill)
  }
})

const mock=(order=[0,1,2])=>{
  const qs=order.map((k,i)=>({prompt:['人物提到了什么','可以推断出什么','这段话的主旨是什么'][k]+i+'？',
    why:'结合原文可以确定。',correct:'甲',wrongOne:'乙',wrongTwo:'丙',evidence:1}))
  return {usage:{prompt_tokens:380,completion_tokens:100},choices:[{finish_reason:'stop',message:{content:JSON.stringify({questions:qs})}}]}
}
test('专项出题遵循服务端题型编排，不将个人档案或历史错题传给豆包',()=>{
  const book={...gradeShelf(4).get('zh-race'),job:{teacher:{level:0,skills:[1,1,0],focus:1,reason:'private'}}}
  const payload=readingPayload(book)
  assert.ok(!JSON.stringify(payload).includes('private'))
  assert.match(payload.messages[0].content,/第2题，题干固定为“结合上下文/)
  assert.throws(()=>validateQuestions(book,mock()))
  assert.equal(validateQuestions(book,mock([1,1,0])).length,3)
  const copy={...book,pages:['甲是我的朋友。']}
  assert.throws(()=>validateQuestions(copy,mock([1,1,0])),/推断题过于接近原文细节/)
})

async function connected(t,extra={}){
  const sent=[]
  const model={enabled:true,verifiedRates:true,spaces:new Set(),send:async payload=>{
    sent.push(payload)
    return mock(model.order)
  }}
  const f=await fixture(t,{disk:true,grades:[4,7],study:{personalized:true,individual:true,model},...extra})
  model.spaces.add(f.parent.space)
  for(const u of [f.parent,...f.kids,...(f.other?[f.other.parent]:[])])
    await f.app.db.tx(q=>q.run('UPDATE sessions SET native_digest=$1 WHERE actor=$2',hash(u.actor),u.actor))
  return {f,model,sent,p:f.parent,a:f.kids[0],b:f.kids[1]}
}
const manual=(student,date,book)=>({student:student.actor,date,grade:student.grade,start:1,daily:2,
  id:book.id,version:book.version,request:id(),through:false})
test('每日任务只发布一次，预览无副作用，撤回不补发，手动优先，暂停和测评生效',async t=>{
  const {f,sent,p,a,b}=await connected(t,{second:true})
  const control=paused=>({student:a.actor,paused})
  await assert.rejects(a.send('readingCoach',control(true)))
  await assert.rejects(f.other.parent.send('readingCoach',control(true)))
  await assert.rejects(p.send('readingDay'))
  await assert.rejects(a.send('readingDay',{student:b.actor}))
  const plan=()=>a.send('readingDay')
  const view=async u=>(await u.state()).readWork
  const peek=await a.send('readingDay',{preview:true})
  assert.equal(peek.reason,'ready')
  assert.deepEqual(peek.plans.map(p=>p.lang),['zh','en'])
  assert.equal((await view(p)).jobs.length,0)
  await p.send('readingCoach',control(true))
  assert.equal((await plan()).reason,'paused')
  assert.equal((await b.send('readingDay')).work.jobs[0].grade,7)
  await p.send('readingCoach',control(false))
  const race=await Promise.all([plan(),plan()])
  assert.deepEqual(race.map(x=>x.reason).sort(),['new','scheduled'])
  assert.equal((await view(a)).jobs.length,2)
  await f.restart()
  assert.equal((await plan()).reason,'scheduled')
  const {jobs,today}=await view(a)
  const one=jobs.find(j=>j.lang==='zh')
  assert.equal(jobs.find(j=>j.lang==='en').teacher.level,1)
  assert.equal((await view(f.other.parent)).jobs.length,0)
  assert.ok(one.teacher)
  await p.send('readingAssign',manual(a,today,gradeShelf(4).get('zh-race')))
  const replaced=(await view(a)).jobs
  assert.equal(replaced.length,2)
  assert.equal(replaced.find(j=>j.lang==='en').job,jobs.find(j=>j.lang==='en').job)
  const replacement=replaced.find(j=>j.lang==='zh')
  assert.ok(!replacement.teacher)
  await assert.rejects(a.send('readingOpen',{job:one.job,id:one.id,version:one.version}))
  await f.advance(day)
  assert.equal((await plan()).reason,'continue')
  await p.send('readingCancel',{job:replacement.job})
  const next=await plan()
  await p.send('readingCancel',{job:next.job})
  assert.equal((await plan()).reason,'scheduled')
  await f.advance(day)
  await a.send('followSkip')
  assert.equal((await plan()).reason,'rest')
  await f.advance(day)
  const paper=id()
  await f.app.db.tx(async q=>{
    await q.run(`INSERT INTO study.exams(space,student,id,grade,request,version,created,plan,state,revision)
      VALUES($1,$2,$3,4,$4,'mock',$5,'{"items":[]}','{}',$6)`,a.space,a.actor,paper,id(),f.now(),id())
    await q.run('INSERT INTO study.exam_days VALUES($1,$2,$3,$4,300)',a.space,a.actor,localDay(f.now()),paper)
  })
  assert.equal((await plan()).reason,'rest')
  await f.advance(day)
  await p.send('studyPreference',control(true))
  assert.equal((await plan()).reason,'held')
  await p.send('studyPreference',control(false))
  for(let i=1;i<=3;i++)await f.assign(a,i)
  await p.send('assign',{request:id(),students:[a.actor],subject:'数学',title:'课堂任务',
    questions:[{kind:'integer',skill:'加法',prompt:'1+1',answer:'2'}]})
  assert.equal((await plan()).reason,'time')
  assert.equal(sent.length,0)
  assert.equal((await f.ledger()).balance,0)
})

test('错两天后下发真正的专项题，首次错答与订正分别记账，三次独立通过后停止强化',async t=>{
  const {f,sent,p,a,model}=await connected(t)
  const view=async u=>(await u.state()).readWork
  const attempt=async(j,wrong)=>{
    const ref={job:j.job,id:j.id,version:j.version}
    const r=await a.send('readingOpen',ref)
    for(let n=2;n<=r.pages.length;n++)await a.send('readingPage',{...ref,previous:n-1,page:n})
    await a.send('readingFinish',ref)
    model.order=j.teacher?.skills??[0,1,2]
    const q=await a.send('readingQuiz',{...ref,request:id(),confirmed:true})
    const keys=q.questions.map(x=>'ABC'[x.options.indexOf('甲')])
    const answers=[...keys]
    if(wrong)answers[1]='ABC'.replace(keys[1],'')[0]
    const {progress}=await a.send('readingSubmit',{...ref,answers})
    if(wrong){
      const task=await f.task(a,progress.task)
      assert.equal(task.progress[1].trouble,true)
      await a.send('submit',{id:progress.task,index:1,request:id(),answer:keys[1],previous:task.progress[1].event})
    }
    return progress.task
  }
  for(const book of [...gradeShelf(4).values()].filter(x=>x.lang==='zh').slice(0,2)){
    await p.send('readingAssign',manual(a,(await view(p)).today,book))
    await attempt((await view(a)).jobs.at(-1),true)
    await f.advance(day)
  }
  const current=async()=>(await view(p)).guides.find(g=>g.student===a.actor).profiles[0]
  assert.equal((await current()).focus,1)
  let hits=0,total=0
  while(hits<3&&total<8){
    const r=await a.send('readingDay')
    assert.equal(r.reason,'new')
    const job=r.work.jobs.find(j=>j.lang==='zh'&&j.date===r.work.today)
    if(job.lang==='zh'){
      assert.equal(job.teacher.focus,1)
      assert.equal(job.teacher.level,0)
      assert.deepEqual(job.teacher.skills.slice(0,2),[1,1])
      hits++
    }
    const key=await attempt(job,false)
    const task=await f.task(a,key)
    assert.deepEqual(task.questions.map(x=>x.skill),job.teacher.skills.map(k=>'阅读·'+skills[k]))
    total++
    await f.advance(day)
  }
  assert.equal(hits,3)
  assert.equal((await current()).focus,null)
  assert.equal((await current()).measures[1].mastered,true)
  assert.equal(sent.length,total+2)
  assert.equal((await f.ledger()).balance,20*(total+2))
})

test('家长报告用实际题型数作为分母，两道推断保留首答，未测主旨不展示零分',async()=>{
  const {readingDesk}=await import('../../../frontend/web/reading-work.mjs')
  const state={owner:true,students:[{actor:'kid',grade:4,label:'合成'}],readWork:{today:'2026-12-27',catalog:{4:[]},jobs:[
    {teacher:{skills:[1,1,0],level:0,reason:'加强推断'},first:[true,false,true],student:'kid',
      lang:'zh',date:'2026-12-27',submitted:'2026-12-27',title:'测试读本',grade:4,start:1,end:2,count:2,
      progress:{completed:true,finished:true,task:'test',score:2}}]}}
  const desk=readingDesk(state,{button:()=>'',esc:x=>x})
  const html=desk.report({student:'kid',subject:'语文',start:Date.parse('2026-12-25T00:00:00Z')})
  assert.match(html,/关系推断<\/span><progress value="1" max="2"><\/progress><b>1 \/ 2/)
  assert.match(html,/提取细节<\/span><progress value="1" max="1"><\/progress><b>1 \/ 1/)
  assert.match(html,/理解主旨<\/span><progress [^>]+><\/progress><b>暂无/)
  assert.match(html,/67%/)
})

test('九个年级双语选整篇，按字数词数分层，排除读过、读到一半、预约和时间不足',()=>{
  for(let grade=1;grade<=9;grade++){
    const books=gradeShelf(grade)
    for(const profile of profileFor([],child)){
      const pick=(level,extra={})=>chooseReading({books,rows:[],free:[],profile:{...profile,level},seconds:390,...extra})
      const choices=[0,1,2].map(level=>pick(level))
      for(const {book,start,end,cost,teacher} of choices){
        assert.equal(book.grade,grade)
        assert.equal(book.lang,profile.lang)
        assert.equal(start,1)
        assert.equal(end,book.pages.length)
        assert.ok(cost<=390&&teacher.size>0)
      }
      const [a,b,c]=choices.map(p=>p.teacher.size)
      assert.ok(a<b&&b<c,[grade,profile.lang,a,b,c])
      const book=choices[1].book
      if(grade===4||grade===7)assert.ok(profile.lang==='zh'?b>=(grade===4?350:600):b>=(grade===4?110:220))
      const entry={book:book.id,edition:book.version,reached:1}
      assert.notEqual(pick(1,{free:[entry]}).book.id,book.id)
      assert.notEqual(pick(1,{rows:[{...entry,scheduled:22}]}).book.id,book.id)
      assert.equal(pick(1,{seconds:10}).reason,'time')
      assert.equal(pick(1,{books:new Map([[book.id,book]]),free:[entry]}).reason,'exhausted')
    }
  }
})

test('按孩子分科设置，不能越权，不影响暂停；旧任务只升级未打开的那科',async t=>{
  const {f,a,b,p}=await connected(t)
  const levels={student:b.actor,zh:0,en:2}
  await assert.rejects(b.send('readingCoach',levels))
  await assert.rejects(p.send('readingCoach',{...levels,zh:3}))
  await p.send('readingCoach',{student:b.actor,paused:true})
  await p.send('readingCoach',levels)
  assert.equal((await b.send('readingDay')).reason,'paused')
  await p.send('readingCoach',{student:b.actor,paused:false})
  const preview=await b.send('readingDay',{preview:true})
  assert.deepEqual(preview.plans.map(x=>x.level),[0,2])
  assert.deepEqual((await a.send('readingDay',{preview:true})).plans.map(x=>x.level),[1,1])
  const first=await b.send('readingDay')
  assert.equal(first.issued.length,2)
  const en=first.work.jobs.find(j=>j.lang==='en'),zh=first.work.jobs.find(j=>j.lang==='zh')
  await b.send('readingOpen',{id:en.id,version:en.version,job:en.job})
  await f.app.db.tx(q=>q.run("UPDATE reader_jobs SET teacher=teacher-'paired' WHERE student=$1",b.actor))
  assert.equal((await b.send('readingDay',{preview:true})).plans.length,1)
  const next=await b.send('readingDay')
  assert.equal(next.issued.length,1)
  assert.equal(next.work.jobs.length,2)
  assert.equal(next.work.jobs.find(x=>x.lang==='en').job,en.job)
  assert.notEqual(next.work.jobs.find(x=>x.lang==='zh').job,zh.job)
  assert.equal((await b.send('readingDay')).reason,'scheduled')
  const payload=readingPayload({...gradeShelf(7).get(en.id),job:en})
  assert.match(payload.messages[0].content,/较难档/)
  assert.match(payload.messages[0].content,/初中英语阅读/)
})

test('初中英文章节按档取材，较难档要求跨线索，验题支持英文推断与概括',()=>{
  for(let g=7;g<=9;g++)for(const lang of ['zh','en']){
    const available=[...gradeShelf(g).values()].filter(b=>b.lang===lang)
    assert.deepEqual([...new Set(available.map(b=>b.level))].sort(),[0,1,2])
  }
  const book={...gradeShelf(7).get('en-newlunch'),job:{teacher:{skills:[0,1,2],level:2}}}
  assert.match(readingPayload(book).messages[0].content,/两处线索/)
  const response=mock(),questions=JSON.parse(response.choices[0].message.content).questions
  const prompts=['What did Max ask the photographer to include?','What can we infer from the missing records?','Which sentence best describes the main idea?']
  for(const [i,q] of questions.entries()){q.prompt=prompts[i];q.wrongThree='丁'}
  response.choices[0].message.content=JSON.stringify({questions})
  assert.equal(validateQuestions(book,response).length,3)
})
