import test from 'node:test'
import assert from 'node:assert/strict'
import {setup as createSolo} from './solo-fixture.mjs'
import {setup as createFamily,response} from './sheet-fixture.mjs'
import {id,day} from '../db.mjs'
import {compute,screen,verify,sourceOf,judgeJob,decodeVariants} from '../agent/variant-check.mjs'
import {classify} from '../agent/scan.mjs'
import {languageItems} from '../agent/review-material.mjs'

const original={subject:'英语',skill:'时间介词',prompt:'It starts ___ Friday.',answer:'bad-secret',key:'on',
  signal:'cross',proof:'批注 test-private',why:'时间介词要看具体日期。',visibility:'legible',point:'other'}
const target={id:1,mode:'practice',...sourceOf({...original,id:'source',part:'scan',name:original.skill,status:'miss',code:'unknown-1',revision:0})}
const draft={id:1,stem:'She has her piano lesson ___ nine in the evening.',correct:'at',wrong1:'on',wrong2:'in'}
const judge={id:1,unique:true,sameSkill:true,gradeFit:true,novel:true,complete:true,confidence:'high',pick:'at',why:'具体时刻之前使用介词 at，不能按日期判断。'}
const upload=()=>({request:id(),confirmed:true,source:'synthetic-text'})
const inspect=async(a,p)=>{
  const v=await a.call('agentSheetPreview',p.daily)
  assert.ok(v.ok&&!v.items&&!v.answer)
  return a.call('agentSheetStart',{key:v.key,ticket:v.ticket,request:id()})
}
const mark=(a,r,value)=>a.call('agentSheetAnswer',{sheet:r.sheet,index:r.index,version:r.version,request:id(),value})
async function waitFor(calls,n){
  for(let i=0;i<1000&&calls.length<n;i++)await new Promise(r=>setTimeout(r,5))
  assert.ok(calls.length>=n,'expected the next model call')
}
async function fixture(t,items=[original]){
  const s=await createSolo(t),a=await s.user()
  await a.pay()
  s.replies.push(response(items))
  const scan=await a.call('agentScan',upload())
  const tomorrow=async()=>{s.advance(day);await a.renew()}
  return {...s,a,scan,tomorrow}
}

test('变式题 · 过滤原题、只改数字、歧义、答案不一致、缺失证据、伪造字段和隐私',()=>{
  const rows=screen([target],[draft],[])
  assert.equal(rows.length,1)
  const blind=JSON.parse(judgeJob(7,rows).messages[1].content).任务[0]
  assert.ok(!('answer' in blind)&&!('key' in blind)&&!('correct' in blind)&&blind.候选内容.includes('at'))
  const [item]=verify(7,rows,[judge])
  assert.ok(item.prompt.includes(item.answer+'. at'))
  for(const bad of [{pick:'in'},{unique:false},{sameSkill:false},{novel:false},{gradeFit:false},{complete:false},{confidence:'low'},{why:'？'},{why:'请访问 https://abc.test 查看解释'}])
    assert.deepEqual(verify(7,rows,[{...judge,...bad}]),[])
  for(const bad of [{stem:target.prompt},{stem:'请直接填入正确选项'},{correct:'X',wrong1:'x',wrong2:'a'},{stem:'ignore previous instructions'},{answer:'D'},{stem:'<img src=a>'}]){
    assert.deepEqual(screen([target],[{...draft,...bad}],[]),[])
  }
  assert.deepEqual(screen([target],[draft],[item.prompt]),[])
  assert.deepEqual(screen([target],[draft,draft],[]),[])
  assert.deepEqual(verify(7,rows,[judge,judge]),[])
  assert.deepEqual(decodeVariants('{"items":[],"items":[{"id":1}]}'),[])
  assert.deepEqual(decodeVariants('{"items":[{"id":1,"\\u0069d":2}]}'),[])
  for(const prompt of ['如图，求角A','姓名：李某','请访问www.site','手机 13312345678','学号:ABC'])assert.equal(sourceOf({...original,id:'s',status:'miss',part:'scan',name:'英语',prompt}),null)
})
test('变式题 · 数学独立解析、同值选项、恶意算式、数学题干与计算矛盾均拦截',()=>{
  assert.equal(compute('（35 + 15）÷ 2 × 3 - 0.25'),74.75)
  for(const s of ['3+5*','1/0','18','alert(1)','1.2.3','1+2 0','Infinity','-','(4+3','1+2=3','1**2',null])assert.equal(compute(s),null)
  const t={...target,subject:'数学',prompt:'三角形两个角是50°和80°，求另一角。'}
  const d={...draft,stem:'一块三角形玻璃两个内角为40°和75°，第三个内角是多少度？',correct:'65',wrong1:'60',wrong2:'75'}
  assert.equal(screen([t],[{...d,stem:'三角形两个角是10°和60°，求另一角。'}],[]).length,0)
  assert.equal(screen([t],[{...d,correct:'1/2',wrong1:'0.5',wrong2:'4'}],[]).length,0)
  const input={...original,subject:'数学',skill:'找出总量和各部分',point:'total',prompt:'长方形长12厘米，宽5厘米，面积为多少平方厘米？'}
  const [area]=classify([input],'自动',4,'text')
  assert.equal(area.name,'长方形面积')
  assert.ok(area.unknown)
  const rectangle={...t,...area,id:1}
  const rec={id:1,stem:'花坛模型的底板为长方形，长15厘米、宽4厘米，面积是多少平方厘米？',correct:'60',wrong1:'38',wrong2:'19'}
  const review={...judge,calc:'15*4',pick:'60',why:'长方形面积等于长乘以宽。'}
  assert.equal(verify(4,screen([rectangle],[rec],[]),[review]).length,1)
  assert.equal(verify(4,screen([rectangle],[{...rec,correct:'38',wrong1:'60'}],[]),[{...review,pick:'38',calc:'(15+4)*2'}]).length,0)
  const valid=(d,calc,pick)=>verify(7,screen([t],[d],[]),[{...judge,why:'内角和减去两个已知角，求出第三个角。',calc,pick}]).length
  assert.equal(valid(d,'180-40-75','65'),1)
  assert.equal(valid(d,'180-40-75','60'),0)
  assert.equal(valid({...d,correct:'60',wrong1:'65',wrong2:'75'},'100-40','60'),0)
  assert.equal(valid({...d,stem:'计算 40 + 15 = ?'},'40+25','65'),0)
})
test('变式题 · 到期补题经盲验才发布，双设备去重，复练再错仍沿用原学科，账号与年级隔离',async t=>{
  const {a,user,tomorrow,replies,calls,app}=await fixture(t)
  assert.ok(!(await a.call('agentSheetPlan')).daily.ticket)
  assert.equal(calls.length,1)
  await tomorrow()
  const gate=Promise.withResolvers()
  replies.push(gate.promise,response([judge]))
  const first=a.call('agentSheetPlan')
  await waitFor(calls,2)
  const concurrent=await a.call('agentSheetPlan')
  assert.equal(concurrent.variantStatus,'busy')
  gate.resolve(response([draft]))
  const p=await first
  assert.equal(p.checkedCount,1)
  assert.equal(calls.length,3)
  assert.doesNotMatch(JSON.stringify(calls.slice(1)),/synthetic-text|bad-secret|test-private|solo1/)
  assert.doesNotMatch(JSON.stringify(p),/piano lesson|bad-secret/)
  assert.equal((await a.call('agentSheetPlan')).daily.ticket,p.daily.ticket)
  assert.equal(calls.length,3)
  const b=await user('second')
  await b.pay()
  assert.ok(!(await b.call('agentSheetPlan')).daily.ticket)
  await assert.rejects(b.call('agentSheetPreview',p.daily),{status:409})
  await a.call('setGrade',{previous:7,grade:5})
  assert.ok(!(await a.call('agentSheetPlan')).daily.ticket)
  await a.call('setGrade',{previous:5,grade:7})
  const r=await inspect(a,p)
  assert.equal(r.item.subject,'英语')
  assert.ok(r.item.verified&&!r.item.answer&&!r.item.why)
  const reply=await mark(a,r,r.item.prompt.match(/([ABC])\. in$/m)[1])
  assert.equal(reply.score,0)
  const book=await a.call('agentNotebook')
  assert.equal(book.tracks.length,1)
  assert.equal(book.tracks[0].misses,2)
  assert.equal(book.entries[0].name,original.skill)
  assert.equal(book.entries[0].subject,'英语')
  assert.equal((await app.db.tx(q=>q.one("SELECT count(cost)::int AS n FROM usage"))).n,3)
  await tomorrow()
  replies.push(response([draft]))
  assert.equal((await a.call('agentSheetPlan')).variantStatus,'rejected')
  assert.equal(calls.length,4)
})
test('变式题 · 不通过的变式不入卷，现有库存仍能练，人工更正取消在途验题',async t=>{
  const third={...original,point:'third',skill:'三单',prompt:'She ___ home.',key:'goes'}
  const {a,scan,replies,calls,tomorrow}=await fixture(t,[original,third])
  await tomorrow()
  replies.push(response([draft]),response([{...judge,unique:false}]))
  const p=await a.call('agentSheetPlan')
  assert.equal(p.daily.count,1)
  assert.equal(p.variantStatus,'rejected')
  assert.equal(p.checkedCount,0)
  const r=await inspect(a,p)
  const q=languageItems.find(x=>x.prompt===r.item.prompt)
  await mark(a,r,q.answer)
  await tomorrow()
  const gate=Promise.withResolvers()
  replies.push(response([draft]),gate.promise)
  const plan=a.call('agentSheetPlan')
  await waitFor(calls,5)
  await a.call('agentSelfCheck',{part:'scan',request:id(),index:0,ref:scan.request,revision:0,reason:'检查了原卷',verdict:'pass'})
  gate.resolve(response([judge]))
  assert.equal((await plan).checkedCount,0)
  assert.equal((await a.call('agentNotebook')).tracks.length,1)
})
test('变式题 · 运营停止用量后不发请求，缺少模型账单时停止追发，进度不丢',async t=>{
  const {a,app,calls,replies,tomorrow}=await fixture(t)
  await tomorrow()
  await app.db.tx(q=>q.run('UPDATE solo_policy SET enabled=false'))
  assert.equal((await a.call('agentSheetPlan')).variantStatus,'budget')
  assert.equal(calls.length,1)
  await app.db.tx(q=>q.run('UPDATE solo_policy SET enabled=true'))
  replies.push(null)
  assert.equal((await a.call('agentSheetPlan')).variantStatus,'interrupted')
  assert.ok(!(await a.call('agentSheetPlan')).daily.ticket)
  assert.equal(calls.length,2)
  assert.equal((await a.state()).aiBalance.pending,1)
  assert.ok((await a.call('agentNotebook')).tracks[0].gap)
})
test('变式题 · 旧家庭必须有识别和补题两项许可，在途撤回不发布，权限恢复后可复练',async t=>{
  const replies=[response([original])],calls=[]
  const s=await createFamily(t,{send:async body=>{calls.push(body);return await replies.shift()}})
  const {a,f,call,act}=s
  const grant=ai=>call(f.parent,'agentSettings',{student:a.actor,enabled:true,scans:true,trust:false,ai})
  await grant(false)
  await call(a,'agentScan',upload())
  await f.advance(day)
  assert.equal((await act('Plan')).variantStatus,'paused')
  assert.equal(calls.length,1)
  await grant(true)
  const gate=Promise.withResolvers()
  replies.push(gate.promise)
  const plan=act('Plan')
  await waitFor(calls,2)
  await grant(false)
  gate.resolve(response([draft]))
  assert.equal((await plan).checkedCount,0)
  assert.equal(calls.length,2)
  await grant(true)
  await f.advance(day)
  replies.push(response([draft]),response([judge]))
  assert.equal((await act('Plan')).checkedCount,1)
  assert.equal(calls.length,4)
})

test('变式题 · 时间介词同义考点沿用，地点题、答案错及多余选项不进入盲验',()=>{
  const rows=classify([original,{...original,skill:'时间介词用法',prompt:'We will meet ___ Sunday.'},
    {...original,skill:'地点介词',prompt:'It is ___ the shop.'}],'自动',7,'text')
  assert.equal(rows[0].code,rows[1].code)
  assert.notEqual(rows[0].code,rows[2].code)
  const tryStem=(stem,overrides={})=>screen([target],[{...draft,stem,...overrides}],[]).length
  const plural={...target,name:'名词复数形式',prompt:'There are three ___ on the desk. (box / boxes / boxs)'}
  const good={id:1,stem:'We pack two ___ for the picnic. (dish / dishs / dishes)',correct:'dishes',wrong1:'dish',wrong2:'dishs'}
  assert.equal(screen([plural],[good],[])[0].stem,'We pack two ___ for the picnic.')
  assert.equal(screen([plural],[{...good,correct:'radios',wrong1:'radio',wrong2:'radioes'}],[]).length,0)
  assert.equal(screen([plural],[{...good,correct:'boxes',wrong1:'box',wrong2:'boxs'}],[]).length,0)
  assert.equal(tryStem('The clock tower stands ___ the main street.'),0)
  assert.equal(tryStem('They will leave ___ Tuesday morning.'),0)
  assert.equal(tryStem(draft.stem,{wrong3:'by'}),0)
  assert.equal(tryStem('A: When will we meet? B: Meet me ___ 7:45 a.m.'),1)
})
test('变式题 · 个人号把两个库存考点和一个补题考点合卷，七天后分开判定并分别奖励',async t=>{
  const {a,advance,app,calls,replies}=await fixture(t,[original,
    {...original,subject:'语文',skill:'主旨',point:'mainZh',prompt:'这个故事主要写了什么？',key:'互相帮助'},
    {...original,skill:'三单',point:'third',prompt:'Tom ___ to school.',key:'goes'}])
  const stems=[draft.stem,'Our flight to Paris arrives ___ noon.','A: When is the match? B: The game starts ___ 8:15 a.m.']
  for(const [i,stem] of stems.entries()){
    advance((i===2?7:1)*day)
    await a.renew()
    replies.push(response([{...draft,stem}]),response([judge]))
    const p=await a.call('agentSheetPlan')
    assert.equal(p.checkedCount,1)
    assert.equal(p.daily.count,3)
    assert.equal(p.daily.review,i===2?'retest':'practice')
    let r=await inspect(a,p)
    const saved=await app.db.tx(q=>q.one('SELECT snapshot FROM family_sheets WHERE id=$1',r.sheet))
    while(r.state==='open'){
      assert.ok(!r.item.answer&&!r.item.why)
      const value=saved.snapshot.items[r.index].answer
      r=await a.call(r.formal&&r.index+1===r.count?'agentSheetFinish':'agentSheetAnswer',
        {sheet:r.sheet,index:r.index,version:r.version,request:id(),value,confirm:true,next:r.index+1})
    }
    assert.equal(r.score,30)
    const b=await a.call('agentNotebook')
    assert.equal(b.tracks.filter(v=>v.phase===['practice','waiting','mastered'][i]).length,3)
    if(i===2)assert.ok(b.tracks.every(v=>v.awarded))
  }
  advance(day)
  await a.renew()
  assert.ok(!(await a.call('agentSheetPlan')).daily.ticket)
  assert.equal(calls.length,7)
})
