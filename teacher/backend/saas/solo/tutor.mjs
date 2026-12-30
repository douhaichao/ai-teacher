import {readSQL} from '../../../sql.mjs'
import {goods,learn} from '../learning.mjs'
import {context} from '../access.mjs'
import {summary} from '../billing.mjs'
import {id,hash} from '../db.mjs'
import {rate} from '../advisor.mjs'
import {billedReply} from '../agent/paper-ai.mjs'
import {modelAccess,reservePersonal} from './key-store.mjs'
import {check,uuid} from '../validation.mjs'
import {checkedReply} from '../agent/dialogue-exercise.mjs'
import {lesson} from '../agent/lesson.mjs'
import {notebook} from '../agent/notebook.mjs'
import {scanPaper} from '../agent/scan.mjs'
import {sheets} from '../agent/sheets.mjs'
import {policy} from '../agent/paper-plan.mjs'
import {protectedWork,sheetLock} from '../study/exam-guard.mjs'
import {balance,reserveSolo,allowance} from './meter.mjs'

const where=' WHERE space=$1 AND student=$2 AND grade=$3'
const question=r=>({role:'user',text:r.question,id:r.turn+'-q'})
const answer=r=>({role:'assistant',text:r.reply,id:r.turn})
const message=r=>({chat:r.chat,turn:r.turn,status:'completed',seq:1,message:r.turn,delta:''})
// The lesson adapter keeps the existing teacher prompts and history protocol. New
// subscriptions cannot call the unrestricted native proxy or supply a model or tools.
async function conversation(db,scope,send,student,b){
  const tx=fn=>db.tx(async q=>{
    const {c}=await scope(q)
    check(c.actor===student.actor&&c.grade===student.grade&&c.period.ordered===student.period.ordered,409,'学习信息已变化，请重新进入。')
    return fn(q,c,[c.space,c.actor,c.grade])
  })
  if(b.action==='list')return tx(async(q,c,args)=>({history:await q.all(`SELECT chat AS id,
    left((array_agg(question ORDER BY created))[1],42) AS title FROM solo_turns ${where}
    AND reply IS NOT NULL GROUP BY chat ORDER BY max(created) DESC LIMIT 100`,...args)}))
  if(b.action==='open')return tx(async(q,c,args)=>{
    const rows=await q.all('SELECT question,reply,turn FROM solo_turns'+where+' AND chat=$4 AND reply IS NOT NULL ORDER BY created DESC LIMIT 100',...args,uuid(b.chat))
    check(rows.length,404,'没有找到这段对话')
    return {chat:b.chat,messages:rows.reverse().flatMap(r=>[question(r),answer(r)]),active:[]}
  })
  if(['status','cancel'].includes(b.action))return tx(async(q,c,args)=>{
    const r=await q.one('SELECT chat,turn FROM solo_turns'+where+' AND chat=$4 AND turn=$5 AND reply IS NOT NULL',...args,uuid(b.chat),uuid(b.turn))
    check(r,404)
    return message(r)
  })
  check(b.action==='send'&&typeof send==='function',503,'暂未连接答疑服务。')
  const work=await tx(async(q,c,args)=>{
    const prior=await q.one('SELECT chat,turn,reply FROM solo_turns'+where+' AND submission=$4',...args,b.submission)
    if(prior){
      check(prior.reply,409,'上次提问仍在处理或未完成，请稍后查看。')
      return {done:{...message(prior),teacherText:prior.reply}}
    }
    const chat=b.chat?uuid(b.chat):id(),turn=id()
    const rows=b.chat?await q.all('SELECT turn,reply,question,created FROM solo_turns'+where+' AND chat=$4 AND reply IS NOT NULL ORDER BY created DESC LIMIT 3',...args,chat):[]
    check(!b.chat||rows.length,404,'没有找到这段对话。')
    check((await policy(q,c)).scan,403,'当前未开启 AI 辅导。')
    // A long passage must remain available when grading later questions in this thread.
    // Reuse the same turn, with no second copy or cross-thread retrieval.
    const anchor=b.longReading&&b.chat&&!b.startReading?await q.one('SELECT turn,reply,question,created FROM solo_turns'+where+
      ' AND chat=$4 AND reading_start AND reply IS NOT NULL ORDER BY created DESC LIMIT 1',...args,chat):null
    const recent=rows.reverse().filter(r=>!b.startReading&&(!anchor||r.turn!==anchor.turn&&Number(r.created)>=Number(anchor.created)))
    const messages=[{role:'system',content:b.guide+'\n仅协助学生学习。与学习无关的请求请简短引导回课内问题。不可代替学生考试。'},
      ...(anchor?[{role:'user',content:anchor.question.slice(0,1600)},{role:'assistant',content:anchor.reply.slice(0,3600)}]:[]),
      ...recent.flatMap(r=>[{role:'user',content:r.question.slice(0,600)},{role:'assistant',content:r.reply.slice(0,600)}]),
      {role:'user',content:b.text}]
    const body={model:rate.model,messages,thinking:{type:'disabled'},stream:false,max_tokens:b.longReading?2400:900}
    const job=await (c.personalKey?reservePersonal:reserveSolo)(q,c,body,turn,Buffer.byteLength(JSON.stringify(body))+512)
    await q.run('INSERT INTO solo_turns(space,student,grade,chat,turn,submission,question,created,reading_start) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',...args,chat,turn,b.submission,b.text,c.now,!!b.startReading)
    return {job,chat,turn}
  })
  if(work.done)return work.done
  const {job,chat,turn}=work
  const result=await billedReply(db,send,job)
  check(result,502,'模型用量待核对，暂时保留本次额度。')
  let reply=result?.choices?.[0]?.message?.content?.trim()
  check(typeof reply==='string'&&reply.length>0&&reply.length<12000,502,'没有收到有效讲解。')
  reply=checkedReply(reply,b.verified)
  return tx(async(q,c,args)=>{
    await q.run('UPDATE solo_turns SET reply=$5'+where+' AND turn=$4',...args,turn,reply)
    return {...message(work),teacherText:reply}
  })
}
export async function soloTutor(app,{send:official,now=Date.now,master,provider,profiles,sandbox=false},installed=false){
  const db=app.db
  if(!installed){
    const family=await readSQL('postgresql/05-family.sql')
    await db.tx(q=>q.exec(family))
  }
  const subscriptions=await readSQL('postgresql/06-subscriptions.sql')
  await db.tx(q=>q.exec(subscriptions))
  db.guardPersonal()
  // Offline desktop test accounts can still simulate a card and use existing local exercises.
  // Public checkout always requires an actual platform provider.
  const canSubscribe=!!official||sandbox
  const vault=modelAccess(db,{official,master,provider,canSubscribe,guard:profiles?.guard})
  const practice=sheets(db,now,{send:official,reserve:reserveSolo})
  const owns=sid=>db.tx(async q=>!!await q.one(`SELECT 1 FROM sessions s JOIN spaces t ON t.id=s.space AND t.owner=s.actor
    JOIN members m ON (m.actor,m.space)=(s.actor,s.space)
    WHERE s.digest=$1 AND m.role='student' AND t.kind='family' AND NOT t.demo`,hash(sid)))
  const state=async(q,c,key)=>{
    const entry=await q.one('SELECT profile_at,ai_at FROM solo_enrollments WHERE space=$1 AND student=$2',c.space,c.actor)
    if(entry&&!entry.profile_at)return {solo:true,owner:false,setup:'profile',stamp:c.stamp,actor:c.actor,space:c.space,grade:null,agent:{enabled:false},now:c.now,orders:[],tasks:[],students:[]}
    const privacy=await profiles?.permissions(q,c)
    const setup=entry&&!entry.ai_at&&(!privacy||privacy.ready&&!privacy.closing&&!privacy.restricted&&!privacy.ai)?'services':null
    const modelAccess=await vault.status(q,c)
    const active=!!c.period||modelAccess.mode==='personal'&&modelAccess.available
    const exam=active&&await sheetLock(q,c)
    const row=await q.one('SELECT enabled,scan_ok FROM family_agents WHERE space=$1 AND student=$2',c.space,c.actor)
    const enabled=!!(active&&row?.enabled)
    if(key==='probe')return {privacyRevision:privacy?.revision,agentEnabled:enabled,active:!!c.period,modelRevision:modelAccess.revision,stamp:c.stamp,now:c.now,subjects:[]}
    const {space,actor,grade,name,stamp,period,now}=c
    const wallets=await q.all('SELECT student,product,sum(delta)::int AS delta,count(*)::int AS quantity FROM beans WHERE space=$1 AND student=$2 GROUP BY student,product',space,actor)
    return {space,actor,name,stamp,grade,now,period,goods,wallets,setup,kind:'family',solo:true,owner:false,native:false,
      privacy,...(profiles?.practice?{dailyPractice:true,subscribed:!!(privacy?.ai&&await q.one('SELECT 1 FROM learner_schedule WHERE space=$1 AND student=$2 AND enabled',c.space,c.actor))}:{}),modelAccess,agent:{enabled,scans:enabled&&row.scan_ok&&(!privacy||privacy.photo),exam:exam||undefined},aiPolicy:await allowance(q,c),aiBalance:await balance(q,c),
      tasks:[],students:[],...await summary(q,c)}
  }
  const run=async(key,b,o)=>{
    const auth=async q=>{
      const c=await context(q,o.sid,now(),o.stamp)
      check(c.solo&&c.grade&&!c.heldSince&&!c.native_digest&&c.role==='student'&&!c.demo)
      if(key==='agentModel')check(!await q.one('SELECT 1 FROM solo_enrollments WHERE space=$1 AND student=$2 AND ai_at IS NULL',c.space,c.actor),403,'请先开启在线辅导。')
      c.practice=!!profiles?.practice
      c.permissions=await profiles?.allowed(q,c,key,b)
      if(key==='agentModel')check(!await protectedWork(q,c),423,'请先完成独立测评。')
      return c
    }
    if(key==='agentModel')return vault.configure(auth,b)
    // Provider selection is pinned to this invocation, including multi-stage work.
    let route,permissionRevision
    const scope=async q=>{
      const c=await auth(q)
      if(profiles){
        permissionRevision??=c.permissions.revision
        check(permissionRevision===c.permissions.revision,409,'学习授权已更新，请重新进入。')
      }
      if(!route)route=await vault.connect(q,c)
      else check((await vault.status(q,c)).revision===route.revision,409,'模型设置已变更，请重新进入。')
      if(o.modelRevision!=null&&['agentSend','agentScan','agentSheetQuiz','agentSheetPlan','agentSheetReminder'].includes(key))
        check(String(route.revision)===o.modelRevision,409,'模型设置已更新，请刷新后重试。')
      if(route.personal){
        c.personalKey=route.revision
        // Keep the teaching context separate from actual paid orders and entitlements.
        c.period={sku:'personal',ordered:'personal-'+route.revision}
        c.seating.allowed=c.seating.students.filter(x=>x.actor===c.actor)
      }else check(c.period?.sku==='solo',403,'请开通个人月卡或配置自己的 API Key。')
      check(await q.one('SELECT 1 FROM family_agents WHERE space=$1 AND student=$2 AND enabled',c.space,c.actor))
      if(!key.startsWith('agentSheet'))check(!await protectedWork(q,c),423,'请先完成独立测评。')
      return {c,remote:req=>conversation(db,scope,send,c,req)}
    }
    const {c:initial}=await db.tx(scope)
    const send=initial.permissions&&!initial.permissions.ai?undefined:route.send
    const reserve=route.personal?reservePersonal:reserveSolo
    if(key==='agentPet')return db.tx(async q=>{
      const {c}=await scope(q)
      return learn(q,c,'buy',{product:b.product,request:b.request})
    })
    if(key==='agentScan'){
      check(!b.subject&&!b.student&&!b.model,422,'拍题时自动识别科目。')
      return scanPaper(db,async q=>(await scope(q)).c,b,{send,reserve})
    }
    if(key==='agentNotebook'||key==='agentSelfCheck')return db.tx(async q=>{
      const {c}=await scope(q)
      return notebook(q,c,key,b)
    })
    if(key.startsWith('agentSheet')){
      check(key!=='agentSheetFill')
      return (route.personal||!send?sheets(db,now,{send,reserve}):practice).run(key,b,scope)
    }
    check(['agentHome','agentOpen','agentDraft','agentFavorite','agentMemory','agentSend','agentStatus','agentCancel','agentCard'].includes(key))
    check(!b.model&&!b.tools&&!b.messages&&!b.subject,422)
    if(key==='agentSend')check(typeof b.text==='string'&&b.text.length<=1600,422,'请把提问控制在 1600 字以内。')
    return lesson({key,b,db,scope,state:()=>app.call('state',{},o.sid,o.stamp)})
  }
  return {state,run,owns,locks:practice.locks,keySetup:Buffer.isBuffer(master)&&master.length===32,official:canSubscribe,personal:async(q,c)=>{
    const m=await vault.status(q,c)
    return m.available&&m.mode==='personal'
  }}
}
