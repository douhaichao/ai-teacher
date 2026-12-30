import test from 'node:test'
import assert from 'node:assert/strict'
import {day} from '../db.mjs'
import {traceChecks,trialTotals} from '../study/trial.mjs'
import {trialReport} from '../../../bos/metrics/report.mjs'
import {csv} from '../../../bos/server/csv.mjs'

const at=1800000000000,due=at+7*day
const sample=['pass','pass','pass','assisted','fail','pending','missing','missing','deferred','absent']
const entry=(at,result='correct',assisted=false,action='submit')=>({at,event:String(at)+action,action,result,assisted})
const start={created:at,attempts:[entry(at)]}
const verify=attempts=>({created:due,verify:true,attempts})
test('M3 合成十轮样本覆盖 6/10、保持 3/5，旧记录和同类覆盖不重复入组',()=>{
  const totals=trialTotals([...sample,'covered','combined','legacy'].map(state=>({state})))
  assert.deepEqual([totals.joined,totals.due,totals.pass,totals.judged],[6,10,3,5])
  assert.equal(totals.due,totals.joined+totals.missing+totals.deferred+totals.absent+totals.blocked)
  assert.equal(totals.joined,totals.pending+totals.judged)
  assert.equal(trialTotals([]).due,0)
})
test('M3 证据按首次作答回放，提示、订正和未交不提升独立保持，回访不再追考',()=>{
  for(const [attempts,state] of [[[],'absent'],[[entry(due,'needs_review')],'pending'],
    [[entry(due,'correct',true)],'assisted'],[[entry(due,'incorrect'),entry(due+1)],'fail'],[[entry(due)],'pass']]){
    const events=traceChecks([start,verify(attempts)],due+10)
    assert.deepEqual(events,[{at:due,state}])
  }
  const missing={...start,gapUpdated:due,gap:'open'}
  assert.deepEqual(traceChecks([missing],due-1),[])
  assert.deepEqual(traceChecks([missing],due),[{at:due,state:'missing'}])
  assert.deepEqual(traceChecks([{...start,deferredAt:due}],due),[{at:due,state:'deferred'}])
  assert.deepEqual(traceChecks([start,verify([entry(due)]),{recall:true,created:due+day,attempts:[entry(due+day)]}],due+20*day),[{at:due,state:'pass'}])
})
test('M3 辅导后首个同点迁移样本只计一次，提示后答对留在分母',()=>{
  const helped={created:at,attempts:[entry(at,'help',true,'help'),entry(at+1,'correct',true)]}
  const fresh={created:at+day,attempts:[entry(at+day)]}
  const r=trialTotals(traceChecks([helped,fresh,{...fresh,created:at+2*day,attempts:[entry(at+2*day)]}],at+2*day))
  assert.deepEqual([r.transfer,r.transferred],[1,1])
  const v=trialTotals(traceChecks([helped,{...fresh,attempts:[entry(at+day,'correct',true)]}],at+day))
  assert.deepEqual([v.transfer,v.transferred],[1,0])
})
test('M3 运营面板和导出同时保护稀少结果、相邻年级及补集，禁止从筛选推算',()=>{
  const w={from:at,to:due+1},f={scope:'family',grade:4,subject:'数学'}
  const exportData=trial=>csv({trial,asOf:due,filters:{...f,source:'formal'},section:'reviews',coverage:{}})
  const people=Array.from({length:5},(_,i)=>({...f,student:'student-'+i,at:due,state:'pass'}))
  for(const list of [people.slice(0,4),[...people,{...people[0],grade:7}],[...people,{...people[0],state:'pending'}]]){
    const v=trialReport(list,w,f,false)
    assert.deepEqual(v,{status:'protected'})
    assert.match(exportData(v),/已保护/)
    assert.doesNotMatch(exportData(v),/student-|"5"/)
  }
  const overlap=[...people,...people.slice(1).map(v=>({...v,state:'fail'})),{...people[0],student:'extra',state:'fail'}]
  assert.equal(trialReport(overlap,w,f,false).status,'protected')
  const all=trialReport(people,w,f,false)
  assert.equal(all.pass,5)
  assert.equal(trialReport(people,w,f,true).status,'protected')
  assert.match(exportData(all),/"分级验证","5","5","5","5"/)
  assert.doesNotMatch(exportData(all),/student-/)
})
