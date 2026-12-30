import {readSQL} from '../../../sql.mjs'
import {scheduleState,installSchedule,startSchedule,updateSchedule,cancelSchedule} from './schedule.mjs'
import {lifecycle,erase} from './lifecycle.mjs'
import {randomBytes,scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
import {id,hash} from '../db.mjs'
import {legalVersion,acceptedEdition} from '../catalog.mjs'
import {matchesRegion} from '../../../frontend/web/region-options.mjs'
import {profileFields as fields,rename} from '../agent/learner-profile.mjs'
import {context,manage,changeLogin} from '../access.mjs'
import {region,setRegion} from '../agent/quiz-calendar.mjs'
import {protectedWork} from '../study/exam-guard.mjs'
import {check,grade,uuid} from '../validation.mjs'

const pair=c=>[c.space,c.actor]
const active="status IN ('open','handling','verified')"
const types=['copy','correct','delete','withdraw','appeal','restrict','close','guardian']
const derive=promisify(scrypt)
const digest=(value,salt)=>derive(value,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024})
export async function verify(secret,verifier){
  check(typeof secret==='string'&&secret.length>=6&&secret.length<=128&&verifier,422,'请填写正确的验证密码。')
  const [salt,expected]=verifier.split('.'),result=await digest(secret,salt)
  check(timingSafeEqual(result,Buffer.from(expected,'hex')),422,'验证密码不正确，请重新输入。')
}
async function guardianSecret(b,accountVerifier){
  const value=b.guardianPassword
  check(typeof value==='string'&&value.trim().length>=8&&value.length<=128,422,'监护管理密码需为 8 至 128 位。')
  const [s,h]=accountVerifier.split('.')
  check(!timingSafeEqual(await digest(value,s),Buffer.from(h,'hex')),422,'请将监护管理密码与学习号密码分开设置。')
  const salt=randomBytes(16).toString('hex')
  return salt+'.'+(await digest(value,salt)).toString('hex')
}
const read=(q,c)=>q.one('SELECT * FROM learner_preferences WHERE space=$1 AND student=$2',...pair(c))
const pending=(q,c)=>q.one(`SELECT id,status FROM learner_cases WHERE space=$1 AND student=$2 AND kind='close' AND ${active}`,...pair(c))
async function permissions(q,c){
  const p=await read(q,c)
  const closing=!!await pending(q,c),ready=acceptedEdition(p?.edition)
  const restricted=!!await q.one(`SELECT 1 FROM learner_cases WHERE space=$1 AND student=$2
    AND kind IN ('restrict','withdraw','delete','guardian') AND ${active}`,...pair(c))
  const ai=!!(ready&&!closing&&!restricted&&p.ai)
  return {ready,closing,restricted,ai,photo:ai&&p.photo,revision:p?.revision??0}
}
async function record(q,c,event){
  await q.run(`INSERT INTO learner_permissions SELECT space,student,revision,edition,$3,ai,photo,(school<>''),updated
    FROM learner_preferences WHERE space=$1 AND student=$2`,...pair(c),event)
  await q.run('UPDATE family_agents SET scan_revision=scan_revision+1 WHERE space=$1 AND student=$2',...pair(c))
  await q.audit(c,'learner.'+event,c.actor)
}
async function initial(q,c,b,existing){
  const guardian=b.declaredAs==='guardian'
  check(guardian?['under14','teen'].includes(b.ageBand):b.declaredAs==='self'&&b.ageBand==='adult',422,'请选择对应的年龄段。')
  check(typeof b.paperPermission==='boolean',422,'请确认拍题选择。')
  const old=await read(q,c)
  check(!old||old.edition!==legalVersion,409,'已经确认，请刷新页面。')
  const account=await q.one('SELECT verifier FROM accounts WHERE id=$1',c.actor)
  const prior=await q.one('SELECT declared_as FROM learning_legal_receipts WHERE actor=$1 AND edition<>$2 ORDER BY confirmed_at DESC LIMIT 1',c.actor,legalVersion)
  if(prior?.declared_as==='guardian'||old?.guardian_verifier)check(guardian,403,'此账号需要监护人确认。')
  if(existing)await verify(b.proof,old?.guardian_verifier||account.verifier)
  const verifier=guardian?(old?.guardian_verifier??await guardianSecret(b,account.verifier)):null
  const {province,school}=existing?{province:old?.province||'',school:old?.school||''}:fields(b)
  await q.run(`INSERT INTO learner_preferences(space,student,edition,age_band,guardian_verifier,province,school,ai,photo,updated)
    VALUES($1,$2,$3,$4,$5,$6,$7,true,$8,$9) ON CONFLICT(space,student) DO UPDATE SET
    edition=excluded.edition,age_band=excluded.age_band,guardian_verifier=excluded.guardian_verifier,
    ai=excluded.ai,photo=excluded.photo,updated=excluded.updated,revision=learner_preferences.revision+1`,
    ...pair(c),legalVersion,b.ageBand,verifier,province,school,b.paperPermission,c.now)
  await record(q,c,existing?'confirm':'enroll')
}
async function info(q,c){
  const p=await read(q,c)
  const r=await q.one('SELECT city,district,revision FROM family_quiz_region WHERE space=$1 AND student=$2',...pair(c))
  const receipts=await q.all('SELECT edition,declared_as,confirmed_at FROM learning_legal_receipts WHERE actor=$1 ORDER BY confirmed_at DESC',c.actor)
  const tickets=await q.all(`SELECT id,kind,status,created,t.updated,note,d.processor,d.retired,d.review_at
    FROM learner_cases t LEFT JOIN privacy_disposals d ON d.ticket=t.id WHERE space=$1 AND student=$2
    ORDER BY (${active}) DESC,t.updated DESC LIMIT 30`,...pair(c))
  const access=await permissions(q,c)
  const {login}=await q.one('SELECT login FROM accounts WHERE id=$1',c.actor)
  return {name:c.name,login,...access,...(c.practice?{schedule:await scheduleState(q,c)}:{}),grade:c.grade,province:p?.province||'',school:p?.school||'',city:r?.city||'',district:r?.district||'',
    areaRevision:r?.revision??0,guardian:!!p?.guardian_verifier,ageBand:p?.age_band??null,receipts,tickets,
    entries:await q.all(`SELECT revision,event,ai,photo,school,at_ms FROM learner_permissions
      WHERE space=$1 AND student=$2 ORDER BY revision DESC LIMIT 12`,...pair(c)),
    devices:Number((await q.one('SELECT count(*) AS n FROM sessions WHERE actor=$1 AND expires>$2',c.actor,c.now)).n)}
}
async function change(q,c,event){
  await q.run('UPDATE learner_preferences SET updated=$3,revision=revision+1 WHERE space=$1 AND student=$2',...pair(c),c.now)
  await record(q,c,event)
}
async function history(q,c,edition){
  check(typeof edition==='string'&&edition.length<=32,422)
  const row=await q.one(`SELECT e.content FROM learning_legal_editions e JOIN learning_legal_receipts r USING(edition)
    WHERE r.actor=$1 AND e.edition=$2`,c.actor,edition)
  check(row,404,'无此版本的确认记录。')
  return {text:Object.values(JSON.parse(row.content)).map(doc=>[doc.title,doc.summary,...doc.parts.flat()].join('\n\n')).join('\n\n').replace(/<[^>]*>/g,'')}
}
async function event(q,ticket,status,now,operator=null,note=''){
  await q.run(`INSERT INTO learner_case_events VALUES($1,$2,$3,$4,$5)`,id(),ticket,status,now,operator)
  await q.run('UPDATE learner_cases SET status=$2,updated=$3,operator_id=$4,note=$5 WHERE id=$1',ticket,status,now,operator,note)
}
async function rights(q,c,b,guard){
  if(b.action==='cancel'){
    const found=await q.one(`SELECT id FROM learner_cases WHERE space=$1 AND student=$2 AND id=$3 AND ${active} FOR UPDATE`,...pair(c),uuid(b.ticket))
    check(found,409,'工单状态已变化，请刷新。')
    await event(q,found.id,'cancelled',c.now)
    return
  }
  check(types.includes(b.kind),422,'请选择申请类型。')
  const existing=await q.one(`SELECT id FROM learner_cases WHERE space=$1 AND student=$2 AND kind=$3 AND ${active}`,...pair(c),b.kind)
  if(existing)return
  const ticket=id()
  await q.run(`INSERT INTO learner_cases(id,space,student,kind,status,created,updated) VALUES($1,$2,$3,$4,'open',$5,$5)`,ticket,...pair(c),b.kind,c.now)
  await event(q,ticket,'open',c.now)
  if(['restrict','withdraw','delete','guardian','close'].includes(b.kind)){
    await q.run('UPDATE learner_preferences SET ai=false,photo=false WHERE space=$1 AND student=$2',...pair(c))
    await cancelSchedule(q,c,'restricted')
    await guard(q,c,['ai','photo','sessions'])
  }
  if(b.kind==='close'){
    check(b.confirm==='注销学习号',422,'请输入“注销学习号”确认。')
    await q.run('DELETE FROM sessions WHERE actor=$1 AND stamp<>$2',c.actor,c.stamp)
  }
}

async function finish(q,c,b,guard){
  if(b.action==='erase'){
    const row=await q.one(`SELECT id FROM learner_cases WHERE space=$1 AND student=$2 AND id=$3 AND status='verified' AND kind='delete' FOR UPDATE`,...pair(c),uuid(b.ticket))
    check(row&&b.confirm==='确认删除学习资料',409,'需要已核验的删除申请及最后确认。')
    await erase(q,c,false,row.id)
    await change(q,c,'erased')
    await event(q,row.id,'resolved',c.now,null,'已删除在线学习资料，保留账号、年级、城市区县、密钥配置及账务。在线 AI 已关闭。')
    await guard(q,c,['learning'],row.id)
    return info(q,c)
  }
  const row=await pending(q,c)
  check(row?.status==='verified'&&row.id===uuid(b.ticket)&&b.confirm==='确认永久注销',409,'需要已核验的注销申请和最后确认。')
  check(!c.period&&!await q.one(`SELECT 1 FROM orders WHERE space=$1 AND status IN ('paid','pending')
    UNION ALL SELECT 1 FROM periods WHERE space=$1 AND ends>$2 AND cancelled IS NULL`,c.space,c.now),409,'还有未结订单或有效权益，请先处理订单或联系客服。')
  check(!await q.one('SELECT 1 FROM members WHERE actor=$1 AND space<>$2',c.actor,c.space),409,'存在其他空间，请联系工作人员核实。')
  await erase(q,c,true,row.id)
  await change(q,c,'closed')
  await guard(q,c,['closed'],row.id)
  await event(q,row.id,'closed',c.now)
  return {closed:true}
}
export async function learnerCenter(db,policy,dir,{practice=false,now=Date.now,automatic=true}={}){
  let stopClock
  const {install:prepare,guard,stop}=lifecycle(db,dir)
  const sql=await readSQL('postgresql/live/02-profile.sql')
  const install=async()=>{
    await db.tx(q=>q.exec(sql))
    await installSchedule(db)
    await prepare()
    if(practice&&automatic)stopClock=await startSchedule(db)
  }
  async function allowed(q,c,key,b){
    check(c.grade!=null,403,'请先完善地区和年级。')
    const p=await permissions(q,c)
    if(['order','checkout'].includes(key))check(!p.closing,403,'注销申请处理中，已暂停新购买。')
    if(key==='agentScan'||key==='agentSend'&&b.scan)check(p.photo,403,'拍题已关闭，可在个人中心开启。')
    if(['agentSend','agentScan','agentSheetQuiz'].includes(key)||key==='agentModel'&&['personal','save'].includes(b.action))
      check(p.ai,403,'请先在个人中心确认在线 AI 授权。')
    return p
  }
  async function request(b,o){
    return db.tx(async q=>{
      const c=await context(q,o.sid,now(),o.stamp)
      c.practice=practice
      check(c.solo&&!c.owner&&!c.demo&&!c.heldSince)
      check(!b.actor&&!b.student&&!b.space,403)
      check(!await protectedWork(q,c),423,'请先交卷。')
      check(c.grade!=null,403,'请先完善地区和年级。')
      if(b.action==='read')return info(q,c)
      if(b.action==='edition')return history(q,c,b.edition)
      const profile=await read(q,c)
      check(b.revision===(profile?.revision??0),409,'设置已更新，请刷新后再试。')
      if(['unsubscribe','generic'].includes(b.action)){
        check(practice&&profile,403)
        await updateSchedule(q,c,b)
        await change(q,c,b.action)
        await guard(q,c,['subscription'])
        return info(q,c)
      }
      if(b.action==='confirm'){
        check(b.simple!==true,422,'请使用协议确认入口。')
        check(!await pending(q,c),403,'注销申请处理中。')
        const save=policy('register',b)
        await initial(q,c,b,true)
        await save(q,c.actor,c.now)
        return info(q,c)
      }
      const account=await q.one('SELECT verifier FROM accounts WHERE id=$1',c.actor)
      const recovery=b.action==='request'&&b.kind==='guardian'
      await verify(b.proof,recovery?account.verifier:profile?.guardian_verifier||account.verifier)
      if(b.action==='others'){
        await q.run('DELETE FROM sessions WHERE actor=$1 AND stamp<>$2',c.actor,c.stamp)
        await guard(q,c,['sessions'])
        await q.audit(c,'learner.otherSessions',c.actor)
        return info(q,c)
      }
      if(['finish','erase'].includes(b.action))return finish(q,c,b,guard)
      if(b.action==='request'||b.action==='cancel'){
        await rights(q,c,b,guard)
        if(profile)await change(q,c,b.action)
        else await q.audit(c,'learner.'+b.action,c.actor)
        return info(q,c)
      }
      check(acceptedEdition(profile?.edition),403,'请先阅读并确认当前版本。')
      check(!await pending(q,c),403,'注销处理中，暂不可更改设置。')
      if(b.action==='credentials'){
        await changeLogin(q,c,b,null,profile.guardian_verifier)
        await guard(q,c,['sessions'])
      }else if(b.action==='schedule'){
        check(practice&&(await permissions(q,c)).ai,403,'请先确认在线学习授权，或处理尚未完成的申请。')
        await updateSchedule(q,c,b)
        await guard(q,c,['subscription'])
      }else if(b.action==='profile'){
        const {school,province}=fields(b),area=region(b)
        const prev=await q.one('SELECT * FROM family_quiz_region WHERE space=$1 AND student=$2',...pair(c))
        if(!profile.age_band)check(!!province&&matchesRegion(b),422,'请完整选择省、市、区县。')
        check(!province||matchesRegion(b)||province===profile.province&&area.city===prev?.city&&area.district===prev?.district,422,'请从下拉列表选择对应的省、市、区县。')
        check((prev?.revision??0)===b.areaRevision&&c.grade===b.previous,409,'年级或地区已变更，请刷新后再保存。')
        grade(b.grade)
        await manage(q,{...c,personalKey:true},o.sid,'setGrade',b)
        if(b.name!==undefined){await rename(q,c,b.name);c.name=b.name.normalize('NFKC').trim()}
        await setRegion(q,c,area)
        await q.run('UPDATE learner_preferences SET school=$3,province=$4 WHERE space=$1 AND student=$2',...pair(c),school,province)
        if(profile.school&&profile.school!==school)await guard(q,c,['school'])
        c.grade=b.grade
      }else if(b.action==='purposes'){
        check(typeof b.ai==='boolean'&&typeof b.photo==='boolean'&&(!b.photo||b.ai),422,'请核对 AI 和拍题选择。')
        if(b.ai)check(!(await permissions(q,c)).restricted,409,'请先处理当前的限制或核验申请。')
        if(!b.ai)await cancelSchedule(q,c,'revoked')
        if(!b.ai||!b.photo)await guard(q,c,b.ai?['photo']:['ai','photo'])
        await q.run('UPDATE learner_preferences SET ai=$3,photo=$4 WHERE space=$1 AND student=$2',...pair(c),b.ai,b.photo)
        if(b.ai&&!profile.age_band){
          await q.run('UPDATE solo_enrollments SET ai_at=$3 WHERE space=$1 AND student=$2 AND ai_at IS NULL',...pair(c),c.now)
          await q.run('UPDATE family_agents SET enabled=true,scan_ok=true WHERE space=$1 AND student=$2',...pair(c))
        }
      }else if(b.action==='guardianPassword'){
        check(profile.guardian_verifier,403)
        const verifier=await guardianSecret(b,account.verifier)
        await q.run('UPDATE learner_preferences SET guardian_verifier=$3 WHERE space=$1 AND student=$2',...pair(c),verifier)
      }else check(false,422,'不支持的操作。')
      await change(q,c,b.action)
      return info(q,c)
    })
  }
  async function complete(q,c,b,edition){
    const {school,province}=fields(b)
    check(!await read(q,c),409,'学习档案已存在。')
    await q.run(`INSERT INTO learner_preferences(space,student,edition,age_band,guardian_verifier,province,school,ai,photo,updated)
      VALUES($1,$2,$3,NULL,NULL,$4,$5,false,false,$6)`,...pair(c),edition,province,school,c.now)
    await q.run(`INSERT INTO learning_legal_receipts
      (actor,edition,channel,declared_as,terms,privacy,child_data,model_processing,confirmed_at)
      VALUES($1,$2,'register','guardian',true,true,true,false,$3)`,c.actor,edition,c.now)
    await record(q,c,'enroll')
  }
  async function activate(q,c,b){
    const p=await permissions(q,c)
    check(p.ready&&!p.restricted&&!p.closing&&!p.ai,409,'请在学习中心管理授权。')
    await q.run('UPDATE learner_preferences SET ai=true,photo=$3 WHERE space=$1 AND student=$2',...pair(c),b.photo)
    await change(q,c,'purposes')
  }
  return {install,guard,practice,complete,activate,async stop(){await stopClock?.();await stop()},permissions,allowed,request,initial,
    async cases(q,operator,b,now){
      if(b.action==='list'){
        const offset=b.offset??0
        check(Number.isSafeInteger(offset)&&offset>=0&&offset<1000000,422)
        const result=await q.all(`SELECT id,kind,status,created,updated FROM learner_cases
          WHERE ${active} ORDER BY updated,id LIMIT 61 OFFSET $1`,offset)
        return {items:result.slice(0,60),more:result.length>60,offset}
      }
      const t=await q.one('SELECT id,kind,status FROM learner_cases WHERE id=$1 FOR UPDATE',uuid(b.ticket))
      check(t&&t.status===b.previous&&b.confirmed===true,409)
      const next=t.status==='open'?['handling']:t.status==='handling'?['declined',['close','delete'].includes(t.kind)?'verified':'resolved']:[]
      check(next.includes(b.action),422)
      const reply={handling:'已受理。请将工单号发给客服，核验身份后继续办理。',verified:t.kind==='delete'?'已核验。请确认学习资料删除范围并最后确认。':'核验已完成。请核对订单和权益，再由本人或监护人最终确认注销。',
        declined:'核验或办理条件未满足。请通过客服邮箱核对具体情况。',resolved:'客服已办理，请核对办理结果。如有异议可重新申请。'}
      await event(q,t.id,b.action,now,operator,reply[b.action])
      return {ok:true}
    }}
}
