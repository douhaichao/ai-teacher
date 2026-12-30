import {readSQL} from '../../../sql.mjs'
import {check,uuid} from '../validation.mjs'
import {fingerprint} from '../cloud/rights.mjs'

// S4 recipient projection. Create only on an isolated pilot, never on an editorial connection.
// The authoritative facts, assistance, exposures and rewards remain append-only in the family domain.
export async function editionReceiver(db){
  await db.tx(async q=>{
    check(!(await q.one("SELECT to_regclass('editorial.batch') AS t")).t,409)
    await q.exec(await readSQL('postgresql/study/06-edition.sql'))
  })
  const counts=(q,domain,proof)=>q.one(`SELECT
    count(*) FILTER(WHERE f.proof=$2)::int AS affected,
    count(*) FILTER(WHERE e.proof IS NULL AND coalesce(c.incorrect,f.incorrect))::int AS weak,
    count(*) FILTER(WHERE e.proof IS NULL AND coalesce(c.incorrect,f.incorrect) AND NOT f.assisted)::int AS due,
    count(*) FILTER(WHERE e.proof IS NULL)::int AS completed
    FROM edition.fact f LEFT JOIN edition.excluded e USING(domain,proof)
    LEFT JOIN edition.correction c USING(domain,ref) WHERE domain=$1`,domain,proof)
  const water=(q,d)=>q.one('SELECT * FROM edition.watermark WHERE domain=$1 FOR UPDATE',d)
  const apply=e=>db.tx(async q=>{
    const {domain,proof,event,generation,digest,action}=e,signature=fingerprint(e)
    const seen=await q.one('SELECT * FROM edition.applied WHERE event=$1',uuid(event))
    if(seen){check(seen.signature===signature,409);return seen.impact}
    const last=await water(q,domain)
    check(generation===(last?.generation??0)+1&&['publish','freeze','withdraw','restore'].includes(action),409)
    if(['freeze','withdraw'].includes(action))
      await q.run('INSERT INTO edition.excluded VALUES ($1,$2) ON CONFLICT DO NOTHING',domain,proof)
    const impact=await counts(q,domain,proof)
    await q.run(`INSERT INTO edition.watermark VALUES ($1,$2,$3) ON CONFLICT(domain) DO UPDATE
      SET generation=excluded.generation,digest=excluded.digest`,domain,generation,digest)
    await q.run('INSERT INTO edition.applied VALUES($1,$2,$3)',event,signature,JSON.stringify(impact))
    return impact
  })
  return {apply,
    watermark:domain=>db.tx(q=>water(q,domain)),
    stats:domain=>db.tx(q=>counts(q,domain,null)),
    record:({domain,ref,proof,incorrect,assisted,reward})=>db.tx(async q=>{
      check(typeof incorrect==='boolean'&&typeof assisted==='boolean',422)
      check(!await q.one('SELECT 1 FROM edition.excluded WHERE domain=$1 AND proof=$2',domain,proof),409)
      await q.run('INSERT INTO edition.fact VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
        domain,uuid(ref),proof,incorrect,assisted,reward&&uuid(reward))
    }),
    correct:(domain,ref,incorrect)=>db.tx(async q=>{
      check(typeof incorrect==='boolean',422)
      const f=await q.one('SELECT proof FROM edition.fact WHERE domain=$1 AND ref=$2',domain,uuid(ref))
      check(f,404)
      await q.run(`INSERT INTO edition.correction VALUES($1,$2,$3) ON CONFLICT(domain,ref) DO UPDATE
        SET incorrect=excluded.incorrect`,domain,ref,incorrect)
      return counts(q,domain,f.proof)
    })}
}
