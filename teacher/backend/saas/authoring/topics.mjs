import {fingerprint} from '../cloud/rights.mjs'
import {check} from '../validation.mjs'

const valid=s=>typeof s==='string'&&s.trim().length>0&&s.length<=120
const code={数学:'M',语文:'C',英语:'E'}
const ref=x=>x.topic+'@'+x.rev
const safe=(v,msg='请核对知识点和教材映射')=>check(v,422,msg)
const unique=values=>Array.isArray(values)&&values.length===new Set(values).size

// Each revision is a complete graph. A split/merge names existing immutable predecessors.
export async function saveMap(db,domain,{rev,topics,alignments=[]}){
  safe(valid(domain)&&Number.isSafeInteger(rev)&&rev>0&&Array.isArray(topics)&&topics.length>0&&
    Array.isArray(alignments)&&topics.length<=3000)
  const graph={rev,topics,alignments},digest=fingerprint(graph)
  return db.tx(async q=>{
    const prev=await q.one('SELECT * FROM editorial.map_version WHERE domain=$1 ORDER BY rev DESC LIMIT 1',domain)
    if(prev?.rev===rev&&prev.digest===digest)return digest
    check((prev?.rev??0)+1===rev,409,'目录版本已变化')
    const active=new Map(),prior=new Map((prev?.graph.topics??[]).map(t=>[ref(t),t]))
    const known=await q.all('SELECT body FROM editorial.topic WHERE domain=$1',domain)
    const byRef=new Map(known.map(r=>[ref(r.body),r.body]))
    const latest=new Map()
    for(const {body:t} of known)latest.set(t.topic,Math.max(latest.get(t.topic)??0,t.rev))
    for(const t of topics){
      safe(t&&Number.isInteger(t.grade)&&t.grade>=1&&t.grade<=9&&Object.hasOwn(code,t.subject)&&valid(t.action)&&
        Number.isInteger(t.rev)&&t.rev>=1&&/^G[1-9]-[MCE][1-9]\d{0,5}$/.test(t.topic)&&
        t.topic.startsWith('G'+t.grade+'-'+code[t.subject])&&!active.has(t.topic)&&
        unique(t.requires??[])&&unique(t.supersedes??[])&&(!t.domain||t.domain===domain))
      const old=byRef.get(ref(t)),max=latest.get(t.topic)??0
      if(old)check(t.rev===max&&prior.has(ref(t))&&fingerprint(old)===fingerprint(t),409,'不可覆盖或恢复旧小点版本')
      else{
        check(t.rev===max+1,409,'小点修订必须递增')
        for(const parent of t.supersedes??[])safe(prior.has(parent)&&prior.get(parent).subject===t.subject,'仅能继承本域同科现行小点')
        if(max)safe(t.supersedes?.includes(t.topic+'@'+max),'修订缺少前一版本')
      }
      active.set(t.topic,t)
    }
    const visiting=new Set(),complete=new Set()
    function visit(t){
      if(complete.has(t))return
      safe(!visiting.has(t),'前置关系成环')
      visiting.add(t)
      for(const id of t.requires??[]){
        const dep=active.get(id)
        safe(dep&&dep.subject===t.subject&&dep.grade<=t.grade,'前置点无权访问或不适用')
        visit(dep)
      }
      visiting.delete(t);complete.add(t)
    }
    for(const t of topics){
      visit(t)
      if(!byRef.has(ref(t)))await q.run('INSERT INTO editorial.topic VALUES ($1,$2,$3,$4)',domain,t.topic,t.rev,JSON.stringify(t))
    }
    safe(unique(alignments.map(a=>a.id)))
    for(const a of alignments){
      const t=active.get(a.topic)
      safe(t&&t.rev===a.topicRev&&(!a.domain||a.domain===domain)&&valid(a.id)&&
        ['pending','confirmed','revoked'].includes(a.state)&&['上册','下册','全册'].includes(a.term)&&
        valid(a.lesson)&&valid(a.unit)&&valid(a.bookRev)&&
        (a.state!=='confirmed'||valid(a.publisher)&&valid(a.edition)))
    }
    await q.run('INSERT INTO editorial.map_version VALUES ($1,$2,$3,$4)',domain,rev,digest,JSON.stringify(graph))
    return digest
  })
}
export const loadMap=(db,domain,rev=null)=>db.tx(q=>q.one(
  'SELECT * FROM editorial.map_version WHERE domain=$1 AND ($2::int IS NULL OR rev=$2) ORDER BY rev DESC LIMIT 1',domain,rev))

// The caller resolves confirmations, family domain and grade epoch from the session.
export function confirmedTopics(record,scope){
  const {domain,grade,epoch,confirmed,selected,term,bookRev,cross,revision}=scope
  if(!record||domain!==record.domain||record.digest!==revision||!epoch||!Array.isArray(confirmed)||!Array.isArray(selected))return []
  const {topics,alignments}=record.graph
  const matched=[]
  for(const row of confirmed){
    const topic=topics.find(t=>ref(t)===row.target&&t.grade===grade)
    if(!topic||row.epoch!==epoch||!selected.includes(row.id)||row.excluded)continue
    const alignment=alignments.find(a=>a.id===row.mapping&&a.topic===topic.topic&&a.topicRev===topic.rev)
    if(term==='专项'&&row.special===true&&alignment?.state!=='revoked'){
      matched.push({target:ref(topic),mode:'专项',pending:true})
    }else if(alignment?.state==='confirmed'&&row.bookRev===alignment.bookRev){
      const same=term===alignment.term&&bookRev===alignment.bookRev
      if(same||cross?.confirmed===true&&cross.revision===revision&&Array.isArray(cross.mappings)&&cross.mappings.includes(alignment.id))
        matched.push({target:ref(topic),mode:alignment.term,bookRev:alignment.bookRev,unit:alignment.unit,lesson:alignment.lesson,pending:false})
    }
  }
  return matched
}
