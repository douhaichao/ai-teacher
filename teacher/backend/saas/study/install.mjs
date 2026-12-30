import {readSQL} from '../../../sql.mjs'

export async function installStudy(db){
  const schema=await readSQL('postgresql/study/03-study.sql')
  const access=await readSQL('postgresql/study/04-study-access.sql')
  await db.transaction(async q=>{
    await q.exec(schema)
    await q.exec(access)
  })
}
