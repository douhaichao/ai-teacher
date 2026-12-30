import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './tutor-fixture.mjs'
import {fixture as gateway} from '../../tests/isolated.mjs'
import {hash,id} from '../db.mjs'
import {gradeShelf} from '../study/reading.mjs'

test('S16 · 独立换文复测中刷新仍能读取身份和书架，聊天与其他资料保持关闭',async t=>{
  const f=await fixture(t,{disk:true,study:{personalized:true,individual:true},grades:[7]})
  const [kid]=f.kids,token=id(),book=gradeShelf(7).get('en-quietbus')
  await f.app.db.tx(async q=>{
    await q.run('UPDATE accounts SET native_id=$1 WHERE id=$2','a',kid.actor)
    await q.run('UPDATE sessions SET native_digest=$1,expires=$2 WHERE actor=$3',hash(token),Date.now()+600000,kid.actor)
    await q.run('UPDATE sessions SET native_digest=$1 WHERE actor=$2',hash(id()),f.parent.actor)
  })
  await f.parent.send('readingAssign',{id:book.id,version:book.version,student:kid.actor,grade:7,
    request:id(),date:(await f.parent.state()).readWork.today,start:1,daily:2,through:false})
  const job=(await kid.state()).readWork.jobs[0].job
  await f.app.db.tx(q=>q.run('UPDATE reader_jobs SET lesson_lock=true WHERE job=$1',job))
  const server=await gateway({portal:await f.pause()})
  try{
    const cookie='demo=a; dt_token='+token+'; family_session='+kid.sid
    const get=(path,value=cookie)=>fetch(server.base+path,{headers:{cookie:value}})
    const status=await get('/api/auth/status')
    assert.equal(status.status,200)
    assert.equal((await status.json()).user_id,'a')
    for(const url of ['/family/tools','/family/ui/reading-club.mjs','/family/ui/reading-guide.mjs']){
      const res=await get(url)
      assert.equal(res.status,200,url)
      assert.ok((await res.text()).length>0)
    }
    for(const url of ['/chat','/api/reading/library/materials','/family/collections','/island/'])
      assert.equal((await get(url)).status,401,url)
    assert.equal((await get('/api/auth/status','demo=a')).status,401)
  }finally{await server.close()}
})
