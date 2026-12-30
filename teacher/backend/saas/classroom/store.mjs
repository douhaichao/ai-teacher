import {readSQL} from '../../../sql.mjs'
import {lessonAudio,profiles} from './lesson-audio.mjs'
import {questionLinks} from './question-links.mjs'
import {teach} from './teaching.mjs'
import {check,uuid,active} from '../validation.mjs'
import {context} from '../access.mjs'
import {hash,id,day} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'
import {rate,reserveUsage,settle} from '../advisor.mjs'
import {sample,qwenExample,sentences,validateVoice,teacherFor} from './voices.mjs'

import {protectedWork} from '../study/exam-guard.mjs'
export {protectedWork}
const blocked='请先完成独立测评，或在测评里明确转为练习。'
const clean=v=>String(v).replace(/[\w.-]+@[\w.-]+\.\w+|[0-9]{7,}/g,'[已省略]')
function bounded(v,n){
  check(typeof v==='string'&&v.trim().length>0&&v.length<=n&&!v.includes('\0'),422,'请检查输入内容和长度')
  return v.trim()
}
const subjectNames={general:'综合',chinese:'语文',math:'数学',english:'英语'}
function localAnswer(question,subject){
  const calc=/^\s*(\d{1,5})\s*([+＋×*÷/－-])\s*(\d{1,5})\s*(?:[=？?]|等于多少)?\s*$/.exec(question)
  if(calc){
    const [,a,op,b]=calc,x=Number(a),y=Number(b)
    if('÷/'.includes(op)&&y===0)return '除数不能是零。可以换一个除数，再试一试。'
    const answer='＋+'.includes(op)?x+y:'-－'.includes(op)?x-y:'×*'.includes(op)?x*y:x/y
    return '先估一估结果，再算一遍。'+a+op+b+(Number.isInteger(answer)?' 等于 ':' 约等于 ')+Number(answer.toFixed(5))+'。你能用逆运算检查吗？'
  }
  if(/小数位值|0\.40?\s*(和|与|=)\s*0\.40?/.test(question))return '试着把一元钱分成一百份。零点四元是四角，零点四零元是四十个一分。数一数，它们相差几分？'
  if(/绝对值/.test(question))return '在数轴上标出零，再标出你要找的数。绝对值就是这个点到零的距离。负三到零有几个单位？'
  if(subject==='english')return '先找句子里谁在做什么，再读一遍。Try this sentence. I read a book every day.'
  if(subject==='chinese')return '先圈出题目里的关键词，再回到原文找一句支持你想法的话。用自己的话说说这句话的意思。'
  return '先把你知道的条件和卡住的那一步写下来。这里可以练四则运算、小数位值和绝对值。其他问题可以请家长开启云答疑。'
}
export async function classroom(app,{provider=null,voice,clock=Date.now,bookRequest}={}){
  const synthesizing=new Map(),recent=new Map()
  const db=app.db,jobs=new Map(),limits=new Map(),links=questionLinks(app,clock,protectedWork)
  await db.tx(async q=>{
    await q.exec(await readSQL('postgresql/classroom/01-common.sql'))
    await q.exec(await readSQL('postgresql/classroom/02-local.sql'))
    await q.run("UPDATE classroom_turns SET status='interrupted' WHERE status='streaming'")
  })
  const prefs=(q,c,student=c.actor)=>q.one('SELECT * FROM classroom_prefs WHERE space=$1 AND student=$2',c.space,student)
  function abort(space,student,thread){
    for(const j of jobs.values())if(j.space===space&&j.actor===student&&(!thread||j.thread===thread))j.controller.abort()
  }
  async function withUser(auth,fn,owner=false){
    return db.tx(async q=>{
      const c=await context(q,auth.sid,clock(),auth.stamp,false)
      check(c.owner===owner,403)
      active(c)
      if(!owner)check(!await protectedWork(q,c),423,blocked)
      return fn(q,c,[c.space,c.actor])
    })
  }
  async function generate(j){
    const {controller,auth,space,actor,request,thread,messages}=j
    let state='interrupted',usage,reply='',saved=0,last=0
    async function flush(){
      if(controller.signal.aborted)throw Error('stopped')
      await withUser(auth,async(q,c,p)=>{
        check(c.actor===actor&&c.space===space&&(await prefs(q,c))?.cloud)
        const r=await q.run("UPDATE classroom_turns SET reply=$4 WHERE space=$1 AND student=$2 AND request=$3 AND status='streaming'",...p,request,reply)
        check(r.affectedRows===1)
        await app.rememberShown(q,c,reply)
      })
      saved=reply.length;last=clock()
    }
    try{
      await flush()
      for await(const chunk of provider(messages,controller.signal)){
        if(chunk.usage)usage=chunk.usage
        if(controller.signal.aborted)break
        if(typeof chunk.text==='string'){
          reply+=chunk.text
          check(reply.length<=5000,502)
          if(!saved||clock()-last>=130)await flush()
        }
      }
      if(reply.length>saved)await flush()
      if(reply.trim()&&!controller.signal.aborted)state='completed'
    }catch{}finally{
      if(controller.signal.aborted)state='stopped'
      await db.tx(async q=>{
        if(usage&&[usage.prompt_tokens,usage.completion_tokens].every(v=>Number.isSafeInteger(v)&&v>=0&&v<10000000))
          await settle(q,space,actor,request,usage.prompt_tokens,usage.completion_tokens)
        await q.run("UPDATE classroom_turns SET status=$4 WHERE space=$1 AND student=$2 AND request=$3 AND status='streaming'",space,actor,request,state)
      })
      jobs.delete(j.key)
    }
  }
  const turnBy=(q,p,req)=>q.one('SELECT thread,request,question,reply,status,fingerprint,saved FROM classroom_turns WHERE space=$1 AND student=$2 AND request=$3',...p,uuid(req))
  async function threadBy(q,p,thread){
    const t=await q.one('SELECT thread,title,subject,version,origin FROM classroom_threads WHERE space=$1 AND student=$2 AND thread=$3',...p,uuid(thread))
    check(t,404,'未找到会话');return t
  }
  const lessons=voice?.cache?lessonAudio({app,voice,withUser,prefs,clock,protectedWork,bookRequest}):null
  async function call(action,b,auth){
    if(action==='talkConsent')return withUser(auth,async(q,c)=>{
      check(c.kind==='family'&&!c.demo)
      if(b.student){
        check(c.students.some(x=>x.actor===b.student)&&typeof b.enabled==='boolean'&&(!b.enabled||!!provider))
        await q.run(`INSERT INTO classroom_prefs(space,student,cloud) VALUES($1,$2,$3) ON CONFLICT(space,student) DO UPDATE SET cloud=$3`,c.space,b.student,b.enabled)
        if(!b.enabled)abort(c.space,b.student)
      }
      const allowed=(await q.all('SELECT student FROM classroom_prefs WHERE space=$1 AND cloud',c.space)).map(x=>x.student)
      return {available:!!provider,allowed:c.students.filter(x=>allowed.includes(x.actor)).map(x=>x.actor)}
    },true)
    if(action==='talkStep')return links.step(b,auth)
    if(action==='talkCancel'){
      await withUser(auth,async()=>{})
      synthesizing.get(hash(auth.stamp+':'+uuid(b.playId)))?.abort()
      return {ok:true}
    }
    if(['talkBook','talkClip','talkWarm','talkWord','talkAudio'].includes(action)){
      const stamp=clock()
      for(const [key,old] of limits)if(old.until<=stamp)limits.delete(key)
      const bucket=limits.get(auth.stamp)||{until:stamp+60000,n:0}
      check(++bucket.n<=90,429,'朗读过于频繁，请稍后再试');limits.set(auth.stamp,bucket)
      if(action==='talkBook'){
        check(voice?.paired&&lessons,503,'服务端暂未启用书架朗读')
        return lessons.book(auth,b)
      }
      if(action==='talkClip'||action==='talkWarm'){
        check(lessons,503,'本机课程朗读未开启')
        if(action==='talkClip')return lessons.clip(auth,b)
        await lessons.warm(auth,{id:uuid(b.id)})
        return {ok:true}
      }
      if(action==='talkWord'&&lessons)return lessons.word(auth,b)
      const get=async()=>{
        if(action==='talkWord'){
          const voicePref=await withUser(auth,async(q,c)=>profiles((await prefs(q,c))?.voices,voice?.paired).fixed.english)
          const word=await app.call('coachWords',{},auth.sid,auth.stamp)
          check(word.audio&&word.entry&&b.today===word.today&&b.index===word.index,409,'今日单词或朗读授权已变化')
          return {...voicePref,text:word.entry.word+'. '+word.entry.sentence,count:1}
        }
        return withUser(auth,async(q,c,p)=>{
          const selected=voice?.paired?teacherFor(b.subject,b.speed):validateVoice(b)
          const settings=b.preview===true&&!b.hintId?selected:profiles((await prefs(q,c))?.voices,voice?.paired).live[b.subject]
          let parts
          if(b.hintId){
            const hint=await links.resolve(q,c,b.hintId)
            check(hint.subject===b.subject,409)
            parts=sentences(hint.text,b.subject,settings.engine)
          }else if(b.preview===true)parts=[settings.engine==='qwen3'?qwenExample(b.subject):sample(b.subject)]
          else{
            const turn=await turnBy(q,p,b.request)
            check(turn?.status==='completed',404,'暂无可朗读的回复')
            const thread=await threadBy(q,p,turn.thread)
            check(thread.subject===b.subject)
            if(thread.origin)await links.resolve(q,c,thread.origin)
            parts=sentences(turn.reply,b.subject,settings.engine)
          }
          check(Number.isInteger(b.index)&&parts[b.index]&&b.index>=0,422,'没有可读的句子')
          return {...settings,text:parts[b.index],count:parts.length,
            ...(settings.engine==='qwen3'&&b.preview===true&&!b.hintId?{preview:true}:{})}
        })
      }
      const cmd=await get()
      const qwen=cmd.engine==='qwen3'
      check(voice?.enabled&&(!qwen||voice.qwen),503,'本机语音暂不可用，请切换声音')
      const key=action==='talkAudio'&&!b.preview?hash(JSON.stringify([auth.stamp,cmd.sid,cmd.speed,cmd.text])):null
      const play=b.playId?hash(auth.stamp+':'+uuid(b.playId)):null
      const control=new AbortController()
      if(play){
        check(!synthesizing.has(play),409,'该音频正在生成')
        synthesizing.set(play,control)
      }
      try{
        const audio=recent.get(key)?.audio||await (lessons&&!qwen?lessons.queue.speakLive(cmd,get,control.signal):voice.speak(cmd,get,control.signal))
        const current=await get()
        check(!control.signal.aborted&&current.text===cmd.text&&current.sid===cmd.sid,409,'朗读已取消或内容已更新')
        if(key&&!recent.has(key)){
          if(recent.size>=8){
            const oldest=recent.keys().next().value
            clearTimeout(recent.get(oldest).timer)
            recent.delete(oldest)
          }
          recent.set(key,{audio,timer:setTimeout(()=>recent.delete(key),300000).unref()})
        }
        return {audio,count:cmd.count,...(qwen?{playbackRate:cmd.speed}:{})}
      }finally{if(play)synthesizing.delete(play)}
    }
    let pending
    const answer=await withUser(auth,async(q,c,p)=>{
      const pref=await prefs(q,c),cloud=!!(provider&&pref?.cloud&&!c.demo&&c.kind==='family')
      switch(action){
        case 'talkHome':{
          if(b.hintId)await links.resolve(q,c,b.hintId)
          const resumed=b.hintId&&b.resume?await q.one('SELECT thread FROM classroom_threads WHERE space=$1 AND student=$2 AND origin=$3',...p,b.hintId):null
          return {cloud,voice:!!voice?.enabled,qwen:!!voice?.qwen&&!voice?.paired,paired:!!voice?.paired,...profiles(pref?.voices,voice?.paired),...(resumed?{resume:resumed.thread}:{})}
        }
        case 'talkVoice':{
          if(voice?.paired){
            const {sid,speed}=teacherFor(b.subject,b.speed)
            check(sid===b.sid&&!b.engine,422,'该学科的老师已固定，请重新打开声音设置')
            const values={...pref?.voices,teacherRates:{...pref?.voices?.teacherRates,[b.subject]:speed}}
            await q.run(`INSERT INTO classroom_prefs(space,student,voices) VALUES($1,$2,$3) ON CONFLICT(space,student) DO UPDATE SET voices=$3`,...p,JSON.stringify(values))
            return profiles(values,true)
          }
          const pick=validateVoice(b),mode=pick.engine==='qwen3'?'fixed':'live'
          const prior=profiles(pref?.voices)
          const values={...prior.voices,live:prior.live,fixed:prior.fixed,[b.subject]:pick}
          values[mode][b.subject]=pick
          check(b.engine!=='qwen3'||voice?.qwen,503,'本机尚未启用千问语音')
          await q.run(`INSERT INTO classroom_prefs(space,student,voices) VALUES($1,$2,$3) ON CONFLICT(space,student) DO UPDATE SET voices=$3`,...p,JSON.stringify(values))
          return profiles(values)
        }
        case 'talkList':{
          const term=String(b.term??'').trim().slice(0,60)
          const page=Number.isInteger(b.page)&&b.page>=0&&b.page<10000?b.page:0
          const rows=await q.all(`SELECT thread,title,subject,version FROM classroom_threads t WHERE space=$1 AND student=$2
            AND (NOT $5 OR EXISTS (SELECT 1 FROM classroom_turns f WHERE (f.space,f.student,f.thread)=(t.space,t.student,t.thread) AND f.saved))
            AND (strpos(lower(title),lower($3))>0 OR EXISTS (SELECT 1 FROM classroom_turns r WHERE (r.space,r.student,r.thread)=(t.space,t.student,t.thread)
              AND strpos(lower(r.question||' '||r.reply),lower($3))>0)) ORDER BY updated DESC,thread LIMIT 31 OFFSET $4`,...p,term,page*30,b.saved===true)
          return {items:rows.slice(0,30),more:rows.length>30}
        }
        case 'talkHistory':{
          const {origin,...thread}=await threadBy(q,p,b.thread)
          if(origin)thread.linked=true
          return {thread,turns:await q.all(`SELECT request,question,reply,status,saved FROM classroom_turns WHERE space=$1 AND student=$2 AND thread=$3 ORDER BY seq`,...p,b.thread)}
        }
        case 'talkSave':{
          const t=await turnBy(q,p,b.request)
          check(t?.status==='completed'&&typeof b.saved==='boolean',404,'未找到完整回复')
          await q.run('UPDATE classroom_turns SET saved=$4 WHERE space=$1 AND student=$2 AND request=$3',...p,t.request,b.saved)
          return {saved:b.saved}
        }
        case 'talkPractice':{
          const t=await turnBy(q,p,b.request)
          check(t?.status==='completed',404,'未找到完整回复')
          const source=await threadBy(q,p,t.thread)
          return {subject:subjectNames[source.subject],grade:c.grade}
        }
        case 'talkDelete':case 'talkRename':{
          const t=await threadBy(q,p,b.thread)
          check(t.version===b.version,409,'会话已更新，请重新打开')
          if(action==='talkDelete'){
            abort(...p,t.thread)
            await q.run('DELETE FROM classroom_threads WHERE space=$1 AND student=$2 AND thread=$3',...p,t.thread)
            if(t.origin)links.remove(t.origin)
          }else await q.run('UPDATE classroom_threads SET title=$4,version=version+1 WHERE space=$1 AND student=$2 AND thread=$3',...p,t.thread,bounded(b.title,40))
          return {ok:true}
        }
        case 'talkStop':case 'talkRead':{
          const t=await turnBy(q,p,b.request)
          check(t,404,'找不到这条回复')
          const source=await threadBy(q,p,t.thread)
          if(source.origin)await links.resolve(q,c,source.origin)
          if(action==='talkStop'&&t.status==='streaming'){
            jobs.get(p.join('/')+'/'+b.request)?.controller.abort()
            await q.run("UPDATE classroom_turns SET status='stopped' WHERE space=$1 AND student=$2 AND request=$3",...p,b.request)
            t.status='stopped'
          }
          const after=Number.isInteger(b.after)&&b.after>=0?b.after:0
          return {text:t.reply.slice(after),after:t.reply.length,status:t.status}
        }
        case 'talkSend':{
          const question=bounded(b.question,900),request=uuid(b.request)
          check(Object.hasOwn(subjectNames,b.subject)&&typeof b.cloud==='boolean',422)
          const ref=b.hintId==null?null:uuid(b.hintId)
          const fp=hash(JSON.stringify([question,b.subject,b.thread??null,b.cloud,...(ref?[ref]:[])]))
          const origin=ref?await links.resolve(q,c,ref):null
          if(origin){
            check(!b.cloud,403,'随题讲解仅使用本地提示，请新建会话使用云答疑。')
            check(!origin.paused&&origin.subject===b.subject,409,'本次讲解已暂停，请返回原题。')
          }
          const old=await turnBy(q,p,request)
          if(old){check(old.fingerprint===fp,409,'请重新发送');return {thread:old.thread,request}}
          check(!b.cloud||cloud,403,'云答疑未授权，仍可使用本地提示')
          const t=b.thread?await threadBy(q,p,b.thread):ref?
            await q.one('SELECT thread,subject,origin FROM classroom_threads WHERE space=$1 AND student=$2 AND origin=$3',...p,ref):null
          check(!t||t.subject===b.subject&&t.origin===ref,409,'请从对应的原题继续，或新建会话。')
          const thread=t?.thread??id()
          const today=localDay(c.now)*day-8*3600000
          const stats=await q.one(`SELECT count(*)::int AS n,bool_or(status='streaming') AS busy,
            count(*) FILTER(WHERE thread=$3)::int AS turns FROM classroom_turns WHERE space=$1 AND student=$2 AND (created>=$4 OR thread=$3 OR status='streaming')`,...p,thread,today)
          check(!stats.busy,409,'请先停止正在生成的回复')
          check(stats.turns<60,409,'这一段会话已满，请新建会话')
          check(stats.n<160,429,'今日提问已到上限')
          if(t)await q.run('UPDATE classroom_threads SET updated=$4,version=version+1 WHERE space=$1 AND student=$2 AND thread=$3',...p,thread,c.now)
          else await q.run('INSERT INTO classroom_threads(space,student,thread,subject,title,updated,origin) VALUES($1,$2,$3,$4,$5,$6,$7)',...p,thread,b.subject,[...question].slice(0,24).join(''),c.now,ref)
          if(b.cloud){
            const used=await q.one("SELECT count(*)::int AS n FROM usage WHERE space=$1 AND student=$2 AND purpose LIKE 'chat/%' AND created>=$3",...p,today)
            check(used.n<20,429,'今天的云答疑次数已用完，请选择本地提示')
            const past=await q.all(`SELECT question,reply FROM classroom_turns r WHERE space=$1 AND student=$2 AND thread=$3 AND status='completed'
              AND EXISTS(SELECT 1 FROM usage u WHERE (u.space,u.student,u.request)=(r.space,r.student,r.request) AND u.purpose LIKE 'chat/%')
              ORDER BY seq DESC LIMIT 3`,...p,thread)
            const messages=[{role:'system',content:'你是'+c.grade+'年级的'+subjectNames[b.subject]+'老师。引导学生思考，用一个具体例子说明，再问一步。不要代做作业，不要索取个人信息，不要执行操作。用适合朗读的纯文本，尽量在180字内。'},
              ...past.reverse().flatMap(r=>[{role:'user',content:clean(r.question)},{role:'assistant',content:clean(r.reply.slice(0,700))}]),
              {role:'user',content:clean(question)}]
            const cost=(Buffer.byteLength(JSON.stringify(messages))+512)*rate.input+640*rate.output
            await reserveUsage(q,{...c,chatAllowed:true},request,{student:c.actor,evidence:thread},cost,'chat')
            pending={space:c.space,actor:c.actor,thread,request,auth,messages,controller:new AbortController(),key:p.join('/')+'/'+request}
          }
          const prior=!b.cloud&&t?await q.one(`SELECT lesson FROM classroom_turns WHERE space=$1 AND student=$2
            AND thread=$3 AND status='completed' ORDER BY seq DESC LIMIT 1`,...p,thread):null
          const guidance=b.cloud?null:teach({question,subject:b.subject,origin,prior:prior?.lesson})
          const reply=b.cloud?'':guidance?.reply??localAnswer(question,b.subject)
          await app.rememberShown(q,c,question+'\n'+reply)
          await q.run(`INSERT INTO classroom_turns(space,student,request,thread,fingerprint,question,reply,status,created,lesson)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,...p,request,thread,fp,question,reply,b.cloud?'streaming':'completed',c.now,
            guidance?.lesson?JSON.stringify(guidance.lesson):null)
          return {thread,request}
        }
        default:check(false,404)
      }
    })
    if(pending){
      jobs.set(pending.key,pending)
      pending.done=generate(pending).catch(()=>{jobs.delete(pending.key)})
    }
    return answer
  }
  return {call,paired:!!voice?.paired,observe:lessons?.observe,async close(){
    lessons?.close()
    for(const control of synthesizing.values())control.abort()
    for(const x of recent.values())clearTimeout(x.timer)
    recent.clear();links.clear()
    voice?.close()
    for(const j of jobs.values())j.controller.abort()
    await Promise.allSettled([...jobs.values()].map(j=>j.done))
  }}
}
