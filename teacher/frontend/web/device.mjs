import {openStore,download} from './device-store.mjs'
import {matchesRegion} from './region-options.mjs'
import {legalVersion,deviceConsentEditions} from './catalog.mjs'
import {localKey} from './device-key.mjs'
import {displayName} from './learner.mjs'

const day=()=>Math.floor((Date.now()+28800000)/86400000)
const fresh=()=>({chats:[],draft:'',current:'',scans:[],entries:[],papers:[],style:'guide',focus:'',version:0})
const forGrade=(data,g)=>data.grades[g]??=fresh()
function latestFor(g,mode){
  const p=g.papers.findLast(x=>x.mode===mode)
  return p&&(!p.done||Math.floor((p.at+28800000)/86400000)===day())?p:null
}
const courseKey=r=>r.subject+'/'+r.name
export function notebook(g,goal){
  const entries=[...g.entries].reverse(),today=day(),map=new Map()
  for(const e of g.entries){
    const k=courseKey(e)
    if(!map.has(k)&&e.status!=='miss')continue
    const x=map.get(k)??{subject:e.subject,name:e.name,goal,streak:0,sample:0,misses:0,assisted:0,days:new Set(),seen:new Set()}
    map.set(k,x)
    if(e.help)x.assisted++
    if(e.status==='miss'){
      x.misses++;x.days.clear();x.seen.clear();x.due=0;x.mastered=0;x.next=e.day
    }else if(e.status==='pass'&&e.part==='quiz'&&!e.help&&!x.seen.has(e.prompt)&&!x.mastered){
      if(x.due&&e.day>=x.due){x.mastered=e.day;x.test={at:e.day,pass:true}}
      else if(!x.due){x.days.add(e.day);x.next=e.day+1;if(x.days.size>=goal)x.due=e.day+7}
    }
    x.seen.add(e.prompt);x.sample++
    x.streak=x.days.size
  }
  const tracks=[...map.values()].map(({seen,days,...x})=>({...x,phase:x.mastered?'mastered':x.due?(today>=x.due?'retest':'waiting'):'practice'}))
  return {entries,tracks,today,goal,math:true,summary:{},days:30,completed:g.papers.filter(p=>p.done).length}
}
export async function createDevice(actor,wire){
  const store=await openStore(actor)
  const vault=localKey(actor)
  let access,server
  const dailyMode=()=>access.shared&&access.mode==='personal'?'session/'+access.revision:access.mode
  const context=()=>store.data.profile||{}
  const group=()=>store.data.grades[context().grade]||fresh()
  const ai=()=>!!(store.data.ai&&!server.blocked&&deviceConsentEditions.includes(store.data.edition))
  const book=()=>notebook(group(),server.goal)
  const theme=()=>/^北京/.test(context().city||'')?'bj':'default'
  const update=fn=>store.update(d=>fn(forGrade(d,d.profile.grade),d))
  async function infer(path,params){
    if(!ai())throw Error('请先在学习中心开启在线辅导。')
    const credentials=access.shared?
      {billing:access.mode==='personal'?'session':'official',selectionRevision:access.revision}:
      await vault.credentials(access.mode)
    if(credentials.billing==='official'&&!server.period)throw Error('请先在服务设置开通套餐或配置个人 Key。')
    return wire(path,{...params,request:crypto.randomUUID(),confirmed:true,grade:context().grade,pace:theme(),edition:legalVersion,
      ...credentials},server.stamp)
  }
  // Save the retry ID before asking the server to assign a paid benefit to this wallet.
  // A lost response or reload reuses that ID. No profile, pet or study history is sent.
  async function receiveRewards(s){
    if(!context().grade||store.error||!s.orders)return
    for(const order of s.orders){
      if(!order.reward)continue
      const record=d=>d.wallets.find(x=>x.product==='passBonus'&&x.order===order.id)
      let entry=record(store.data)
      if(entry?.delta>0){order.reward.local=true;continue}
      if(!entry&&order.reward.claimed)continue
      try{
        if(!entry){
          await store.update(d=>{
            if(!record(d))d.wallets.push({student:actor,product:'passBonus',order:order.id,claim:crypto.randomUUID(),delta:0,quantity:0})
          })
          entry=record(store.data)
        }
        if(typeof entry.claim!=='string'||!/^([a-f0-9]{8}-)([a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(entry.claim))throw Error('本机奖励记录异常')
        const {beans}=await wire('claimBonus',{order:order.id,claim:entry.claim},s.stamp)
        if(beans!==0&&beans!==order.reward.beans)throw Error('奖励金额有变化')
        await store.update(d=>{
          const w=record(d)
          if(w?.claim!==entry.claim)throw Error('本机资料已更改')
          if(beans){w.delta=beans;w.quantity=1}
          else d.wallets.splice(d.wallets.indexOf(w),1)
        })
        order.reward.claimed=true
        order.reward.local=beans>0
      }catch(e){
        if(e.stale||e.status===401)throw e
        order.reward.pending=true
      }
    }
  }
  async function decorate(s){
    await receiveRewards(s)
    server=s
    const p=context(),photo=ai()&&!!store.data.photo,enabled=!!p.grade
    if(s.selection){
      const {provider,model,revision}=s.selection
      const own=!!provider&&provider!=='official'
      access={mode:own?'personal':'official',configured:own,shared:true,provider,model,revision}
    }else access=await vault.status()
    const available=!access.error&&(!!s.period||access.mode==='personal')
    return {...s,setup:enabled?null:'profile',grade:p.grade,name:displayName(p.name),subject:[],subjects:[],
      privacy:{ai:ai(),photo,ready:true,revision:0},agent:{enabled,scans:photo&&available},agentEnabled:enabled,
      privacyRevision:0,modelRevision:access.revision??0,modelAccess:{...access,available:true,official:s.official,revision:access.revision??0},wallets:store.data.wallets,localError:store.error,
      autoDaily:ai()&&!!access.mode&&await store.dailyMode()===dailyMode(),locationName:store.folder,localFile:store.filename,canStudy:available,localProfile:p,
      deviceCalendar:theme()==='bj'?s.bjCalendar:s.calendar}
  }
  async function call(path,b={}){
    if(path==='setupLearner'){
      if(b.action==='activate')return store.update(d=>{d.ai=b.ai;d.photo=b.ai&&b.photo;d.edition=legalVersion})
      if(!matchesRegion(b)||!Number.isInteger(b.grade)||b.grade<1||b.grade>9)throw Error('请选择省、市、区县和年级。')
      await store.update(d=>{
        const {province,city,district,name,school,grade}=b
        d.profile={province,city,district,name,school,grade}
        forGrade(d,grade)
        if(typeof b.ai==='boolean'){d.ai=b.ai;d.photo=b.ai&&b.photo;d.edition=legalVersion}
      })
      if(typeof b.ai==='boolean')await store.setDaily(b.ai&&b.autoDaily&&!access.error?dailyMode():null)
      return
    }
    if(path==='setGrade')return store.update(d=>{d.profile.grade=Number(b.grade);forGrade(d,d.profile.grade)})
    if(path==='agentModel'){
      if(access.shared)throw Error('请在「模型与订阅」中切换模型。')
      await vault.change(b.action,b.key,personalKey=>wire(path,{
        action:'save',billing:'personal',personalKey,edition:legalVersion,confirmed:true,request:crypto.randomUUID()
      },server.stamp))
      await store.setDaily(null)
      access=await vault.status()
      return {...access,available:true,official:server.official,revision:0}
    }
    if(path==='agentPrivacy'){
      if(b.action==='read')return context()
      if(b.action==='archive')return download(await wire(path,b),'知伴-AI私教-历史存档.json')
      return wire(path,b)
    }
    if(path==='deviceFiles'){
      if(b.action==='export')return download(store.data,'知伴-AI私教-'+actor+'.json')
      if(b.action==='clear'){
        if(!confirm(store.error?'仅断开原目录，磁盘上的资料请自行处理。继续吗？':'永久清除本机学习资料、学习豆和本机方舟 Key？备份不包含 Key，已领取的赠豆不会重复发放。账号和已购服务不受影响。'))return
        if(!store.error){if(access.shared)await vault.status();await vault.change('remove')}
        await store.clear()
      }else if(b.action==='select')await store.select()
      else if(b.action==='allow')await store.allow()
      else if(b.action==='import')await store.restore(b.file)
      return
    }
    const g=group(),thread=g.chats.find(t=>t.chat===b.chat)
    if(path==='agentHome')return {history:g.chats.map(t=>({id:t.chat,title:t.messages[0]?.text.slice(0,35),favorite:!!t.favorite})),
      current:g.current,revision:g.version,focus:g.focus,style:g.style,topics:[],skills:book().tracks.filter(t=>t.phase!=='mastered').map(t=>({name:t.name,count:t.misses}))}
    if(path==='agentOpen')return {chat:thread?.chat||'',version:(thread||g).version,draft:(thread||g).draft||'',favorite:!!thread?.favorite,
      teaching:thread?.teaching,messages:thread?.messages||[],active:[]}
    if(path==='agentDraft')return update(h=>{
      const t=b.chat?h.chats.find(x=>x.chat===b.chat):h
      if(!t||t.version!==b.version)throw Error('草稿已更改，请刷新后继续。')
      t.draft=b.text;return {version:++t.version}
    })
    if(path==='agentFavorite')return update(h=>{h.chats.find(t=>t.chat===b.chat).favorite=b.favorite})
    if(path==='agentMemory')return update(h=>{
      h.focus=b.clear?'':b.focus;h.style=b.clear?'guide':b.style
      if(b.clear){h.current='';h.cleared=Date.now()}
    })
    if(path==='agentSend'){
      const {mode,level,course,unit,poemTerm,poemIndex}=b
      const teaching=mode?{mode,level,course,unit,poemTerm,poemIndex}:null
      const ref=b.scan?g.scans.find(t=>t.request===b.scan)?.records[b.index]:b.sheet?g.papers.find(t=>t.id===b.sheet)?.items[b.index]:null
      const history=thread?.messages??[]
      const recent=history.slice(-6)
      if(mode==='reading'&&history.length>6)recent.splice(0,1,history[1])
      const r=await infer(path,{...teaching,text:b.text,focus:[{guide:'逐步提示',example:'多举例子',challenge:'提高难度'}[g.style],g.focus].join(' '),
        reference:ref?.prompt,context:recent.map(({role,text})=>({role,text}))})
      return update(h=>{
        const chat=b.chat||crypto.randomUUID()
        const t=h.chats.find(x=>x.chat===chat)||{chat,messages:[],version:0}
        t.messages.push({id:b.request,role:'user',text:b.text},{id:crypto.randomUUID(),role:'assistant',text:r.answer})
        t.draft='';t.version++;t.teaching=teaching
        h.chats=[t,...h.chats.filter(v=>v.chat!==chat)];h.current=chat
        if(!b.chat){h.draft='';h.version++}
        if(r.miss&&history.length&&!ref)h.entries.push({...r.miss,answer:b.text,ref:b.request,index:0,revision:0,part:'dialogue',mode:'dialogue',status:'miss',day:day(),observation:''})
        return {chat,collected:r.miss&&history.length&&!ref?r.miss.subject:''}
      })
    }
    if(path==='agentStatus')return {status:'completed',seq:1,delta:''}
    if(path==='agentNotebook')return {...book(),grade:context().grade}
    if(path==='agentScan'){
      if(!b.confirmed||!store.data.photo)throw Error('请在学习中心开启拍题并确认选区。')
      const repeat=g.scans.find(s=>s.image===b.image&&s.source===b.source)
      if(repeat)return {...repeat,reused:true}
      const {frames,...scan}=b
      const result=await infer(path,{...scan,...(frames?{frameCount:frames.length}:{})})
      await update(h=>{
        h.scans.push({...result,image:b.image,source:b.source,...(frames?{frames}:{}),at:Date.now()})
        result.records.forEach((r,index)=>{
          if(!['miss','pending'].includes(r.status)||h.entries.some(x=>x.signature===r.signature&&x.subject===r.subject))return
          h.entries.push({...r,index,revision:0,day:day(),mode:'scan',part:'scan',ref:result.request,observation:r.proof||''})
        })
      })
      return result
    }
    if(path==='agentSelfCheck')return update(h=>{
      const r=h.entries.find(e=>e.ref===b.ref&&e.index===b.index&&e.revision===b.revision)
      if(!r)throw Error('记录已经更新，请刷新。')
      r.status=b.verdict;r.ruling={reason:b.reason,verdict:b.verdict};r.revision++
      const scan=h.scans.find(s=>s.request===r.ref)
      if(scan)scan.records[b.index].ruling=r.ruling
    })
    if(path==='agentPet')return update((h,d)=>{
      const cost=server.goods[b.product]?.cost
      if(!cost||d.wallets.reduce((total,v)=>total+v.delta,0)<cost)throw Error('学习豆不足。')
      const old=d.wallets.find(w=>w.product===b.product)
      if(old&&['bed','hut','wave'].includes(b.product))throw Error('已经拥有了。')
      if(old){old.delta-=cost;old.quantity++}
      else d.wallets.push({product:b.product,delta:-cost,quantity:1,student:actor})
    })
    if(path==='deviceDay')return {paper:latestFor(g,b.mode||'daily'),tracks:book().tracks}
    if(path==='agentSheetQuiz'){
      const grade=context().grade,mode=b.mode,automatic=b.automatic===true
      if(!grade||!['daily','mid','final'].includes(mode))throw Error('请先选择年级和练习类型。')
      async function generate(){
        const active=latestFor(group(),mode)
        if(active)return active
        if(grade!==context().grade)throw Error('年级已切换，请重新出题。')
        await store.assertCurrent()
        const {automatic:skip,...intent}=b
        if(automatic){
          if(mode!=='daily'||!ai()||access.error||!navigator.locks||
             (access.mode!=='personal'&&!server.period)||!await store.claimDaily(dailyMode(),day()))return null
        }
        const r=await infer(path,intent)
        return store.update(d=>{
          const h=forGrade(d,grade)
          const existing=latestFor(h,mode)
          if(existing)return existing
          const paper={id:crypto.randomUUID(),mode,items:r.items,index:0,answers:[],at:Date.now()}
          h.papers.push(paper)
          return paper
        })
      }
      return navigator.locks?navigator.locks.request('ai-quiz/'+actor+'/'+mode,generate):generate()
    }
    if(path==='deviceAnswer')return update((h,d)=>{
      const paper=h.papers.find(x=>x.id===b.sheet)
      if(!paper||paper.id!==b.sheet||paper.index!==b.index||paper.done)throw Error('请重新打开今天的练习。')
      const item=paper.items[b.index]
      if(b.help){item.help=true;return paper}
      const correct=b.choice===item.answer
      const previous=notebook(h,server.goal).tracks.find(t=>courseKey(t)===courseKey(item))
      if(!correct||previous)h.entries.push({...item,answer:item.options[b.choice]||'暂时不会',key:item.options[item.answer],index:b.index,
        observation:'',status:correct?'pass':'miss',mode:'quiz',part:'quiz',ref:paper.id,day:day(),revision:0})
      paper.answers.push({correct,choice:b.choice})
      if(++paper.index===paper.items.length){
        paper.done=true
        d.wallets.push({student:actor,product:'reward',delta:20,quantity:1})
      }
      return paper
    })
    throw Error('本机模式不支持该操作。')
  }
  return {actor,call,decorate}
}
