import test from 'node:test'
import assert from 'node:assert/strict'
import {setup,response} from './sheet-fixture.mjs'
import {id,day} from '../db.mjs'
test('家庭账号仅家长开启，孩子隔离，跨日小测可暂存，停订后旧推荐失效',async t=>{
 const draft={id:1,subject:'英语',skill:'时间介词',stem:'The music lesson begins ___ 8:15 a.m. tomorrow.',correct:'at',wrong1:'in',wrong2:'on',ref:0}
 const review={id:1,unique:true,complete:true,novel:true,gradeFit:true,sameSkill:true,confidence:'high',pick:'at',calc:'',why:'具体钟点前应当使用介词 at。'}
 const calls=[]
 const {a,b,f,act,svc,call,write}=await setup(t,{send:async()=>response([calls.push(1)%2?(calls.length===1?draft:{...draft,stem:'The train leaves ___ six in the evening.'}):review])})
 await f.advance((day+4*3600000-f.now()%day)%day)
 const prefs={student:a.actor,enabled:true,trust:false,quiz:true,ai:true,daily:true,personalized:true}
 await assert.rejects(call(a,'agentSettings',prefs),{status:403})
 await call(f.parent,'agentSettings',prefs)
 await act('Region',{grade:7,province:'北京市',city:'北京市',district:'通州区',school:'示例学校',schoolConsent:true})
 await act('Region',{grade:7,province:'北京市',city:'北京市',district:'东城区'})
 const location=(await act('Day')).quiz
 assert.deepEqual([location.province,location.city,location.district,location.school],['北京市','北京市','东城区','示例学校'])
 await svc.tick()
 const card=await act('Reminder',{action:'read'})
 assert.equal(card.personal,true)
 assert.equal(card.count,3)
 assert.equal(calls.length,0)
 await assert.rejects(act('Reminder',{action:'read'},b),{status:404})
 const generate=async()=>act('Quiz',{grade:7,subject:'英语',prompt:'一道题',today:(await act('Day')).today,request:id(),confirmed:true,billing:'family'})
 const first=await generate()
 await act('Pause',write(first,{value:'A'}))
 await f.advance(day)
 const second=await generate()
 assert.notEqual(second.sheet,first.sheet)
 assert.equal((await act('View',{sheet:first.sheet})).state,'paused')
 assert.equal(calls.length,4)
 await call(f.parent,'agentSettings',{...prefs,daily:false})
 await assert.rejects(act('Reminder',{action:'start',token:card.token}),{status:404})
})
