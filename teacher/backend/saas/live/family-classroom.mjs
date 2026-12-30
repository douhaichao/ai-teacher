import {readSQL} from '../../../sql.mjs'
import {check,uuid,active} from '../validation.mjs'
import {context} from '../access.mjs'
import {hash,id,day,scoped} from '../db.mjs'
import {task} from '../learning.mjs'
import {rate,reserveUsage,settle} from '../advisor.mjs'
const localDay=now=>Math.floor((now+28800000)/day)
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
export async function classroom(app,{provider=null,library=null,clock=Date.now}={}){
  const db=app.db,jobs=new Map()
  await db.tx(async q=>{
    await q.exec(await readSQL('postgresql/classroom/01-common.sql'))
    await q.exec(await readSQL('postgresql/classroom/03-family.sql'))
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
      check(c.kind==='family',403)
      if(library?.forSession)c.catalog=library.forSession(c)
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
      })
      saved=reply.length;last=clock()
    }
    try{
      await flush()
      controller.signal.throwIfAborted()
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
    const t=await q.one('SELECT thread,title,subject,version FROM classroom_threads WHERE space=$1 AND student=$2 AND thread=$3',...p,uuid(thread))
    check(t,404,'未找到会话');return t
  }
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
    if(action==='talkStep')return withUser(auth,async(q,c,p)=>{
      // Check the current task, question, version, seat and catalog grant before disclosing any hint.
      const row=await scoped(q,c,()=>task(q,c,b))
      check(row.student===c.actor&&!c.owner)
      const x=row.course.questions[b.index],parent=row.progress[b.index]??{}
      const repeat=b.repeat===true,prior=repeat?parent.retest:parent
      if(repeat)check(parent.result==='correct'&&x.alt&&parent.due&&parent.due<=c.now&&!parent.verified,409,'尚未到复测时间')
      check((b.previous??null)===(prior?.event??null)&&!['correct','needs_review'].includes(prior?.result),409,'这道题已更新，请重新打开')
      await q.run(`INSERT INTO classroom_assists(space,student,task,idx,repeat,due,created) VALUES($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT(space,student,task,idx,repeat) DO UPDATE SET due=excluded.due,created=excluded.created`,...p,row.id,b.index,repeat,repeat?parent.due:null,c.now)
      const guidance={数学:'先写出题目给了哪些量，再圈出要求的量。能画一张线段图或列出算式吗？',语文:'圈出关键词，回到原文找一句依据。试着用自己的话把原因和结果连起来。',英语:'先找主语和动词，留意时间词和人称，再把句子读一遍。'}
      const prompt=repeat?x.alt.prompt:x.prompt
      const text=/十分位|百分位|千分位/.test(prompt)?'先找到小数点。向右第一位是十分位，第二位是百分位，第三位是千分位。用手指从小数点往右数到题目要求的那一位。':
        /绝对值|小数位值/.test(x.skill)?localAnswer(x.skill,row.course.subject):guidance[row.course.subject]||'先说说题目的条件，再想想哪一步还不清楚。'
      return {text,hintId:id()}
    })
    let pending
    const answer=await withUser(auth,async(q,c,p)=>{
      const pref=await prefs(q,c),cloud=!!(provider&&pref?.cloud&&!c.demo&&c.kind==='family')
      switch(action){
        case 'talkHome':return {cloud,available:!!provider}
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
          const thread=await threadBy(q,p,b.thread)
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
          }else await q.run('UPDATE classroom_threads SET title=$4,version=version+1 WHERE space=$1 AND student=$2 AND thread=$3',...p,t.thread,bounded(b.title,40))
          return {ok:true}
        }
        case 'talkStop':case 'talkRead':{
          const t=await turnBy(q,p,b.request)
          check(t,404,'找不到这条回复')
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
          const fp=hash(JSON.stringify([question,b.subject,b.thread??null,b.cloud]))
          const old=await turnBy(q,p,request)
          if(old){check(old.fingerprint===fp,409,'请重新发送');return {thread:old.thread,request}}
          check(!b.cloud||cloud,403,'云答疑未授权，仍可使用基础提示')
          const t=b.thread?await threadBy(q,p,b.thread):null
          check(!t||t.subject===b.subject,409)
          const thread=t?.thread??id()
          const today=localDay(c.now)*day-8*3600000
          const stats=await q.one(`SELECT count(*) FILTER(WHERE created>=$4)::int AS n,bool_or(status='streaming') AS busy,
            count(*) FILTER(WHERE thread=$3)::int AS turns FROM classroom_turns WHERE space=$1 AND student=$2 AND (created>=$4 OR thread=$3 OR status='streaming')`,...p,thread,today)
          check(!stats.busy,409,'请先停止正在生成的回复')
          check(stats.turns<60,409,'这一段会话已满，请新建会话')
          check(stats.n<160,429,'今日提问已到上限')
          if(t)await q.run('UPDATE classroom_threads SET updated=$4,version=version+1 WHERE space=$1 AND student=$2 AND thread=$3',...p,thread,c.now)
          else await q.run('INSERT INTO classroom_threads(space,student,thread,subject,title,updated) VALUES($1,$2,$3,$4,$5,$6)',...p,thread,b.subject,[...question].slice(0,24).join(''),c.now)
          if(b.cloud){
            check(jobs.size<12,429,'老师正在回答其他问题，请稍后再试')
            const used=await q.one("SELECT count(*)::int AS n FROM usage WHERE space=$1 AND student=$2 AND purpose LIKE 'chat/%' AND created>=$3",...p,today)
            check(used.n<20,429,'今天的云答疑次数已用完，请选择基础提示')
            const past=await q.all(`SELECT question,reply FROM classroom_turns r WHERE space=$1 AND student=$2 AND thread=$3 AND status='completed'
              AND EXISTS(SELECT 1 FROM usage u WHERE (u.space,u.student,u.request)=(r.space,r.student,r.request) AND u.purpose LIKE 'chat/%')
              ORDER BY seq DESC LIMIT 3`,...p,thread)
            const messages=[{role:'system',content:'你是'+c.grade+'年级的'+subjectNames[b.subject]+'老师。引导学生思考，用一个具体例子说明，再问一步。不要代做作业，不要索取个人信息，不要执行操作。用适合朗读的纯文本，尽量在180字内。只做适龄语数英学习辅导，遇到危险或伤害话题引导孩子求助可信的成年人。'},
              ...past.reverse().flatMap(r=>[{role:'user',content:clean(r.question)},{role:'assistant',content:clean(r.reply.slice(0,700))}]),
              {role:'user',content:clean(question)}]
            const cost=(Buffer.byteLength(JSON.stringify(messages))+512)*rate.input+640*rate.output
            await reserveUsage(q,{...c,chatAllowed:true},request,{student:c.actor,evidence:thread},cost,'chat')
            pending={space:c.space,actor:c.actor,thread,request,auth,messages,controller:new AbortController(),key:p.join('/')+'/'+request}
          }
          await q.run(`INSERT INTO classroom_turns(space,student,request,thread,fingerprint,question,reply,status,created)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,...p,request,thread,fp,question,b.cloud?'':localAnswer(question,b.subject),b.cloud?'streaming':'completed',c.now)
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
  return {call,async close(){
    for(const j of jobs.values())j.controller.abort()
    await Promise.allSettled([...jobs.values()].map(j=>j.done))
  }}
}
