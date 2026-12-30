import {words} from './words.mjs'
import {dict,poems} from './chinese.mjs'
// The stable pet keys preserve each companion's experience and unlocked actions.
export const pets=[['fox','栗栗','橘白猫','爱晒太阳的开心果'],['bunny','绒绒','银虎斑','喜欢窝在书堆里'],['dragon','芽芽','三花猫','爱追蝴蝶的小画家']]
export const rewards={word:30,math:24,write:16,poem:12}
export const builds=[
 ['deck','松木露台',12,'铺木板，搭好小屋的地基'],
 ['cabin','蜂蜜木屋',28,'装上红瓦和圆窗，解锁室内布置'],
 ['yard','繁花庭院',44,'围起栅栏，点亮花园的路灯']
]
export const furniture={bed:'小床',lamp:'落地灯',desk:'圆桌',closet:'衣柜',wall:'墙纸'}
export const themes=['原木','蜂蜜','雏菊','玫瑰','星月']
export const prices=[8,12,18,26,38]
export function offer(s,key){
 insist(Object.hasOwn(furniture,key))
 const tier=s.house.items[key]
 const next=key==='wall'?tier+3:tier
 return {tier,style:next,label:themes[next]+furniture[key],cost:prices[next]||0}
}
function house(){return {stage:0,items:{bed:0,lamp:0,desk:0,closet:0,wall:0}}}
export const goods={
 apple:['脆苹果',4,14,'apple'],cookie:['燕麦饼干',7,26,'cookie'],cake:['莓果蛋糕',12,48,'cake-slice'],
 spin:['欢乐转圈',10,1,'rotate-cw'],leap:['星星跳',18,2,'sparkles'],dance:['庆祝舞',32,3,'party-popper']}
export const lanes=['word','math','write','poem']
export const labels={word:'单词跟读',math:'数学练习',write:'语文听写',poem:'诗词会意',exam:'今日小测',review:'到期复习'}
const DAY=86400000
export const dayAt=(now=Date.now())=>new Date(now+8*3600000).toISOString().slice(0,10)
export const later=(dt,n)=>new Date(Date.parse(dt)+n*DAY).toISOString().slice(0,10)
function insist(ok,msg='操作已过期，请刷新后重试'){if(!ok)throw Error(msg)}
function random(n){return ()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296}}
function shuffle(arr,seed){const r=random(seed);let a=[...arr];for(let i=a.length-1;i>0;i--){let j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
const mod=(a,b)=>(a%b+b)%b
const norm=v=>String(v??'').normalize('NFKC').toLowerCase().replace(/[，。,.！？?!“”‘’、\s；;：:《》/]/g,'').replace(/[−﹣]/g,'-')
export const level=p=>Math.floor(p.xp/50)+1
export function initial(g,dt=dayAt()){
 const s={grade:g,pet:'fox',chosen:false,house:house(),bag:{apple:0,cookie:0,cake:0},coins:0,total:0,days:[],streak:0,wordCount:10,
 pets:Object.fromEntries(pets.map(([k])=>[k,{xp:0,energy:65,skills:[]}])) ,errors:{}}
 return rotate(s,dt)
}
export function rotate(s,dt=dayAt()){
 if(!s.house){
  s.house=house()
  // Remove an unused starter apple on old, untouched profiles. Keep earned inventory.
  if(!s.total && s.bag.apple===1)s.bag.apple=0
 }
 if(s.today && !s.today.paid)s.today.paid=lanes.filter(k=>schedule(s)[k].every(id=>s.today.done.includes(id)))
 if(s.today?.date===dt)return s
 if(s.today){
  const p=s.today
  s.days.unshift({date:p.date,learned:p.done.length,score:p.quiz?.i===p.quiz?.ids.length&&p.quiz?p.quiz.correct:null,count:p.quiz?.ids.length||0})
  s.days=s.days.slice(0,30)
  const diff=Math.max(0,(Date.parse(dt)-Date.parse(p.date))/DAY)
  for(let pet of Object.values(s.pets))pet.energy=Math.max(15,pet.energy-15*diff)
  if(diff>1||!p.done.length)s.streak=0
 }
 // Freeze tomorrow's priority topics so opening the notebook or correcting
 // one answer cannot move a question midway through a lesson.
 const mathTopics=[]
 for(const id of s.today?.seen??[]){
  if(!id.startsWith('m')||!s.errors[id]||s.today.done.includes(id))continue
  const [d,i]=id.slice(1).split('-').map(Number)
  const topic=mod(d+i,8)
  if(!mathTopics.includes(topic))mathTopics.push(topic)
 }
 s.today={date:dt,mathTopics,done:[],earned:0,quiz:null,seen:[],spoken:{},paid:[],reviewed:0}
 return s
}
function math(g,day,i){
 const rng=random(day*977+g*109+i*7919),num=(a,b)=>a+Math.floor(rng()*(b+1-a))
 let a=num(12,39),b=num(3,9),c=num(2,7),n=num(11,35),k=num(1,9)
 let variants=g===4?[
 [`${a} × ${b} ＋ ${n} = ?`,a*b+n,'先乘除，后加减。',`先算 ${a} × ${b} = ${a*b}，再加 ${n}。`],
 [`${a*b} ÷ ${b} = ?`,a,'可以用乘法验算。',`${b} × ${a} = ${a*b}，所以商是 ${a}。`],
 [`长方形花园长 ${a} 米，宽 ${b} 米。围一圈需要几米篱笆？`,2*(a+b),'围一圈求的是周长。',`两条长和两条宽，周长 = （${a} ＋ ${b}）× 2。`],
 [`书架有 ${b} 层，每层 ${a} 本书，借走了 ${n} 本。还剩几本？`,a*b-n,'先算原来有几本。',`共有 ${b} × ${a} = ${a*b} 本，再减去借走的 ${n} 本。`],
 [`小松鼠把 ${a*b*c} 颗松果平均装进 ${b} 只篮子，每篮又平均分为 ${c} 袋。每袋几颗？`,a,'一共有几袋？',`共有 ${b} × ${c} = ${b*c} 袋，用总数除以袋数。`],
 [`${a} × 99 = ?`,a*99,'把 99 写成 100 − 1。',`乘法分配律：${a} × 100 − ${a} = ${a*99}。`],
 [`三次跳绳分别跳了 ${a+b}、${a}、${a-b} 下，平均每次多少下？`,a,'总次数除以 3。',`总数为 ${3*a}，除以 3 得 ${a}。`],
 [`${b} 平方米等于多少平方厘米？`,b*10000,'1 米 = 100 厘米。',`1 平方米 = 100 × 100 平方厘米，因此要乘 10000。`]
 ]:[
 [`解方程　${b}x ＋ ${a} = ${b*c+a}，x = ?`,c,'等式两边同时减去常数项。',`移项得 ${b}x = ${b*c}，再同时除以 ${b}。`],
 [`（−${a}）＋ ${b} × ${c} = ?`,b*c-a,'先乘后加，注意符号。',`先算 ${b} × ${c} = ${b*c}，再算 ${b*c} − ${a}。`],
 [`当 x = −${b} 时，求 x² − ${c}x 的值。`,b*b+b*c,'代入负数要加括号。',`（−${b}）² − ${c} ×（−${b}）= ${b*b} ＋ ${b*c}。`],
 [`一个角的补角是 ${a+b}°，这个角是多少度？`,180-a-b,'互补两角之和是 180°。',`用 180° 减去 ${a+b}°。`],
 [`一件商品打八折后卖 ${a*4} 元，原价多少元？`,a*5,'现价是原价的 80%。',`设原价为 x，0.8x = ${a*4}，两边同除以 0.8。`],
 [`|${b} − ${a}| −（−${k}）= ?`,a-b+k,'先求绝对值，再把减负数变成加正数。',`绝对值为 ${a-b}，再加 ${k}。`],
 [`解方程　${b}(x − ${k}) = ${b*c}，x = ?`,c+k,'先把括号看成一个整体。',`两边除以 ${b} 得 x − ${k} = ${c}，再加 ${k}。`],
 [`相邻三个整数的和是 ${a*3}，最小的一个是多少？`,a-1,'中间的数等于平均数。',`中间的数是 ${a*3} ÷ 3 = ${a}，减去 1 即为最小数。`]
 ]
 const [prompt,ans,hint,why]=variants[mod(day+i,variants.length)]
 return {type:'math',prompt,answer:String(ans),hint,why}
}
export function schedule(s){
 const {date}=s.today,n=Date.parse(date)/DAY, g=s.grade
 const span=(size,start,len)=>Array.from({length:size},(_,i)=>mod(start+i,len))
 const en=words[g],cn=dict[g]
 const w=span(s.wordCount,n*s.wordCount,en.length).map(i=>'w'+i)
 const p=mod(n,8)+(g===7?8:0)
 const daily=[...new Set([...(s.today.mathTopics??[]).map(topic=>mod(topic-n,8)),...span(6,0,6)])].slice(0,6)
 return {word:w,math:daily.map(i=>'m'+n+'-'+i),write:span(5,n*5,cn.length).map(i=>'c'+i),poem:['e'+p,'p'+p]}
}
export function question(s,id,mode='lesson'){
 const g=s.grade, idx=Number(id.slice(1)),type=id[0]
 const seed=Date.parse(s.today.date)/DAY
 if(type==='m'){
  const [d,i]=id.slice(1).split('-').map(Number),original=math(g,d,i)
  if(mode!=='review')return original
  // The same operation with fresh numbers on each scheduled check.
  for(let offset=0;offset<40;offset++){
   const variant=math(g,d+8*((s.errors[id]?.misses??1)*40+offset),i)
   if(variant.prompt!==original.prompt&&variant.answer!==original.answer)return variant
  }
  return original
 }
 if(type==='w'){
  let w=words[g][idx]
  const blank=w.line.replace(new RegExp('\\b'+w.word+'\\b','i'),'____')
  const spelling=mode!=='lesson'||idx%3===2
  const options=shuffle([w.zh,...shuffle(words[g].filter(v=>v!==w),seed+idx).slice(0,3).map(v=>v.zh)],seed*100+idx)
  return {...w,type:'word',prompt:spelling?blank:'选出这个单词的意思',answer:spelling?w.word:w.zh,options:spelling?null:options,why:w.line,hint:w.zh}
 }
 if(type==='c'){
  const w=dict[g][idx];return {...w,type:'write',prompt:'听一听，写出这个词语',answer:w.word,why:w.hint}
 }
 const p=poems[idx]
 return {...p,type:'poem',prompt:type==='p'?p.scene:p.quote,answer:type==='p'?p.quote:p.meaning,interpret:type==='e',why:type==='p'?p.meaning:p.source,hint:p.source}
}
export function assess(q,text){
 const a=norm(text),b=norm(q.answer)
 if(q.interpret){
  const neg=/不是|不想|并非|毫无|不对|没有什么/.test(a)
  const miss=q.keys.filter(arr=>!arr.some(w=>a.includes(w)))
  const ok=!neg&&a.length>=9&&a!==norm(q.quote)&&!miss.length
  return {ok,tip:ok?'抓住了主要意象，请再对照示例看看表达是否准确。':'对照示例再说一遍。'+(miss.length?'试着补充：'+miss.map(a=>a.slice(0,2).join('或')).join('、')+'。':'请用自己的话写出画面和感受。')}
 }
 const ok=q.type==='math'?/^(?:x=)?[+-]?\d+(?:\.\d+)?$/.test(String(text).normalize('NFKC').toLowerCase().replace(/\s/g,'').replace(/[−﹣]/g,'-'))&&Number(String(text).normalize('NFKC').toLowerCase().replace(/\s/g,'').replace(/[−﹣]/g,'-').replace(/^x=/,''))===Number(q.answer):a===b
 let tip=q.why
 if(!ok&&q.type==='write')tip='对照第 '+Array.from(b).map((v,i)=>a[i]===v?0:i+1).filter(Boolean).join('、')+' 个字。'+q.why
 if(!ok&&a.startsWith(b)&&q.type==='write')tip='多写了字，再检查一遍。'+q.why
 return {ok,tip}
}
export const due=s=>Object.keys(s.errors).filter(id=>s.errors[id].due<=s.today.date).sort((a,b)=>s.errors[a].due.localeCompare(s.errors[b].due))
export const todo=(s,lane)=>schedule(s)[lane].filter(id=>!s.today.seen.includes(id))
export function examIds(s){
 const pool=s.today.seen,seed=Date.parse(s.today.date)/DAY
 const sets=lanes.map((l,i)=>shuffle(pool.filter(id=>question(s,id).type===l),seed+i))
 const ids=[]
 while(sets.some(a=>a.length)&&ids.length<10)for(const a of sets)if(a.length&&ids.length<10)ids.push(a.pop())
 return shuffle(ids,seed)
}
function earn(s,n){s.coins+=n;s.total+=n;s.today.earned+=n;s.pets[s.pet].xp+=n}
function mistake(s,id,q,wrong,afterReview=false){
 let x=s.errors[id],dt=s.today.date
 let wait=q.type==='math'?7:1
 s.errors[id]={since:x?.since||dt,due:x&&!afterReview&&x.due<=dt?x.due:later(dt,wait),stage:0,misses:(x?.misses||0)+1,last:wrong.slice(0,150),corrected:false}
}
export function act(s,a){
 let t=s.today,p=s.pets[s.pet],id=a.id
 const afford=cost=>insist(Number.isInteger(cost)&&cost>0&&s.coins>=cost,'星币不足，完成一份今日作业就能赚星币')
 insist(!('id' in a)||typeof id==='string')
 insist(a.date===t.date,'日期已变化，请刷新页面')
 switch(a.kind){
 case 'choose':insist(pets.some(x=>x[0]===id));s.pet=id;s.chosen=true;break
 case 'count':insist([10,15,20].includes(a.count));insist(!t.seen.some(k=>k[0]==='w')&&!Object.keys(t.spoken).length,'今天已开始跟读，明天可以调整');s.wordCount=a.count;break
 case 'build':{
  const next=builds[s.house.stage]
  insist(next&&next[0]===id,'请按顺序建造小屋')
  afford(next[2]);s.coins-=next[2];s.house.stage++;break
 }
 case 'decorate':{
  insist(s.house.stage>=2,'先建好蜂蜜木屋')
  const item=offer(s,id)
  insist(a.tier===item.tier&&item.cost,'布置已更新，请重新选择')
  afford(item.cost);s.coins-=item.cost;s.house.items[id]++;break
 }
 case 'treat':{
  insist(Object.hasOwn(s.bag,id)&&!s.bag[id],'请先用完已购买的食物')
  insist(p.energy<100,'小伙伴已经吃饱了')
  afford(goods[id][1]);s.coins-=goods[id][1]
  p.energy=Math.min(100,p.energy+goods[id][2]);break
 }
 case 'shop':{
  insist(Object.hasOwn(goods,id))
  const [,cost,min]=goods[id]
  afford(cost)
  if(id in s.bag){insist(s.bag[id]<20,'背包里已经有很多啦');s.bag[id]++}
  else{insist(level(p)>=min,'先提升伙伴等级吧');insist(!p.skills.includes(id),'已经学会啦');p.skills.push(id)}
  s.coins-=cost;break
 }
 case 'feed':insist(Object.hasOwn(s.bag,id)&&s.bag[id]>0,'需要先买食物');insist(p.energy<100,'小伙伴已经吃饱了');s.bag[id]--;p.energy=Math.min(100,p.energy+goods[id][2]);break
 case 'spoken':insist(todo(s,'word')[0]===id&&['record','self'].includes(a.method));t.spoken[id]=a.method;break
 case 'quiz':{
  let ids=examIds(s);insist(ids.length,'完成一道练习后就可以出题啦')
  insist(!t.quiz||t.quiz.i===t.quiz.ids.length,'还有未完成的小测')
  t.quiz={ids,i:0,correct:0,missed:[],startSize:t.seen.length};break
 }
 case 'answer':{
  insist(typeof a.value==='string'&&a.value.trim().length&&a.value.length<=180,'请先写下答案')
  const mode=a.mode
  insist(['lesson','exam','review','fix'].includes(mode))
  if(mode==='lesson'){
   insist(lanes.includes(a.lane)&&(todo(s,a.lane)[0]===id||
    t.seen.includes(id)&&!t.done.includes(id)&&schedule(s)[a.lane].includes(id)))
   if(a.lane==='word')insist(t.spoken[id],'请先完成跟读')
  }else if(mode==='exam')insist(t.quiz&&t.quiz.ids[t.quiz.i]===id)
  else insist(Object.hasOwn(s.errors,id)&&(mode==='fix'||due(s).includes(id)))
  const q=question(s,id,mode),res=assess(q,a.value.trim())
  let reward=0
  if(mode==='lesson'||mode==='fix'&&t.seen.includes(id)&&!t.done.includes(id)){
   const lane=q.type
   if(!t.seen.includes(id))t.seen.push(id)
   if(res.ok){
    if(!t.done.length)s.streak++
    t.done.push(id)
    if(s.errors[id])s.errors[id].corrected=true
    if(schedule(s)[lane].every(item=>t.done.includes(item))&&!t.paid.includes(lane)){
     reward=rewards[lane]
     t.paid.push(lane)
    }
   }
  }else if(mode==='exam'){
   t.quiz.i++
   if(res.ok){
    t.quiz.correct++
   }else t.quiz.missed.push(id)
  }else if(mode==='review'&&res.ok){
   let e=s.errors[id]
   e.stage++; e.corrected=true;t.reviewed++
   if(e.stage>=(q.type==='write'?3:q.type==='math'?1:2))delete s.errors[id]
   else e.due=later(t.date,q.type==='write'&&e.stage===1?3:7)
  }else if(mode==='fix'&&res.ok)s.errors[id].corrected=true
  if(!res.ok)mistake(s,id,q,a.value.trim(),mode==='review')
  if(reward)earn(s,reward)
  return {...res,reward,due:s.errors[id]?.due||null,answer:q.answer}
 }
 default:throw Error('未知操作')
 }
 return {}
}