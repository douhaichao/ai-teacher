import {openEditorial} from './store.mjs'
import {importCandidates,inventoryRows,inspectCandidates} from './import.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {check} from '../validation.mjs'
import {saveMap} from './topics.mjs'

const [folder]=process.argv.slice(2)
check(folder,422,'请指定独立私有资料目录')
const dir=resolve(folder)
const data=JSON.parse(await readFile(join(dir,'subjects.json'),'utf8'))
const {rows,units,digest}=inspectCandidates(data.groups)
const topics=units.map(({topic,grade,subject})=>({topic,grade,subject,rev:1,action:data.actions[topic]}))
const db=await openEditorial(join(dir,'editorial'))
try{
  await saveMap(db,'private',{rev:1,topics})
  const {positions,replayed}=await importCandidates(db,data)
  const current=await inventoryRows(db,'private')
  const authorized=current.filter(x=>x.authorized).length
  check(current.length===positions&&!authorized,409,'请检查独立目录和快照')
  // The answer sheet must never appear in the blind review or the family web root.
  const sheet=rows.map(r=>({id:r.locator,grade:r.grade,subject:r.subject,passage:r.passage,prompt:r.body.prompt,options:r.body.options}))
    .sort((a,b)=>a.id.localeCompare(b.id))
  const result={digest,positions,topics:units.length,complete:units.filter(x=>x.count===6).length,
    manual:units.reduce((n,u)=>n+u.manual,0),authorized,units}
  await writeFile(join(dir,'blind-'+digest.slice(0,12)+'.json'),JSON.stringify(sheet,null,2))
  await writeFile(join(dir,'inventory.json'),JSON.stringify(result,null,2))
  console.log(JSON.stringify({...result,units:undefined,replayed}))
}finally{await db.close()}
