import {fingerprint} from '../cloud/rights.mjs'
import {sentences} from '../quality/reading.mjs'

// Repair only a locator whose value follows uniquely from the unmodified quote.
// An answer, passage, contradiction or missing provenance must never be guessed.
export function locate(draft,codes){
  if(codes.length!==1||!['quote_index','quote_index_format'].includes(codes[0]))return null
  const {passage,quote}=draft.item
  const indices=sentences(passage).flatMap((s,i)=>s.includes(quote)?[i+1]:[])
  if(indices.length!==1)return null
  return {...draft,item:{...draft.item,sentence:indices[0]}}
}

export async function inspectSlot(q,b,j,at,draft,error,unresolved,verify){
  let parent=null
  for(let revision=1;revision<=2;revision++){
    const start=performance.now()
    const audit=draft?await verify(q,b,j,draft):{codes:[error],state:unresolved?'pending':'isolated'}
    // Strict decoder admits only bounded numeric locators here. Never coerce an arbitrary response.
    if(revision===1&&typeof draft?.item.sentence==='string'&&audit.codes[0]==='invalid_field')
      audit.codes=['quote_index_format']
    const repair=revision===1&&draft&&locate(draft,audit.codes)
    const record={...audit,mode:b.spec.mode,canPublish:false,parent,
      durationMs:Math.ceil(performance.now()-start),
      action:repair?'fix_quote':audit.state==='checked'?'review':unresolved?'pending':'quarantine'}
    const digest=fingerprint([j.plan,draft,record])
    await q.run(`INSERT INTO editorial.candidate(batch,slot,revision,digest,body,checks,created)
      VALUES($1,$2,$3,$4,$5,$6,$7)`,b.id,j.slot,revision,digest,draft&&JSON.stringify(draft),JSON.stringify(record),at)
    if(repair){
      await q.run("INSERT INTO editorial.job_event(batch,slot,at,code) VALUES ($1,$2,$3,'fix_quote')",b.id,j.slot,at)
      parent=digest
      draft=repair
      continue
    }
    const fatal=['invalid_response','conflict','over_limit','answer_leak','unknown_field','source_missing','projection_leak']
    const repeated=audit.state==='isolated'&&await q.one(`SELECT 1 FROM editorial.candidate
      WHERE batch=$1 AND slot<>$2 AND checks->>'state'='isolated' AND checks->'codes'->>0=$3 LIMIT 1`,
      b.id,j.slot,audit.codes[0])
    return {...audit,breaker:audit.codes.find(c=>fatal.includes(c))||(repeated?'repeated_'+audit.codes[0]:null)}
  }
}
