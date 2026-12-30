import {shelfAudio} from './shelf.mjs'
import {fieldAudio} from '../study/fieldwork.mjs'
import {check} from '../validation.mjs'
import {scoped,hash} from '../db.mjs'
import {dictationPhrase} from '../study/cards.mjs'
import {task} from '../learning.mjs'
import {settingsFor} from '../study/paper.mjs'
import {checkOverlap} from '../study/exam-guard.mjs'
import {spent} from '../study/support.mjs'
import {bindRound} from '../study/rounds.mjs'
import {dailyWords} from '../study/words.mjs'
import {audioQueue} from './audio-queue.mjs'
import {qwenDefaults,wordLine} from './audio-cache.mjs'
import {defaultVoices,sentences,teacherFor} from './voices.mjs'

export function profiles(pref={},paired=false){
  const voices={},live={},fixed={}
  for(const [subject,base] of Object.entries(defaultVoices)){
    if(paired){
      const rate=pref.teacherRates?.[subject]
      voices[subject]=live[subject]=fixed[subject]=teacherFor(subject,rate)
      continue
    }
    const saved=pref[subject]
    voices[subject]=saved||base
    live[subject]=pref.live?.[subject]||(saved&&!saved.engine?saved:base)
    fixed[subject]=pref.fixed?.[subject]||(saved?.engine==='qwen3'?saved:
      {engine:'qwen3',sid:qwenDefaults[subject],speed:1})
  }
  return {voices,live,fixed}
}

export function lessonAudio({app,voice,withUser,prefs,clock,protectedWork,bookRequest}){
  const queue=audioQueue(voice)
  const attempts=new Map()
  const roundKey=(auth,b)=>hash(JSON.stringify([auth.stamp,b.pack,b.revision,b.round]))
  // Only successful assignment results supply a recipient, never request JSON.
  // Preparing files does not create a student session or authorize playback.
  const asStudent=(auth,fn,recipient)=>withUser(auth,async(q,c)=>{
    if(recipient){
      const member=c.students.find(x=>x.actor===recipient)
      check(member&&c.kind==='family')
      c={...c,owner:false,role:'student',actor:member.actor,grade:member.grade,students:[]}
      check(!await protectedWork(q,c),423)
    }
    const packs=await app.studyCatalog(q,c)
    check(c.study&&q.examGuard&&!c.study.online,403,'未开放本机课程朗读')
    const fixed=profiles((await prefs(q,c))?.voices,voice.paired).fixed
    return scoped(q,c,async()=>{
      const policy=await settingsFor(q,c,c)
      check(policy.audio,403,'家长未开启本机朗读')
      return fn(q,c,packs,fixed,policy)
    })
  },!!recipient)
  async function source(auth,b,recipient){
    return asStudent(auth,async(q,c,packs,fixed)=>{
      let course,progress={},passed
      const idx=b.index??0
      check(Number.isInteger(idx)&&idx>=0,422)
      if(b.field){
        const prompt=await fieldAudio(q,c,b.field)
        const {sid,speed}=fixed.chinese
        const commands=sentences(prompt,'chinese','qwen3').map(text=>({scope:'field-v1',sid,text}))
        return [{kind:'field',index:0,speed,commands,visible:true}]
      }
      if(b.id){
        const row=await task(q,c,{id:b.id,index:idx,repeat:b.repeat===true})
        check(row.student===c.actor&&row.grade_snapshot===c.grade,404,'作业已变更')
        course=row.course
        progress=row.progress
        if(b.repeat){
          const x=course.questions[idx],p=progress[idx]
          bindRound(c,b,x,p)
          check(x.alt&&p?.result==='correct'&&p.due&&p.due<=c.now&&!p.awaitingNew&&(x.round||!spent(p)),404)
        }
      }else{
        const attempt=attempts.get(roundKey(auth,b))
        check(attempt&&attempt.until>clock(),409,'请重新打开练习')
        course=packs.get(b.pack)
        check(course&&course.grade===c.grade&&course.revision===b.revision,404,'练习不可用')
        await checkOverlap(q,c,[c.actor],course)
        passed=attempt.passed
      }
      const scope=hash(JSON.stringify([c.space,c.actor,c.grade,course.revision]))
      const entries=[]
      function add(kind,index,raw,visible=true){
        if(!raw)return
        const subject=course.subject==='数学'?'math':course.subject==='英语'&&!/[\u3400-\u9fff]/u.test(raw)?'english':'chinese'
        const {sid,speed}=fixed[subject]
        const commands=sentences(raw,subject,'qwen3').map(text=>({scope,sid,text}))
        if(commands.length)entries.push({kind,index,commands,speed,visible})
      }
      add('passage',0,course.passage)
      for(const [i,x] of course.questions.entries()){
        if(course.subject==='英语'){
          const english=prompt=>prompt.replace(/[^a-zA-Z ,.’'?!]/g,' ').trim()
          add('english',i,english(x.prompt))
          if(b.repeat&&idx===i)add('reviewEnglish',i,english(x.alt.prompt))
        }
        if(x.activity==='dictate'&&course.subject==='语文'){
          // Only the dictated phrase. Never send a rubric or correction notes to speech.
          const phrase=dictationPhrase(x.rule.answer)
          if(phrase)add('dictation',i,phrase.replace(/[。！？]+$/u,'')+'。')
        }
        add('explanation',i,x.explanation,passed?passed.has(i):!!course.exam||progress[i]?.result==='correct')
        if(b.repeat&&idx===i)add('review',i,x.alt?.explanation,progress[i]?.retest?.result==='correct')
      }
      return entries
    },recipient)
  }
  function allowed(auth,b,entry,recipient){
    return async()=>{
      try{
        const next=(await source(auth,b,recipient)).find(e=>e.kind===entry.kind&&e.index===entry.index)
        return !!next&&JSON.stringify(next.commands)===JSON.stringify(entry.commands)
      }catch{return false}
    }
  }
  async function warm(auth,b,recipient){
    const entries=await source(auth,b,recipient)
    for(const e of entries)await queue.warm(e.commands,allowed(auth,b,e,recipient))
  }
  async function clip(auth,b){
    const entry=(await source(auth,b)).find(e=>e.kind===b.kind&&e.index===b.index)
    check(entry?.visible,404,'当前内容暂不可朗读')
    const cmd=entry.commands[b.part]
    check(Number.isInteger(b.part)&&cmd,422)
    const audio=await queue.request(cmd,allowed(auth,b,entry),true)
    if(!audio)return voice.paired?{pending:true,teacher:true}:{pending:true}
    const latest=(await source(auth,b)).find(e=>e.kind===entry.kind&&e.index===entry.index)
    check(latest?.visible&&JSON.stringify(latest.commands[b.part])===JSON.stringify(cmd),409,'课程或朗读权限已变更')
    return {audio,count:entry.commands.length,playbackRate:latest.speed,...(voice.paired?{teacher:cmd.sid===1?'英语女老师':'语数男老师'}:{})}
  }
  async function word(auth,b){
    const get=async()=>{
      const fixed=await withUser(auth,async(q,c)=>profiles((await prefs(q,c))?.voices,voice.paired).fixed.english)
      const word=await app.call('coachWords',{},auth.sid,auth.stamp)
      check(word.audio&&word.entry&&b.today===word.today&&b.index===word.index,409,'今日单词或朗读授权已变化')
      return {cmd:{scope:'vocabulary',sid:fixed.sid,text:wordLine(word.entry)},speed:fixed.speed}
    }
    const {cmd,speed}=await get()
    const verify=async()=>{
      try{return JSON.stringify((await get()).cmd)===JSON.stringify(cmd)}catch{return false}
    }
    const audio=await queue.request(cmd,verify,true)
    if(!audio)return voice.paired?{pending:true,teacher:true}:{pending:true}
    check(await verify(),409,'今日单词或朗读授权已变化')
    return {audio,count:1,playbackRate:speed,...(voice.paired?{teacher:'英语女老师'}:{})}
  }
  async function vocabulary(auth,r){
    const sid=await asStudent(auth,(_q,_c,_p,f)=>f.english.sid)
    const first=dailyWords(0,20).findIndex(x=>x.word===r.entry.word)
    if(first<0)return
    await queue.warm(dailyWords(first,r.remaining).map(x=>({scope:'vocabulary',sid,text:wordLine(x)})),
      ()=>asStudent(auth,(_q,_c,_p,f,policy)=>policy.words&&f.english.sid===sid).catch(()=>false))
  }
  // Observe only successful server responses. Practice audio never opens or grades a round.
  async function observe(action,r,b,auth){
    if(action==='lessonFieldAssign'&&r.field&&r.student){
      warm(auth,{field:r.field},r.student).catch(()=>{})
    }else if(['practiceAssign','assign'].includes(action)){
      for(const {student,id} of r.results??[])if(id&&student)warm(auth,{id},student).catch(()=>{})
    }else if(action==='state'&&r.study&&!r.owner&&r.period){
      auth={...auth,stamp:r.stamp}
      r.lessonAudio=await asStudent(auth,()=>true).catch(()=>false)
      if(r.lessonAudio&&!voice.paired){
        const next=r.tasks.filter(t=>!t.completed&&t.grade_snapshot===r.grade&&(t.passage||t.pack||t.subject==='英语'||t.questions.some(x=>x.activity==='dictate'))).slice(0,3)
        for(const t of next)warm(auth,{id:t.id}).catch(()=>{})
      }
    }else if(action==='practiceOpen'&&r.round&&!r.task){
      for(const [k,v] of attempts)if(v.until<=clock())attempts.delete(k)
      if(attempts.size>=100)attempts.delete(attempts.keys().next().value)
      const ref={pack:r.pack,revision:r.revision,round:r.round}
      attempts.set(roundKey(auth,ref),{until:clock()+3600000,passed:new Set()})
      warm(auth,ref).catch(()=>{})
    }else if(action==='practiceCheck'&&r.results){
      const attempt=attempts.get(roundKey(auth,b))
      if(attempt)attempt.passed=new Set(r.results.flatMap((x,i)=>x.result==='correct'?[i]:[]))
    }else if(['coachWords','coachWordDone'].includes(action)&&r.audio&&r.entry){
      if(!voice.paired)vocabulary(auth,r).catch(()=>{})
    }
  }
  return {observe,clip,word,warm,queue,book:shelfAudio({asStudent,queue,request:bookRequest}),close(){attempts.clear();queue.close()}}
}
