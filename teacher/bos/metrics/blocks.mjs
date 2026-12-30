// Large snapshots contain numbers, flags and a dictionary of permitted dimensions.
// No prompts, answers, student labels or feedback. Blocks are immutable once published.
import {categories} from '../../backend/saas/study/outcomes.mjs'
const kinds=['first','retry','retest']
const results=[undefined,'correct','incorrect','needs_review','help']
const batchSize=4096
export function taskBuffer(){
  const dictionary=[],indexes=new Map(),blocks=[]
  let pending=[],bytes=0
  function code(value){
    if(!indexes.has(value)){indexes.set(value,dictionary.length);dictionary.push(value)}
    return indexes.get(value)
  }
  function flush(){
    const nums=[]
    for(const t of pending){
      nums.push(code(t.student),code(t.scope),t.grade,code(t.subject),t.created,t.completed??NaN,
        code(t.edition),code(t.revision),+!!t.targeted,code(t.root),t.submits.length,t.questions.length)
      for(const [at,kind] of t.submits)nums.push(at,kinds.indexOf(kind))
      for(const q of t.questions){
        nums.push(code(q.skill),q.at??NaN,results.indexOf(q.result),+!!q.fixed+2*!!q.pending+4*!!q.missing+8*(q.correctedAt!=null)+16*!!q.fresh?.length,q.rounds.length)
        if(q.fresh?.length){
          nums.push(q.fresh.length)
          for(const x of q.fresh)nums.push(x.source,x.due,+x.first,categories.indexOf(x.state),code(x.path??'none'),+!!x.mixed,x.difficulty??0)
        }
        if(q.correctedAt!=null)nums.push(q.correctedAt)
        for(const r of q.rounds)nums.push(r.due,+!!r.joined+2*!!r.pending+4*!!r.assisted+8*!!r.independent+16*!!r.pass)
      }
    }
    bytes+=nums.length*8
    if(bytes>128*1024*1024)throw Error('Analytics snapshot budget exceeded')
    const block=new Float64Array(new SharedArrayBuffer(nums.length*8))
    block.set(nums);blocks.push(block);pending=[]
  }
  return {
    add(t){pending.push(t);if(pending.length>=batchSize)flush()},
    finish(){
      if(!blocks.length)return {tasks:pending}
      if(pending.length)flush()
      return {packed:{dictionary,blocks}}
    }
  }
}
// Decode lazily. Each scan reuses no state from previous requests.
export function* unpack({dictionary:d,blocks}){
  for(const x of blocks){
    let i=0
    while(i<x.length){
      const student=d[x[i++]],scope=d[x[i++]],grade=x[i++],subject=d[x[i++]],created=x[i++],completed=x[i++]
      const edition=d[x[i++]],revision=d[x[i++]],targeted=!!x[i++],root=d[x[i++]],ns=x[i++],nq=x[i++]
      const submits=[],questions=[]
      for(let j=0;j<ns;j++)submits.push([x[i++],kinds[x[i++]]])
      for(let j=0;j<nq;j++){
        const skill=d[x[i++]],at=x[i++],result=results[x[i++]],flags=x[i++],nr=x[i++],rounds=[]
        const fresh=[]
        if(flags&16){
          const num=x[i++]
          for(let k=0;k<num;k++)fresh.push({source:x[i++],due:x[i++],first:!!x[i++],state:categories[x[i++]],path:d[x[i++]],mixed:!!x[i++],difficulty:x[i++]||null})
        }
        const correctedAt=flags&8?x[i++]:undefined
        for(let k=0;k<nr;k++){
          const due=x[i++],b=x[i++]
          rounds.push({due,joined:!!(b&1),pending:!!(b&2),assisted:!!(b&4),independent:!!(b&8),pass:!!(b&16)})
        }
        questions.push({skill,...(fresh.length?{fresh}:{}),correctedAt,at:Number.isNaN(at)?undefined:at,result,fixed:!!(flags&1),pending:!!(flags&2),missing:!!(flags&4),rounds})
      }
      yield {student,scope,grade,subject,created,completed:Number.isNaN(completed)?null:completed,edition,revision,targeted,...(root?{root}:{}),submits,questions}
    }
  }
}
