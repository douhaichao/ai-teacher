// Deliberately separate from openPilot. A future cutover must opt into a scoped
// repository, not reuse arbitrary PostgreSQL statements or silently dual-write.
import {learning} from './learning.mjs'
import {fileService} from './files.mjs'
import {scope} from './access.mjs'
import {key,requireThat} from './mysql.mjs'

export function familyStorage({db,objects,authorize,grade,price}){
  const work=learning(db,grade)
  const files=fileService(db,objects,{authorize})
  return async function forSession({sid,stamp}={}){
    const a=Object.freeze({sid,stamp})
    await db.read(q=>scope(q,db,a))
    // Bind only the session handle. Seat, role, scope, version and grants are
    // resolved again on each operation. Do not expose maintenance operations.
    const methods=(service,names)=>Object.fromEntries(names.map(name=>[name,(...args)=>service[name](a,...args)]))
    return Object.freeze({
      ...methods(work,['assign','submit','observation','list','detail','count','history','report','exportRows']),
      ...methods(files,['download','locate','revoke','share']),
      purchase:({product,request})=>{
        requireThat(typeof price==='function')
        const amount=price(key(product))
        return work.spend(a,{amount,product,request})
      }
    })
  }
}
