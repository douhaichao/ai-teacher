// Only immutable, pre-existing backup generations may be read. Never open the active pg directory.
import {PGlite} from '@electric-sql/pglite'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {demand} from './schema.mjs'
const directory=fileURLToPath(new URL('../../../storage/service/backups/',import.meta.url))
const quote=s=>'"'+s.replaceAll('"','""')+'"'
export async function logical(db,sink,inventory){
  return db.transaction(async q=>{
    await q.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
    const {rows:tables}=await q.query(`SELECT table_schema AS ns,table_name AS name FROM information_schema.tables
      WHERE table_schema NOT IN ('pg_catalog','information_schema') AND table_type='BASE TABLE'
      ORDER BY table_schema,table_name`)
    const result={tables:tables.length,rows:0,ledger:0,unfinished:0,turns:0,domains:{}}
    const sha=createHash('sha256')
    for(const {ns,name} of tables){
      const ref=quote(ns)+'.'+quote(name)
      const key=ns+'.'+name
      // Preserve bigint and bytea as PostgreSQL text, not rounded JS values.
      const rows=await q.query('SELECT to_jsonb(x)::text AS line FROM '+ref+' x ORDER BY 1')
      result.rows+=rows.rows.length
      const code=['public','study','tutor','editorial','edition','bos'].includes(ns)?ns:'other'
      result.domains[code]=(result.domains[code]||0)+1
      if(key==='public.beans')result.ledger=rows.rows.length
      if(key==='public.classroom_turns')result.turns=rows.rows.length
      if(key==='public.assignments')result.unfinished=(await q.query('SELECT count(*)::int AS n FROM public.assignments WHERE completed IS NULL')).rows[0].n
      if(inventory){
        const pk=await q.query(`SELECT k.column_name AS col FROM information_schema.table_constraints c
          JOIN information_schema.key_column_usage k USING (constraint_catalog,constraint_schema,constraint_name,table_name,table_schema)
          WHERE c.table_schema=$1 AND c.table_name=$2 AND c.constraint_type='PRIMARY KEY' ORDER BY k.ordinal_position`,[ns,name])
        const checksum=createHash('sha256')
        let bytes=0
        for(const {line} of rows.rows){checksum.update(JSON.stringify(line));bytes+=Buffer.byteLength(line)}
        await inventory({table:key,fields:pk.rows.map(r=>r.col),rows:rows.rows.length,bytes,checksum:checksum.digest('hex')})
      }
      sha.update(JSON.stringify([key,rows.rows.length]))
      for(const {line} of rows.rows){
        sha.update(JSON.stringify([key,line]))
        if(sink)await sink(key,line)
      }
    }
    const seq=await q.query("SELECT schemaname,sequencename,last_value::text FROM pg_sequences WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY 1,2")
    sha.update(JSON.stringify(seq.rows))
    if(sink)await sink('@sequences',JSON.stringify(seq.rows))
    return {result,proof:sha.digest('hex')}
  })
}
export async function restoreEngine(blob){
  const db=await PGlite.create({loadDataDir:blob})
  try{return await logical(db)}finally{await db.close()}
}
export async function oldCopy(){
  // No pipes to a shell; tar never reaches a terminal, disk, or the application.
  const reader=String.raw`
import hashlib,io,os,pathlib,stat,sys,tarfile
root=pathlib.Path(sys.argv[1])
def check(p):
 s=p.lstat()
 if stat.S_ISLNK(s.st_mode) or getattr(s,'st_file_attributes',0)&1024: raise RuntimeError()
 return s
for p in (root,*root.parents):check(p)
copies=[]
for p in root.iterdir():
 check(p)
 if not p.is_dir():continue
 a=p/'pg' if (p/'pg').is_dir() else p
 check(a)
 if (a/'PG_VERSION').is_file() and (a/'global').is_dir():copies.append((p.stat().st_mtime_ns,a))
base=max(copies,key=lambda x:x[0])[1]
def state():
 m={}
 def fail(e):raise e
 for p,ds,fs in os.walk(base,followlinks=False,onerror=fail):
  for f in ds+fs:
   a=pathlib.Path(p)/f
   s=check(a)
   if a.is_file() and s.st_nlink!=1:raise RuntimeError()
   m[a]=(s.st_size,s.st_mtime_ns)
 return m
before=state()
if sum(sz for sz,_ in before.values())>150*1024*1024:raise RuntimeError()
with tarfile.open(fileobj=sys.stdout.buffer,mode='w|',format=tarfile.USTAR_FORMAT) as tar:
 for a in sorted(before):
  if a.name in ('postmaster.pid','postmaster.opts'):continue
  tar.add(a,arcname=a.relative_to(base).as_posix(),recursive=False)
if before!=state():raise RuntimeError()
`
  const res=spawnSync('python',['-I','-B','-c',reader,directory],{maxBuffer:175*1024*1024,windowsHide:true,timeout:55000})
  demand(res.status===0&&res.stdout?.length,'SourceUnverified')
  const db=await PGlite.create({loadDataDir:new Blob([res.stdout])})
  try{
    demand((await db.query("SELECT to_regclass('public.pilot_version') AS v")).rows[0].v,'WrongSource')
    const inventory=[]
    const original=await logical(db,null,item=>inventory.push(item))
    const renewed=await restoreEngine(await db.dumpDataDir('none',true))
    demand(original.proof===renewed.proof,'RestoreMismatch')
    return {source:'latest-detached-portal',...original.result,withPrimaryKey:inventory.filter(r=>r.fields.length).length,logicalBytes:inventory.reduce((n,t)=>n+t.bytes,0),allRowsEquivalent:true,activeWatermarkVerified:false}
  }finally{await db.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    demand(process.argv.length===3&&process.argv[2]==='--verify-latest','DetachedOnly')
    console.log(JSON.stringify(await oldCopy()))
  }catch(e){console.error('Restore refused',/^[A-Za-z0-9_]{1,40}$/.test(e?.code)?e.code:'Unknown');process.exitCode=2}
}
