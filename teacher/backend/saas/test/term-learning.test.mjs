import test from 'node:test'
import assert from 'node:assert/strict'
import {setup} from './solo-fixture.mjs'
import {id,day} from '../db.mjs'
import {calendar,suggestGrade} from '../agent/quiz-calendar.mjs'
import {selectMode,teachingGuide} from '../agent/teaching-mode.mjs'
import {quizJob} from '../agent/quiz-items.mjs'
import {termPoems} from '../../../frontend/web/term-poems.mjs'

const bj={city:'北京市',province:'北京市',district:'通州区'}
const date=d=>Date.parse(d+'T00:00:00+08:00')
test('北京时间年末，同一可考范围、不同题量时长，期中不强制截断，历史不引入未来数据',()=>{
  for(const area of [bj,{city:'广州'}]){
    const plans=['daily','mid','final'].map(s=>calendar(date('2026-12-29'),area,'',s))
    assert.deepEqual(plans.map(p=>p.count),[3,4,5])
    assert.deepEqual(plans.map(p=>p.minutes),[6,12,20])
    for(const p of plans){
      assert.equal(p.term,'上学期')
      assert.equal(p.since,p.firstDay);assert.equal(p.until,p.today)
      assert.ok(p.full);assert.match(p.scope,/全册/)
      const data=quizJob({cal:p,grade:7,count:p.count,subject:'数学',sources:[],prior:[],blocked:[],prompt:''})
      assert.match(data.messages[1].content,/全册/)
      assert.doesNotMatch(JSON.stringify(data),/不考后半|只考前半|期中前综合/)
    }
    let last
    for(let t=date('2026-09-01');t<date('2027-09-01');t+=day){
      const p=calendar(t,area)
      if(p.firstDay===last?.firstDay)assert.ok(p.released>=last.released)
      assert.ok(p.through<(new Date(day*p.lastDay)).toISOString().slice(0,10))
      if(!p.full)assert.equal(p.through,new Date((p.today+21)*day).toISOString().slice(0,10))
      last=p
    }
  }
  assert.equal(suggestGrade(date('2027-08-31'),7,date('2026-09-01')),7)
  assert.equal(suggestGrade(date('2027-09-01'),7,date('2026-09-01')),8)
  assert.equal(suggestGrade(date('2027-09-01'),9,date('2026-09-01')),9)
  assert.equal(calendar(date('2027-02-22')-1,bj).term,'上学期')
  assert.equal(calendar(date('2027-02-22'),bj).term,'下学期')
  assert.equal(calendar(date('2027-08-31'),bj).term,'下学期')
  assert.equal(calendar(date('2027-09-01'),bj).term,'上学期')
})
test('六个助手共享档案，古诗按实际册次可选，支持手动切换，拒绝无效篇目',async()=>{
  const q={one:async()=>({...bj,local_school:'私人学校'})}
  const c={grade:7,now:date('2026-12-29')}
  for(const mode of ['daily','mid','final','echo','reading','poem']){
    const prompt=await teachingGuide(q,c,selectMode({mode,course:'语文'}))
    assert.match(prompt,/2026-12-29/);assert.match(prompt,/全册/)
    assert.doesNotMatch(prompt,/通州|私人学校/)
    if(mode==='poem')assert.match(prompt,/观沧海.*潼关/)
  }
  for(let grade=1;grade<=9;grade++)for(const term of ['上学期','下学期']){
    const book=termPoems(grade,term)
    assert.ok(book.length>=6)
    assert.equal(new Set(book.map(x=>x[0])).size,book.length)
    for(const [title,author,lines] of book){
      assert.ok(title&&author&&lines.length>=3)
      assert.ok(lines.every(([line])=>/^[\p{Script=Han}]+$/u.test(line)),title)
    }
  }
  const poem=poemIndex=>teachingGuide(q,c,selectMode({mode:'poem',poemIndex,poemTerm:'下学期'}))
  assert.match(await poem(0),/下学期的《木兰诗》.*木兰当户织/)
  await assert.rejects(poem(99),{status:422})
})
test('档案与登录名分离，档案变更影响下一次教学，旧会话失效且学习数据保留',async t=>{
  const {app,user,calls}=await setup(t)
  for(const invalid of [{province:''},{name:'  '},{school:''},{schoolConsent:false,school:'未同意'}])
    await assert.rejects(user('reject'+id().slice(0,6),invalid),{status:422})
  const a=await user(),b=await user('isolated')
  const change=v=>a.call('learnerAccount',v)
  const form=await change({action:'read'})
  assert.equal(form.name,'小云');assert.equal(form.login,'solo1')
  await a.pay()
  const edit={...form,action:'profile',previous:7,name:'明天',school:'一二三实验',schoolConsent:true,district:'海淀区'}
  await change(edit)
  await assert.rejects(change(edit),{status:409})
  assert.equal((await a.state()).name,'明天')
  const {chat}=await a.call('agentSend',{mode:'daily',text:'请带我复习',version:0,request:id()})
  assert.match(calls[0].messages[0].content,/图书馆与科技展/)
  assert.doesNotMatch(JSON.stringify(calls),/明天|实验|海淀|solo1|solo-test/)
  assert.equal((await b.call('learnerAccount',{action:'read'})).district,'通州区')
  const other=await app.call('login',{login:'solo1',password:'solo-test-123'})
  const credentials={action:'credentials',previousLogin:'solo1',newLogin:'study_new',newPassword:id(),proof:'solo-test-123'}
  await assert.rejects(change({...credentials,newLogin:'admin'}),{status:409})
  await assert.rejects(change({...credentials,newLogin:'isolated'}),{status:409})
  await assert.rejects(change({...credentials,proof:'not-valid'}),{status:422})
  await change(credentials)
  await assert.rejects(app.call('state',{},other.sid),{status:401})
  await assert.rejects(app.call('login',{login:'solo1',password:'solo-test-123'}),{status:401})
  await assert.rejects(app.call('login',{login:'study_new',password:'solo-test-123'}),{status:401})
  const {sid}=await app.call('login',{login:'study_new',password:credentials.newPassword})
  const current=await app.call('state',{},sid)
  assert.ok(current.period);assert.equal(current.actor,(await a.state()).actor)
  assert.equal((await a.call('agentOpen',{chat})).messages.length,2)
})
test('小测结合过往讲解和本人的答题失分，考试不按错题集中分配',async t=>{
  const {user,calls,advance}=await setup(t)
  const a=await user(),b=await user('other')
  await a.pay();await b.pay()
  await a.call('agentScan',{source:'She go home.',confirmed:true,request:id()})
  const ask=async (student,mode,text='请出题')=>{
    advance(61000)
    await student.call('agentSend',{mode,text,version:0,request:id()})
    return calls.at(-1).messages[0].content
  }
  await ask(a,undefined,'我的一元一次方程怎么做？')
  const daily=await ask(a,'daily')
  assert.match(daily,/一元一次方程/)
  assert.match(daily,/待巩固":\[\{"name":"英语/)
  assert.doesNotMatch(daily,/She go home/)
  assert.doesNotMatch(await ask(b,'daily'),/一元一次方程|第三人称单数/)
  assert.match(await ask(a,'mid'),/待巩固":\[\]/)
})
