import {readSQL} from '../../../sql.mjs'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {hash,token,id,day} from '../db.mjs'
import {check,uuid,active} from '../validation.mjs'
import {session,context} from '../access.mjs'
import {cookieValue} from '../native.mjs'
import {sheets} from './sheets.mjs'
import {installSchedule,scheduleState,updateSchedule,cancelSchedule,tick} from '../live/schedule.mjs'
import {protectedWork,sheetLock} from '../study/exam-guard.mjs'
import {scanPaper} from './scan.mjs'
import {notebook} from './notebook.mjs'
import {lesson} from './lesson.mjs'

const trustName='family_device'
const cookie=value=>trustName+'='+value+'; Path=/; SameSite=Strict; HttpOnly; Max-Age='+(value?30*86400:0)
export function localAgent(api,home){
  return async (body,identity='')=>{
    const key=await readFile(join(home,'family','teacher-bridge.key'),'ascii')
    const renew=body.action==='renew'
    const res=await fetch('http://127.0.0.1:'+api+'/_family_agent/'+(renew?'renew':'native?dt_workspace='),{
      method:'POST',headers:{'content-type':'application/json','x-family-bridge':key,
        ...(identity&&!renew?{cookie:'dt_token='+identity}:{})},
      body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(18000)
    }).catch(()=>null)
    check(res,503,'家教服务暂时没有连接，保留原问题后可重试。')
    if(!res.ok){
      const info=await res.json().catch(()=>({}))
      if(info.detail==='workspace'||res.status===409||res.status===404)
        check(false,409,'原对话或学习空间不可用。请用我的学习空间新建对话，若仍失败请家长检查本机资料目录。')
      check(false,res.status===401?401:res.status===403?403:503,res.status===401?'请重新登录':res.status===403?
        '当前账号没有学习对话权限，请家长检查授权。':'老师暂时没能接收问题，请确认模型可用后重试。')
    }
    return res.json()
  }
}

export async function agents(app,call,now=Date.now,providers={}){
  const db=app.db
  const schema=await readSQL('postgresql/05-family.sql')
  await db.tx(q=>q.exec(schema))
  await installSchedule(db,true)
  db.guardPersonal()
  const papers=sheets(db,now,providers)
  const auth=(q,o)=>context(q,o.sid,now(),o.stamp)
  const deviceOf=req=>hash(cookieValue(req,trustName))
  const native=(a,b,dt)=>call({...b,uid:a.native_id,login:a.login},dt)
  async function settings(q,c){
    if(c.demo||c.kind!=='family'||!c.native_digest)return
    if(c.owner){
      const kids=await q.all(`SELECT m.actor,coalesce(ag.enabled,false) AS enabled,coalesce(ag.trust,false) AS trust,coalesce(ag.quiz_ok,false) AS quiz,coalesce(ag.paper_ai,false) AS ai,coalesce(ag.scan_ok,false) AS scans,
        coalesce(sc.enabled,false) AS daily,coalesce(sc.personal,false) AS personalized
        FROM members m LEFT JOIN learner_schedule sc ON sc.space=m.space AND sc.student=m.actor JOIN accounts u ON m.actor=u.id LEFT JOIN family_agents ag ON ag.space=m.space AND ag.student=m.actor
        WHERE m.space=$1 AND m.revoked IS NULL AND m.role='student' AND u.native_id IS NOT NULL AND NOT u.native_admin`,c.space)
      const devices=await q.all(`SELECT id,label,student,used,until_ms FROM family_devices WHERE space=$1 AND used>$2 AND until_ms>$3 ORDER BY used DESC`,c.space,c.now-7*day,c.now)
      const review=await q.all("SELECT student,request,state,details FROM family_fill WHERE space=$1 AND state IN ('review','checked') ORDER BY created DESC",c.space)
      return {kids:kids.map(k=>({...k,review:review.filter(v=>v.student===k.actor),devices:devices.filter(d=>d.student===k.actor)}))}
    }
    const exam=await sheetLock(q,c)
    if(!c.period||!exam&&await protectedWork(q,c))return
    const row=await q.one('SELECT enabled,trust,scan_ok,quiz_ok,scan_revision FROM family_agents WHERE space=$1 AND student=$2',c.space,c.actor)
    const scheduled=row?.quiz_ok&&row.enabled&&(await scheduleState(q,c)).enabled
    return row?.enabled?{...(scheduled?{subscribed:true,grantRevision:row.scan_revision}:{}),enabled:true,trust:row.trust,scans:row.scan_ok,...(exam?{exam}:{})}:undefined
  }
  const forget=async(q,digest)=>q.run('DELETE FROM family_devices WHERE digest=$1 OR previous=$1',digest)
  const revoke=async(q,student)=>q.run('DELETE FROM family_devices WHERE student=$1',student)
  async function management(key,b,o){
    return db.tx(async q=>{
      const c=await auth(q,o)
      check(c.owner&&c.kind==='family'&&!c.demo&&o.dt&&c.native_digest===hash(o.dt))
      const student=uuid(b.student)
      const target=await q.one(`SELECT 1 FROM accounts a JOIN members m ON m.actor=a.id WHERE m.actor=$1
        AND m.space=$2 AND m.role='student' AND m.revoked IS NULL AND a.native_id IS NOT NULL AND NOT a.native_admin`,student,c.space)
      check(target)
      if(key==='agentReview'){
        active(c)
        check(['approve','return','withdraw'].includes(b.decision),422)
        const result=await q.run(`UPDATE family_fill SET state=$4 WHERE space=$1 AND student=$2 AND request=$3 AND state=$5`,
          c.space,student,uuid(b.batch),b.decision==='approve'?'checked':'rejected',b.decision==='withdraw'?'checked':'review')
        check(result.affectedRows===1,409,'审核状态已变化。')
        if(b.decision==='withdraw'){
          await q.run(`UPDATE family_sheets SET state='void',ended=$4 WHERE space=$1 AND student=$2
            AND EXISTS(SELECT 1 FROM jsonb_array_elements(snapshot->'items') t WHERE t->>'batch'=$3)`,c.space,student,b.batch,c.now)
        }
        await q.audit(c,'agent.review.'+b.decision,b.batch)
        return {ok:true}
      }
      if(key==='agentRevoke'){
        const row=await q.one('DELETE FROM family_devices WHERE id=$1 AND student=$2 AND space=$3 RETURNING sid',uuid(b.device),student,c.space)
        check(row,404,'该设备已退出')
        await q.run('DELETE FROM sessions WHERE digest=$1',row.sid)
      }else{
        check(typeof b.enabled==='boolean'&&typeof b.trust==='boolean'&&(!b.trust||b.enabled),422)
        if(b.enabled)active(c)
        await q.run(`INSERT INTO family_agents(space,student,enabled,trust,paper_ai,scan_ok,quiz_ok) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(space,student)
          DO UPDATE SET enabled=excluded.enabled,trust=excluded.trust,paper_ai=excluded.paper_ai,quiz_ok=CASE WHEN $8 AND excluded.enabled THEN family_agents.quiz_ok ELSE excluded.quiz_ok END,scan_ok=excluded.scan_ok,scan_revision=family_agents.scan_revision+1`,c.space,student,b.enabled,b.trust,b.enabled&&b.ai===true,b.enabled&&b.scans===true,b.enabled&&b.quiz===true,b.quiz===undefined)
        const child={...c,actor:student}
        if(!b.enabled||b.quiz===false||b.daily===false)await cancelSchedule(q,child)
        else if(b.daily===true){
          check(b.quiz===true&&typeof b.personalized==='boolean',422,'请先允许每日小测。')
          await updateSchedule(q,child,{action:'schedule',zone:'Asia/Shanghai',at:'09:00',days:[1,2,3,4,5,6,7],
            quietFrom:'21:30',quietTo:'07:00',resume:'',stage:'auto',level:'auto',subjects:['语文','数学','英语'],
            subscribe:true,personal:b.personalized,personalConsent:b.personalized})
        }
        if(!b.enabled)await q.run("UPDATE family_sheets SET state='void',ended=$3 WHERE space=$1 AND student=$2 AND formal AND state='open'",c.space,student,c.now)
        if(!b.trust){
          const old=await q.all('DELETE FROM family_devices WHERE space=$1 AND student=$2 RETURNING sid',c.space,student)
          for(const row of old)await q.run('DELETE FROM sessions WHERE digest=$1',row.sid)
        }
      }
      await q.audit(c,key==='agentRevoke'?'agent.device.revoked':b.enabled?'agent.enabled':'agent.disabled',student)
      return {ok:true}
    })
  }
  async function issued(req,sid,dt,want){
    const digest=deviceOf(req)
    return db.tx(async q=>{
      await forget(q,digest)
      if(!want||!sid||!dt)return {header:cookie('')}
      const c=await context(q,sid,now(),null,true)
      if(c.owner||!c.period||c.native_digest!==hash(dt)||!(await settings(q,c))?.trust)return {header:cookie(''),skipped:true}
      const a=await q.one('SELECT native_id,coalesce(native_login,login) AS login FROM accounts WHERE id=$1 AND NOT native_admin',c.actor)
      const device=id(),until=c.now+30*day
      const {proof}=await native(a,{action:'bind',device,until},dt)
      const value=token(),ua=req.headers['user-agent']??''
      const label=/iPad|Macintosh/.test(ua)?'Apple 设备':/Android/.test(ua)?'Android 设备':/Windows/.test(ua)?'Windows 电脑':'个人设备'
      await q.run(`INSERT INTO family_devices(id,space,student,digest,proof,label,until_ms,used,sid)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,device,c.space,c.actor,hash(value),proof,label,until,c.now,hash(sid))
      await q.audit(c,'agent.device.bound',device)
      return {header:cookie(value)}
    })
  }
  async function resume(req,sid){
    const digest=deviceOf(req)
    const result=await db.tx(async q=>{
      const ts=now()
      const row=await q.one(`SELECT d.*,a.native_id,coalesce(a.native_login,a.login) AS login FROM family_devices d JOIN accounts a ON d.student=a.id
        JOIN family_agents ag USING(space,student) JOIN members m ON m.space=d.space AND m.actor=d.student
        WHERE (d.digest=$1 OR d.previous=$1) AND m.revoked IS NULL AND m.role='student'
        AND NOT a.native_admin AND ag.enabled AND ag.trust FOR UPDATE OF d`,digest)
      if(!row)return null
      if(row.digest!==digest||row.used<=ts-7*day||row.until_ms<=ts){
        await q.run('DELETE FROM sessions WHERE digest=$1',row.sid)
        await forget(q,digest)
        return null
      }
      const live=await q.one('SELECT digest FROM sessions WHERE digest=$1 AND expires>$2',hash(sid),ts)
      if(live&&live.digest!==row.sid)return null
      const data=await native(row,{action:'renew',device:row.id,until:row.until_ms,proof:row.proof})
      check(data.uid===row.native_id&&data.login===row.login&&data.token,401)
      await q.run('DELETE FROM sessions WHERE digest=$1',row.sid)
      const result=await session(q,sid,row.student,row.space,ts,hash(data.token))
      const c=await context(q,result.sid,ts,null,true)
      active(c)
      const value=token()
      await q.run('UPDATE family_devices SET previous=digest,digest=$2,sid=$3,used=$4 WHERE id=$1',row.id,hash(value),hash(result.sid),ts)
      return {sid:result.sid,dt:data.token,header:cookie(value)}
    })
    check(result,401,'请重新登录')
    return result
  }
  async function checkDevice(o){
    const user=await db.tx(async q=>q.one(`SELECT coalesce(a.native_login,a.login) AS login,a.native_id,s.native_digest,d.id,d.until_ms,d.used,d.proof
      FROM sessions s JOIN accounts a ON a.id=s.actor LEFT JOIN family_devices d ON d.sid=s.digest
      WHERE s.digest=$1 AND s.expires>$2 AND NOT a.native_admin
      AND EXISTS(SELECT 1 FROM family_agents f WHERE f.space=s.space AND f.student=s.actor AND f.enabled)`,hash(o.sid),now()))
    if(!user)return
    check(o.dt&&user.native_digest===hash(o.dt),401,'请重新登录。')
    if(user.id)check(user.until_ms>now()&&user.used>now()-7*day,401)
    await native(user,{action:'check',device:user.id,proof:user.proof,until:user.until_ms},o.dt)
  }
  const run=async(key,b,o)=>{
    if(['agentSettings','agentRevoke','agentReview'].includes(key))return management(key,b,o)
    if(key==='agentScan')return scanPaper(db,async q=>{
      const c=await auth(q,o)
      check(o.dt&&c.native_digest===hash(o.dt))
      return c
    },b,providers)
    if(['agentNotebook','agentDispute','agentRuling'].includes(key))return db.tx(async q=>{
      const c=await auth(q,o)
      check(o.dt&&c.native_digest===hash(o.dt))
      return notebook(q,c,key,b)
    })
    const scope=async(q)=>{
      const c=await auth(q,o)
      check(!c.owner&&c.grade&&o.dt&&c.native_digest===hash(o.dt)&&c.period)
      const grant=await settings(q,c)
      check(!grant?.exam||key.startsWith('agentSheet'),423,'请先交卷，考试中不能查看讲解。')
      check(grant?.enabled,403,'请确认家教已开启，独立测评期间暂停辅导。')
      const a=await q.one('SELECT coalesce(native_login,login) AS login,native_id FROM accounts WHERE id=$1 AND NOT native_admin',c.actor)
      check(a?.native_id)
      if(grant.subscribed){
        c.localFamily=true
        c.practice=true
        c.permissions={ai:true,revision:grant.grantRevision}
      }
      return {c,remote:b=>native(a,b,o.dt)}
    }
    if(key.startsWith('agentSheet'))return papers.run(key,b,scope)
    return lesson({key,b,db,scope,state:()=>app.call('state',{},o.sid,o.stamp)})
  }
  return {tick:async()=>{const n=await papers.tick();await db.tx(q=>tick(q,now(),true));return n},locks:papers.locks,settings,issued,resume,checkDevice,run,revoke,forget:async req=>db.tx(q=>forget(q,deviceOf(req))),clear:cookie('')}
}
