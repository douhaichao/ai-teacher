import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './tutor-fixture.mjs'
import {content} from '../learning.mjs'
import {id} from '../db.mjs'
import {estimate,choose,budgetFor} from '../study/time.mjs'
import {formal} from '../../../bos/metrics/report.mjs'
import {materialize} from '../../../bos/server/store.mjs'
import {readFileSync} from 'node:fs'
const cases=JSON.parse(readFileSync(new URL('../../openspec/private-tutor/cases.json',import.meta.url))).cases
const sample=n=>cases.find(x=>x.id===n)
export const extras=['英语','语文'].map((subject,i)=>({grade:4,...content({
  id:i?'g4-cn-9':'g4-en-9',subject,title:'模拟阅读',passage:i?'小玲撑开伞，特地等在教室门口。今天小辉没有带伞。':'Sam usually reads at home. This week he reads in the park.',
  questions:[{kind:'choice',prompt:i?'为什么小玲在等？':'Where does Sam read this week?',answer:'A',options:['甲','乙','丙','丁'],skill:i?'人物动机':'地点',explanation:'模拟证据'}]
},true)}))
test('C1/C2 同篇预留一次，长文顺延，短文三科，保留订正',()=>{
  const {input,expected}=sample('P09')
  assert.equal(budgetFor(15,0,input.items.map(([material,seconds])=>({material,seconds,readSeconds:input.readSeconds[material]}))).reserved,expected.seconds)
  assert.equal(estimate({questions:[1,2,3],passage:'文'.repeat(300)}),600)
  const {minutes,used,mandatory,due}=sample('P10').input
  assert.equal(budgetFor(minutes,used*60000,[{seconds:mandatory*60},{seconds:due*60}]).left,120)
  for(const n of ['P11','P12']){
    const {input,expected}=sample(n)
    const list=choose(input.costByPriority.map((v,i)=>({subject:['数学','英语','语文'][i],seconds:v*60})),input.minutes*60)
    assert.equal(list.length,expected.count)
    assert.equal(list.reduce((a,x)=>a+x.seconds,0),expected.base*60)
  }
})
async function prepare(f){
  const k=f.kids[0],student=k.actor,a=f.parent,subjects=['数学','语文','英语']
  for(const subject of subjects){
    const v=await a.send('lessonOverview',{student})
    await a.send('lessonConfirm',{student,subject,version:v.version,key:v.options.find(o=>o.subject===subject).key,confirmed:true})
  }
  const v=await k.send('lessonOverview')
  await k.send('lessonChoose',{selected:v.lessons.map(l=>l.id),version:v.version})
  await a.send('paperSettings',{student,mode:'confirm',subjects,minutes:10,confirmed:true,revision:null,grade:4})
  const p=await a.send('paperPreview',{student})
  assert.equal(p.items.length,3)
  assert.equal(p.items.reduce((n,t)=>n+t.seconds,0),480)
  const b={confirmed:true,request:id(),version:p.version,student}
  await assert.rejects(k.send('paperConfirm',b),{status:403})
  await assert.rejects(a.send('paperConfirm',{...b,answers:[]}),{status:422})
  await a.send('paperConfirm',b)
  return (await k.state()).tasks
}
test('C3/C4 三科短卷，旧写端不能按段发豆，部分撤权与替换，原计费根和运营对账',async t=>{
  const study={}
  const f=await fixture(t,{study,extras,disk:true})
  const tasks=await prepare(f),k=f.kids[0],student=k.actor
  const cn=tasks.find(v=>v.subject==='语文')
  await assert.rejects(f.app.db.tx(q=>q.run("INSERT INTO beans VALUES($1,$2,$3,'reward',20,$4)",k.space,student,cn.id,f.now())))
  f.update(x=>x.pack===cn.pack?{...x,state:'revoked'}:x)
  study.papersOn=false
  await f.restart(false)
  const partial=(await k.state()).tasks
  assert.equal(partial.length,2)
  assert.ok(partial[0].paper.blocked)
  for(const task of partial)await f.act(k,task.id,'submit',task.subject==='数学'?'1':'A')
  assert.equal((await f.ledger()).balance,0)
  const req={students:[student],request:id(),replaces:cn.id,subject:'语文',title:'补题',questions:[{kind:'choice',skill:'动机',prompt:'替换题',answer:'A'}]}
  const repl=await f.parent.send('assign',req)
  await f.act(k,repl.results[0].id,'submit','A')
  const r=await f.report(k)
  assert.deepEqual([r.published,r.finished,r.balance],[1,1,20])
  const {install}=await import('../../../bos/server/store.mjs')
  await install(f.app.db,{},f.now())
  const s=await materialize(f.app.db,{},null,null,f.now(),null)
  const totals=formal(s.tasks,{from:f.now()-1,to:f.now()+1},{scope:'all',grade:null,subject:''},false)
  assert.equal(totals.total.published,1)
  assert.equal(totals.total.finished,1)
})
