import assert from 'node:assert/strict'
import {setup} from './sheet-fixture.mjs'
import {id} from '../db.mjs'
import {bank} from '../agent/math-bank.mjs'
import {pointOf} from '../agent/transfer-bank.mjs'
export async function scenario(t,providers){
  const base=await setup(t,providers)
  const {f,a,act,call,write,solution}=base
  const notebook=(who=a)=>call(who,'agentNotebook')
  const parent=(who=a)=>call(f.parent,'agentNotebook',{student:who.actor})
  const dates=async(n=1)=>f.advance(n*f.day)
  const seen=new Set()
  const issue=async(mode='practice',who=a)=>{
    const p=await act('Plan',{},who)
    assert.equal(p.daily.review,mode,JSON.stringify([p.status,p.why,p.daily]))
    const preview=await act('Preview',p.daily,who)
    assert.equal(preview.prompt,undefined)
    const req={ticket:preview.ticket,key:preview.key,request:id()}
    const q=await act('Start',req,who)
    assert.equal((await act('Start',req,who)).sheet,q.sheet)
    assert.equal(q.formal,mode==='retest')
    const item=solution(q)
    assert.ok(!seen.has(item.shape))
    seen.add(item.shape)
    assert.equal(item.reserved===true,q.formal)
    return q
  }
  const submit=(r,data={},who=a)=>act(r.formal?'Finish':'Answer',write(r,{value:String(solution(r).answer),confirm:true,...data}),who)
  const path=async()=>{
    // Force the same scoring point as the D25 fixture homework, regardless of
    // per-student shuffling. The first two level-2 items include a locate task.
    const code='locate'
    let q,r=await base.create('数轴三题')
    while(r.state==='open'){
      const item=solution(r)
      seen.add(item.shape)
      if(!q&&pointOf(item)===code)q=r
      r=await submit(r,q===r?{value:'-9999'}:{})
    }
    assert.ok(q)
    for(let i=1;i<=3;i++){
      await dates()
      let x=await issue()
      assert.equal(pointOf(solution(x)),code)
      if(i===2)x=await act('Help',write(x))
      await submit(x)
      const v=(await notebook()).tracks[0]
      assert.equal(v.streak,i===3?2:1)
    }
    const s=await parent()
    assert.equal(s.tracks[0].phase,'waiting')
    assert.equal(s.tracks[0].due,s.today+7)
    for(let i=4;i<10;i++){
      await dates()
      const plan=await act('Plan')
      assert.equal(plan.daily.ticket,undefined)
      if(plan.canStart&&plan.status==='ready'){
        const items=await f.app.db.tx(q=>q.one('SELECT plan FROM family_days WHERE student=$1 AND today=$2',a.actor,plan.today))
        for(const [item] of items.plan.items){
          assert.notEqual(pointOf(bank.find(x=>x.id===item)),code)
        }
      }
    }
    await dates()
    return {code,q}
  }
  return {...base,notebook,parent,dates,issue,submit,path}
}
