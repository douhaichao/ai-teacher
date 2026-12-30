import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {hash} from '../../backend/saas/db.mjs'
import {midnight} from '../metrics/model.mjs'

export async function otherSources(home,native,settings){
  const events=[],coverage={}
  if(!home||!settings.legacy)coverage.legacy='off'
  else{
    let db
    try{
      db=new DatabaseSync(join(home,'practice.sqlite'),{readOnly:true})
      const rows=db.prepare(`SELECT a.id, a.learner, a.grade,t.created,
        (SELECT result FROM decisions d WHERE d.attempt=t.id ORDER BY seq DESC LIMIT 1) result
        FROM assignments a JOIN slots s ON s.assignment=a.id JOIN attempts t ON t.slot=s.id
        WHERE t.answer<>''`).all()
      coverage.legacy='ready'
      for(const r of rows){
        const student=native.get(r.learner)
        if(!student){coverage.legacy='partial';continue}
        events.push({student,grade:r.grade,scope:'family',source:'legacy',at:r.created,count:1,
          task:r.id,score:r.result==='correct'?1:0,judged:['correct','incorrect'].includes(r.result)?1:0})
      }
    }catch(e){coverage.legacy=e.code==='ERR_SQLITE_ERROR'&&e.errcode===14?'absent':'error'}finally{db?.close()}
  }
  if(!home||!settings.island)coverage.island='off'
  else{
    const days=new Map()
    coverage.island='absent'
    for(const [key,student] of native)for(const grade of [4,7]){
      try{
        const raw=JSON.parse(await readFile(join(home,'island',hash('dt-island:'+key+'-'+grade)+'.json'),'utf8'))
        const t=raw.today
        const rows=[...(raw.days||[])]
        if(t)rows.push({date:t.date,learned:t.done?.length??0,score:t.quiz?.ids?.length&&t.quiz.i===t.quiz.ids.length?t.quiz.correct:null})
        for(const d of rows){
          const at=midnight(d.date)
          if(!Number.isFinite(at)||!Number.isSafeInteger(d.learned)||d.learned<0)continue
          days.set([student,grade,d.date].join('/'),{student,grade,at,scope:'family',source:'island',count:d.learned,quizzes:Number(Number.isFinite(d.score))})
        }
        if(coverage.island==='absent')coverage.island='ready'
      }catch(e){if(e.code!=='ENOENT')coverage.island='partial'}
    }
    for(const e of days.values())if(e.count||e.quizzes)events.push(e)
  }
  return {events,coverage}
}
