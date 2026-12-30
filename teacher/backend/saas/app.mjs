import {ensureJourney,journeySnapshot,journeyOn,reserveReading} from './study/journey.mjs'
import {shownMarks} from './study/verification.mjs'
import {protectedWork} from './study/exam-guard.mjs'
import {examCall} from './study/exams.mjs'
import {applyRollout,isolate,SafetyStop} from './study/rollout.mjs'
import {draftWorksheet,worksheetProvider} from './study/worksheet.mjs'
import {askTeacher,memory} from './study/reasoning.mjs'
import {preparationQueue} from './study/auto-budget.mjs'
import {generateSupplement} from './study/supplements.mjs'
import {gradeCall} from './study/grade-planner.mjs'
import {teacherDay} from './study/teacher-day.mjs'
import {followCall} from './study/feedback.mjs'
import {suggest} from './tutor/model.mjs'
import {coachCall} from './study/coaching.mjs'
import {paperCall} from './study/paper.mjs'
import {pulse} from './tutor/policy.mjs'
import {readGrants} from './study/release.mjs'
import {setupStudy,enableStudy,authorizeFile,lessonCall} from './study/index.mjs'
import {toolsFor} from './tutor/session.mjs'
import {permitted,tutorCall,guidedReport} from './tutor/index.mjs'
import {addLocalChallenges} from './study/challenge.mjs'
import {readBank,availableGrades,practice} from './bank.mjs'
import {registration} from './registration.mjs'
import {database} from './db.mjs'
import {check,uuid} from './validation.mjs'
import {localProfile} from './agent/learner-profile.mjs'
import {identity,credentials,context,roster,manage,changeLogin,setupLearner} from './access.mjs'
import {billing,deliver,summary} from './billing.mjs'
import {learn,seed,snapshot,exportData} from './learning.mjs'
import {advice,budget} from './advisor.mjs'
export async function openPilot({dir,now=Date.now,send=null,mail=null,papers=process.env.FAMILY_PAPERS,library=null,hooks={},tutor=null,study=null}={}){
  const defaultPacks=library?.packs?new Map(library.packs):(hooks.online||library?.forSession?new Map():readBank(papers))
  if(study?.localChallenges&&!hooks.online&&!library?.forSession)addLocalChallenges(defaultPacks)
  const config=setupStudy(study,library,papers,hooks.online)
  if(config?.individual)config.reasonMemory=memory(now)
  const db=await database(dir,{managed:!!hooks.managed,tutor:tutor?.spaces instanceof Set,study:!!config||!!hooks.soloStore})
  if(config?.individual&&config.gradeBank)db.readGradeBank=config.gradeBank
  let swept=-Infinity
  const signup=registration(mail,now)
  async function studyCatalog(q,c){
    if(library?.forSession)c.catalog=library.forSession(c)
    const packs=c.catalog?.packs??defaultPacks
    enableStudy(c,config)
    if(c.study){
      c.studyPacks=packs
      if(c.study.personalized){
        const actors=c.owner?c.students.map(m=>m.actor):[c.actor]
        const changes=await q.all("SELECT actor,max(created) AS since,max(id) AS epoch FROM audit WHERE space=$1 AND actor=ANY($2::uuid[]) AND action LIKE 'grade.changed.%' GROUP BY actor",c.space,actors)
        c.study.since=new Map(changes.map(v=>[v.actor,Number(v.since)]))
        if(c.study.individual){
          c.study.epochs=new Map(changes.map(v=>[v.actor,v.epoch]))
          const paused=await q.all('SELECT student FROM study_preferences WHERE space=$1 AND student=ANY($2::uuid[]) AND paused',c.space,actors)
          c.study.paused=new Set(paused.map(v=>v.student))
        }
      }
      await readGrants(q,c)
      await applyRollout(q,c)
    }
    return packs
  }
  const preparation=preparationQueue(db,studyCatalog,gradeCall,()=>hooks.bos?.reset())
  const recover=()=>db.tx(q=>deliver(q,now()))
  await recover()
  async function call(action,b={},sid='',stamp='',bridge=null,visit=null){
    if(hooks.online)check(!['demo','createSpace','persona','simulate','refund','setupGmail'].includes(action))
    const authorize=async q=>{
      const c=await context(q,sid,now(),stamp,action==='state')
      if(c.solo)check(['setupLearner','learnerAccount','state','probe','setGrade','order','simulate','refund','cancelOrder','logout'].includes(action))
      return c
    }
    if(action==='signupOptions')return {emailRequired:!hooks.solo&&signup.enabled(),simple:!!hooks.solo&&(!hooks.online||!!hooks.profiles),...(hooks.solo?{solo:true,...(hooks.profiles?{profiles:true}:{}),keySetup:hooks.solo.keySetup,official:hooks.solo.official}:{})}
    if(action==='signupCode')return signup.send(b)
    if(action==='setupGmail'){
      const owner=await db.tx(async q=>{
        const c=await authorize(q)
        check(c.owner&&!c.demo&&c.kind==='family'&&c.native_digest&&bridge?.matches(c.native_digest))
        const row=await q.one('SELECT login,native_id,native_admin FROM accounts WHERE id=$1',c.actor)
        check(row?.native_admin&&row.native_id)
        return row
      })
      check(typeof b.parentPassword==='string'&&b.parentPassword.length>=6&&b.parentPassword.length<=128,422,'请再次输入管理员密码')
      await bridge.verify(owner,b.parentPassword)
      return signup.configure(b)
    }
    if(action.startsWith('reading')&&action!=='readingJourney'){
      check(!hooks.online&&config?.individual,403,'当前未启用本机家庭书架')
      const {readingCall}=await import('./study/reading.mjs')
      return readingCall(db,authorize,studyCatalog,action,b).finally(()=>{if(['readingQuiz','readingSubmit','readingMark','readingExplain'].includes(action))hooks.bos?.reset()})
    }
    if(action==='worksheetDraft')return draftWorksheet(db,authorize,studyCatalog,b).finally(()=>hooks.bos?.reset())
    if(action==='gradeReason')return askTeacher(db,authorize,studyCatalog,gradeCall,b,study?.reasonQuota).finally(()=>hooks.bos?.reset())
    if(action==='gradeGenerate')return generateSupplement(db,authorize,studyCatalog,gradeCall,b)
    if(action==='coachSuggest')return suggest(db,authorize,b,config,studyCatalog,()=>hooks.bos?.reset())
    if(action==='advice')return advice(db,authorize,b,send)
    let prepared,autoStudent
    if(action==='lessonUpload'){
      const processFile=await db.tx(async q=>{
        const c=await authorize(q)
        enableStudy(c,config)
        return authorizeFile(q,c,b)
      })
      prepared=await processFile()
    }
    if(action==='register'&&b.simple===true){
      check(hooks.solo&&b.solo===true&&(!hooks.online||hooks.profiles),422)
      check(b.password===b.confirmPassword,422,'两次输入的密码不一致。')
      check(!Object.keys(b).some(k=>!['simple','solo','kind','label','quantity','login','password','confirmPassword','termsConsent','privacyConsent','consent','legalVersion'].includes(k)),422,'请在登录后填写学习资料。')
    }
    const acceptLegal=hooks.acceptLegal?.(action,b)
    const auth=await credentials(db,action,b,bridge,action==='register'&&!!hooks.solo&&b.simple===true,!!hooks.device)
    const answer=await db.tx(async q=>{
      const ts=now()
      q.acceptLegal=acceptLegal
      q.profiles=hooks.profiles
      q.online=hooks.online===true
      q.agent=hooks.agent
      q.solo=!!hooks.solo&&action==='register'
      if(q.solo){
        check(b.modelPlan==null||['personal','official'].includes(b.modelPlan),422,'请选择 AI 服务方式。')
        q.personalSignup=b.modelPlan==='personal'||hooks.solo.official===false
        check(!q.personalSignup||hooks.solo.keySetup,503,'当前部署未启用个人 Key。')
      }
      if(['register','createChild','join','practiceOpen','practiceCheck'].includes(action)){
        try{q.bos=hooks.bos?.context(q.solo?visit:null)}catch{}
      }
      const proof=action==='register'&&!q.solo?signup.verify(b):null
      const identityResult=await identity(q,action,b,auth,sid,ts,seed,proof)
      if(identityResult){proof?.consume();return identityResult}
      const c=await authorize(q)
      if(c.solo&&hooks.device){
        if(action==='logout')return manage(q,c,sid,action,b,auth,bridge)
        if(['state','probe'].includes(action))return hooks.device.state(q,c,action,sid)
        check(['order','cancelOrder'].includes(action)||!hooks.online&&action==='simulate')
        if(action==='order')await hooks.device.purchase(q,c)
        return billing(q,c,action,b)
      }
      if(action==='setupLearner')return setupLearner(q,c,b)
      if(c.solo&&c.grade==null)check(['state','probe','logout'].includes(action),403,'请先完善地区和年级。')
      if(action==='learnerAccount'){
        check(!hooks.online&&!hooks.profiles&&!c.demo&&!c.owner&&c.role==='student'&&!c.heldSince&&(c.solo||hooks.agent&&bridge?.matches(c.native_digest)))
        check(!b.actor&&!b.student&&!b.space)
        check(!await protectedWork(q,c),423,'请先交卷。')
        if(b.action==='credentials')return changeLogin(q,c,b,bridge)
        const out=await localProfile(q,c,b)
        if(out)return out
        await manage(q,{...c,personalKey:c.solo},sid,'setGrade',b)
        return {ok:true}
      }
      if(c.solo){
        if(action==='logout')return manage(q,c,sid,action,b,auth,bridge)
        check(hooks.solo,503,'个人学习服务暂未启用。')
        if(action==='state'||action==='probe')return hooks.solo.state(q,c,action)
        await hooks.profiles?.allowed(q,c,action,b)
        if(action==='order'){
          check(hooks.solo.official!==false,503,'当前部署未启用官方服务。')
          check(!await q.one('SELECT 1 FROM solo_enrollments WHERE space=$1 AND student=$2 AND ai_at IS NULL',c.space,c.actor),403,'请先确认在线辅导授权。')
        }
        if(['order','simulate','refund','cancelOrder'].includes(action))return billing(q,c,action,b)
        check(action==='setGrade')
        if(!c.period&&await hooks.solo.personal(q,c))c.personalKey=true
        return manage(q,c,sid,action,b,auth,bridge)
      }
      if(hooks.classroom&&action==='submit'&&!c.owner&&Number.isSafeInteger(b.index)&&b.index>=0&&b.index<10000){
        c.classroomHint=await q.one('SELECT due FROM classroom_assists WHERE space=$1 AND student=$2 AND task=$3 AND idx=$4 AND repeat=$5',c.space,c.actor,uuid(b.id),b.index,b.repeat===true)
      }
      const packs=await studyCatalog(q,c)
      if(!c.owner&&c.study?.individual&&c.study.control?.live&&c.study.control.cloud&&
        (action==='followDay'||action==='readingJourney'||action==='submit')&&await q.one('SELECT 1 FROM study.teacher_budget WHERE space=$1 AND student=$2 AND enabled',c.space,c.actor))
        autoStudent=c.space+'/'+c.actor
      if(!c.owner&&c.study&&['stepHint','tutorCard','coachReply','coachChange','coachTransfer'].includes(action)){
        // Only the explicit hint for the active review may change its assistance status.
        if(action==='stepHint'&&b.repeat===true){
          c.coachPaused=c.study.paused?.has(c.actor)??!!(await q.one('SELECT paused FROM study_preferences WHERE space=$1 AND student=$2',c.space,c.actor))?.paused
          const result=await learn(q,c,action,b)
          check(!await protectedWork(q,c),423,'请先完成独立测评。')
          return result
        }
        check(!await protectedWork(q,c),423,'请先完成独立测评。')
      }
      if(c.study&&action==='stepHint')c.coachPaused=!!(await q.one('SELECT paused FROM study_preferences WHERE space=$1 AND student=$2',c.space,c.actor))?.paused
      if(config&&ts-swept>=3600000){
        await q.run('DELETE FROM study.signals WHERE at<=$1',ts-30*86400000)
        if(config.individual)await q.run(`UPDATE study.coaching SET state=jsonb_build_object('revision',state->'revision')
          WHERE kind='method' AND updated<=$1 AND state ? 'method'`,ts-30*86400000)
        swept=ts
      }
      if(action.startsWith('periodic')||action==='paperFinish')return examCall(q,c,action,b)
      if(action.startsWith('grade'))return gradeCall(q,c,action,b)
      if(action==='readingJourney'){
        check(!hooks.online)
        const day=await ensureJourney(q,c,b,await import('./study/reading.mjs'))
        const fresh=await snapshot(q,c)
        return {...day,...fresh,...await journeySnapshot(q,c,day.work,fresh.tasks)}
      }
      if(action==='followDay'){
        if(await journeyOn(q,c))reserveReading(c,await (await import('./study/reading.mjs')).readingAssignments(q,c))
        return teacherDay(q,c,b)
      }
      if(action==='followReplay'){
        check(c.owner&&c.study?.individual,403)
        const preview=await paperCall(q,c,'paperPreview',b)
        return {protocol:c.study.control.protocol,stage:c.study.control.stage,reason:preview.reason,
          version:preview.version,items:preview.items,time:preview.time,excluded:preview.skipped.length,
          exclusions:[...Map.groupBy(preview.skipped,x=>x.reason)].map(([reason,rows])=>({reason,count:rows.length}))}
      }
      if(action.startsWith('follow'))return followCall(q,c,action,b)
      if(action.startsWith('coach'))return coachCall(q,c,action,b)
      if(action==='paperPulse'){check(c.study);return pulse(q,c,b)}
      if(action.startsWith('paper'))return paperCall(q,c,action,b)
      if(action.startsWith('lesson'))return lessonCall(q,c,packs,action,b,prepared)
      if(action.startsWith('tutor'))return tutorCall(q,c,tutor,action,b)
      if(action==='probe')return {...(hooks.agent&&!c.owner?{agentEnabled:!!(await hooks.agent.settings(q,c))?.enabled}:{}),...(worksheetProvider(c)?{worksheetAI:true}:{}),...(c.study&&c.owner?{upload:true}:{}),stamp:c.stamp,now:ts,active:!!c.period,subjects:c.students.map(x=>x.actor),practiceScope:c.catalog?.scope}
      if(action==='state'||action==='export'){
        const subs=await summary(q,c)
        if(action==='export')return exportData(q,c)
        const {space,actor,owner,stamp,label,name,kind,grade,demo,period,grace}=c
        const readWork=!hooks.device&&!hooks.online&&c.native_digest&&c.study?.individual&&kind==='family'&&!demo&&period?
          await (await import('./study/reading.mjs')).readingAssignments(q,c):null
        const current=await snapshot(q,c)
        return {space,actor,owner,stamp,label,name,kind,grade,demo,period,grace,
          ...(hooks.agent&&bridge?.matches(c.native_digest)?{agent:await hooks.agent.settings(q,c)}:{}),
          ...(readWork?{readWork,...(!owner?{readingClub:true}:{}),...await journeySnapshot(q,c,readWork,current.tasks)}:{}),native:!!c.native_digest&&bridge?.matches(c.native_digest)===true,now:ts,...subs,
          ...(owner&&kind==='family'&&!demo&&mail?.setup&&c.native_digest&&bridge?.matches(c.native_digest)
            &&(await q.one('SELECT native_admin FROM accounts WHERE id=$1',actor))?.native_admin?{mailAdmin:{enabled:signup.enabled()}}:{}),
          ...(c.study?{study:true}:{}),...(c.study?.individual?{individual:true,dayPlanner:true,...(c.study.gradeBank?.()?{gradePractice:true,teacherPrep:true,reasoning:true}:{})}:{}),practiceGrades:availableGrades(packs,c),
          ...(!hooks.online&&study?.localChallenges&&c.period&&!owner?{challengeMath:[...packs.keys()].filter(k=>k.startsWith('g'+c.grade+'-challenge-'))}:{}),practiceScope:c.catalog?.scope,
          ...(c.catalog&&c.period?{practiceUnavailable:c.catalog.unavailable}:{}),
          ...(permitted(tutor,c)?{tutor:true,...(!owner?{tutorTools:await toolsFor(q,c,tutor)}:{})}:{}),
          ...(worksheetProvider(c)?{worksheetAI:true}:{}),
          advisor:!!send&&owner&&!demo,budget:owner?await budget(q,c):null,
          ...await roster(q,c),...current}
      }
      if(['practiceList','practiceAssign','practiceOpen','practiceCheck'].includes(action))return practice(q,c,action,b,packs)
      if(['report','studyPreference','assignFocus'].includes(action)){
        await summary(q,c)
        return guidedReport(q,c,tutor,action,b)
      }
      if(['order','simulate','refund','cancelOrder'].includes(action))return billing(q,c,action,b)
      if(['assign','variant','stepHint','submit','worksheetSubmit','help','appeal','decide','buy'].includes(action))return learn(q,c,action,b)
      return manage(q,c,sid,action,b,auth,bridge)
    }).catch(async error=>{
      if(error instanceof SafetyStop){
        await db.tx(q=>isolate(q,error,now()))
        hooks.bos?.reset()
        if(action==='readingJourney')return {reason:'held',resting:true,follow:{resting:true,focus:null,remind:false}}
        if(action==='followDay')return {resting:true,focus:null,remind:false}
      }
      throw error
    })
    if(answer?.issuedNow||action==='gradeScope'||action==='lessonAssignClip'||action==='gradePublish'||config&&['decide','appeal','submit','worksheetSubmit','paperFinish','paperConfirm','followSkip'].includes(action)||tutor&&['tutorSettings','studyPreference'].includes(action)||['revoke','withdraw'].includes(action)||action==='assign'&&b.replaces)hooks.bos?.reset()
    if(action==='simulate')await recover()
    if(autoStudent&&!answer?.resting&&(action==='followDay'||action==='readingJourney'||answer?.result==='correct'))preparation.trigger(autoStudent,authorize)
    return answer
  }
  // Local process diagnostics describe loaded sources only, never a child's permission.
  const sourceStatus=()=>({protocol:'continuity-1',worksheet:'capture-v1',quota:study?.reasonQuota?'bos-mysql-v1':null,reasoning:config?.individual&&config.gradeBank?'s15-v1':null,verification:config?.individual&&config.gradeBank?'m2-v1':null,trial:config?.individual?'m3-v1':null,lessons:config?.individual?'m4-v1':null,observation:config?.individual?'m5-v1':null,study:!!config,individual:!!config?.individual,
    guardOnly:!!config?.guardOnly,grades:config?.gradeBank?.status()??{reason:'disabled'}})
  async function rememberShown(q,c,text){
    if(!config?.individual||!config.gradeBank||c.owner||!text||c.kind!=='family')return
    for(const mark of shownMarks(config.gradeBank(),c.grade,text,c.studyPacks??defaultPacks))
      await q.run(`INSERT INTO study.stock VALUES($1,$2,$3,'classroom',true,$4)
        ON CONFLICT(space,student,mark) DO UPDATE SET seen=true WHERE NOT study.stock.seen`,c.space,c.actor,mark,c.now)
  }
  return {db,call,studyCatalog,sourceStatus,rememberShown,settlePreparation:preparation.drain,close:async()=>{await preparation.close();config?.reasonMemory?.clear();await db.close()}}
}
