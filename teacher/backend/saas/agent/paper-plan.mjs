import {scanLog,subjectFor} from './scan.mjs'
import {groupAttempts} from '../attempts.mjs'
import {paperLog,replay,homeworkLog,reasonFor} from './transfer.mjs'
import {pointOf,pointName} from './transfer-bank.mjs'
import {day,hash} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'
import {rollout} from '../study/rollout.mjs'
import {protectedWork} from '../study/exam-guard.mjs'
import {seats} from '../seats.mjs'
import {skills,bank,adaptive,forGrade,bands} from './math-bank.mjs'
import {check} from '../validation.mjs'

export const pair=c=>[c.space,c.actor]
export async function policy(q,c){
  const key=pair(c),today=localDay(c.now)
  const locked=await q.one('SELECT * FROM family_agents WHERE space=$1 AND student=$2',...key)
  const paused=(await q.one('SELECT paused FROM study_preferences WHERE space=$1 AND student=$2',...key))?.paused
  let live=true,cloud=false,skip=false,minutes=15
  if(q.examGuard){
    const {config}=await rollout(q)
    live=config.stage==='live'&&(!config.spaces||config.spaces.includes(c.space))
    cloud=live&&config.cloud
    skip=!!await q.one(`SELECT 1 FROM study.coaching WHERE space=$1 AND student=$2 AND local_day=$3 AND kind='notice' AND state->>'skip'='true'
      UNION ALL SELECT 1 FROM tutor.daily WHERE space=$1 AND student=$2 AND local_day=$3 AND skipped`,...key,today)
    minutes=(await q.one('SELECT preferences FROM study.plans WHERE space=$1 AND student=$2 AND grade=$3',...key,c.grade))?.preferences?.minutes??minutes
  }
  return {quiz:!!(locked?.enabled&&locked.quiz_ok&&cloud&&!paused&&!skip),scanRevision:locked?.scan_revision,scan:!!(locked?.enabled&&locked.scan_ok&&cloud&&!paused&&!skip),rest:!!paused||!live||skip,minutes,cloud:!!(locked?.enabled&&locked.paper_ai&&cloud&&!paused&&!skip)}
}
async function obligations(q,c,today){
  const key=pair(c),row=await q.one(`SELECT count(*) AS total,
    count(*) FILTER (WHERE EXISTS(SELECT 1 FROM jsonb_each(a.progress) p WHERE (p.value->>'due')::bigint<=$3 AND NOT coalesce((p.value->>'verified')::boolean,false))) AS due
    FROM assignments a WHERE a.space=$1 AND a.student=$2 AND (a.grade_snapshot=$4 OR a.grade_snapshot IS NULL)
    AND (a.completed IS NULL OR EXISTS (SELECT 1 FROM jsonb_each(a.progress) j WHERE (j.value->>'due')::bigint<=$3 AND NOT coalesce((j.value->>'verified')::boolean,false)))`,...key,c.now,c.grade)
  let assigned=Number(row.total),due=Number(row.due),taken=false
  if(q.examGuard){
    const claimed=await q.one(`SELECT 1 FROM study.coaching WHERE space=$1 AND student=$2 AND local_day=$3 AND kind='agenda'
      UNION ALL SELECT 1 FROM study.papers WHERE space=$1 AND student=$2 AND local_day=$3
      UNION ALL SELECT 1 FROM tutor.daily WHERE space=$1 AND student=$2 AND local_day=$3 AND task IS NOT NULL
      UNION ALL SELECT 1 FROM study.exam_days WHERE space=$1 AND student=$2 AND local_day=$3`,...key,today)
    taken=!!claimed
    assigned+=Number((await q.one(`SELECT count(*) AS total FROM reader_jobs WHERE space=$1 AND student=$2 AND submitted IS NULL AND cancelled IS NULL AND scheduled<=$3 AND grade=$4`,...key,today,c.grade)).total)
  }
  return {assigned,due,taken}
}
export async function stock(q,c){
  const args=[...pair(c),c.grade]
  const list=await q.all(`SELECT * FROM family_sheets WHERE space=$1 AND student=$2 AND grade=$3 ORDER BY opened,id`,...args)
  // Existing homework can influence which skill comes first, but cannot promote
  // an unseen-paper level or transfer private homework text into a model call.
  const assignments=await q.all(`SELECT a.id,x.key AS num,u.content->'questions'->(x.key::int)->>'skill' AS skill,
    u.content->'questions'->(x.key::int)->>'prompt' AS prompt,
    (SELECT jsonb_agg(e.entry ORDER BY e.seq) FROM evidence e WHERE (e.space,e.student,e.task)=(a.space,a.student,a.id)
       AND e.question=x.key::int AND e.entry->>'repeat'='false') AS history FROM assignments a
    JOIN bundles u ON (u.space,u.id)=(a.space,a.bundle) CROSS JOIN LATERAL jsonb_each(a.progress) x
    WHERE a.space=$1 AND a.student=$2 AND a.grade_snapshot=$3 AND u.content->>'subject'='数学'
      AND x.key~'^[0-9]+$' AND x.value->>'trouble'='true' AND coalesce(x.value->>'verified','false')<>'true'
      AND a.created>coalesce((SELECT cleared FROM family_tutor_profile WHERE space=$1 AND student=$2 AND grade=$3),0)`,...args)
  const source=assignments.flatMap(({history,...row})=>{
    const first=groupAttempts(history??[]).find(e=>e.action==='submit'&&e.result==='incorrect')
    return first?[{...row,at:first.at,help:first.assisted,goal:first.practiceGoal??2}]:[]
  })
  const match={distance:/数轴|绝对值|距离/,equation:/方程|移项|合并同类项/,groups:/余数|分组/,relation:/数量关系|和差|平均数|行程/}
  const cleared=Number((await q.one('SELECT cleared FROM family_tutor_profile WHERE space=$1 AND student=$2 AND grade=$3',...args))?.cleared??0)
  const log=paperLog(list)
  const scans=await q.all("SELECT request,created,records FROM family_scans WHERE space=$1 AND student=$2 AND grade=$3 AND state='done' ORDER BY created,request",...args)
  log.rows.push(...scanLog(scans))
  const {goal}=await q.one('SELECT goal FROM family_mastery_rule WHERE singleton=1')
  const awards=await q.all('SELECT point FROM family_mastery_award WHERE space=$1 AND student=$2 AND grade=$3',...args)
  const cards=await q.all(`SELECT request,card_mark FROM family_tutor_calls WHERE space=$1 AND student=$2
    AND grade=$3 AND card_mark IS NOT NULL ORDER BY created,request`,...args)
  let seenSample=false
  for(const {request,card_mark:m} of cards){
    const part=m.dialogue?'dialogue':'card'
    log.rows.push({...m,goal:m.goal??2,id:request,ref:request,index:0,name:m.name||pointName(m.code),part,mode:part,
      fresh:!!m.dialogue||!seenSample,subject:m.subject||'数学',status:m.ruling?.verdict??(m.correct?'pass':'miss'),
      observation:m.dialogue?(m.unsure?'这道题还没想出来。':''):'来自对话中的随堂题。',revision:m.ruling?.revision??0})
    if(!m.dialogue)seenSample=true
  }
  log.rows=log.rows.filter(e=>e.at>cleared)
  const seen=new Set(),events=[]
  for(const row of list){
    const {items,answers}=row.snapshot
    for(const [i,t] of items.entries()){
      const a=answers[i]
      const fresh=!seen.has(t.shape)
      seen.add(t.shape)
      if(row.state!=='void'&&a?.marked&&a.value&&a.at>cleared&&a.rulings?.result?.verdict!=='pending')events.push({...t,correct:a.correct,help:!!a.help,fresh,at:a.at})
    }
  }
  events.sort((a,b)=>a.at-b.at)
  const approved=(await q.all(`SELECT * FROM family_fill WHERE space=$1 AND student=$2 AND state='checked'`,...pair(c)))
    .flatMap(r=>r.details.valid).filter(x=>x.grade===c.grade&&x.revision===1)
  const by=forGrade(c.grade).map(skill=>{
    const unique=new Set(),materials=new Set()
    const all=bank.concat(approved).filter(t=>{
      if(t.skill!==skill||t.grade!==c.grade||unique.has(t.shape)||materials.has(t.material)||seen.has(t.shape))return false
      unique.add(t.shape);materials.add(t.material);return true
    })
    const levels=adaptive(skill,events)
    const unfinished=source.filter(s=>match[skill].test(s.skill??'')).length
    levels.errors+=Math.min(2,unfinished)
    const pool=all.filter(t=>!t.reserved)
    return {skill,...levels,pool,available:pool.length,held:all.length-pool.length,needs:pool.length<4||all.length-pool.length<2}
  })
  const hasQuiz=log.rows.some(e=>e.quiz||e.part==='dialogue')
  const verified=scans.length||hasQuiz?(await q.all(`SELECT valid FROM family_variant_runs
    WHERE space=$1 AND student=$2 AND grade=$3 AND state='ready' ORDER BY today`,...args))
    .flatMap(r=>r.valid).filter(t=>t.source==='doubao-verified-v1'&&t.revision===1):[]
  const recall=replay({...c,goal},log,homeworkLog(source,c.grade),by.flatMap(x=>x.pool),verified)
  for(const track of recall.tracks){
    track.subject=log.rows.find(e=>e.code===track.code)?.subject??subjectFor(track.code)
    track.awarded=awards.some(a=>a.point===track.code.split('.')[0])
  }
  return {list,by,events,recall,goal,verified,hasScans:hasQuiz||log.rows.some(e=>e.part==='scan')}
}
export function dailyPool(by,recall,manual=false){
  const hidden=manual?new Set(recall.tracks.filter(t=>['waiting','retest','mastered'].includes(t.phase)).map(t=>t.code.split('.')[0])):recall.blocked
  return by.map(x=>({...x,pool:x.pool.filter(t=>!hidden.has(pointOf(t)))}))
}
export function select(by,spec,seed){
  const all=by.filter(x=>!spec.skill||spec.skill===x.skill)
  const queues=all.map(x=>{
    const target=spec.hard?4:x.level
    const distance=t=>Math.abs(t.level-target)
    const pool=x.pool.filter(t=>!spec.hard||t.level>=3)
      .sort((a,b)=>distance(a)-distance(b)||hash(seed+a.id).localeCompare(hash(seed+b.id)))
    return {pool,x}
  }).sort((a,b)=>Number(b.x.reteach)-Number(a.x.reteach)||b.x.errors-a.x.errors||a.x.seen-b.x.seen)
  const items=[]
  while(items.length<spec.count&&queues.some(v=>v.pool.length)){
    for(const {pool} of queues){
      if(items.length===spec.count||!pool.length)continue
      const last=items.length===spec.count-1
      const challenge=last&&spec.count>=3&&!items.some(t=>t.level>=3)?pool.findIndex(t=>t.level===3):-1
      items.push(pool.splice(Math.max(0,challenge),1)[0])
    }
  }
  return items
}
export function interpret(raw,grade,last=''){
  const msg=String(raw).slice(0,200)
  check(!/语文|英语|英文|阅读|作文|几何|函数|物理|单词/.test(msg),422,'目前智能卷只支持本年级试点数学考点。其他内容可以直接问老师。')
  let skill=/数轴|绝对值|距离/.test(msg)?'distance':/方程|移项/.test(msg)?'equation':
    /余数|分组/.test(msg)?'groups':/数量关系|和差/.test(msg)?'relation':''
  if(!skill&&/刚才|刚刚|刚学|同类/.test(msg))skill=last
  check(skill||!(/刚才|刚刚|刚学|同类/.test(msg)),422,'还不确定你刚才学的考点，请先选一个。')
  check(!skill||forGrade(grade).includes(skill),422,'这个考点暂未在当前年级开放。')
  const number=msg.match(/([一二两三四五六七八九十]|\d+)\s*道?(?:难一点的|综合|挑战|难|数学|简单的)?题/)
  const n=number?Number(number[1])||'一二三四五六七八九十'.indexOf(number[1].replace('两','二'))+1:null
  const mode=/整[套卷]|正式|考试|模拟考|大卷|一套|试卷|难卷/.test(msg)?'exam':n===1||/单题|只问一/.test(msg)?'one':'mini'
  check(n===null||(n>=1&&(mode==='exam'?n===8:n<=5)),422,'小卷可选 1 至 5 题，正式卷固定 8 题。')
  return {mode,count:n??(mode==='exam'?8:/十分钟|10分钟/.test(msg)?3:4),skill,hard:/难|挑战|提高/.test(msg)}
}
export function outline(spec,items){
  const structure=[...new Set(items.map(t=>t.skill))].map(k=>({name:skills[k]??items.find(t=>t.skill===k)?.title,count:items.filter(t=>t.skill===k).length}))
  return {count:items.length,mode:spec.mode,skill:spec.skill,hard:spec.hard,points:items.length*10,
    minutes:spec.mode==='exam'?35:Math.ceil(items.length*3.2),structure,
    levels:bands.slice(1).map((name,i)=>({name,count:items.filter(t=>t.level===i+1).length})).filter(x=>x.count)}
}
export async function todayPlan(q,c,model=false){
  const today=localDay(c.now),args=[...pair(c),today],rules=await policy(q,c)
  const {list,by,recall,goal,hasScans}=await stock(q,c)
  const current=list.find(r=>r.state==='open')
  const paused=list.filter(r=>r.state==='paused')
  const completed=list.filter(r=>r.state==='done')
  const old=await obligations(q,c,today)
  const [weak]=[...by].sort((a,b)=>b.errors-a.errors||a.seen-b.seen)
  const count=rules.minutes<=10?3:4
  let daily={mode:'mini',count,skill:'',hard:false,auto:true}
  const first=weak?.errors?'先巩固'+skills[weak.skill]+'，再换一个情境试试。':'先看你会做哪些，再试一道综合题。'
  const finished=list.some(r=>r.state==='done'&&!r.snapshot.outline?.quiz&&localDay(r.ended)===today)
  const status=current?'active':paused.length?'resume':rules.rest?'rest':old.assigned?'work':finished||old.taken?'done':'ready'
  let why={active:'上次做到这里，继续就好。',resume:'先完成暂停的练习。',rest:'今天暂停安排新题。',work:old.due?'先完成到期复测和原有作业。':'先做已经布置的作业，今天不额外加量。',done:c.solo?'今天的练习已完成。下次复习时间可以在错题本里查看。':'今日任务已经安排过了，可以自己选择加练。',ready:first}[status]
  const offer=status==='ready'&&recall.offer
  const suggested=offer?recall.pack.map(x=>x.item):status==='ready'?select(dailyPool(by,recall),daily,c.actor+today):[]
  if(offer){
    const count=recall.pack.length
    daily={mode:count===1?'one':'mini',count,ticket:offer.ticket,review:offer.target.mode}
    why=recall.pack.length>1&&offer.target.mode==='retest'?'今天有 '+count+' 个考点到期，一起换题复测。交卷后再看讲解。':recall.pack.length>1?'今天从错题本选了 '+recall.pack.length+' 个薄弱点，各换一道新题。':reasonFor(offer.target)
  }else if(status==='ready'&&recall.tracks.length){
    why=recall.tracks.some(v=>v.gap)?'待复习的考点缺少未见题，先保留进度，不算失分。':
      '已掌握和等待复测的内容先休息，今天只推荐其他题型。'
    if(suggested.length&&suggested.length<count)daily={...daily,count:suggested.length,mode:suggested.length===1?'one':'mini'}
  }
  const hold=status==='ready'&&!offer&&(c.solo||hasScans||!by.length)
  if(hold){
    suggested.length=0
    why=recall.tracks.some(t=>t.gap)?'已保存错题，暂时没有匹配的新题。可以打开错题本看范例和解析。':
      hasScans?'已收好上次的试卷。今天没有到期的复练，可以继续和老师讨论原题。':'把做过的试卷交给老师，我们从真正遇到的问题开始。'
  }
  const needsVariants=status==='ready'&&hasScans&&recall.tracks.some(t=>t.gap)
  const checkedCount=offer?recall.pack.filter(x=>x.item.origin).length:0
  const plan={status,why,daily,hold,goal,needsVariants,checkedCount,assigned:old.assigned,focus:weak?.skill}
  const stored=JSON.stringify({...plan,items:suggested.map(t=>[t.id,t.revision]),refill:by.filter(t=>t.needs).map(t=>t.skill)})
  await q.run(`INSERT INTO family_days VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(space,student,today)
    DO UPDATE SET plan=excluded.plan,grade=excluded.grade WHERE family_days.plan<>excluded.plan OR family_days.grade<>excluded.grade`,
    ...args,c.grade,stored,c.now)
  const label=r=>({id:r.id,at:r.opened,...(c.localFamily?{day:r.today}:{}),index:r.snapshot.index,...r.snapshot.outline})
  return {...plan,canStart:status!=='ready'||suggested.length===daily.count,available:suggested.length,today,ai:rules.cloud&&model,current:current?.id,paused:paused.map(label),completed:completed.slice(-5).reverse().map(label),
    topics:by.map(({pool,...x})=>({...x,name:skills[x.skill],band:bands[x.level]}))}
}
export async function prepareDays(db,now){
  return db.tx(async q=>{
    const rows=await q.all(`SELECT f.space,f.student AS actor,m.grade FROM family_agents f JOIN members m ON m.actor=f.student AND m.space=f.space
      WHERE f.enabled AND m.revoked IS NULL AND (m.grade IN (4,7) OR EXISTS
      (SELECT 1 FROM family_scans s WHERE s.space=f.space AND s.student=f.student AND s.grade=m.grade AND s.state='done') OR EXISTS
      (SELECT 1 FROM family_tutor_calls u WHERE u.space=f.space AND u.student=f.student AND u.grade=m.grade AND u.card_mark->>'dialogue'='true')) AND NOT EXISTS
      (SELECT 1 FROM family_days d WHERE d.space=f.space AND d.student=f.student AND d.today=$1 AND d.grade=m.grade)`,localDay(now))
    let count=0
    for(const c of rows){
      const a=await seats(q,c.space,now)
      if(!a.current||!a.allowed.some(x=>x.actor===c.actor)||await protectedWork(q,c))continue
      await todayPlan(q,{...c,now,solo:a.current.sku==='solo'})
      count++
    }
    return count
  })
}
