import {readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {openEditorial} from './store.mjs'
import {stagePrivate} from './intake.mjs'
import {id} from '../db.mjs'
import {check} from '../validation.mjs'

const [folder,domain]=process.argv.slice(2)
check(folder&&domain,422,'需要私有目录和独立审核域')
const dir=resolve(folder),db=await openEditorial(join(dir,'editorial'))
try{
  const data=JSON.parse(await readFile(join(dir,'subjects.json'),'utf8'))
  // A dedicated import identity, not an interactive operator or a reviewer.
  const prev=await db.tx(q=>q.one("SELECT coalesce((SELECT editor FROM editorial.run WHERE batch=b.id AND revision=1),b.editor) AS editor FROM editorial.batch b WHERE domain=$1 AND spec->>'mode'='private' LIMIT 1",domain))
  const ctx={actor:prev?.editor??id(),domain,isolated:true,can:r=>r==='author',now:Date.now}
  const result=await stagePrivate(db,ctx,data)
  await writeFile(join(dir,'review-state.json'),JSON.stringify(result,null,2))
  console.log(JSON.stringify(result))
}finally{await db.close()}
