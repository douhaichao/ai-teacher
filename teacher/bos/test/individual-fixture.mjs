import {id,day} from '../../backend/saas/db.mjs'
import {date,midnight} from '../metrics/model.mjs'

// Caller supplies a disposable test DB. No checkout, callback or provider calls.
export async function sample(q,now){
  const start=midnight(date(now))
  async function learner(joined,role='student',demo=false){
    const actor=id(),space=id()
    await q.run('INSERT INTO accounts(id,login,demo) VALUES($1,$2,$3)',actor,'test-'+actor,demo)
    await q.run("INSERT INTO spaces VALUES($1,'Test','family',$2,$3,$4)",space,actor,demo,joined)
    await q.run("INSERT INTO members(space,actor,label,role,grade,joined) VALUES($1,$2,'Test',$3,7,$4)",space,actor,role,joined)
    return {space,actor}
  }
  async function order({space},amount,paid,plan,{refund=null,kind='hupijiao',receipt=amount,active=false}={}){
    const key=id(),status=!paid?'pending':refund?'refunded':amount?'granted':'gift'
    await q.run(`INSERT INTO orders(space,id,request,kind,amount,status,created,sku,quantity,tariff,paid,refunded)
      VALUES($1,$2,$3,$4,$5,$6,$7,'solo',1,$8,$9,$10)`,space,key,id(),kind,amount,status,paid??start,plan?3:2,amount?paid:null,refund)
    if(plan)await q.run('INSERT INTO solo_quotes VALUES($1,1,$2,$3,$4,100)',key,plan,amount,plan==='year'?365:30)
    if(paid&&amount)await q.run('INSERT INTO receipts VALUES($1,$2,$3,$4,$5,$6)',kind==='sandbox'?'simulator':'hupijiao',id(),id(),key,receipt,paid)
    if(active)await q.run('INSERT INTO periods(space,ordered,starts,ends) VALUES($1,$2,$3,$4)',space,key,paid,paid+30*day)
  }
  const a=await learner(start-50*day),b=await learner(start-day),c=await learner(start)
  await learner(start,'owner')
  const demo=await learner(start,'student',true)
  await order(demo,9900,start,'year')
  await order(a,780,start-8*day,null,{refund:start})
  await order(a,10,start-day,'trial',{active:true})
  await order(a,990,start-1,'month')
  await order(b,9900,start,'year',{active:true})
  await order(c,0,start,null,{kind:'bos_gift',active:true})
  await order(c,990,start,'month',{kind:'sandbox'})
  await order(c,990,null,'month')
  await order(c,990,start,'month',{receipt:123})
  for(const x of [a,b,c,...await Promise.all([learner(start-3*day),learner(start-4*day)])]){
    await q.run(`INSERT INTO solo_turns(space,student,grade,chat,turn,submission,question,reply,created)
      VALUES($1,$2,7,$3,$4,$5,'private question','private reply',$6)`,x.space,x.actor,id(),id(),id(),start)
  }
  return {a,b,c}
}
