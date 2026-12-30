import {readSQL} from '../../../sql.mjs'
import {PGlite} from '@electric-sql/pglite'
import {check} from '../validation.mjs'

// The authoring worker is the only writer. A missing path creates a temporary in-memory DB.
export async function openEditorial(path){
  const db=await PGlite.create(path)
  try{
    await db.transaction(async tx=>{
      const result=await tx.query("SELECT to_regclass('public.pilot_version') AS business")
      check(!result.rows[0].business,409,'不能在业务库安装编题结构')
      await tx.exec(await readSQL('editorial/01-schema.sql'))
      const {rows}=await tx.query('SELECT version FROM editorial.meta WHERE singleton')
      check(rows[0]?.version===3,409,'未知编题库版本')
    })
  }catch(e){await db.close();throw e}
  const tx=fn=>db.transaction(async conn=>{
    const run=(sql,...args)=>conn.query(sql,args)
    const all=async(sql,...args)=>(await run(sql,...args)).rows
    return fn({run,all,one:async(...args)=>(await all(...args))[0]})
  })
  // Revert only an empty migration. Populated versions and audit material must be retained.
  const revertEmpty=()=>tx(async q=>{
    const tables=['outbox','denied','manifest','fragment','pointer','command','decision','blind','queue','edge','run',
      'job_event','candidate','attempt','job','batch','author_policy','need','position','item','material','snapshot','topic','map_version']
    for(const table of tables){
      check(!await q.one('SELECT 1 FROM editorial.'+table+' LIMIT 1'),409,'已有数据，请保留编题库')
    }
    for(const table of [...tables,'meta'])
      await q.run('DROP TABLE editorial.'+table)
    await q.run('DROP SCHEMA editorial')
  })
  return {tx,revertEmpty,close:()=>db.close()}
}
