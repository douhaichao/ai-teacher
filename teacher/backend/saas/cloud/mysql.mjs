import {readSQL} from '../../../sql.mjs'
import {digest,objectKey,stats} from './catalogue.mjs'
import {valid} from './settings.mjs'

const json=v=>typeof v==='string'?JSON.parse(v):v
const label='DeepTutor.Library.v1'
const tables=['dtl_v1_release','dtl_v1_material','dtl_v1_pack','dtl_v1_question']
export async function ensureSchema(db){
  const sql=await readSQL('mysql/01-library.sql')
  const [rows]=await db.query('SELECT table_name AS name,table_comment AS marker,engine AS engine_name FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN (?)',[tables])
  valid(rows.every(r=>r.marker===label&&r.engine_name==='InnoDB'&&tables.includes(r.name)),'TableNameCollision')
  for(const ddl of sql.split(';').map(s=>s.trim()).filter(Boolean)){
    const name=ddl.match(/^CREATE TABLE IF NOT EXISTS (\w+)/)?.[1]
    valid(tables.includes(name),'InvalidMigration')
    if(!rows.some(r=>r.name===name))await db.query(ddl)
  }
}
export function encode(bundle,v){
  const items=bundle.materials.map((r,i)=>[v,i,r.meta.id,r.type,r.meta.grade,r.meta.subject||'数学',r.meta.title,
    objectKey(r.pdf),r.text?objectKey(r.text):null,JSON.stringify(r)])
  const packs=[],questions=[]
  bundle.packs.forEach((p,i)=>{
    packs.push([v,i,p.pack,p.grade,p.subject,p.title,p.passage??null])
    p.questions.forEach((q,j)=>{
      for(const [k,x] of [q,q.alt].entries())if(x)questions.push([v,i,j,k,q.skill,x.prompt,x.options?JSON.stringify(x.options):null,JSON.stringify(x.rule),x.explanation])
    })
  })
  return {items,packs,questions}
}
export function decode(items,packRows,questions){
  const materials=items.map(r=>{
    const m=json(r.metadata)
    valid(m.meta.id===r.item_id&&m.type===r.category&&m.meta.grade===r.grade_label&&m.meta.title===r.title&&
      (m.meta.subject||'数学')===r.subject_name&&objectKey(m.pdf)===r.pdf_key&&(m.text?objectKey(m.text):null)===r.text_key,'InvalidMetadata')
    return m
  })
  const packs=packRows.map(r=>({pack:r.pack_id,grade:r.grade_no,subject:r.subject_name,title:r.title,
    ...(r.passage?{passage:r.passage}:{}),questions:[]}))
  for(const r of questions){
    const p=packs[r.pack_no]
    const q={prompt:r.prompt,rule:json(r.answer_rule),explanation:r.explanation}
    if(r.is_retest){
      const x=p.questions[r.question_no]
      valid(x&&x.skill===r.skill&&!x.alt,'InvalidVariant')
      x.alt=q
    }else{
      valid(p&&p.questions.length===r.question_no,'InvalidIndex')
      p.questions.push({...q,skill:r.skill,alt:null,...(r.choices?{options:json(r.choices)}:{})})
    }
  }
  return {format:1,materials,packs}
}
export async function readRelease(db,v){
  valid(/^[a-f0-9]{64}$/.test(v),'InvalidRelease')
  const select=async sql=>(await db.execute({sql,timeout:15000},[v]))[0]
  const [row]=await select('SELECT format_version,summary FROM dtl_v1_release WHERE release_id=?')
  valid(row?.format_version===1,'MissingRelease')
  const items=await select('SELECT * FROM dtl_v1_material WHERE release_id=? ORDER BY item_no')
  const packs=await select('SELECT * FROM dtl_v1_pack WHERE release_id=? ORDER BY pack_no')
  const questions=await select('SELECT * FROM dtl_v1_question WHERE release_id=? ORDER BY pack_no,question_no,is_retest')
  const bundle=decode(items,packs,questions)
  valid(digest(bundle)===v&&digest(stats(bundle))===digest(json(row.summary)),'InvalidReleaseDigest')
  return bundle
}
export async function publish(db,bundle,v){
  valid(digest(bundle)===v,'SourceMismatch')
  await ensureSchema(db)
  const batch=async(table,cols,rows)=>{
    for(let i=0;i<rows.length;i+=24){
      const chunk=rows.slice(i,i+24)
      const placeholders=chunk.map(r=>'('+r.map(()=>'?').join(',')+')').join(',')
      await db.execute('INSERT INTO '+table+' ('+cols+') VALUES '+placeholders,chunk.flat())
    }
  }
  await db.beginTransaction()
  try{
    const [exists]=await db.execute('SELECT release_id FROM dtl_v1_release WHERE release_id=? FOR UPDATE',[v])
    if(!exists.length){
      const {items,packs,questions}=encode(bundle,v)
      await db.execute('INSERT INTO dtl_v1_release (release_id,format_version,summary) VALUES (?,?,?)',[v,1,JSON.stringify(stats(bundle))])
      await batch(tables[1],'release_id,item_no,item_id,category,grade_label,subject_name,title,pdf_key,text_key,metadata',items)
      await batch(tables[2],'release_id,pack_no,pack_id,grade_no,subject_name,title,passage',packs)
      await batch(tables[3],'release_id,pack_no,question_no,is_retest,skill,prompt,choices,answer_rule,explanation',questions)
    }
    const copy=await readRelease(db,v)
    await db.commit()
    return {reused:!!exists.length,...stats(copy)}
  }catch(e){await db.rollback();throw e}
}
