import {check,uuid} from '../validation.mjs'
import {hash} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'
import {protectedWork} from '../study/exam-guard.mjs'
import {gradeShelf} from '../study/reading.mjs'
import {pointCodes,pointTypes,readingAudit,firstWriting} from '../study/reading-recall.mjs'
import {credit} from './award.mjs'
import {stock,pair} from './paper-plan.mjs'
import {report,relevant} from './transfer.mjs'

async function readings(q,c){
  if(!q.examGuard)return []
  const rows=await q.all(`SELECT j.job,j.writing,j.book,j.edition,j.submitted,j.lesson_help,${readingAudit}
    FROM reader_jobs j LEFT JOIN assignments a ON (a.space,a.student,a.id)=(j.space,j.student,j.task)
    WHERE j.space=$1 AND j.student=$2 AND j.grade=$3 AND j.submitted IS NOT NULL
      AND j.cancelled IS NULL AND j.writing IS NOT NULL ORDER BY j.submitted`,...pair(c),c.grade)
  return rows.flatMap(j=>{
    const w=j.writing,r=w.rounds?.[0],book=gradeShelf(c.grade).get(j.book)
    if(!r||!book||book.version!==j.edition)return []
    const codes=pointCodes(w),subject=j.book.startsWith('en-')?'英语':'语文'
    const original=firstWriting({...j,lesson_help:false})
    return w.points.map((point,index)=>{
      const ruling=w.rulings?.[index],hit=original?.items?.[index]?.hit
      const status=ruling?.verdict??(typeof hit==='boolean'?hit?'pass':'miss':'pending')
      return {ref:j.job,index,part:'reading',status,at:Number(j.submitted),help:!!j.lesson_help,subject,
        name:subject+' · '+(pointTypes[codes[index]]?.name??'阅读采分点 '+(index+1)),
        mode:'reading',prompt:point.ask||w.prompt,answer:r.answer,key:point.key,why:point.quote,
        observation:r.items?.[index]?.feedback||'这项还需要核对。',revision:ruling?.revision??0,ruling}
    })
  })
}
async function invalidate(q,c){
  const {list,recall}=await stock(q,c)
  for(const row of list){
    const p=row.snapshot
    const targets=p.targets??(p.target?[p.target]:[])
    if(['paused','open'].includes(row.state)&&targets.some((t,i)=>!p.answers[i]?.marked&&!relevant(recall.states.get(t.code),t))){
      await q.run("UPDATE family_sheets SET state='void',version=version+1,ended=$4 WHERE space=$1 AND student=$2 AND id=$3",
        ...pair(c),row.id,c.now)
    }
  }
  await q.run('DELETE FROM family_days WHERE space=$1 AND student=$2 AND today=$3',...pair(c),localDay(c.now))
}
export async function notebook(q,user,key,b){
  check(user.kind==='family'&&user.period&&!user.demo)
  const student=user.owner?uuid(b.student):user.actor
  check(!b.student||b.student===student)
  const member=user.seating.allowed.find(x=>x.actor===student)
  check(member&&await q.one('SELECT 1 FROM family_agents WHERE space=$1 AND student=$2 AND enabled',user.space,student))
  const c={space:user.space,actor:student,grade:member.grade,now:user.now,solo:user.solo}
  const args=pair(c)
  check(user.owner||!await protectedWork(q,c),423,'请先完成独立测评，再查看讲解。')
  const {list,recall,goal}=await stock(q,c)
  if(key==='agentNotebook'&&b.overview===true){
    const today=localDay(c.now)
    const recent=list.filter(r=>r.state==='done'&&Number(r.ended)>0&&localDay(Number(r.ended))>=today-6&&localDay(Number(r.ended))<=today)
    const count=phase=>recall.tracks.filter(t=>!t.pending&&t.phase===phase).length
    return {grade:c.grade,completed:recent.length,practice:count('practice'),waiting:count('waiting'),due:count('retest'),mastered:count('mastered')}
  }
  const reading=await readings(q,c)
  if(key==='agentNotebook'){
    const days=[1,7,30].includes(b.days)?b.days:7
    const rows=recall.rows.concat(reading).filter(x=>!b.subject||b.subject===(x.subject??'数学')).sort((a,b)=>a.at-b.at)
    const tracks=recall.tracks.filter(t=>!b.subject||t.subject===b.subject)
    const checks=recall.checks.filter(x=>tracks.some(t=>t.code===x.code))
    const view=report({rows,tracks,checks},localDay(c.now),days)
    return {...view,math:true,goal,student,grade:c.grade}
  }
  const self=user.solo&&key==='agentSelfCheck'
  check(self||(user.owner?key==='agentRuling':key==='agentDispute'))
  const request=uuid(b.request),ref=uuid(b.ref),{index,part}=b
  check(['reading','card','dialogue','scan','result','steps'].includes(part)&&Number.isInteger(index),422)
  const verdict=user.owner||self?b.verdict:'pending'
  check(!(user.owner||self)||['pass','miss'].includes(verdict),422)
  if(self)check(part==='scan'||part==='dialogue',403,'只能核对自己的原卷或对话练习。')
  const reason=typeof b.reason==='string'?b.reason.trim():''
  check(reason&&reason.length<=160,422,'请写下理由，最多 160 字。')
  const signature=hash(JSON.stringify([user.actor,c.grade,ref,index,part,b.revision,verdict,reason]))
  const old=await q.one('SELECT signature FROM family_rulings WHERE space=$1 AND student=$2 AND request=$3',...args,request)
  if(old){check(signature===old.signature,409);return {ok:true}}
  const e=(part==='reading'?reading:recall.rows).find(x=>x.ref===ref&&x.index===index&&x.part===part)
  check(e&&e.status!=='skip',404,'没有找到这项作答。')
  check(b.revision===e.revision,409,'家长或其他设备已处理，请刷新。')
  check(self||user.owner||e.status==='miss'||(e.status==='pending'&&!e.ruling),409,'这一项已经处理。')
  const revision=e.revision+1
  const ruling={verdict,revision,reason,at:c.now}
  if(part==='scan'){
    const r=await q.one("SELECT records FROM family_scans WHERE space=$1 AND student=$2 AND request=$3 AND grade=$4 FOR UPDATE",...args,ref,c.grade)
    r.records[index].ruling=ruling
    await q.run("UPDATE family_scans SET records=$4 WHERE space=$1 AND student=$2 AND request=$3",...args,ref,JSON.stringify(r.records))
    await invalidate(q,c)
  }else if(part==='card'||part==='dialogue'){
    await q.run(`UPDATE family_tutor_calls SET card_mark=jsonb_set(card_mark,'{ruling}',$5::jsonb)
        WHERE space=$1 AND student=$2 AND grade=$3 AND request=$4`,...args,c.grade,ref,JSON.stringify(ruling))
    if(user.owner&&part==='card')await q.run(`UPDATE family_tutor_threads SET card=jsonb_set(card,'{correct}',$5::jsonb)
      WHERE space=$1 AND student=$2 AND grade=$3 AND card->>'request'=$4`,...args,c.grade,ref,JSON.stringify(verdict==='pass'))
    await invalidate(q,c)
  }else if(part==='reading'){
    const {writing}=await q.one('SELECT writing FROM reader_jobs WHERE space=$1 AND student=$2 AND job=$3 FOR UPDATE',...args,ref)
    ;(writing.rulings??={})[index]=ruling
    await q.run('UPDATE reader_jobs SET writing=$4 WHERE space=$1 AND student=$2 AND job=$3',...args,ref,JSON.stringify(writing))
  }else{
    const r=list.find(x=>x.id===ref),a=r.snapshot.answers[index]
    ;(a.rulings??={})[part]=ruling
    if(part==='result'){
      a.original??=a.correct
      if(user.owner)a.correct=verdict==='pass'
    }else a.review=user.owner?'家长已复核':'等待家长核对'
    await q.run('UPDATE family_sheets SET snapshot=$4,version=version+1 WHERE space=$1 AND student=$2 AND id=$3',
      ...args,ref,JSON.stringify(r.snapshot))
    await invalidate(q,c)
    if(user.owner&&r.snapshot.target?.mode==='retest')await credit(q,c,ref)
  }
  await q.run('INSERT INTO family_rulings VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
    ...args,request,user.actor,c.grade,ref,index,part,revision,verdict,reason,signature,c.now)
  await q.audit(user,'agent.notebook.'+verdict,ref)
  return {ok:true}
}
