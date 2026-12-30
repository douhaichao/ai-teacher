import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {report} from '../metrics/report.mjs'

// Share immutable numeric blocks with a bounded worker. Small classrooms stay in process.
if(!isMainThread&&workerData?.job==='bos-report'){
  const {snapshot,filters,section}=workerData
  parentPort.postMessage(report(snapshot,filters,section))
}
function isolated(snapshot,filters,section){
  return new Promise((resolve,reject)=>{
    const job=new Worker(new URL(import.meta.url),{workerData:{job:'bos-report',snapshot,filters,section},
      execArgv:[],resourceLimits:{maxOldGenerationSizeMb:160}})
    let result
    const timer=setTimeout(()=>job.terminate(),30000)
    job.once('message',data=>{result=data})
    job.once('error',reject)
    job.once('exit',code=>{
      clearTimeout(timer)
      if(code||!result)reject(Error('Report incomplete'))
      else resolve(result)
    })
  })
}
export function calculator(){
  let tail=Promise.resolve(),queued=0
  return function compute(snapshot,filters,section,valid){
    if(!snapshot.packed||section==='users')return Promise.resolve(report(snapshot,filters,section))
    if(queued>=6)throw {bosStatus:429}
    queued++
    const job=tail.then(()=>{
      if(!valid())throw {bosStatus:409}
      return isolated(snapshot,filters,section)
    })
    tail=job.catch(()=>{}).finally(()=>{queued--})
    return job
  }
}
