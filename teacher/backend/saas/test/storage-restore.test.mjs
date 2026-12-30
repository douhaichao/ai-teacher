import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync,existsSync,linkSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {PGlite} from '@electric-sql/pglite'
import {openEditorial} from '../authoring/store.mjs'
import {openPilot} from '../app.mjs'
import {classroom} from '../classroom/store.mjs'
import {loadPilotCatalog} from '../cloud/pilot-catalog.mjs'
import {id} from '../db.mjs'
import {makeLibrary,origin} from './tutor-fixture.mjs'
import {logical,restoreEngine} from '../migration/pg-proof.mjs'

const run=(...args)=>spawnSync('python',['-I','-B','-X','utf8',fileURLToPath(new URL('../migration/snapshot.py',import.meta.url)),...args],{encoding:'utf8',windowsHide:true})
const call=(...args)=>{
  const res=run(...args,'--env','synthetic')
  assert.equal(res.status,0,res.stderr)
  return res.stdout.trim()
}
const refuse=(...args)=>assert.equal(run(...args).status,2)
function scratch(t){
  const dir=mkdtempSync(join(tmpdir(),'dt-storage-proof-'))
  t.after(()=>rmSync(dir,{force:true,recursive:true,maxRetries:4}))
  return dir
}
test('T04 refuses active markers, links, overwrite, scope mismatch, missing and altered objects',t=>{
  const dir=scratch(t),src=join(dir,'export'),dest=join(dir,'copy'),out=join(dir,'result')
  mkdirSync(src)
  const path=join(src,'x.pdf')
  writeFileSync(path,'demo')
  const args=['backup',src,'--version','demo','--target',dest,'--env','synthetic']
  refuse(...args)
  args.push('--detached-and-closed')
  refuse(...args,'--target',join(src,'nested'))
  for(const name of ['postmaster.pid','x.sqlite-wal','hard']){
    const p=join(src,name)
    if(name==='hard')linkSync(path,p)
    else writeFileSync(p,'marker')
    refuse(...args)
    rmSync(p)
  }
  const receipt=call(...args)
  refuse(...args)
  const restore=['restore',dest,'--target',out,'--receipt',receipt,'--env','synthetic']
  refuse(...restore,'--env','live')
  refuse(...restore,'--receipt','000')
  refuse(...restore,'--target',src)
  const copied=join(dest,'objects','x.pdf')
  writeFileSync(copied,'fake')
  refuse(...restore)
  rmSync(copied)
  refuse(...restore)
  assert.equal(existsSync(out),false)
  assert.equal(readFileSync(path,'utf8'),'demo')
})
async function engine(path,roundtrip=false){
  const db=await PGlite.create(path)
  try{
    const summary=await logical(db)
    if(roundtrip)assert.deepEqual(await restoreEngine(await db.dumpDataDir('none',true)),summary)
    return summary
  }finally{await db.close()}
}
test('T04 detached application restore preserves conversation, assignment, beans, catalog, editorial, file and next write',async t=>{
  const home=scratch(t),dir=join(home,'original'),store=join(home,'bundle'),out=join(home,'copy')
  mkdirSync(dir)
  const catalog=makeLibrary(dir)
  const now=()=>origin
  const options=path=>({dir:join(path,'pg'),library:loadPilotCatalog(path),now,study:{personalized:true,individual:true}})
  const editorial=await openEditorial(join(dir,'editorial'))
  await editorial.close()
  writeFileSync(join(dir,'archive.txt'),'immutable exercise 2')
  let app=await openPilot(options(dir))
  const sign=async(action,values)=>{
    const {sid}=await app.call(action,values)
    const info=await app.call('state',{},sid)
    return {...info,sid,send:(key,body)=>app.call(key,body,sid,info.stamp)}
  }
  const cred=()=>({login:'t'+id().slice(0,9),password:id(),consent:true})
  const submit=(who,key,answer)=>who.send('submit',{id:key,index:0,previous:null,repeat:false,request:id(),answer})
  const balance=async()=>Number((await app.db.tx(q=>q.one('SELECT SUM(delta) AS total FROM beans'))).total)
  let user,kid,unfinished,before,question
  try{
    const owner=await sign('register',{...cred(),kind:'family',label:'合成测试',quantity:1})
    await owner.send('simulate',{order:owner.orders[0].id})
    user=cred()
    await owner.send('createChild',{...user,name:'合成',grade:4,request:id()})
    kid=await sign('login',user)
    async function assign(pack){
      const {revision}=catalog.grants.find(g=>g.pack===pack)
      return (await owner.send('practiceAssign',{pack,revision,confirmed:true,students:[kid.actor],request:id()})).results[0].id
    }
    await submit(kid,await assign('g4-math-1'),'1')
    unfinished=await assign('g4-math-2')
    before=await balance()
    assert.ok(before>0)
    const room=await classroom(app,{clock:now})
    question=await room.call('talkSend',{subject:'math',request:id(),question:'3+4',cloud:false},kid)
  }finally{await app.close()}
  const original=await engine(join(dir,'pg'),true)
  assert.equal(original.result.turns,1)
  assert.equal(original.result.unfinished,1)
  assert.ok(original.result.ledger>0)
  const editorialProof=await engine(join(dir,'editorial'))
  const token=call('backup',dir,'--target',store,'--version','test1','--detached-and-closed')
  call('restore',store,'--target',out,'--receipt',token)
  assert.deepEqual(await engine(join(out,'pg')),original)
  assert.deepEqual(await engine(join(out,'editorial')),editorialProof)
  assert.equal(readFileSync(join(out,'archive.txt'),'utf8'),'immutable exercise 2')
  app=await openPilot(options(out))
  try{
    const again=await sign('login',user)
    assert.equal(again.actor,kid.actor)
    const room=await classroom(app,{clock:now})
    assert.match((await room.call('talkRead',question,again)).text,/7/)
    assert.equal(await balance(),before)
    await submit(again,unfinished,'2')
    assert.ok(await balance()>before)
  }finally{await app.close()}
  call('verify',store,'--receipt',token)
  assert.deepEqual(await engine(join(dir,'pg')),original)
})
