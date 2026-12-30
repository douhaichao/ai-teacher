import {readSQL} from '../../sql.mjs'
import {installStudy} from './study/install.mjs'
import {PGlite} from '@electric-sql/pglite'
import {randomUUID,randomBytes,createHash} from 'node:crypto'
export {fail,text,option} from './validation.mjs'
export const id=randomUUID, day=86400000, token=()=>randomBytes(24).toString('base64url')
export const hash=value=>createHash('sha256').update(value).digest('hex')
function adapter(conn){
  const run=(sql,...params)=>conn.query(sql,params)
  const all=async(sql,...params)=>(await run(sql,...params)).rows
  const one=async(sql,...params)=>(await all(sql,...params))[0]
  const audit=(scope,action,object=null)=>run('INSERT INTO audit(space,actor,action,object,created) VALUES ($1,$2,$3,$4,$5)',scope.space,scope.actor,action,object,scope.now)
  return {run,all,one,audit,exec:sql=>conn.exec(sql)}
}
async function installTutor(db){
  const schema=await readSQL('postgresql/study/01-tutor.sql')
  const access=await readSQL('postgresql/study/02-tutor-access.sql')
  await db.transaction(async conn=>{
    await conn.exec(schema)
    const {version}=await adapter(conn).one('SELECT version FROM tutor.meta WHERE singleton')
    if(version!==1)throw Error('不支持的辅导模块版本')
    await conn.exec(access)
  })
}
export async function database(dir,{tutor=false,study=false,managed=false}={}){
  const db=await PGlite.create(dir)
  let examGuard=false
  try {
    if(!(await adapter(db).one("SELECT to_regclass('public.pilot_version') AS v")).v){
      const sql=await readSQL('postgresql/01-base.sql')
      await db.transaction(conn=>conn.exec(sql))
    }
    const {version}=await adapter(db).one('SELECT version FROM pilot_version')
    if(![1,2,3].includes(version))throw Error('请检查试点数据库版本')
    const upgrades=['postgresql/02-v2.sql','postgresql/03-v3.sql']
    for(const path of upgrades.slice(version-1)){
      const sql=await readSQL(path)
      await db.transaction(conn=>conn.exec(sql))
    }
    await db.exec(await readSQL('postgresql/04-accounts.sql'))
    const compatible=study||!!(await adapter(db).one("SELECT to_regclass('study.papers') AS found")).found
    if(tutor||compatible)await installTutor(db)
    if(compatible){
      await installStudy(db)
      examGuard=true
      const reader=await readSQL('postgresql/study/05-reader.sql')
      await db.transaction(conn=>conn.exec(reader))
    }
  }catch(e){await db.close();throw e}
  let busy=0,closed=false,quietAfter=0
  let personalGuard=false
  const transact=fn=>db.transaction(conn=>fn({...adapter(conn),examGuard,personalGuard,managed}))
  return {
    guardPersonal(){personalGuard=true},
    async tx(fn){
      busy++
      try{
        let commit
        const value=await transact(async q=>{
          const result=await fn(q)
          if(q.prepareGuard)commit=await q.prepareGuard()
          return result
        })
        if(commit)await commit()
        return value
      }finally{busy--;quietAfter=performance.now()+20}
    },
    // The single PGlite writer has priority over background analytics reads.
    async readSlice(fn){
      // Allow the next batch of queued requests to arrive before claiming the writer.
      const until=performance.now()+850
      await new Promise(done=>setImmediate(done))
      while((busy||performance.now()<quietAfter)&&performance.now()<until&&!closed)
        await new Promise(done=>setTimeout(done,5))
      if(closed)throw Error('Database closed')
      return transact(fn)
    },
    close(){closed=true;return db.close()}
  }
}
// The HTTP layer never supplies a space or a visibility list. Both come from live membership.
export async function scoped(q,c,fn){
  const actors=c.owner?c.students.map(s=>s.actor):[c.actor]
  await q.one(`SELECT set_config('pilot.space',$1,true), set_config('pilot.owner',$2,true), set_config('pilot.visible',$3,true)`,c.space,c.owner?'yes':'no','{'+actors.join(',')+'}')
  await q.run('SET LOCAL ROLE pilot_work')
  const result=await fn()
  await q.run('RESET ROLE')
  return result
}
