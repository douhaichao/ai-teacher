// Independent audit of two normalized logical views. Do not trust stored row checksums.
import {domains} from './batch.mjs'
import {isDeepStrictEqual} from 'node:util'
import {createHmac,randomBytes,createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
const keyOf=r=>JSON.stringify([r.scope,r.entity,r.key])
export function compare(a,b){
  const secret=randomBytes(32),diffs=[],counts={}
  function issue(kind,key){
    counts[kind]=(counts[kind]??0)+1
    if(diffs.length<100)diffs.push({kind,token:createHmac('sha256',secret).update(String(key)).digest('hex').slice(0,20)})
  }
  function rollup(doc){
    if(!['local','live'].includes(doc.environment)||!Object.hasOwn(domains,doc.source)||
        typeof doc.version!=='string'||!doc.version||!Array.isArray(doc.records))throw Error('InvalidView')
    const index=new Map(),stats=new Map()
    for(const r of doc.records){
      const k=keyOf(r)
      if(!domains[doc.source].includes(r.entity)||!r.key||!r.scope)issue('unknown',k)
      if(index.has(k))issue('duplicate',k)
      index.set(k,r)
      const group=JSON.stringify([r.scope,r.actor??null,r.entity,r.data.status??null,r.data.currency??null])
      const totals=stats.get(group)??{n:0}
      totals.n++
      for(const field of ['amount','delta','reserved','cost','refund','bytes','minutes']){
        const number=field==='bytes'?r.file?.bytes:r.data[field]
        if(number==null)continue
        if(!(Number.isSafeInteger(number)||typeof number==='string'&&/^-?\d+$/.test(number))){issue('invalid-unit',k);continue}
        totals[field]=(totals[field]??0n)+BigInt(number)
      }
      stats.set(group,totals)
    }
    for(const [id,r] of index){
      for(const ref of r.refs??[])if(!index.has(keyOf({scope:r.scope,entity:ref.entity,key:ref.key})))issue('orphan',id)
      for(const actor of [r.actor,...(r.access??[])])if(actor!=null&&!index.has(keyOf({scope:r.scope,entity:'account',key:actor})))issue('unbound',id)
      if(r.entity==='file'&&!r.file)issue('missing-object',id)
    }
    return {index,stats}
  }
  for(const k of ['environment','source','version'])if(a[k]!==b[k])issue('scope',k)
  const left=rollup(a),right=rollup(b)
  for(const [k,x] of left.index){
    const y=right.index.get(k)
    if(!y){issue('missing',k);continue}
    if(x.actor!==y.actor)issue('actor',k)
    if(!isDeepStrictEqual(x.access,y.access)||x.data.revoked!==y.data.revoked)issue('access',k)
    if(!isDeepStrictEqual(x.refs,y.refs))issue('reference',k)
    if(!isDeepStrictEqual(x.file,y.file))issue('object',k)
    if(['amount','cost','delta','reserved','refund'].some(f=>x.data[f]!==y.data[f]))issue('ledger',k)
    if(!isDeepStrictEqual(x,y))issue('record',k)
  }
  for(const k of right.index.keys())if(!left.index.has(k))issue('unexpected',k)
  if(!isDeepStrictEqual(left.stats,right.stats))issue('aggregate','count-or-sum')
  return {equivalent:diffs.length===0,sourceRows:a.records.length,targetRows:b.records.length,counts,diffs}
}
export async function checkObjects(doc,reader){
  let verified=0,failed=0
  for(const row of doc.records.filter(x=>x.file||x.entity==='file')){
    try{
      const body=await reader(row)
      if(!Buffer.isBuffer(body)||body.length!==row.file.bytes||
        createHash('sha256').update(body).digest('hex')!==row.file.sha256)throw Error()
      verified++
    }catch{failed++}
  }
  return {verified,failed}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    if(process.argv.length!==4)throw Error()
    const docs=await Promise.all(process.argv.slice(2).map(async p=>JSON.parse(await readFile(p,'utf8'))))
    const result=compare(...docs)
    console.log(JSON.stringify(result))
    if(!result.equivalent)process.exitCode=2
  }catch{console.error('Invalid audit input');process.exitCode=2}
}
