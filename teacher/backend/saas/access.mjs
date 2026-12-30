import {scrypt,randomBytes,timingSafeEqual} from 'node:crypto'
import {profileFields,studyName,localFields} from './agent/learner-profile.mjs'
import {setRegion} from './agent/quiz-calendar.mjs'
import {matchesRegion} from '../../frontend/web/region-options.mjs'
import {legalVersion,acceptedEdition} from './catalog.mjs'
import {promisify} from 'node:util'
import {id,day,token,hash} from './db.mjs'
import {check,text,option,grade,uuid,active} from './validation.mjs'
import {createOrder,simulate,acceptReceipt,deliver} from './billing.mjs'
import {seats,needSpace} from './seats.mjs'
const derive=promisify(scrypt)
const loginName=value=>{
  const name=text(value,32).normalize('NFKC').toLowerCase()
  check(/^[\p{L}\d_-]{3,32}$/u.test(name),422,'登录名请用 3–32 位文字、数字、下划线或短横线')
  return name
}
export async function credentials(db,action,b,bridge,personal=false,learnerOnly=false){
  if(!['register','join','login','createChild'].includes(action))return
  const login=loginName(b.login)
  // Personal learning accounts use six characters. Keep the legacy invitation and staff policy.
  const signingIn=action==='login'
  check(typeof b.password==='string'&&(signingIn?b.password.length:b.password.trim().length)>=(signingIn||personal?6:8)&&b.password.length<=128,
    signingIn?401:422,signingIn?'登录名或密码不匹配':personal?'密码长度为 6–128 位':'密码长度为 8–128 位')
  const user=action==='login'?await db.tx(q=>q.one(`SELECT a.* FROM accounts a WHERE a.login=$1 AND NOT a.demo
    AND a.verifier IS NOT NULL AND (NOT $2::boolean OR EXISTS (
      SELECT 1 FROM members m WHERE m.actor=a.id AND m.role='student' AND m.revoked IS NULL
    ))`,login,learnerOnly)):null
  if(user?.native_id&&!user.managed_password){
    check(bridge,503,'请使用统一登录入口')
    const nativeDigest=await bridge.login({...user,login:user.native_login||user.login},b.password)
    return {actor:user.id,verifier:user.verifier,nativeDigest,learnerOnly,imported:bridge.imported===true}
  }
  const [salt,expected]=user?.verifier?.split('.')??[randomBytes(16).toString('hex')]
  const digest=await derive(b.password,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024})
  if(action==='login'){
    check(user&&timingSafeEqual(Buffer.from(expected,'hex'),digest),401,'登录名或密码不匹配')
    return {actor:user.id,verifier:user.verifier,learnerOnly,imported:!!user.managed_password}
  }
  return {login,verifier:salt+'.'+digest.toString('hex')}
}
async function account(q,auth){
  const demo=!auth
  const actor=id()
  const row=await q.one(`INSERT INTO accounts(id,login,verifier,demo) VALUES($1,$2,$3,$4)
    ON CONFLICT DO NOTHING RETURNING id`,actor,auth?.login??'demo.'+actor,auth?.verifier??null,demo)
  check(row,409,'该登录名已注册，请更换登录名')
  return actor
}
export async function session(q,previous,actor,space,now,nativeDigest=null){
  const sid=token()
  await q.run('DELETE FROM sessions WHERE digest=$1 OR expires<=$2',hash(previous),now)
  await q.run('INSERT INTO sessions(digest,stamp,actor,space,expires,native_digest) VALUES($1,$2,$3,$4,$5,$6)',hash(sid),id(),actor,space,now+12*3600000,nativeDigest)
  return {sid}
}
export async function context(q,sid,now,stamp,read=false){
  const c=await q.one(`SELECT s.actor,s.space,s.stamp,s.native_digest,m.label AS name,m.role,m.grade,coalesce(m.grade_confirmed,m.joined) AS grade_confirmed,t.kind,t.label,t.demo,(t.owner=m.actor AND m.role='student' AND t.kind='family' AND NOT t.demo) AS solo
    FROM sessions s JOIN members m ON (s.space,s.actor)=(m.space,m.actor) JOIN spaces t ON t.id=m.space
    WHERE s.digest=$1 AND s.expires>$2 AND m.revoked IS NULL FOR UPDATE OF t`,hash(sid),now)
  check(c,401,'请重新登录')
  check(read||stamp===c.stamp,409,'当前账号已切换，请刷新后再操作')
  c.now=now;c.owner=c.role==='owner'
  c.seating=await seats(q,c.space,now)
  c.heldSince=c.seating.students.find(u=>u.actor===c.actor)?.held_since??null
  c.period=c.heldSince===null?(c.seating.current??null):null
  c.students=c.owner?c.seating.allowed:[]
  return c
}
async function space(q,actor,b,now,demo=false){
  const c={space:id(),actor,now,owner:true,demo,kind:option(b.kind,['family','school'])}
  await q.run('INSERT INTO spaces VALUES($1,$2,$3,$4,$5,$6)',c.space,text(b.label,30),c.kind,actor,demo,now)
  if(q.solo&&!demo){
    if(b.simple===true){
      check(c.kind==='family'&&(!q.online||q.profiles),422,'当前服务不支持分步注册。')
      check(b.legalVersion===legalVersion,409,'请刷新后阅读最新协议。')
      check(b.termsConsent===true&&b.privacyConsent===true,422,'请阅读用户协议和隐私协议，并点击“同意并注册”。')
      check(b.password===b.confirmPassword,422,'两次密码不一致。')
      await q.run(`INSERT INTO members(space,actor,label,role,grade,joined) VALUES($1,$2,'同学','student',NULL,$3)`,c.space,actor,now)
      await q.run('INSERT INTO solo_enrollments(space,student,edition,accepted_at) VALUES($1,$2,$3,$4)',c.space,actor,legalVersion,now)
      await q.audit(c,'solo.registered',actor)
      return c.space
    }
    check(c.kind==='family'&&b.photoConsent===true,422,'请先确认使用者和作业识别授权。')
    const level=grade(b.grade)
    profileFields(b,true)
    await q.run("INSERT INTO members(space,actor,label,role,grade,joined) VALUES($1,$2,$3,'student',$4,$5)",c.space,actor,studyName(b.name),level,now)
    await q.run('INSERT INTO family_agents(space,student,enabled,scan_ok) VALUES($1,$2,true,true)',c.space,actor)
    await setRegion(q,c,b)
    if(q.profiles)await q.profiles.initial(q,c,b,false)
    else await localFields(q,c,b)
    await q.audit(c,'solo.enrolled.v1',actor)
    if(!q.personalSignup)await createOrder(q,{...c,owner:false,solo:true},id(),{sku:'solo',quantity:1})
    return c.space
  }
  await q.run("INSERT INTO members(space,actor,label,role,joined) VALUES($1,$2,$3,'owner',$4)",c.space,actor,c.kind==='school'?'老师':'家长',now)
  await q.audit(c,'space.created')
  const order=await createOrder(q,c,id(),{quantity:b.quantity})
  // Every school here is synthetic. No production trial, revenue or provider permission.
  if(demo||c.kind==='school'){
    await acceptReceipt(q,simulate(order,now),now)
    await deliver(q,now)
  }
  return c.space
}
export async function roster(q,c){
  const spaces=c.demo?[]:await q.all(`SELECT s.id,s.label FROM spaces s JOIN members m ON m.space=s.id
    WHERE m.actor=$1 AND m.revoked IS NULL ORDER BY s.created`,c.actor)
  const pending=c.owner?await q.all(`SELECT id,label,grade,expires,(approved IS NOT NULL) AS approved FROM invites
    WHERE space=$1 AND expires>$2 AND revoked IS NULL AND accepted IS NULL ORDER BY issued`,c.space,c.now):[]
  const personas=c.demo?await q.all(`SELECT actor,label,role FROM members WHERE space=$1 AND revoked IS NULL
    ORDER BY role,grade`,c.space):[]
  const activeInvites=new Set(c.seating.pending.map(x=>x.id))
  for(const inv of pending)inv.waiting=!activeInvites.has(inv.id)
  if(c.owner&&c.kind==='family'&&!c.demo){
    const logins=await q.all("SELECT m.actor,a.login FROM members m JOIN accounts a ON m.actor=a.id WHERE m.space=$1 AND m.revoked IS NULL AND m.role='student'",c.space)
    const byId=new Map(logins.map(x=>[x.actor,x.login]))
    for(const u of c.seating.students)u.login=byId.get(u.actor)
  }
  return {spaces,pending,personas,students:c.students}
}
async function invite(q,c,b){
  check(c.owner&&!c.demo);active(c)
  check(c.kind==='school'||b.consent===true,422,'请先确认监护授权')
  needSpace(c)
  const ticket=token(),guardian=c.kind==='school'?token():null,ref=id()
  await q.run(`INSERT INTO invites(id,space,label,grade,ticket,guardian,issued,expires,approved,policy)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'pilot-local-v1')`,ref,c.space,text(b.name,16),grade(b.grade),hash(ticket),
    guardian?hash(guardian):null,c.now,c.now+day,guardian?null:c.now)
  await q.audit(c,'invite.issued',ref)
  return {id:ref,ticket,guardian}
}
async function remove(q,space,student,now){
  await q.run(`UPDATE members SET revoked=$3,revision=revision+1 WHERE space=$1 AND actor=$2 AND role='student' AND revoked IS NULL`,space,student,now)
  await q.run('DELETE FROM sessions WHERE space=$1 AND actor=$2',space,student)
}
async function guardian(q,b,now,withdraw){
  check(b.consent===true,422,'请确认授权操作')
  const key=hash(text(b.ticket,60))
  const inv=await q.one(`SELECT * FROM invites WHERE ${withdraw?'withdrawal':'guardian'}=$1 AND revoked IS NULL FOR UPDATE`,key)
  check(inv,404,'授权码已失效')
  const scope={space:inv.space,actor:null,now}
  if(withdraw){
    await q.run('UPDATE invites SET revoked=$2 WHERE id=$1',inv.id,now)
    if(inv.accepted)await remove(q,inv.space,inv.accepted,now)
    await q.audit(scope,'guardian.withdrawn',inv.id)
    return {ok:true}
  }
  check(!inv.approved&&inv.expires>now,409,'已授权或邀请过期')
  const withdrawal=token()
  await q.run('UPDATE invites SET approved=$2,withdrawal=$3,guardian=NULL WHERE id=$1',inv.id,now,hash(withdrawal))
  await q.audit(scope,'guardian.approved',inv.id)
  return {withdrawal}
}
async function claim(q,b,auth,now,source='invited'){
  const inv=await q.one(`SELECT * FROM invites WHERE ticket=$1 AND revoked IS NULL AND expires>$2
    AND accepted IS NULL FOR UPDATE`,hash(text(b.ticket,60)),now)
  check(inv,404,'邀请已失效，请联系家长或老师')
  check(inv.approved!=null,403,'需要监护人先确认授权')
  await q.one('SELECT id FROM spaces WHERE id=$1 FOR UPDATE',inv.space)
  const availability=await seats(q,inv.space,now)
  check(availability.current,403,'请负责人先开通服务')
  check(availability.pending.some(i=>i.id===inv.id),409,'此邀请暂时没有可用席位')
  const actor=await account(q,auth)
  await q.bos?.birth(q,actor,now,source,'student')
  await q.run(`INSERT INTO members(space,actor,label,role,grade,joined) VALUES($1,$2,$3,'student',$4,$5)`,inv.space,actor,inv.label,inv.grade,now)
  await q.run('UPDATE invites SET accepted=$2 WHERE id=$1',inv.id,actor)
  await q.audit({space:inv.space,actor,now},'invite.accepted',inv.id)
  return {actor,space:inv.space}
}
export async function identity(q,action,b,auth,sid,now,seed,proof=null){
  if(action==='preview'){
    const key=hash(text(b.ticket,60))
    const target=b.device===true
      ?await q.one(`SELECT m.label,m.grade FROM binding_keys k JOIN members m ON (m.space,m.actor)=(k.space,k.student)
        WHERE digest=$1 AND expires>$2 AND consumed IS NULL AND k.revoked IS NULL AND m.revoked IS NULL`,key,now)
      :await q.one(`SELECT label,grade FROM invites WHERE ticket=$1 AND revoked IS NULL AND accepted IS NULL AND expires>$2`,key,now)
    check(target,404,'凭证已过期或被撤销，请联系家长或老师')
    return target
  }
  if(action==='approve'||action==='withdraw')return guardian(q,b,now,action==='withdraw')
  let actor,tenant
  if(action==='join')({actor,space:tenant}=await claim(q,b,auth,now))
  else if(action==='login'){
    actor=auth.actor
    check(await q.one('SELECT 1 FROM accounts WHERE id=$1 AND verifier=$2 AND login=$3 AND NOT login_blocked FOR UPDATE',actor,auth.verifier,loginName(b.login)),401,'请重新登录')
    tenant=(await q.one("SELECT space FROM members WHERE actor=$1 AND revoked IS NULL AND (NOT $2::boolean OR role='student') ORDER BY joined LIMIT 1",actor,!!auth.learnerOnly))?.space
    check(tenant,403,'没有可用空间')
    if(auth.imported&&auth.learnerOnly){
      const personal=await q.one(`SELECT s.id FROM spaces s JOIN members m ON s.id=m.space
        WHERE s.owner=$1 AND m.actor=$1 AND m.role='student' AND m.revoked IS NULL
        AND NOT s.demo AND s.kind='family' ORDER BY m.joined LIMIT 1`,actor)
      if(personal)tenant=personal.id
      else{
        check(b.personalWorkspace===true,428,'请确认创建个人学习空间，原共享资料和订单将继续保留在旧空间。')
        q.solo=true
        tenant=await space(q,actor,{...b,simple:true,kind:'family',label:'我的学习'},now)
      }
    }
    if(b.binding){
      const code=await q.one(`UPDATE binding_keys SET consumed=$3 WHERE student=$1 AND digest=$2 AND expires>$3
        AND consumed IS NULL AND revoked IS NULL RETURNING id,space`,actor,hash(text(b.binding,60)),now)
      check(code,403,'绑定链接无效或与当前账号不符')
      check(await q.one('SELECT 1 FROM members WHERE actor=$1 AND space=$2 AND revoked IS NULL',actor,code.space))
      tenant=code.space
      await q.audit({actor,space:tenant,now},'device.verified',code.id)
    }
  }else if(action==='register'){
    check(b.consent===true,422,'请确认试点说明')
    actor=await account(q,auth)
    await q.bos?.birth(q,actor,now,b.kind==='school'?'teacher':'register',q.solo?'student':b.kind==='school'?'teacher':'parent')
    if(proof){
      const row=await q.one('INSERT INTO parent_emails(actor,address,verified_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING actor',actor,proof.email,now)
      check(row,409,'此邮箱已注册，请直接登录。')
    }
    tenant=await space(q,actor,b,now)
  }else if(action==='demo'){
    actor=await account(q)
    tenant=await space(q,actor,{label:'向日葵之家',kind:'family'},now,true)
    for(const [name,g] of [['小满',4],['小禾',7]]){
      await q.run(`INSERT INTO members(space,actor,label,role,grade,joined) VALUES($1,$2,$3,'student',$4,$5)`,tenant,await account(q),name,g,now)
    }
    const result=await session(q,sid,actor,tenant,now)
    await seed(q,await context(q,result.sid,now,null,true))
    return result
  }else return null
  if(action==='register'||action==='join')await q.acceptLegal?.(q,actor,now)
  if(action==='login'||action==='register')await q.audit({space:tenant,actor,now},'account.login')
  return session(q,sid,actor,tenant,now,auth?.nativeDigest)
}
export async function setupLearner(q,c,b){
  check(c.solo&&!c.demo&&!c.owner&&!c.heldSince&&!b.actor&&!b.student&&!b.space)
  const args=[c.space,c.actor]
  const entry=await q.one('SELECT * FROM solo_enrollments WHERE space=$1 AND student=$2 FOR UPDATE',...args)
  check(entry&&acceptedEdition(entry.edition)&&b.legalVersion===legalVersion,409,'请刷新后核对协议。')
  if(b.action==='activate'){
    check(c.grade&&entry.profile_at&&!entry.ai_at,409,'请刷新后查看服务配置。')
    check(b.ai===true&&typeof b.photo==='boolean',422,'请先确认在线辅导授权。')
    if(q.profiles)await q.profiles.activate(q,c,b)
    await q.run('UPDATE family_agents SET enabled=true,scan_ok=$3,scan_revision=scan_revision+1 WHERE space=$1 AND student=$2',...args,q.profiles?true:b.photo)
    await q.run('UPDATE solo_enrollments SET ai_at=$3 WHERE space=$1 AND student=$2',...args,c.now)
    await q.audit(c,'solo.authorized',c.actor)
    return {ok:true}
  }
  check(b.action==='complete'&&!entry.profile_at&&c.grade==null,409,'已保存，请刷新页面。')
  check(b.childConsent===true,422,'请由监护人确认保存孩子的学习档案。')
  const level=grade(b.grade)
  check(typeof b.province==='string'&&!!b.province.trim()&&matchesRegion(b),422,'请从下拉列表选择完整的省、市、区县。')
  profileFields(b)
  const label=b.name==null||b.name===''?'同学':studyName(b.name)
  await q.run(`UPDATE members SET grade=$3,grade_confirmed=$4,label=$5 WHERE space=$1 AND actor=$2`,...args,level,c.now,label)
  await q.run('INSERT INTO family_agents(space,student,enabled,scan_ok) VALUES($1,$2,false,false)',...args)
  c.grade=level
  await setRegion(q,c,b)
  if(q.profiles)await q.profiles.complete(q,c,b,entry.edition)
  else await localFields(q,c,b)
  await q.run('UPDATE solo_enrollments SET profile_at=$3 WHERE space=$1 AND student=$2',...args,c.now)
  await q.audit(c,'solo.enrolled.v2',c.actor)
  return {ok:true}
}
export async function manage(q,c,sid,action,b,auth,bridge){
  if(action==='logout'){
    await q.run('DELETE FROM sessions WHERE digest=$1',hash(sid))
    return {sid:''}
  }
  if(action==='persona'){
    check(c.demo)
    const actor=uuid(b.actor)
    check(await q.one('SELECT 1 FROM members JOIN accounts ON id=actor WHERE space=$1 AND actor=$2 AND revoked IS NULL AND demo',c.space,actor))
    return session(q,sid,actor,c.space,c.now)
  }
  if(action==='setGrade'){
    check(!c.owner)
    if(!c.solo||!c.personalKey)active(c)
    const next=grade(b.grade)
    check(b.previous===c.grade,409,'当前年级已经变化，请刷新后再操作')
    if(next!==c.grade){
      if(q.personalGuard){
        check(!await q.one("SELECT 1 FROM family_sheets WHERE space=$1 AND student=$2 AND formal AND state='open'",c.space,c.actor),423,'请先交卷。')
        await q.run("UPDATE family_sheets SET state='paused',version=version+1 WHERE space=$1 AND student=$2 AND state='open'",c.space,c.actor)
      }
      await q.run("UPDATE members SET grade=$3 WHERE space=$1 AND actor=$2 AND role='student' AND revoked IS NULL",c.space,c.actor,next)
      await q.audit(c,'grade.changed.'+c.grade+'.'+next,c.actor)
    }
    await q.run('UPDATE members SET grade_confirmed=$3 WHERE space=$1 AND actor=$2',c.space,c.actor,c.now)
    return {grade:next}
  }
  if(action==='switch'){
    check(await q.one('SELECT 1 FROM members WHERE space=$1 AND actor=$2 AND revoked IS NULL',uuid(b.space),c.actor))
    return session(q,sid,c.actor,b.space,c.now,c.native_digest)
  }
  check(c.owner&&!c.demo)
  if(action==='createSpace')return session(q,sid,c.actor,await space(q,c.actor,b,c.now),c.now)
  if(action==='invite')return invite(q,c,b)
  if(['createChild','resetChild','logoutChild','retain','device','unlinkDevice','resend'].includes(action)){
    check(c.kind==='family')
    return familyAction(q,c,action,b,auth,bridge)
  }
  if(action==='revoke'){
    const invitation=await q.one(`UPDATE invites SET revoked=$3 WHERE space=$1 AND (id=$2 OR accepted=$2)
      AND revoked IS NULL RETURNING id,accepted`,c.space,uuid(b.id),c.now)
    check(invitation,404,'该成员或邀请已失效')
    if(invitation.accepted){
      await remove(q,c.space,invitation.accepted,c.now)
      await revokeDevices(q,c,invitation.accepted)
    }
    await q.audit(c,'member.revoked',invitation.id)
    return {ok:true}
  }
  check(false,404,'无此操作')
}

async function revokeDevices(q,c,actor){
  await q.run('UPDATE binding_keys SET revoked=$3 WHERE space=$1 AND student=$2 AND consumed IS NULL AND revoked IS NULL',c.space,actor,c.now)
}
async function familyAction(q,c,action,b,auth,bridge){
  if(action==='createChild'){
    const existing=await q.one('SELECT target FROM family_actions WHERE space=$1 AND request=$2 AND command=$3 AND actor=$4',
      c.space,uuid(b.request),action,c.actor)
    if(existing){
      const prior=await q.one(`SELECT a.login,m.label,m.grade FROM members m JOIN accounts a ON a.id=m.actor
        WHERE m.space=$1 AND m.actor=$2 AND m.revoked IS NULL`,c.space,existing.target)
      check(prior&&prior.login===auth.login&&prior.label===text(b.name,16)&&prior.grade===b.grade,409,'此请求号已用于另一账号')
      return {actor:existing.target,replayed:true}
    }
    // Both paths reserve then consume the same seat, within this one transaction.
    const {ticket}=await invite(q,c,b)
    const {actor}=await claim(q,{ticket},auth,c.now,'created')
    await q.run('INSERT INTO family_actions VALUES($1,$2,$3,$4,$5)',c.space,b.request,action,c.actor,actor)
    await q.acceptLegal?.(q,actor,c.now)
    await q.audit(c,'student.created',actor)
    return {actor}
  }
  if(action==='resend'){
    active(c)
    const ticket=token()
    check(c.seating.pending.some(x=>x.id===uuid(b.id)),409,'请刷新后重新邀请')
    const row=await q.one(`UPDATE invites SET ticket=$3,expires=$4 WHERE space=$1 AND id=$2 AND accepted IS NULL
      AND revoked IS NULL RETURNING id`,c.space,b.id,hash(ticket),c.now+day)
    check(row)
    await q.audit(c,'invite.replaced',row.id)
    return {ticket}
  }
  const actor=uuid(b.actor)
  check(c.seating.students.some(s=>s.actor===actor),404,'未找到这个孩子')
  if(action==='retain'){
    active(c)
    await q.run(`UPDATE members SET preference=(SELECT coalesce(max(preference),0)+1 FROM members WHERE space=$1)
      WHERE space=$1 AND actor=$2`,c.space,actor)
    await q.audit(c,'seat.preferred',actor)
    return {ok:true}
  }
  if(action==='device'||action==='unlinkDevice'){
    await revokeDevices(q,c,actor)
    await q.audit(c,'device.'+action,actor)
    if(action==='unlinkDevice')return {ok:true}
    active(c)
    check(c.students.some(s=>s.actor===actor),409,'当前学生席位已暂停')
    const binding=token()
    await q.run('INSERT INTO binding_keys(id,space,student,digest,expires) VALUES($1,$2,$3,$4,$5)',
      id(),c.space,actor,hash(binding),c.now+600000)
    return {binding}
  }
  if(action==='resetChild'){
    const owner=await q.one('SELECT login,verifier,native_id,native_admin FROM accounts WHERE id=$1',c.actor)
    const [salt,expected]=owner.verifier.split('.')
    check(typeof b.parentPassword==='string'&&b.parentPassword.length<=128,422,'请验证家长密码')
    if(owner.native_id){
      check(bridge,503,'请使用统一入口')
      await bridge.verify(owner,b.parentPassword)
    }else{
    const bytes=await derive(b.parentPassword,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024})
    check(timingSafeEqual(bytes,Buffer.from(expected,'hex')),403,'家长密码不匹配')
    }
    check(typeof b.password==='string'&&b.password.length>=8&&b.password.length<=128,422,'新密码需 8–128 位')
    const next=randomBytes(16).toString('hex')
    const secret=await derive(b.password,next,32,{N:32768,r:8,p:1,maxmem:64*1024*1024})
    const target=await q.one('SELECT coalesce(native_login,login) AS login,native_id,native_admin FROM accounts WHERE id=$1',actor)
    if(target.native_id){
      check(owner.native_admin&&!target.native_admin&&bridge)
      await bridge.reset(target,b.password,c.native_digest)
    }
    await q.run('UPDATE accounts SET verifier=$2 WHERE id=$1 AND NOT demo',actor,next+'.'+secret.toString('hex'))
  }
  await revokeDevices(q,c,actor)
  await q.agent?.revoke(q,actor)
  await q.run('DELETE FROM sessions WHERE actor=$1',actor)
  await q.audit(c,'student.'+action,actor)
  return {ok:true}
}

export async function changeLogin(q,c,b,bridge=null,guardian=null){
  check(!c.demo&&!c.owner&&c.role==='student'&&!c.heldSince)
  const login=loginName(b.newLogin)
  check(!['admin','administrator','root','support','deeptutor'].includes(login),409,'该登录名不可用')
  const a=await q.one('SELECT * FROM accounts WHERE id=$1 AND NOT demo AND NOT native_admin FOR UPDATE',c.actor)
  check(a&&b.previousLogin===a.login,409,'登录名已变更，请重新打开个人中心。')
  const proof=guardian?b.currentPassword:b.proof,password=b.newPassword??''
  check(typeof proof==='string'&&proof.length>=6&&proof.length<=128,422,'请输入当前登录密码。')
  check(typeof password==='string'&&(!password||password.trim().length>=(c.solo?6:8)&&password.length<=128&&password!==proof),422,c.solo?'请使用不同的新密码，长度为 6 至 128 位。':'请使用不同的新密码，长度为 8 至 128 位。')
  check(password||login!==a.login,422,'请先修改登录名或填写新密码。')
  async function matches(value,hash){
    const [salt,h]=hash.split('.')
    return timingSafeEqual(await derive(value,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024}),Buffer.from(h,'hex'))
  }
  const imported=!!(a.native_id&&!a.managed_password&&q.managed&&bridge?.imported)
  if(imported){
    // Verify the legacy password without granting write access to the old user store.
    try{await bridge.login({...a,login:a.native_login||a.login},proof)}
    catch(error){
      if(error.status===401)check(false,422,'当前登录密码不正确。')
      throw error
    }
  }else if(a.native_id&&!a.managed_password){
    check(bridge?.matches(c.native_digest),403,'请从本机统一入口登录。')
    if(!password)await bridge.verify({...a,login:a.native_login||a.login},proof)
  }else check(await matches(proof,a.verifier),422,'当前登录密码不正确。')
  if(guardian&&password)check(!await matches(password,guardian),422,'登录密码和监护管理密码须不同。')
  check(!await q.one('SELECT 1 FROM accounts WHERE login=$1 AND id<>$2',login,c.actor),409,'该登录名不可用')
  const verifier=password?(await credentials(null,'register',{login,password},null,c.solo)).verifier:a.verifier
  await q.run(`UPDATE accounts SET native_login=CASE WHEN native_id IS NOT NULL THEN coalesce(native_login,login) END,
    login=$2, verifier=$3, managed_password=managed_password OR $4 WHERE id=$1`,c.actor,login,verifier,imported&&!!password)
  await q.run('DELETE FROM sessions WHERE actor=$1 AND stamp<>$2',c.actor,c.stamp)
  await revokeDevices(q,c,c.actor)
  await q.agent?.revoke(q,c.actor)
  await q.audit(c,'learner.credentials',c.actor)
  if(a.native_id&&!a.managed_password&&!imported&&password)await bridge.changeOwn(proof,password,c.native_digest)
  return {ok:true}
}
