import {reminders,requirePayment} from './reminder.mjs'
import {createQuiz,quizAgenda,updateRegion} from './quiz-run.mjs'
import {prepareVariants} from './variant-run.mjs'
import {credit} from './award.mjs'
import {subjectFor} from './scan.mjs'
import {hash,id} from '../db.mjs'
import {check,uuid} from '../validation.mjs'
import {localDay} from '../tutor/policy.mjs'
import {sheetLock} from '../study/exam-guard.mjs'
import {skills,bands,forGrade} from './math-bank.mjs'
import {partState,reasonFor} from './transfer.mjs'
import {stock,dailyPool,policy,select,outline,interpret,pair,todayPlan,prepareDays} from './paper-plan.mjs'
import {ask,charge,gradeJob,readGrade,inspect,remaining,createJob} from './paper-ai.mjs'

const lookup=async(q,c,key)=>{
  const r=await q.one('SELECT * FROM family_sheets WHERE space=$1 AND student=$2 AND id=$3 AND grade=$4 FOR UPDATE',...pair(c),uuid(key),c.grade)
  check(r&&r.state!=='void',404,'没有找到这份练习，可能已撤题。')
  return r
}
function safe(item){
  return {title:skills[item.skill]??item.title,subject:item.subject??'数学',choice:!!item.choice,...(item.origin?{verified:true}:{}),...(item.quiz?{quiz:true,fromChat:item.fromChat,quizRole:item.quizRole}:{}),band:bands[item.level],prompt:item.prompt,level:item.level}
}
function feedback(t,a){
  return {...safe(t),answer:t.answer,why:t.why,value:a.value,work:a.work,correct:a.correct,help:a.help,
    review:a.review,process:a.process,unsure:a.unsure,status:partState(a,'result'),decision:a.rulings?.result?.reason,steps:a.rulings?.steps}
}
function view(r){
  const p=r.snapshot,done=r.state==='done',i=p.index,t=p.items[i],a=p.answers[i]??{}
  const out={sheet:r.id,version:r.version,index:i,state:r.state,formal:r.formal,...p.outline,reviewMode:p.target?.mode,showSteps:!!(p.targets?.[i]??p.target)?.code.endsWith('.steps')}
  if(done){
    const graded=p.items.map((item,n)=>feedback(item,p.answers[n]))
    return {...out,graded,score:graded.filter(x=>x.correct).length*10}
  }
  if(r.state==='paused')return out
  return {...out,item:safe(t),value:a.value??'',work:a.work??'',help:a.help?t.hint:null,
    last:!r.formal&&i>0?feedback(p.items[i-1],p.answers[i-1]):null,
    saved:p.answers.map(a=>!!a?.value)}
}
function field(x,max){
  check(typeof x==='string'&&x.length<=max,422,'请检查填入的内容。')
  return x
}
function answerOf(b){
  return {value:field(b.value??'',32).normalize('NFKC').replaceAll('−','-').trim(),work:field(b.work??'',260).trim()}
}
function mark(item,a,now){
  a={value:'',work:'',...a}
  const valid=item.choice?/^[ABC]$/.test(a.value):/^[+-]?\d+(?:\.0+)?$/.test(a.value)
  check(valid||a.value==='',422,item.choice?'请选择 A、B 或 C。':'答案栏只填整数，过程写在下面。')
  return {...a,marked:true,at:now,correct:valid&&(item.choice?a.value:Number(a.value))===item.answer}
}
async function plan(q,c,b){
  const {by,list,recall}=await stock(q,c)
  const rules=await policy(q,c)
  check(!rules.rest,403,'今天已暂停安排新题，仍可以查看原卷。')
  const today=localDay(c.now)
  if(b.ticket!=null){
    const x=recall.offer
    check(x&&b.ticket===x.ticket&&(await todayPlan(q,c)).daily.ticket===b.ticket,409,'复习安排已更新，请重新查看。')
    const items=recall.pack.map(v=>({...v.item,subject:v.item.subject??subjectFor(v.target.code)}))
    const targets=recall.pack.map(v=>v.target),key=hash(JSON.stringify([x.ticket,items]))
    const spec={mode:items.length===1?'one':'mini',count:items.length,skill:items.length===1?x.item.skill:'',hard:false}
    return {spec,items,targets,target:x.target,public:{...outline(spec,items),key,ticket:x.ticket,review:x.target.mode,
      reason:targets.map(reasonFor).join(' '),requested:items.length,ok:true,available:items.length}}
  }
  check(!c.solo,409,'请从错题本安排的到期小卷开始。')
  check(forGrade(c.grade).length,403,'当前年级请从错题本复练。')
  const last=await q.one(`SELECT topic FROM family_tutor_calls WHERE space=$1 AND student=$2 AND grade=$3 AND state='completed'
    AND topic IS NOT NULL ORDER BY created DESC LIMIT 1`,...pair(c),c.grade)
  const recent={'数学 · 数轴与绝对值':'distance','数学 · 方程':'equation','数学 · 数量与余数':'groups','数学 · 数量关系':'relation'}[last?.topic]
  const spec=b.text?interpret(field(b.text,200),c.grade,last?recent:list.flatMap(r=>r.snapshot.items).filter(t=>forGrade(c.grade).includes(t.skill)).at(-1)?.skill):
    {mode:b.mode,count:b.count,skill:b.skill??'',hard:b.hard===true}
  check(['one','mini','exam'].includes(spec.mode)&&Number.isInteger(spec.count)&&(spec.mode==='one'?spec.count===1:
    spec.mode==='exam'?spec.count===8:spec.count>=2&&spec.count<=5),422,'请选择练习形式和题数。')
  check(!spec.skill||forGrade(c.grade).includes(spec.skill),422,'请重新选择考点。')
  if(b.auto===true)spec.auto=true
  const items=select(dailyPool(by,recall,!spec.auto),spec,c.actor+today)
  const key=hash(JSON.stringify([c.space,c.actor,c.grade,today,spec,items]))
  const ok=items.length===spec.count
  const available=items.length
  const scope=by.filter(x=>!spec.skill||x.skill===spec.skill)
  const weak=scope.find(t=>t.reteach)||scope.find(t=>t.errors)
  const reason=!ok?'符合要求的未见题只有 '+available+' 道。已排除已掌握、等待复测、用过的结构和复测保留题。可改选考点或减少题数。':
    spec.hard?'本卷只选综合和挑战题，需要多步推理。':weak?.reteach?
    skills[weak.skill]+'连续失分。这次换个情境，先把关键一步想清楚。':
    weak?'优先练习上次失分的'+skills[weak.skill]+'，再试新的情境。':'根据本年级和已做过的题，优先选择没有见过的解法。'
  return {spec,items,public:{...outline(spec,items),auto:spec.auto,ok,available,key,reason,requested:spec.count}}
}
const save=async(q,r)=>{
  r.version++
  await q.run('UPDATE family_sheets SET version=$4,state=$5,snapshot=$6,ended=$7 WHERE space=$1 AND student=$2 AND id=$3',
    r.space,r.student,r.id,r.version,r.state,JSON.stringify(r.snapshot),r.ended??null)
}
export function sheets(db,now,{send,quota,reserve}={}){
  const enabled=typeof send==='function'&&!!quota
  const readQuota=async()=>{if(enabled)try{return await quota.read()}catch{}return null}
  const locks=async sid=>db.tx(async q=>{
    const s=await q.one('SELECT actor,space FROM sessions WHERE digest=$1 AND expires>$2',hash(sid),now())
    return !!s&&!!await sheetLock(q,s)
  })
  async function run(key,b,scope){
    const tx=fn=>db.tx(async q=>{
      const {c}=await scope(q)
      check(c.grade>=1&&c.grade<=9,403)
      const lock=await sheetLock(q,c)
      const retry=lock&&key==='agentSheetStart'&&await q.one('SELECT 1 FROM family_sheet_receipts WHERE space=$1 AND student=$2 AND sheet=$3 AND request=$4',...pair(c),lock,uuid(b.request))
      check(!lock||retry||key==='agentSheetPlan'||key==='agentSheetDay'||lock===b.sheet&&['agentSheetView','agentSheetAnswer','agentSheetDraft','agentSheetFinish'].includes(key),
        423,'正式卷尚未交卷，暂时只可作答。')
      return fn(q,c,lock)
    })
    if(key==='agentSheetReminder'||key==='agentSheetQuiz'&&b.reminder===true){
      check((key==='agentSheetQuiz')===(b.action==='generate'),422)
      return reminders({db,tx,readQuota,send,reserve},b)
    }
    if(key==='agentSheetRegion')return tx((q,c)=>updateRegion(q,c,b))
    if(key==='agentSheetQuiz'){
      const {confirmed,billing,...input}=b
      if(input.localPack!==true)await tx((q,c)=>{if(c.practice)requirePayment(c,b)})
      const sheet=await createQuiz({db,tx,readQuota,send,reserve},input)
      return tx(async(q,c)=>view(await lookup(q,c,sheet)))
    }
    if(key==='agentSheetPlan'||key==='agentSheetDay'){
      const read=()=>tx(async(q,c,lock)=>{
        if(lock)return {current:lock,formal:true,ai:enabled&&(await policy(q,c)).cloud}
        const p=await todayPlan(q,c,enabled)
        return {...p,...(c.practice?{manualSupply:true}:{}),supply:await supplyState(q,c),...(key==='agentSheetDay'?{quiz:await quizAgenda(q,c,!!send)}:{})}
      })
      const p=await read()
      if(key==='agentSheetDay'||!p.needsVariants||!send||(!enabled&&!reserve))return p
      if(p.manualSupply){
        if(b.confirmed!==true)return p
        await tx((q,c)=>requirePayment(c,b))
      }
      const variantStatus=await prepareVariants({db,tx,readQuota,send,reserve})
      return {...await read(),variantStatus}
    }
    if(key==='agentSheetPreview')return tx(async(q,c)=>(await plan(q,c,b)).public)
    if(key==='agentSheetView')return tx(async(q,c)=>view(await lookup(q,c,b.sheet)))
    if(key==='agentSheetFill')return fill(tx,b)
    check(['agentSheetStart','agentSheetResume','agentSheetDraft','agentSheetAnswer','agentSheetHelp','agentSheetPause','agentSheetFinish'].includes(key),404)
    const request=uuid(b.request),signature=hash(JSON.stringify([key,b]))
    const canMark=key==='agentSheetAnswer'||key==='agentSheetFinish'
    const needsAI=canMark&&enabled&&await tx(async(q,c)=>{
      const r=await lookup(q,c,b.sheet)
      return r.state==='open'&&(key==='agentSheetFinish'||!r.formal)&&
        ((typeof b.work==='string'&&b.work.trim())||key==='agentSheetFinish'&&r.snapshot.answers.some(a=>a?.work))&&(await policy(q,c)).cloud
    })
    const rule=needsAI?await readQuota():null
    const out=await tx(async(q,c)=>{
      const args=pair(c)
      const seen=await q.one('SELECT * FROM family_sheet_receipts WHERE space=$1 AND student=$2 AND request=$3',...args,request)
      if(seen){
        check(seen.signature===signature,409,'提交内容发生变化，请刷新。')
        return {result:view(await lookup(q,c,seen.sheet))}
      }
      const active=await q.one("SELECT id FROM family_sheets WHERE space=$1 AND student=$2 AND state='open'",...args)
      let r,job,grades=[]
      if(key==='agentSheetStart'){
        check(!active,409,'另一台设备已有练习，请先继续或暂停。')
        const p=await plan(q,c,b)
        check(p.public.ok&&b.key===p.public.key,409,'题库或进度已更新，请重新预览。')
        const formal=p.spec.mode==='exam'||p.target?.mode==='retest'
        check(!await q.one("SELECT 1 FROM family_tutor_calls WHERE space=$1 AND student=$2 AND state='running' AND created>$3",...args,c.now-120000)||!formal,409,'请先等老师回复完成。')
        const snapshot={target:p.target,targets:p.targets,outline:outline(p.spec,p.items),items:p.items,index:0,answers:p.items.map(()=>({}))}
        r=await q.one(`INSERT INTO family_sheets(space,student,id,grade,today,opened,state,formal,snapshot)
            VALUES($1,$2,$3,$4,$5,$6,'open',$7,$8) RETURNING *`,...args,id(),c.grade,localDay(c.now),c.now,formal,JSON.stringify(snapshot))
      }else{
        r=await lookup(q,c,b.sheet)
        check(b.version===r.version,409,'进度已变化，请重新载入。')
        const p=r.snapshot,i=p.index,t=p.items[i]
        if(b.unsure===true)check(key==='agentSheetAnswer'&&!r.formal&&t&&!b.skip,422,'独立考试中不能直接记为不会。')
        if(key==='agentSheetResume'){
          check(!active&&r.state==='paused',409,'请先暂停当前练习。')
          r.state='open'
        }else{
          check(r.state==='open'&&active?.id===r.id&&i===b.index,409,'请从当前题继续。')
          const a=p.answers[i]={...p.answers[i],...answerOf(b)}
          if(key==='agentSheetHelp'){
            check(!r.formal,423,'交卷后才可查看提示。')
            a.help=true
          }else if(key==='agentSheetPause'){
            check(!r.formal,423,'正式卷保存进度，交卷前仍处于考试中。')
            r.state='paused'
          }else if(key==='agentSheetAnswer'&&r.formal){
            check(Number.isInteger(b.next)&&b.next>=0&&b.next<p.items.length,422)
            mark(t,a,c.now)
            p.index=b.next
          }else if(canMark){
            if(r.formal){
              check(key==='agentSheetFinish'&&b.confirm===true,422,'请确认交卷。')
              p.answers=p.items.map((item,n)=>mark(item,p.answers[n],c.now))
            }else{
              if(b.unsure===true){
                check(!a.value,422,'请提交所选答案或清空后再记为不会。')
                a.unsure=true
              }
              check(key==='agentSheetAnswer'&&(a.value||b.skip===true||a.unsure),422,'请填写答案，或选择不会或跳过。')
              p.answers[i]=mark(t,a,c.now)
            }
            if((p.targets?.[i]??p.target)?.code.endsWith('.steps')&&p.answers[i].value)check(p.answers[i].work,422,'这次练习的是步骤，请写下你的思路。')
            const {goal}=await q.one('SELECT goal FROM family_mastery_rule WHERE singleton=1')
            for(const a of p.answers)if(a.marked&&!a.goal)a.goal=goal
            if(r.formal||i===p.items.length-1){r.state='done';r.ended=c.now}
            else p.index++
            grades=p.answers.flatMap((a,n)=>!p.items[n].choice&&a.value&&a.work&&(r.formal||n===i)?[{a,n,q:p.items[n]}]:[])
            if(grades.length){
              const allowed=(await policy(q,c)).cloud
              if(rule&&allowed){
                try{job=await charge(q,c,rule,gradeJob(grades),r.id)}catch(e){if(!e.status)throw e}
              }
              for(const {a} of grades)a.review=job?'批改中':!allowed?'本次未启用豆包过程批改':'额度或模型暂不可用，过程待复核'
            }
          }
        }
        await save(q,r)
        if(r.state==='done'&&r.snapshot.target?.mode==='retest'&&!r.snapshot.target.code.endsWith('.steps'))await credit(q,c,r.id)
      }
      await q.run('INSERT INTO family_sheet_receipts VALUES($1,$2,$3,$4,$5)',...args,request,signature,r.id)
      return {result:view(r),job,indices:grades.map(x=>x.n)}
    })
    if(!out.job)return out.result
    const reply=await ask(db,send,out.job)
    return tx(async(q,c)=>{
      const r=await lookup(q,c,out.result.sheet)
      const allowed=(await policy(q,c)).cloud
      for(const n of out.indices){
        const a=r.snapshot.answers[n]
        if(a.review!=='批改中'||a.rulings?.steps)continue
        a.process=allowed&&reply?readGrade(reply,n,a.work):null
        a.review=a.process?'豆包过程分':'解题过程待复核，未计分'
      }
      await save(q,r)
      if(r.state==='done'&&r.snapshot.target?.mode==='retest')await credit(q,c,r.id)
      return view(r)
    })
  }

  async function supplyState(q,c){
    const rows=await q.all(`SELECT skill,state FROM family_fill WHERE space=$1 AND student=$2 AND today=$3`,...pair(c),localDay(c.now))
    return Object.fromEntries(forGrade(c.grade).map(k=>[k,rows.filter(r=>r.skill===k).map(r=>r.state)]))
  }
  async function fill(tx,b){
    const ref=uuid(b.request),rule=await readQuota()
    check(enabled&&rule,503,'额度服务或模型不可用，先用本机库存。')
    const run=await tx(async(q,c)=>{
      const skill=b.skill
      check((await policy(q,c)).cloud&&forGrade(c.grade).includes(skill))
      const status=(await supplyState(q,c))[skill]
      const prior=await q.one('SELECT state FROM family_fill WHERE space=$1 AND student=$2 AND request=$3',...pair(c),ref)
      if(prior)return prior
      check(status.length<2&&!status.includes('pending'),429,'今天已申请过补题，请等家长复核。')
      const {by,list}=await stock(q,c)
      const topic=by.find(x=>x.skill===skill)
      check(topic.needs,409,'可用题暂时充足。')
      const earlier=await q.all("SELECT details FROM family_fill WHERE space=$1 AND student=$2 AND state IN ('review','checked')",...pair(c))
      const marked=new Set([...list.flatMap(x=>x.snapshot.items),...topic.pool,...earlier.flatMap(x=>x.details.valid)].map(t=>t.shape))
      const allowed=remaining(skill,marked).slice(0,4)
      check(allowed.length,409,'已没有未使用的验题模板，请等待新题。')
      const job=await charge(q,c,rule,createJob(skill,allowed),ref)
      await q.run("INSERT INTO family_fill VALUES($1,$2,$3,$4,$5,$6,'pending','{}')",...pair(c),ref,localDay(c.now),skill,c.now)
      return {job,allowed,skill}
    })
    if(!run.job)return run
    const items=await ask(db,send,run.job)
    return tx(async(q,c)=>{
      const valid=[],rejected=[]
      if((await policy(q,c)).cloud&&forGrade(c.grade).includes(run.skill)){
        for(const item of (items??[]).slice(0,4)){
          const t=inspect(run.skill,c.grade,item,run.allowed)
          if(t&&!valid.some(x=>x.shape===t.shape))valid.push({...t,batch:ref})
          else rejected.push('模板重复、参数或独立验算不通过')
        }
      }
      const state=valid.length?'review':'rejected'
      if(!valid.length&&!rejected.length)rejected.push('授权变化、模型异常或无有效题')
      await q.run('UPDATE family_fill SET state=$4,details=$5 WHERE space=$1 AND student=$2 AND request=$3',...pair(c),ref,state,JSON.stringify({valid,rejected}))
      return {state,count:valid.length}
    })
  }
  return {run,locks,tick:()=>prepareDays(db,now())}
}
