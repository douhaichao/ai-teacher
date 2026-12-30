import test from 'node:test'
import assert from 'node:assert/strict'
import {id,day} from '../db.mjs'
import {aggregate} from '../reports.mjs'
const now=Date.parse('2026-12-25T13:00:00Z')
const student=id(),filter={student,days:7,subject:'',grade:null}
const event=(result,action='submit',at=now-day,repeat=false)=>({action,event:id(),at,repeat,result,assisted:action==='help'})
const task=(histories,at=now-day)=>({id:id(),student,subject:'数学',title:'计算',grade_snapshot:4,created:at,progress:{},
  questions:histories.map((history,i)=>({history,skill:'考点'+i}))})
test('F10 十题，独立首答 6/9、订正 2/3、先求助 1，重放不增加分母',()=>{
  const histories=Array.from({length:10},(_,i)=>i===9?[event('needs_review','help')]:[event(i<6?'correct':'incorrect')])
  for(const i of [6,7])histories[i].push(event('incorrect'),event('correct'))
  histories[0].push(histories[0][0])
  const a=task(histories),other={...a,student:id()}
  const r=aggregate([a,other],[{student,created:now-day,delta:20},{student,created:now,delta:-5},{student:other.student,created:now,delta:40}],filter,now)
  assert.deepEqual([r.right,r.answered,r.corrected,r.wrong,r.helped,r.pending,r.earned,r.spent,r.balance],[6,9,2,3,1,1,20,5,15])
  assert.equal(r.details.length,10)
  assert.equal(r.weak.length,3)
  assert.equal(aggregate([a],[],{...filter,grade:7},now).answered,0)
})
test('F10 复测按到期日归组，独立通过 1/1，实际参加 1/2',()=>{
  const answers=()=>[event('incorrect','submit',now-9*day),event('correct','submit',now-8*day)]
  const a=task([[...answers(),event('correct','submit',now,true)],answers()],now-10*day)
  a.questions.forEach((x,i)=>{x.hasRepeat=true;a.progress[i]={trouble:true,due:now-day,verified:i===0}})
  const r=aggregate([a],[],filter,now)
  assert.deepEqual([r.published,r.wrong,r.due,r.joined,r.independent,r.verified],[0,0,2,1,1,1])
  assert.equal(r.details[1].rounds,'未参加')
})
test('F10 北京零点、复核改判、旧题未记录，求助和缺席不计错误',()=>{
  const midnight=Date.parse('2026-12-24T16:00:00Z')
  const a=task([[event('incorrect','submit',midnight-1)],[event('needs_review','submit',midnight),event('incorrect','decide',now-1),event('correct','decide',now)]],midnight-1)
  a.grade_snapshot=null
  const r=aggregate([a],[],{...filter,days:1,grade:0},now)
  assert.deepEqual([r.start,r.right,r.answered,r.published,r.wrong,r.pending],[midnight,1,1,0,0,0])
})
