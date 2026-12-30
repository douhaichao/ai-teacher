import {existsSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {laboratory} from '../migration/lab.mjs'
import {transactions} from '../storage/mysql.mjs'
import {sessionDigest} from '../storage/access.mjs'
import {learning} from '../storage/learning.mjs'

export const available=process.platform==='win32'&&existsSync(new URL('../../../storage/service/ops-mysql/mysql/bin/mysqld.exe',import.meta.url))
export const now=Date.parse('2026-03-20T15:59:59.999Z')
export const rule=({answer,solution})=>({assisted:false,result:answer===solution?'correct':'incorrect'})
export const lab=fn=>laboratory(async({db,table,scopedPool,install})=>{
  await install()
  const instances=[],schema=table('local')
  await db.query('USE '+schema)
  const seeds={}
  async function family(space,people,environment='local'){
    const name=table(environment)
    await db.execute('INSERT INTO '+name+'.tenant VALUES (?,?)',[space,space])
    for(const [actor,role] of Object.entries(people)){
      const sid=randomUUID(),stamp=randomUUID()
      seeds[actor]={sid,stamp}
      await db.execute('INSERT INTO '+name+'.member(space_id,actor_id,role_code,inactive,grade) VALUES (?,?,?,0,?)',[space,actor,role,role==='owner'?null:4])
      await db.execute('INSERT INTO '+name+'.access_seat VALUES (?,?,1,?,?,0)',[space,actor,now-86400000,now+86400000])
      await db.execute('INSERT INTO '+name+'.access_session VALUES (?,?,?,?,?,1)',[sessionDigest(environment,sid),stamp,now+86400000,space,actor])
    }
  }
  const options={environment:'local',database:schema,generation:1,clock:()=>now}
  async function connect(role='service',environment='local'){
    const pool=await scopedPool(environment,role)
    instances.push(pool)
    const store=transactions(pool,{...options,environment,database:table(environment),role})
    return {pool,store}
  }
  try{
    await family('family',{parent:'owner',s1:'student',s2:'student'})
    await family('school',{teacher:'owner',s3:'student'})
    const {pool,store}=await connect()
    await fn({root:db,store,pool,connect,options,seeds,service:learning(store,rule),family,table})
  }finally{for(const pool of instances)await pool.end()}
})
