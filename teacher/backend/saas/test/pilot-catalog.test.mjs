import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {id,day} from '../db.mjs'
import {openPilot} from '../app.mjs'
import {content} from '../learning.mjs'
import {inventory,buildPilot,fingerprint} from '../cloud/rights.mjs'
import {loadPilotCatalog} from '../cloud/pilot-catalog.mjs'

const group=(n=4,variation='a')=>({grade:n,...content({id:'g'+n+'-math-1',subject:'数学',title:'演算'+variation,questions:
  [1,2,3].map(i=>({kind:'number',skill:'加法',prompt:'计算 '+i+'+10 '+variation,answer:String(i+10),explanation:'答案说明'+i,
  repeat:{prompt:'计算 '+i+'+20',answer:String(i+20),explanation:'变式说明'+i}}))},true)})
const passage={grade:4,...content({id:'g4-cn-1',subject:'语文',title:'天气',passage:'今天下雨。',questions:[{
  kind:'choice',skill:'定位',prompt:'天气怎样？',options:['晴','下雨','阴','下雪'],answer:'B',explanation:'文中有雨'}]},true)}
const grant=(p,spaces=[])=>({pack:p.pack,revision:fingerprint(p),from:0,until:null,spaces,
  state:'active',purpose:'family-practice',audience:spaces.length?'spaces':'paid-families',evidence:'synthetic'})
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'dt-pilot-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const save=(file,data)=>writeFileSync(join(dir,file+'.json'),JSON.stringify(data))
  const library=loadPilotCatalog(dir)
  let generation=0
  const policy=(version,grants,enabled=true)=>save('policy',{format:1,generation:++generation,enabled,version,grants})
  const publish=(packs,grants=packs.map(p=>grant(p)))=>{
    const {version,bundle}=buildPilot(packs,grants)
    save(version,bundle);policy(version,grants)
    return version
  }
  return {save,policy,library,publish}
}
test('A01–03 私有发布按逐组授权构建，异常源、校验失败或缺失授权均关闭',t=>{
  const {publish,save,policy,library}=fixture(t)
  const a=group(),b=group(7),rows=[a,b,passage]
  const ctx={space:id(),kind:'family',owner:true,period:{},now:Date.now()}
  const size=c=>library.forSession(c).packs.size
  assert.equal(size(ctx),0)
  assert.deepEqual(inventory(rows).map(r=>r.status),Array(3).fill('pending'))
  const first=buildPilot(rows,[grant(b),grant(a)])
  assert.deepEqual(first,buildPilot([...rows].reverse(),[grant(a),grant(b)]))
  assert.equal(first.bundle.packs.length,2)
  for(const invalid of [{...a,pdf:'PRIVATE'},{...a,title:'https://invalid.local'},{...a,questions:[{...a.questions[0],answer:'HIDDEN'}]}]){
    assert.throws(()=>buildPilot([invalid],[grant(invalid)]))
  }
  for(const bad of [{until:1},{purpose:'public'},{evidence:''},{state:'pending'},{revision:'0'.repeat(64)}]){
    assert.throws(()=>buildPilot(rows,[{...grant(a),...bad}]))
  }
  const v=publish([a])
  assert.equal(size(ctx),1)
  assert.equal(size({...ctx,kind:'school'}),0)
  assert.equal(size({...ctx,period:null}),0)
  assert.equal(size({...ctx,demo:true}),0)
  assert.equal(library.status().source,'verified-cache')
  save('broken',{})
  policy('0'.repeat(64),[grant(a)])
  assert.equal(size(ctx),0)
  save('0'.repeat(64),first.bundle)
  assert.equal(size(ctx),0)
  policy(v,[grant(a)])
  assert.equal(size(ctx),1)
  save('policy',{})
  assert.equal(size(ctx),0)
  policy(v,[grant(a)],false)
  assert.equal(size(ctx),0)
  policy(v,[{...grant(a),until:ctx.now}])
  assert.equal(size(ctx),0)
  assert.equal(size({...ctx,now:ctx.now-1}),1)
})
test('A04–09 两个家庭的派发、答题、重放、奖励、复测、版本替换与撤回',async t=>{
  const {publish,library,policy,save}=fixture(t)
  let now=Date.now()
  const app=await openPilot({library,now:()=>now})
  t.after(app.close)
  const credentials=()=>({login:'t'+id().slice(0,8),password:id()})
  async function connect(action,body){
    const {sid}=await app.call(action,body)
    const state=()=>app.call('state',{},sid)
    const {stamp,space,actor}=await state()
    return {state,space,actor,send:(key,input)=>app.call(key,input,sid,stamp)}
  }
  async function family(){
    const parent=await connect('register',{kind:'family',quantity:2,label:'同名家庭',consent:true,...credentials()})
    const before=await parent.state()
    assert.deepEqual(before.practiceGrades,[])
    await assert.rejects(parent.send('practiceList',{grade:4}),{status:403})
    await parent.send('simulate',{order:before.orders[0].id})
    const kids=[]
    for(const grade of [4,7]){
      const creds=credentials()
      await parent.send('createChild',{...creds,name:'学生'+grade,grade,consent:true,request:id()})
      kids.push(await connect('login',creds))
    }
    return [parent,...kids]
  }
  const [pa,a,brother]=await family(),[pb,b]=await family()
  const math=group(),other=group(7),grants=[grant(math,[pa.space]),grant(other),grant(passage)]
  const ref=p=>({pack:p.pack,revision:fingerprint(p)})
  const v1=publish([math,other,passage],grants)
  assert.deepEqual((await pa.state()).practiceGrades,[4,7])
  assert.deepEqual((await brother.state()).practiceGrades,[7])
  assert.equal((await pb.send('practiceList',{grade:4})).items.length,1)
  for(const session of [pb,b,brother]){
    for(const key of ['practiceOpen','practiceCheck','practiceAssign'])
      await assert.rejects(session.send(key,ref(math)),{status:404})
  }
  await assert.rejects(a.send('practiceList',{grade:7}),{status:403})
  await assert.rejects(a.send('practiceOpen',{pack:math.pack}),{status:409})
  const read=await a.send('practiceOpen',ref(passage))
  assert.equal(read.questions[0].options.length,4)
  for(const k of ['answer','explanation','rule','repeat','alt'])assert.ok(!(k in read.questions[0]))
  const form={...ref(passage),answers:['B'],round:read.round}
  await assert.rejects(b.send('practiceCheck',form),{status:409})
  assert.equal((await a.send('practiceCheck',form)).results[0].result,'correct')
  assert.deepEqual((await a.state()).wallets,[])
  const req={...ref(math),students:[a.actor],request:id(),confirmed:true}
  await assert.rejects(pa.send('practiceAssign',{...req,confirmed:false}),{status:422})
  for(const student of [b.actor,brother.actor]){
    await assert.rejects(pa.send('practiceAssign',{...req,students:[a.actor,student]}),{status:422})
  }
  assert.equal((await a.state()).tasks.length,0)
  const replies=await Promise.all([1,2,3].map(()=>pa.send('practiceAssign',req)))
  assert.deepEqual(replies,[replies[0],replies[0],replies[0]])
  await assert.rejects(pa.send('practiceAssign',{...req,...ref(passage)}),{status:409})
  await brother.send('setGrade',{previous:7,grade:4})
  await assert.rejects(pa.send('practiceAssign',{...req,students:[brother.actor]}),{status:409})
  const key=replies[0].results[0].id
  const task=async()=> (await a.state()).tasks.find(x=>x.id===key)
  assert.deepEqual(await a.send('practiceOpen',ref(math)),{task:key})
  assert.equal((await b.state()).tasks.length,0)
  await assert.rejects(b.send('submit',{id:key,index:0,request:id(),answer:'11'}),{status:404})
  assert.ok(!JSON.stringify(await task()).includes('答案说明'))
  const submit=(index,answer)=>a.send('submit',{index,answer,id:key,request:id()})
  await submit(0,'11');await submit(1,'12');await submit(2,'0')
  assert.equal((await a.state()).wallets.length,0)
  const correction={index:2,answer:'13',id:key,request:id(),previous:(await task()).progress[2].event}
  await Promise.all([a.send('submit',correction),a.send('submit',correction)])
  assert.equal((await a.state()).wallets[0].delta,20)
  await a.send('buy',{request:id(),product:'meal'})
  assert.equal((await a.state()).wallets.reduce((s,x)=>s+x.delta,0),10)
  const advance=async dt=>{now+=dt;await app.db.tx(q=>q.run('UPDATE sessions SET expires=expires+$1',dt))}
  await advance(7*day-1)
  assert.equal((await task()).questions[2].repeat,undefined)
  await advance(1)
  assert.equal((await task()).questions[2].repeat,'计算 3+20')
  await a.send('submit',{id:key,index:2,request:id(),repeat:true,answer:'23'})
  assert.equal((await task()).progress[2].verified,true)
  await a.send('setGrade',{previous:4,grade:7})
  const v2=publish([group(4,'b')],[grant(group(4,'b')),{...grants[0],state:'history'}])
  assert.notEqual(v1,v2)
  assert.equal((await task()).title,math.title)
  assert.equal((await task()).grade_snapshot,4)
  assert.equal((await pa.send('report',{student:a.actor,days:30})).verified,1)
  await assert.rejects(pa.send('practiceOpen',ref(math)),{status:409})
  const scope=(await a.state()).practiceScope
  policy(v1,[{...grants[0],state:'revoked'}])
  assert.notEqual((await a.send('probe')).practiceScope,scope)
  assert.equal(await task(),undefined)
  assert.equal((await a.state()).unavailableTasks,1)
  assert.deepEqual((await pa.send('export')).history,[])
  assert.equal((await pa.send('report',{student:a.actor,days:30})).details.length,0)
  await assert.rejects(a.send('submit',correction),{status:404})
  save('policy',{})
  assert.equal((await pa.state()).practiceUnavailable,true)
  assert.equal((await pa.state()).tasks.length,0)
  assert.equal((await a.state()).wallets.reduce((s,x)=>s+x.delta,0),10)
})
