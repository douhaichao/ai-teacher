// C1 protocol rehearsal. Both replicas live inside a disposable MySQL schema.
// Production adapters still have to fence each writer and persist its own journal.
import {canonical,hash,transaction,labTable} from './batch.mjs'
import {demand} from './schema.mjs'
export function control(db,database){
  demand(/_(local|live)$/.test(database),'NotBusiness')
  const t=n=>labTable(database,n)
  const root=t('writer_epoch'),journal=t('change_journal'),view=t('replica'),seen=t('event_receipt')
  async function lock(expected){
    const [[v]]=await db.query('SELECT generation,writer FROM '+root+' WHERE id=1 FOR UPDATE')
    demand(Number(v.generation)===expected.generation&&v.writer===expected.writer,'StaleEpoch')
  }
  async function high(){
    const [[v]]=await db.query('SELECT COALESCE(MAX(seq),0) AS n FROM '+journal)
    return String(v.n)
  }
  async function upsert(side,item,seq,before,payload,proof){
    const [[prev]]=await db.execute('SELECT record_hash,payload FROM '+view+' WHERE side=? AND item_id=? FOR UPDATE',[side,item])
    demand((prev?.record_hash??null)===before&&(!prev||hash(prev.payload)===before)&&proof===hash(payload),'Divergence')
    if(!prev)await db.execute('INSERT INTO '+view+' VALUES (?,?,?,?,?)',[side,item,proof,seq,canonical(payload)])
    else await db.execute('UPDATE '+view+' SET record_hash=?,seq=?,payload=? WHERE side=? AND item_id=?',
      [proof,seq,canonical(payload),side,item])
  }
  async function put(token,command){
    const {key,request,op,before,data}=structuredClone(command)
    demand(typeof key==='string'&&key&&typeof request==='string'&&request&&['upsert','revoke','delete'].includes(op),'BadEvent')
    const payload={op,data:op==='upsert'?data:null},proof=hash(payload),item=hash(key),req=hash(request)
    return transaction(db,async()=>{
      await lock(token)
      demand(token.writer!=='frozen','Frozen')
      const [[old]]=await db.execute('SELECT * FROM '+journal+' WHERE request_id=?',[req])
      if(old){
        demand(old.item_id===item&&old.previous_hash===before&&old.record_hash===proof,'RequestReused')
        return {seq:String(old.seq),proof}
      }
      await db.execute('INSERT INTO '+journal+' (generation,side,request_id,item_id,previous_hash,record_hash,payload) VALUES(?,?,?,?,?,?,?)',
        [token.generation,token.writer,req,item,before,proof,canonical(payload)])
      const seq=await high()
      await upsert(token.writer,item,seq,before,payload,proof)
      return {seq,proof}
    })
  }
  const freeze=token=>transaction(db,async()=>{
    await lock(token)
    demand(token.writer!=='frozen','Frozen')
    const cutoff=await high()
    return transfer(token,'frozen',cutoff)
  })
  async function transfer(token,to,cutoff){
    const generation=token.generation+1
    await db.execute('INSERT INTO '+t('transfer_log')+' VALUES (?,?,?,?,?)',[generation,token.writer,to,cutoff,Date.now()])
    await db.execute('UPDATE '+root+' SET generation=?,writer=? WHERE id=1',[generation,to])
    return {generation,writer:to,cutoff}
  }
  async function frozen(token){
    await lock(token)
    demand(token.writer==='frozen'&&token.cutoff===await high(),'NotFrozen')
    const [[v]]=await db.execute('SELECT prior,cutoff FROM '+t('transfer_log')+' WHERE generation=?',[token.generation])
    demand(v&&String(v.cutoff)===token.cutoff,'WrongWatermark')
    return v.prior
  }
  const replay=(token,limit=100)=>transaction(db,async()=>{
    const prior=await frozen(token)
    const to=prior==='source'?'target':'source'
    demand(Number.isInteger(limit)&&limit>0&&limit<=1000,'Limit')
    const [events]=await db.execute('SELECT j.* FROM '+journal+' j LEFT JOIN '+seen+
      ' e ON j.seq=e.seq AND e.side=? WHERE j.side=? AND j.seq<=? AND e.seq IS NULL ORDER BY j.seq LIMIT '+limit,[to,prior,token.cutoff])
    for(const v of events){
      await upsert(to,v.item_id,v.seq,v.previous_hash,v.payload,v.record_hash)
      await db.execute('INSERT INTO '+seen+' VALUES (?,?,?)',[to,v.seq,v.record_hash])
    }
    return events.length
  })
  const handoff=(token,writer)=>transaction(db,async()=>{
    const prior=await frozen(token)
    demand(['source','target'].includes(writer)&&writer!==prior,'WrongWriter')
    const [[gap]]=await db.execute('SELECT COUNT(*) AS n FROM '+journal+' j LEFT JOIN '+seen+
      ' e ON j.seq=e.seq AND e.side=? WHERE j.side=? AND (e.seq IS NULL OR e.record_hash<>j.record_hash)',[writer,prior])
    demand(Number(gap.n)===0,'MissingEvents')
    const read=async side=>{
      const [rows]=await db.execute('SELECT item_id,record_hash,seq,payload FROM '+view+' WHERE side=? ORDER BY item_id',[side])
      demand(rows.every(r=>hash(r.payload)===r.record_hash),'Divergence')
      return hash(rows)
    }
    demand(await read('source')===await read('target'),'Divergence')
    return transfer(token,writer,token.cutoff)
  })
  const cancel=token=>transaction(db,async()=>{
    const prior=await frozen(token)
    return transfer(token,prior,token.cutoff)
  })
  return {put,freeze,replay,handoff,cancel}
}
