import {day} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'

// Only immutable questions issued by the local grade planner carry a strand.
// An answer corrected on the same item never counts as an independent success.
export function strandEvidence(g,now){
  const seen=new Set()
  let first=null,proof=null,lapse=null,errors=0
  for(const e of g.events){
    const mark=e.point.mark
    if(!e.correct||e.assisted||e.point.reviewed){
      if(!proof||e.first&&!e.correct){
        if(proof)errors=0
        proof=null
        first=null
        lapse=e
        if(e.first&&!e.correct)errors++
      }
      seen.add(mark)
    }else if(e.first&&!seen.has(mark)){
      seen.add(mark)
      // Tagged reserve slots can only complete a valid pair. Losing the first
      // result on appeal must not silently promote a verification to a baseline.
      if(g.goal&&e.point.purpose==='verify'&&!first)continue
      if(!first&&(!lapse||localDay(e.at)>localDay(lapse.at)))first=e
      else if(first&&!proof&&(!g.goal||e.point.purpose==='verify')&&e.at-first.at>=7*day){
        g.proofs.push(e)
        proof=e
      }
    }
  }
  const open=g.points.find(z=>z.pending||z.p.result!=='correct')
  if(open){
    // Pending submissions were excluded before replay. Keep unrelated earlier proofs.
    return {status:open.pending?'待复核':'待订正',next:null,success:proof?2:0,errors,blocked:true}
  }
  if(proof)return {status:'已独立掌握',next:null,success:2,errors,blocked:true}
  if(first){
    const next=first.at+7*day
    return {status:now>=next?'可换题验证':'等待七天验证',next,success:1,errors,blocked:now<next}
  }
  const at=Math.max(lapse?.at??0,g.events.at(-1)?.at??0)
  const next=(localDay(at)+1)*day-28800000
  return {status:errors>1?'多次首错，换法巩固':errors?'订正后再练':'待独立练习',next,success:0,errors,blocked:now<next}
}
