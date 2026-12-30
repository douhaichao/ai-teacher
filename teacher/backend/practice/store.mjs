import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import path from 'node:path'

export const digest=data=>createHash('sha256').update(data).digest('hex')
export function fail(status,message){throw Object.assign(new Error(message),{status})}
export function openStore(dir){
 const db=new DatabaseSync(path.join(dir,'practice.sqlite'))
 const get=(sql,...args)=>db.prepare(sql).get(...args)
 const all=(sql,...args)=>db.prepare(sql).all(...args)
 const run=(sql,...args)=>db.prepare(sql).run(...args)
 function transaction(write){
  db.exec('BEGIN IMMEDIATE')
  try{
   const value=write()
   if(value instanceof Promise)throw Error('Transactions must be synchronous')
   db.exec('COMMIT')
   return value
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 db.exec('PRAGMA foreign_keys=ON;PRAGMA busy_timeout=3000;PRAGMA synchronous=FULL')
 if(get('PRAGMA user_version').user_version>1)throw Error('此版本不能读取较新的练习库')
 const schema=readFileSync(new URL('../../../docs/script/sqlite/01-practice.sql',import.meta.url),'utf8')
 transaction(()=>db.exec(schema))
 // Deliberately read-only toward the original shelves and saves. Legacy rows
 // are reconciliation evidence only. They can never enter the payment queue.
 function importLegacy(learner,rows,saves,{dryRun=false}={}){
  const report={imported:0,unchanged:0,paid:0,check:0}
  const seen=new Map()
  for(const row of rows)for(const task of row.tasks||[]){
   if(typeof task.key!=='string'||!task.key)throw Error('旧作业缺少标识')
   const paid=saves.filter(s=>Object.hasOwn(s?.homeworkPaid||{},task.key))
   const receipt=paid.length===1&&task.status==='approved'?'paid':
       paid.length||task.status==='approved'?'check':'unpaid'
   const snapshot=JSON.stringify({title:row.title,task})
   if(seen.has(task.key)){
    if(seen.get(task.key)!==snapshot)throw Error('旧任务键冲突')
    continue
   }
   seen.set(task.key,snapshot)
   if(receipt!=='unpaid')report[receipt]++
   const prev=get('SELECT * FROM legacy WHERE learner=? AND task=?',learner,task.key)
   if(prev?.snapshot===snapshot&&prev.receipt===receipt){report.unchanged++;continue}
   if(!dryRun)run('INSERT OR REPLACE INTO legacy VALUES(?,?,?,?,?)',learner,task.key,task.status,receipt,snapshot)
   report.imported++
  }
  return report
 }
 return {get,all,run,transaction,close:()=>db.close(),importLegacy:(...args)=>transaction(()=>importLegacy(...args))}
}

export function wallet(store,{accountFile,read,save,initial,rotate}){
 const file=(id,grade)=>accountFile('island','dt-island:'+id+'-'+grade)
 function current(id,grade){
  const s=read(file(id,grade),null)||{...initial(grade),rev:0}
  rotate(s)
  return s
 }
 // Called within the assignment transaction. Snapshot the actual target pet.
 function enqueue(a){
  if(store.get('SELECT 1 FROM payments WHERE assignment=?',a.id))return
  const s=current(a.learner,a.grade)
  store.run('INSERT INTO payments(assignment,learner,grade,pet,receipt,amount,created) VALUES(?,?,?,?,?,20,?)',
   a.id,a.learner,a.grade,s.pet,'practice:'+a.id,Date.now())
 }
 // Same single synchronous writer as game/play. The file contains both the
 // receipt and the balance. A crash before the SQL acknowledgement is safe.
 function deliver(){
  for(const p of store.all('SELECT * FROM payments WHERE delivered IS NULL ORDER BY created')){
   try{
    const s=current(p.learner,p.grade)
    s.homeworkPaid??={}
    if(!Object.hasOwn(s.homeworkPaid,p.receipt)){
     if(!s.pets[p.pet])continue
     s.homeworkPaid[p.receipt]=p.created
     s.coins+=p.amount;s.total+=p.amount;s.pets[p.pet].xp+=p.amount
     s.today.earned+=p.amount;s.rev++
     save(file(p.learner,p.grade),s)
    }
    store.run('UPDATE payments SET delivered=? WHERE assignment=?',Date.now(),p.assignment)
   }catch{console.warn('练习奖励待核对，稍后重试。')}
  }
 }
 return {enqueue,deliver}
}
