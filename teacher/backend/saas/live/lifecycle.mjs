import {readSQL} from '../../../sql.mjs'
import {clearSchedule} from './schedule.mjs'
import {open,readFile,readdir,rename,stat,mkdir,lstat} from 'node:fs/promises'
import {join} from 'node:path'
import {day,hash,id} from '../db.mjs'
import {check,uuid} from '../validation.mjs'

const fields=['subscription','key','school','ai','photo','sessions','learning','closed']
const pair=c=>[c.space,c.actor]
const optional=async(q,name)=>!!(await q.one('SELECT to_regclass($1) AS t',name)).t
export const backupDays=30
export async function erase(q,c,close,ticket){
  const args=pair(c)
  check(await q.one(`SELECT 1 FROM spaces s JOIN members m ON m.space=s.id AND m.actor=s.owner
    WHERE s.id=$1 AND s.owner=$2 AND m.role='student' AND s.kind='family' AND NOT s.demo`,...args),403)
  await clearSchedule(q,c,true)
  // Invalidate teaching calls, derived items and their indexes before the parent sheets.
  for(const t of ['family_mastery_award','family_quiz_runs','family_sheet_receipts','family_sheets','family_tutor_threads',
    'family_tutor_calls','family_tutor_profile','family_rulings','family_fill','family_days','family_variant_runs',
    'family_scans','family_devices','solo_turns','solo_personal_calls','study_preferences',
    ...(close?['family_quiz_region','solo_model_access','beans','binding_keys']:[])]){
    await q.run(`DELETE FROM ${t} WHERE space=$1 AND student=$2`,...args)
  }
  if(await optional(q,'bos.checks'))await q.run('DELETE FROM bos.checks WHERE space=$1 AND student=$2',...args)
  await q.run('UPDATE learner_preferences SET school=\'\',province=\'\',ai=false,photo=false WHERE space=$1 AND student=$2',...args)
  if(close){
    if(await optional(q,'bos.promo_join'))await q.run('DELETE FROM bos.promo_join WHERE actor=$1',c.actor)
    await q.run("UPDATE learner_preferences SET age_band='closed',guardian_verifier=NULL WHERE space=$1 AND student=$2",...args)
    await q.run('DELETE FROM parent_emails WHERE actor=$1',c.actor)
    await q.run('DELETE FROM sessions WHERE actor=$1',c.actor)
    await q.run("UPDATE accounts SET login=$2,verifier=NULL WHERE id=$1",c.actor,'closed.'+id())
    await q.run("UPDATE members SET label='已注销',grade=NULL,revoked=$3 WHERE space=$1 AND actor=$2",...args,c.now)
    await q.run(`UPDATE learner_cases SET status='cancelled',updated=$3 WHERE space=$1 AND student=$2 AND id<>$4
      AND status IN ('open','handling','verified')`,...args,c.now,ticket)
  }
  await q.run(`INSERT INTO privacy_disposals(ticket,erased,review_at,updated) VALUES($1,$2,$3,$2)
    ON CONFLICT(ticket) DO NOTHING`,ticket,c.now,c.now+backupDays*day)
}
async function replay(q,e){
  const c={space:e.space,actor:e.actor,now:e.at},a=pair(c),has=k=>e.flags.includes(k)
  if(!await q.one('SELECT 1 FROM family_agents WHERE space=$1 AND student=$2',...a))return
  if(has('learning')||has('closed')){
    await erase(q,c,has('closed'),e.ticket)
    await q.run("UPDATE learner_cases SET status=$2,updated=$3,note='已执行恢复清理' WHERE id=$1",e.ticket,has('closed')?'closed':'resolved',c.now)
  }
  if(has('subscription')||has('ai'))await clearSchedule(q,c)
  if(has('key'))await q.run('UPDATE solo_model_access SET encrypted=NULL,hint=NULL,personal=false,revision=revision+1 WHERE space=$1 AND student=$2',...a)
  await q.run(`UPDATE learner_preferences SET school=CASE WHEN $3 THEN '' ELSE school END,
    ai=ai AND NOT $4,photo=photo AND NOT ($4 OR $5),revision=revision+1,updated=$6
    WHERE space=$1 AND student=$2`,...a,has('school'),has('ai'),has('photo'),c.now)
  await q.run(`INSERT INTO learner_permissions SELECT space,student,revision,edition,'restore',ai,photo,(school<>''),updated
    FROM learner_preferences WHERE space=$1 AND student=$2`,...a)
  await q.run("UPDATE privacy_grants SET state='expired' WHERE ticket IN (SELECT id FROM learner_cases WHERE space=$1 AND student=$2) AND state IN ('pending','approved')",...a)
  await q.run('DELETE FROM sessions WHERE actor=$1',c.actor)
}
async function syncFolder(dir){
  if(process.platform==='win32')return
  const fd=await open(dir,'r')
  try{await fd.sync()}finally{await fd.close()}
}
// Journal outside pg. Only random internal IDs, time and restrictive flags. No secret or personal field values.
// Run before installing public schemas. An existing public database must always
// recover with its own journal, even if there are currently no pending records.
export async function prepareFirstJournal(db,dir){
  try{
    const existing=await lstat(dir)
    if(existing.isSymbolicLink()||!existing.isDirectory())throw Error('Invalid privacy-journal directory')
    return
  }catch(error){if(error.code!=='ENOENT')throw error}
  const prior=await db.tx(async q=>{
    for(const table of ['privacy_applied','privacy_disposals','learning_legal_editions','learner_cases']){
      if(await optional(q,'public.'+table))return true
    }
    return false
  })
  if(prior)throw Object.assign(Error('请从配套备份恢复 privacy-journal，不能为空白日志重新初始化。'),{code:'PRIVACY_JOURNAL_REQUIRED'})
  await mkdir(dir,{mode:0o700})
  const anchor=await open(join(dir,'anchor'),'wx',0o600)
  try{await anchor.writeFile('deeptutor-privacy-v1\n');await anchor.sync()}finally{await anchor.close()}
  await syncFolder(dir)
}
export function lifecycle(db,dir){
  const publish=async name=>{await rename(join(dir,name+'.pending'),join(dir,name+'.done'));await syncFolder(dir)}
  async function guard(q,c,flags,ticket=null){
    if(!dir||!flags.length)return
    const e={id:id(),space:c.space,actor:c.actor,at:c.now,flags,ticket}
    if(q.prepareGuard)throw Error('Duplicate restore guard')
    await q.run('INSERT INTO privacy_applied VALUES($1,$2)',e.id,e.at)
    q.prepareGuard=async()=>{
      const data=JSON.stringify(e),name=hash(data)
      const f=await open(join(dir,name+'.pending'),'wx',0o600)
      try{await f.writeFile(data);await f.sync()}finally{await f.close()}
      await syncFolder(dir)
      return ()=>publish(name)
    }
  }
  async function recover(){
    if(!dir)return
    const info=await stat(dir)
    if(!info.isDirectory()||(process.platform!=='win32'&&(info.mode&0o077))||
       (await readFile(join(dir,'anchor'),'utf8')).trim()!=='deeptutor-privacy-v1')throw Error('Restore guard unavailable')
    const entries=[]
    for(const file of await readdir(dir)){
      if(file==='anchor')continue
      const [,name,ext]=/^([0-9a-f]{64})\.(done|pending)$/.exec(file)??[]
      if(!name)throw Error('Unexpected restore guard file')
      const data=await readFile(join(dir,file),'utf8')
      if(hash(data)!==name)throw Error('Restore guard invalid')
      const e=JSON.parse(data)
      uuid(e.id);uuid(e.actor);uuid(e.space)
      if(e.ticket)uuid(e.ticket)
      if(!Number.isSafeInteger(e.at)||!e.flags.length||!e.flags.every(k=>fields.includes(k)))throw Error('Invalid guard record')
      entries.push({e,name,ext})
    }
    await db.tx(async q=>{
      const seen=new Set((await q.all('SELECT event_id FROM privacy_applied')).map(x=>x.event_id))
      const ids=new Set(entries.map(x=>x.e.id))
      if([...seen].some(k=>!ids.has(k)))throw Error('Missing restore guard record')
      for(const {e,name,ext} of entries.sort((x,y)=>x.e.at-y.e.at)){
        if(ext==='pending'){
          if(!seen.has(e.id))throw Error('Unresolved privacy transaction. Manual recovery required.')
          await publish(name)
        }
        if(seen.has(e.id))continue
        await replay(q,e)
        await q.run('INSERT INTO privacy_applied VALUES($1,$2)',e.id,e.at)
      }
    })
  }
  let timer,running
  async function install(){
    await db.tx(async q=>q.exec(await readSQL('postgresql/live/04-lifecycle.sql')))
    await recover()
    // Neither operator sessions nor one-use grants can survive a restart or a backup restore.
    await db.tx(async q=>{
      await q.run("UPDATE privacy_grants SET state='expired' WHERE state IN ('pending','approved')")
      await sweep(q,Date.now())
    })
    timer=setInterval(()=>{
      if(!running)running=db.tx(q=>sweep(q,Date.now())).catch(()=>console.warn('privacy sweep deferred')).finally(()=>{running=null})
    },3600000).unref()
  }
  return {install,guard,async stop(){clearInterval(timer);await running}}
}
export async function sweep(q,now){
  const counts={}
  for(const [k,sql,cut] of [
    ['sessions','DELETE FROM sessions WHERE expires<=$1',now],
    ['devices','DELETE FROM family_devices WHERE until_ms<=$1',now],
    ['scans',"DELETE FROM family_scans WHERE state='failed' AND created<$1",now-7*day],
    ['grants',"UPDATE privacy_grants SET state='expired' WHERE state IN ('pending','approved') AND expires<=$1",now],
    ...(await optional(q,'learner_notices')?[['notices','DELETE FROM learner_notices WHERE delivered<$1',now-30*day]]:[]),
    ['history',"DELETE FROM privacy_grants WHERE state IN ('spent','denied','expired') AND expires<$1",now-365*day],
    ['audit','DELETE FROM privacy_log WHERE at_ms<$1',now-365*day],
    ...(await optional(q,'bos.audit')?[['bos','DELETE FROM bos.audit WHERE created<$1',now-365*day]]:[])
  ])counts[k]=(await q.run(sql,cut)).affectedRows
  await q.run(`INSERT INTO privacy_sweep(ran,counts) VALUES($1,$2)
    ON CONFLICT(singleton) DO UPDATE SET ran=excluded.ran,counts=excluded.counts`,now,JSON.stringify(counts))
  return counts
}
