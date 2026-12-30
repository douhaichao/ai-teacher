// End-to-end exercise with a deterministic built-in fixture. No config or upload path.
import {laboratory} from './lab.mjs'
import {plan,stage,readStage} from './batch.mjs'
import {checkObjects,compare} from './compare.mjs'
import {control} from './ownership.mjs'
import {demand} from './schema.mjs'
import {createHash} from 'node:crypto'
const bytes=Buffer.from('exercise 1')
const doc={environment:'local',version:'demo-v1',source:'portal',records:[
  {scope:'demo',key:'1',entity:'account',data:{grade:4}},
  {scope:'demo',key:'2',entity:'file',actor:'1',access:['1'],data:{},file:{
    version:'v1',bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}},
  {scope:'demo',key:'3',entity:'assignment',actor:'1',data:{status:'pending'},refs:[{key:'2',entity:'file'}]}
]}
const {summary}=plan(doc)
const args=process.argv.slice(2)
try{
  if(!args.length)console.log(JSON.stringify({...summary,mode:'demo-plan',writes:false}))
  else{
    demand(args.length===1&&args[0]==='--demo-resume','Usage')
    await laboratory(async({db,table,restricted})=>{
      const staging=table('migration'),scope=table('local')
      const ctl=control(db,scope)
      const options={origin:summary.origin,snapshot:summary.snapshot,chunk:1,batch:'demo'}
      const actor=await restricted('migration')
      try{
        let stopped=false
        try{
          await stage(actor,staging,doc,{...options,action:'stage',afterPage(){throw Error('IntentionalStop')}})
        }catch(e){if(e.message!=='IntentionalStop')throw e;stopped=true}
        demand(stopped,'MissingStop')
        const staged=await stage(actor,staging,doc,{...options,action:'resume'})
        const restored=await readStage(actor,staging,options.batch)
        const report=compare(doc,restored)
        const objects=await checkObjects(restored,async()=>bytes)
        demand(report.equivalent&&!objects.failed&&objects.verified===1,'Verification')
        const initial={writer:'source',generation:1}
        const current=await ctl.put(initial,{key:'task',request:'start',op:'upsert',before:null,data:{status:'pending'}})
        const frozen=await ctl.freeze(initial)
        await ctl.replay(frozen)
        const other=await ctl.handoff(frozen,'target')
        const change=await ctl.put(other,{key:'task',request:'finish',op:'upsert',before:current.proof,data:{status:'done'}})
        const reverse=await ctl.freeze(other)
        await ctl.replay(reverse)
        const final=await ctl.handoff(reverse,'source')
        const [[row]]=await db.query("SELECT record_hash FROM "+scope+".replica WHERE side='source'")
        demand(row.record_hash===change.proof,'LostWrite')
        console.log(JSON.stringify({demo:true,stopped,resumed:staged.checkpoint,objects,report,
          rollbackTo:final.writer,newWriteKept:true}))
      }finally{actor.destroy()}
    })
  }
}catch{console.error('Rehearsal blocked. Check lab readiness and run the storage tests.');process.exitCode=2}
