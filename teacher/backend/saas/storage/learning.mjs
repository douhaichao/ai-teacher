// Only named, scoped operations leave this module. This is a persistence contract,
// not a second grading engine. A server-supplied, DB-only rule decides outcomes.
import {scope,visible} from './access.mjs'
import {canonical} from '../migration/batch.mjs'
import {integer,key,requireThat} from './mysql.mjs'

export const dayNumber=ms=>Math.floor((ms+28800000)/86400000)
function period(day){
  requireThat(Number.isSafeInteger(day)&&day>=0&&day<=300000,'BadDay',422)
  const start=day*86400000-28800000
  return [start,start+86400000]
}
function short(s,n){
  requireThat(typeof s==='string'&&s.trim().length&&s.length<=n,'BadField',422)
  return s
}
const projection='task_id AS id,student,title,subject,created,completed,lock_version AS version'
const lockBalance=(q,...args)=>q.run('INSERT INTO balance_guard VALUES(?,?) ON DUPLICATE KEY UPDATE student=student',...args)
export function learning(db,grade){
  requireThat(db.role==='service')
  const auth=(a,mode,student)=>q=>scope(q,db,a,mode,key(student))
  async function assign(a,{student,id,subject,title,question,solution,request}){
    const data={id:key(id),student:key(student),subject:short(subject,24),title:short(title,180),
      question:short(question,5000),solution:short(solution,5000)}
    return db.command(auth(a,'owner',student),request,['assign',data],async(q,c)=>{
      await q.run(`INSERT INTO lesson_task(space_id,student,task_id,created,subject,title,question,solution)
        VALUES(?,?,?,?,?,?,?,?)`,c.space,student,id,q.now,subject,title,question,solution)
      return {id,version:1}
    })
  }
  async function submit(a,{student,id,request,answer,version}){
    key(id);short(answer,2500)
    requireThat(Number.isSafeInteger(version)&&version>0&&typeof grade==='function','InvalidSubmission',422)
    return db.command(auth(a,'student',student),request,['attempt',student,id,answer,version],async(q,c,enqueue)=>{
      const bind=[c.space,student,id]
      const task=await q.one('SELECT question,solution,completed,lock_version FROM lesson_task WHERE space_id=? AND student=? AND task_id=? FOR UPDATE',...bind)
      requireThat(task)
      requireThat(task.completed===null&&task.lock_version===version,'StaleTask',409)
      const entry=grade({answer,question:task.question,solution:task.solution})
      requireThat(['correct','incorrect','needs_review'].includes(entry?.result)&&typeof entry.assisted==='boolean','InvalidDecision',422)
      const passed=entry.result==='correct'
      const json=canonical({action:'submit',answer,result:entry.result,assisted:entry.assisted,at:q.now})
      await q.run('INSERT INTO learning_event(space_id,student,task_id,event_id,entry,source_text,created) VALUES(?,?,?,?,?,?,?)',
        ...bind,request,json,json,q.now)
      const update=await q.run(`UPDATE lesson_task SET lock_version=lock_version+1,completed=? WHERE space_id=? AND student=?
        AND task_id=? AND completed IS NULL AND lock_version=?`,passed?q.now:null,...bind,version)
      requireThat(update.affectedRows===1,'StaleTask',409)
      if(passed){
        await lockBalance(q,c.space,student)
        await q.run('INSERT INTO bean_entry VALUES (?,?,?,?,?)',c.space,student,request,'20',q.now)
        await enqueue('task_completed',{space:c.space,student,id})
      }
      return {id,result:entry.result,version:version+1}
    })
  }
  async function detail(a,student,id){
    return db.read(async q=>{
      const c=await auth(a,'any',student)(q)
      const cols=projection+',question'+(c.owner?',solution':'')
      const row=await q.one('SELECT '+cols+' FROM lesson_task WHERE space_id=? AND student=? AND task_id=?',c.space,student,key(id))
      requireThat(row)
      return row
    })
  }
  async function query(a,{student=null,after=null,limit=30}={},mode){
    requireThat(Number.isInteger(limit)&&limit>0&&limit<=100,'BadPage',422)
    return db.read(async q=>{
      const c=await scope(q,db,a,mode==='export'?'owner':'any',student)
      const ids=student!==null?[student]:await visible(q,c)
      if(!ids.length)return mode==='count'?'0':[]
      // IDs are resolved on every invocation. Empty visibility never omits the filter.
      const args=[c.space,...ids]
      let where=' FROM lesson_task WHERE space_id=? AND student IN ('+ids.map(()=>'?').join(',')+')'
      if(mode==='count')return String((await q.one('SELECT COUNT(*) AS n'+where,...args)).n)
      if(after){
        where+=' AND (created,student,task_id)>(?,?,?)'
        args.push(integer(after.created),key(after.student),key(after.id))
      }
      return q.all('SELECT '+projection+where+' ORDER BY created,student,task_id LIMIT '+limit,...args)
    })
  }
  async function history(a,student){
    return db.read(async q=>{
      const c=await auth(a,'any',student)(q)
      const rows=await q.all(`SELECT CAST(seq AS CHAR) AS seq,task_id AS task,created,
          entry->>'$.result' AS result,JSON_TYPE(JSON_EXTRACT(entry,'$.assisted')) AS flag_type,
          CASE WHEN JSON_TYPE(JSON_EXTRACT(entry,'$.tags'))='ARRAY' THEN JSON_LENGTH(entry,'$.tags') END AS tag_count
        FROM learning_event WHERE space_id=? AND student=? ORDER BY created,learning_event.seq,event_id`,c.space,student)
      return rows.map(r=>({...r,tag_count:r.tag_count===null?null:Number(r.tag_count)}))
    })
  }
  async function report(a,student,day){
    const bounds=period(day)
    return db.read(async q=>{
      const c=await auth(a,'any',student)(q)
      const where=' WHERE space_id=? AND student=? AND created>=? AND created<?'
      const bind=[c.space,student,...bounds]
      const row=await q.one(`SELECT COUNT(*) AS attempts,
        COUNT(CASE WHEN entry->>'$.result'='correct' THEN 1 END) AS correct,
        COUNT(CASE WHEN JSON_EXTRACT(entry,'$.assisted')=CAST('true' AS JSON) THEN 1 END) AS helped
        FROM learning_event`+where,...bind)
      const money=await q.one('SELECT COALESCE(SUM(delta),0) AS beans FROM bean_entry'+where,...bind)
      const usage=await q.one('SELECT SUM(cost) AS cost,SUM(reserved) AS reserved,COUNT(*)-COUNT(cost) AS pending FROM model_usage'+where,...bind)
      return Object.fromEntries(Object.entries({...row,...money,...usage}).map(([k,v])=>[k,v==null?null:String(v)]))
    })
  }
  async function observation(a,{student,id,request,minutes}){
    key(id)
    requireThat(minutes===null||Number.isInteger(minutes)&&minutes>=0&&minutes<=1440,'Minutes',422)
    return db.command(auth(a,'owner',student),request,['observe',student,id,minutes],async(q,c)=>{
      await q.run('INSERT INTO tutor_observation(space_id,student,observation_id,started,minutes) VALUES (?,?,?,?,?)',c.space,student,id,q.now,minutes)
      return {id,minutes}
    })
  }
  async function spend(a,{amount,request,product='internal'}){
    const units=integer(amount)
    requireThat(BigInt(units)>0n,'BadAmount',422)
    return db.command(q=>scope(q,db,a,'student'),request,['spend',key(product),units],async(q,c)=>{
      // Serialize both additions and debits via the owner of the balance.
      const bind=[c.space,c.actor]
      await lockBalance(q,...bind)
      const {balance}=await q.one('SELECT COALESCE(SUM(delta),0) AS balance FROM bean_entry WHERE space_id=? AND student=?',...bind)
      requireThat(BigInt(balance)>=BigInt(units),'InsufficientBeans',409)
      await q.run('INSERT INTO bean_entry VALUES(?,?,?,?,?)',...bind,request,'-'+units,q.now)
      return {remaining:String(BigInt(balance)-BigInt(units))}
    })
  }
  return Object.freeze({assign,submit,detail,observation,history,report,spend,
    list:(a,b)=>query(a,b,'list'),count:(a,b)=>query(a,b,'count'),exportRows:(a,b)=>query(a,b,'export')})
}

export async function project(db,day){
  requireThat(db.role==='projector')
  const [start,end]=period(day)
  return db.write(async q=>{
    const r=await q.one(`SELECT COUNT(DISTINCT space_id,student) AS students, COUNT(*) AS samples,
      COUNT(CASE WHEN result_code='correct' THEN 1 END) AS correct FROM learning_event WHERE created>=? AND created<?`,start,end)
    const done=await q.one('SELECT COUNT(*) AS n FROM lesson_task WHERE completed>=? AND completed<?',start,end)
    const args=[r.students,done.n,r.samples,r.correct]
    await q.run(`INSERT INTO bos_daily VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE
      students=?,completed=?,samples=?,correct=?`,day,...args,...args)
  })
}
export function dailySummary(db,day,threshold=5){
  requireThat(db.role==='report'&&Number.isInteger(threshold)&&threshold>=5)
  period(day)
  return db.read(async q=>{
    const row=await q.one('SELECT students,completed,samples,correct FROM bos_daily WHERE day_number=? AND students>=?',day,threshold)
    return row??{suppressed:true}
  })
}
