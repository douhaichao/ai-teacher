import {instrument,captureSignup,promotionReport,validVisit,downloadReader} from './promotion.mjs'
import {readFile} from 'node:fs/promises'
import {hash,id,token} from '../../backend/saas/db.mjs'
import {validateChange} from '../../backend/saas/cloud/reason-quota.mjs'
import {releaseControl} from '../../backend/saas/study/rollout.mjs'
import {openContent} from './content.mjs'
import {authorization,normalize,readConfig,contentRoles} from './auth.mjs'
import {install,materialize,onlyUsers,collect,birth,audit} from './store.mjs'
import {filters,requireThat,date} from '../metrics/model.mjs'
import {calculator} from './compute.mjs'
import {csv} from './csv.mjs'
import {casework,duty,reports,safeMeta,validId as validTicket} from './casework.mjs'

const pages=new Map([['/bos','overview'],['/bos/','overview'],['/bos/users','users'],['/bos/learning','learning'],['/bos/reviews','reviews']])
const parts=new Map([['/bos/privacy.mjs',['privacy.mjs','text/javascript']],['/bos/privacy.css',['privacy.css','text/css']],['/bos/content.mjs',['content.mjs','text/javascript']],['/bos/content.css',['content.css','text/css']],['/bos/app.mjs',['app.mjs','text/javascript']],['/bos/app.css',['app.css','text/css']]])
const messages={401:'请先登录运营账号',403:'当前账号没有运营权限',404:'未找到该入口',409:'页面已失效，请刷新',422:'请检查筛选条件',429:'请求频繁，请稍后再试',503:'报表暂时不可用，请稍后再试'}
const keys=(o,allowed)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>allowed.includes(k))
export async function createBos({file,db,promotionFile=null,profiles=null,mastery=false,solo=false,official=false,now=Date.now,packs,home,origin=null,catalog,editorial,reasonQuota=null,localTutor=false}){
  const config=()=>{
    const settings=readConfig(file)
    if(settings)settings.pilotReports??=process.env.DEEPTUTOR_PILOT_REPORTS==='1'
    return settings
  }
  const original=config()
  if(!original)return null
  const taken=await db.tx(q=>q.one('SELECT 1 FROM accounts WHERE login=ANY($1::text[])',original.operators.map(o=>o.name)))
  if(taken)throw Error('Operator name collision')
  await install(db,original,now(),profiles?365:90)
  const auth=authorization(config,now),compute=calculator()
  const tracking=solo&&promotionFile?await instrument(db,now):null
  const downloads=tracking?downloadReader(promotionFile):null
  let snapshot=null,pending=null,revision=0,stale=false,signature=''
  const rounds=new Map(),limit=new Map(),responses=new Map()
  const names=new Set(original.operators.map(o=>o.name))
  const reserved=x=>names.has(normalize(x))||!!config()?.operators.some(o=>o.name===normalize(x))
  function invalidateReports(){
    revision++;snapshot=pending=null;responses.clear()
  }
  function reset(){
    invalidateReports();rounds.clear()
  }
  function context(visit){
    const s=config()
    if(!s?.enabled)return null
    const practice=s.practice===true
    return {birth:async(q,actor,at,channel,role)=>{
        await birth(q,actor,at,channel,role)
        if(tracking&&role==='student'&&channel==='register')await captureSignup(q,actor,at,visit)
      },
      issue(c,p){
        if(!practice||c.owner||c.demo)return
        const issued=now(),key=token()
        for(const [k,v] of rounds)if(v.until<issued)rounds.delete(k)
        if(rounds.size>=8000)rounds.delete(rounds.keys().next().value)
        rounds.set(key,{id:id(),account:c.actor,space:c.space,stamp:c.stamp,pack:p.pack,until:issued+2*3600000})
        return key
      },
      async checked(q,c,p,key,results){
        const r=rounds.get(key)
        if(!practice||!r||r.until<now()||r.account!==c.actor||r.space!==c.space||r.pack!==p.pack||r.stamp!==c.stamp||c.owner||c.demo)return
        await collect(q,`INSERT INTO bos.checks VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
          r.id,r.space,c.actor,c.now,p.grade,p.subject,results.length,results.filter(x=>x.result==='correct').length)
      }}
  }
  const configTag=s=>hash(JSON.stringify([s,catalog?.(now()).tag]))
  async function syncSettings(s){
    const tag=configTag(s)
    if(signature!==tag){
      const changed=signature!==''
      if(changed)reset()
      await audit(db,null,changed?'config.changed':'config.loaded',200,{version:tag.slice(0,16),enabled:s.enabled},now())
      signature=tag
    }
  }
  await syncSettings(original)
  async function signIn(input,sid){
    let login
    try{
      if(origin)throttle('operators','signIn',20)
      login=await auth.login(input)
      await audit(db,login.actor,'login',200,{},now())
      await db.tx(q=>q.run('DELETE FROM sessions WHERE digest=$1',hash(sid||'')))
      auth.drop(sid)
      return login.sid
    }catch(e){
      if(login)auth.drop(login.sid)
      await audit(db,null,'login',e.bosStatus||503,{},now()).catch(()=>{})
      throw Object.assign(Error(e.bosStatus===429?messages[429]:'账号或密码不匹配'),{status:e.bosStatus||503})
    }
  }
  function throttle(actor,key,max){
    const k=actor+':'+key,ts=now(),a=(limit.get(k)||[]).filter(t=>t>ts-60000)
    requireThat(a.length<max,429);a.push(ts);limit.set(k,a)
  }
  async function current(settings,refresh){
    const s={...settings,individual:solo}
    const at=now()
    if(!refresh&&snapshot&&!stale&&!snapshot.unavailable&&at-snapshot.at<300000&&date(snapshot.at)===date(at))return snapshot
    if(!pending){
      const ver=revision
      const valid=()=>revision===ver&&now()-at<240000
      pending=materialize(db,s,packs,home,at,catalog?.(at),valid).then(r=>{
        requireThat(valid(),409)
        snapshot=r;stale=false;responses.clear()
        return r
      }).catch(async e=>{
        if(ver!==revision)throw e
        if(snapshot&&!snapshot.unavailable){stale=true;return snapshot}
        const partial=await onlyUsers(db,s,at)
        requireThat(ver===revision,409)
        responses.clear();snapshot=partial;stale=false
        return partial
      }).finally(()=>{if(ver===revision)pending=null})
    }
    return pending
  }
  let studio
  if(!origin){
    try{studio=await openContent(file,config,editorial)}
    catch{console.warn('隔离编题库未启用，请核对本机配置')}
  }
  async function handle({req,res,p,sid,body,json,writeCookies}){
    let session,op='unknown',criteria={},audited=false
    const started=performance.now()
    const record=async status=>{
      const stats=profiles?{...criteria,elapsedMs:Math.round(performance.now()-started)}:criteria
      await audit(db,session?.actor||null,op,status,stats,now());audited=true
    }
    try{
      const s=config()
      if(!s){reset();return json(404,{error:messages[404]})}
      await syncSettings(s)
      if(!s.enabled)return json(404,{error:messages[404]})
      const page=p==='/bos/promotion'?'promotion':p==='/bos/privacy'?'privacy':p==='/bos/content'?'content':pages.get(p),part=parts.get(p)
      const route=/^\/bos\/api\/(access|promotion|overview|users|learning|reviews|content|tutorRelease|reasonQuota|mastery|soloRisk|gift|loginControl|casework|privacyCases|export|logout)$/.exec(p)?.[1]
      requireThat((req.method==='GET'&&(page||part))||(req.method==='POST'&&route),404)
      op=page?'page.'+page:part?'static':route
      const wasOperator=auth.known(sid)
      session=auth.resolve(sid)
      if(!session){
        if(wasOperator)throw {bosStatus:403}
        const ordinary=sid&&await db.tx(q=>q.one('SELECT 1 FROM sessions WHERE digest=$1 AND expires>$2',hash(sid),now()))
        if(ordinary)throw {bosStatus:403}
        if(page){
          await record(401)
          res.writeHead(302,{Location:'/?next='+encodeURIComponent(p)});res.end();return
        }
        throw {bosStatus:401}
      }
      const control=()=>!origin&&localTutor&&auth.resolve(sid)===session&&
        config()?.operators.some(o=>o.id===session.actor&&(o.tutorControl===true||o.tutorControl===undefined&&o.name==='admin'&&o.export===true))
      const soloAdmin=()=>solo&&auth.resolve(sid)===session&&config()?.operators.some(o=>
        o.id===session.actor&&(o.tutorControl===true||o.tutorControl===undefined&&o.name==='admin'&&o.export===true))
      const currentOp=()=>auth.resolve(sid)===session?config()?.operators.find(o=>o.id===session.actor):null
      const canPrice=()=>soloAdmin()&&currentOp()?.name==='admin'&&currentOp()?.export===true
      const caseRole=()=>profiles?duty(currentOp()):null
      const privacyAdmin=()=>caseRole()==='privacy'
      const canReport=()=>!!currentOp()&&reports(currentOp())
      const canPromote=()=>!!tracking&&canPrice()&&canReport()&&!currentOp()?.caseRole
      if(page==='promotion')requireThat(canPromote(),403)
      const canGift=()=>canPrice()&&canReport()&&!currentOp()?.caseRole&&currentOp()?.grantControl!==false
      if(page==='privacy'||part?.[0].startsWith('privacy.'))requireThat(caseRole(),403)
      if(!canReport()&&(page||part)&&page!=='privacy'&&!['privacy.mjs','privacy.css','app.css'].includes(part?.[0])){
        requireThat(page&&caseRole(),403);await record(302)
        res.writeHead(302,{Location:'/bos/privacy'});return res.end()
      }
      const scopes=()=>studio?.available()&&auth.resolve(sid)===session?contentRoles(config(),session,studio.domain):[]
      if(page==='content'||part?.[0].startsWith('content.'))requireThat(scopes().length>0,403)
      if(page||part){
        const [name,mime]=part||[page==='privacy'?'privacy.html':page==='content'?'content.html':'index.html','text/html']
        const data=await readFile(new URL('../web/'+name,import.meta.url))
        if(page)await record(200)
        requireThat(auth.resolve(sid)===session,403)
        res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'});return res.end(data)
      }
      requireThat(req.headers.origin===(origin??'http://'+req.headers.host)&&req.headers['content-type']==='application/json',403)
      let b
      try{b=await body(req)}catch{throw {bosStatus:422}}
      if(route==='access'){
        requireThat(keys(b,[]))
        await record(200)
        requireThat(auth.resolve(sid)===session&&signature===configTag(config()),403)
        return json(200,{...(caseRole()?{caseRole:caseRole(),reports:canReport()}:{}),...(privacyAdmin()?{privacyCases:true}:{}),...(canPromote()?{promotion:true}:{}),...(canGift()?{gift:true,grantEnabled:official}:{}),...(soloAdmin()?{soloRisk:true,mastery:true,pricing:canPrice()}:{}),...(control()?{tutorControl:true,...(mastery?{mastery:true}:{}),...(reasonQuota?{reasonQuota:true}:{})}:{}),...(scopes().length?{content:true}:{}),stamp:session.stamp,export:session.allowExport&&canReport(),expires:session.until,snapshotId:snapshot?.id??null})
      }
      requireThat(req.headers['x-session-stamp']===session.stamp,409)
      if(route==='logout'){
        auth.drop(sid);writeCookies(res,'','')
        await record(200)
        return json(200,{ok:true})
      }
      throttle(session.actor,'query',100)
      if(route==='casework'){
        criteria=safeMeta(b)
        throttle(session.actor,'casework',30)
        const role=caseRole()
        requireThat(role,403)
        const can=(who,roles)=>config()?.operators.some(o=>o.id===who&&o.read===true&&!o.revoked&&(!o.expires||o.expires>now())&&roles.includes(duty(o)))
        const result=await db.tx(async q=>{
          requireThat(caseRole()===role,403)
          const out=await casework(q,session.actor,role,b,now(),can)
          requireThat(caseRole()===role&&signature===configTag(config()),403)
          return out
        })
        await record(200)
        requireThat(caseRole()===role&&signature===configTag(config()),403)
        return json(200,result)
      }
      if(route==='privacyCases'){
        if(validTicket(b?.ticket))criteria={ticket:b.ticket}
        requireThat(privacyAdmin(),403)
        requireThat(b?.action==='list'?keys(b,['action','offset']):keys(b,['ticket','action','previous','confirmed']),422)
        let result
        try{
          result=await db.tx(async q=>{
            requireThat(privacyAdmin(),403)
            const out=await profiles.cases(q,session.actor,b,now())
            requireThat(privacyAdmin(),403)
            return out
          })
        }catch(e){throw {bosStatus:e.bosStatus??([409,422].includes(e.status)?e.status:503)}}
        criteria={action:b.action,...(b.ticket?{ticket:b.ticket}:{})}
        await record(200)
        requireThat(privacyAdmin(),403)
        return json(200,result)
      }
      requireThat(canReport(),403)
      if(route==='promotion'){
        requireThat(canPromote(),403)
        requireThat(keys(b,['filters','refresh'])&&(!('refresh' in b)||typeof b.refresh==='boolean'))
        throttle(session.actor,'promotion',40)
        const result=await promotionReport(db,s,now(),b.filters??{},downloads)
        criteria=result.filters
        await record(200)
        requireThat(canPromote()&&signature===configTag(config()),403)
        return json(200,result)
      }
      if(route==='loginControl'){
        requireThat(canGift(),403)
        requireThat(keys(b,['login','blocked','confirmed','joined'])&&typeof b.blocked==='boolean'&&
          b.confirmed===true&&typeof b.login==='string'&&Number.isSafeInteger(b.joined),422)
        throttle(session.actor,op,15)
        await db.tx(async q=>{
          const user=await q.one(q.managed?`SELECT a.id,d.space FROM accounts a JOIN teacher_directory d ON a.id=d.id
            WHERE a.login=$1 AND d.joined=$2 AND a.login_blocked<>$3 FOR UPDATE OF a`:
            `SELECT a.id,s.id AS space FROM accounts a JOIN spaces s ON s.owner=a.id
            JOIN members m ON m.actor=a.id AND m.space=s.id WHERE a.login=$1 AND m.joined=$2
            AND NOT a.demo AND NOT s.demo AND m.role='student' AND m.revoked IS NULL
            AND s.kind='family' AND a.login_blocked<>$3 FOR UPDATE OF a`,b.login,b.joined,b.blocked)
          requireThat(user&&!(s.excluded??[]).includes(user.space),409)
          await q.run('UPDATE accounts SET login_blocked=$1 WHERE id=$2',b.blocked,user.id)
          if(b.blocked)await q.run('DELETE FROM sessions WHERE actor=$1',user.id)
          await q.audit({actor:user.id,space:user.space,now:now()},b.blocked?'login.blocked':'login.restored',session.actor)
          requireThat(canGift()&&signature===configTag(config()),403)
        })
        await record(200)
        return json(200,{ok:true})
      }
      if(route==='gift'){
        requireThat(official||b?.action==='list',403)
        requireThat(canGift(),403)
        const issue=b?.action==='issue'
        op=issue?'gift.issue':b?.action==='list'?'gift.list':'gift.lookup'
        throttle(session.actor,op,issue?8:op==='gift.list'?40:24)
        const {gift}=await import('./gift.mjs')
        const result=await db.tx(async q=>{
          requireThat(canGift(),403)
          const out=await gift(q,b,session,profiles,now(),s.excluded??[])
          requireThat(canGift()&&signature===configTag(config()),403)
          return out
        })
        // Issuance and its audit row committed together. Never journal a login.
        if(issue&&!result.repeated){audited=true;invalidateReports()}
        else{
          if(issue)op='gift.replay'
          await record(200)
        }
        requireThat(canGift(),403)
        return json(200,result)
      }
      if(route==='soloRisk'){
        requireThat(soloAdmin(),403)
        throttle(session.actor,'soloRisk',25)
        if(b?.action==='publish'){
          requireThat(canPrice(),403)
          requireThat(keys(b,['action','revision','trial','trial_on','month','month_on','year','year_on','trial_percent']),422)
          const {prices}=await import('../../backend/saas/solo/offers.mjs')
          const result=await db.tx(async q=>{
            requireThat(canPrice(),403)
            const value=await prices(q,b)
            requireThat(canPrice(),403)
            return value
          }).catch(e=>{if([409,422].includes(e.status))throw {bosStatus:e.status};throw e})
          criteria={action:'publish',...result}
          await record(200)
          requireThat(canPrice(),403)
          return json(200,result)
        }
        requireThat(b?.action==='status'?keys(b,['action']):keys(b,['action','enabled','daily','cycle','platform','confirmed','revision']),422)
        const {riskPolicy}=await import('../../backend/saas/solo/meter.mjs')
        const result=await db.tx(async q=>{
          requireThat(soloAdmin(),403)
          const value=await riskPolicy(q,b,now())
          if(canPrice())value.pricing=await (await import('../../backend/saas/solo/offers.mjs')).prices(q)
          if(profiles?.practice){
            const {practiceSummary}=await import('../../backend/saas/live/schedule.mjs')
            value.practice=await practiceSummary(q,now())
          }
          requireThat(soloAdmin(),403)
          return value
        }).catch(e=>{if([409,422].includes(e.status))throw {bosStatus:e.status};throw e})
        criteria={action:b.action,revision:result.revision,enabled:result.enabled,daily:result.daily,cycle:result.cycle,platform:result.platform}
        await record(200)
        requireThat(soloAdmin(),403)
        return json(200,result)
      }
      if(route==='mastery'){
        const canManage=()=>mastery&&(control()||soloAdmin())
        requireThat(canManage(),403)
        throttle(session.actor,'mastery',25)
        const result=await db.tx(async q=>{
          requireThat(canManage(),403)
          if(b?.action==='status'&&keys(b,['action']))return q.one('SELECT goal,revision FROM family_mastery_rule WHERE singleton=1')
          requireThat(keys(b,['action','confirmed','goal','revision'])&&b.action==='update'&&b.confirmed===true&&
            Number.isSafeInteger(b.revision)&&Number.isInteger(b.goal)&&b.goal>=2&&b.goal<=5,422)
          const row=await q.one('UPDATE family_mastery_rule SET goal=$1,revision=revision+1 WHERE singleton=1 AND revision=$2 RETURNING goal,revision',b.goal,b.revision)
          requireThat(row,409)
          requireThat(canManage(),403)
          return row
        })
        criteria={action:b.action,...result}
        await record(200)
        requireThat(canManage(),403)
        return json(200,result)
      }
      if(route==='reasonQuota'){
        requireThat(control()&&reasonQuota,403)
        throttle(session.actor,'reasonQuota',25)
        let result
        try{
          if(b?.action==='status'&&keys(b,['action']))result=await reasonQuota.read()
          else{
            validateChange(b)
            result=await reasonQuota.update(b,control)
          }
        }catch(e){throw {bosStatus:[403,409,422].includes(e.status)?e.status:503}}
        requireThat(control(),403)
        criteria={action:b.action,mode:result.mode,revision:result.revision,dailyFen:result.dailyFen,cycleFen:result.cycleFen}
        await record(200)
        requireThat(control(),403)
        return json(200,{...result,source:reasonQuota.source})
      }
      if(route==='tutorRelease'){
        requireThat(control(),403)
        requireThat(keys(b,['action','confirmed','stage','scope','spaces','revision','cloud']))
        throttle(session.actor,'release',30)
        let result
        try{
          result=await db.tx(async q=>{
            requireThat(control(),403)
            const status=await releaseControl(q,session.actor,now(),b)
            requireThat(control(),403)
            return status
          })
        }catch(e){throw {bosStatus:e.bosStatus??([403,409,422].includes(e.status)?e.status:503)}}
        if(b.action==='update')reset()
        criteria={action:b.action,stage:result.stage,protocol:result.protocol,limited:result.limited}
        await record(200)
        requireThat(control(),403)
        return json(200,result)
      }
      if(route==='content'){
        requireThat(scopes().length>0,403)
        let result
        try{
          result=await studio.handle({actor:session.actor,now,can:role=>scopes().includes(role)},b)
        }catch(e){throw {bosStatus:[403,404,409,422,429].includes(e.status)?e.status:503}}
        criteria={action:b.action}
        await record(200)
        requireThat(scopes().length>0&&signature===configTag(config()),403)
        return json(200,result)
      }
      const exp=route==='export',section=exp?b.section:route
      requireThat(keys(b,exp?['snapshotId','filters','section']:['snapshotId','filters','refresh'])&&[...pages.values()].includes(section))
      if(exp){requireThat(session.allowExport,403);throttle(session.actor,'export',8)}
      if(b.refresh){requireThat(b.refresh===true);throttle(session.actor,'refresh',8)}
      requireThat(!b.snapshotId||typeof b.snapshotId==='string')
      if(exp)requireThat(snapshot&&(!snapshot.unavailable||section==='users'||(section==='overview'&&snapshot.pop.individual))&&b.snapshotId===snapshot.id&&!stale&&now()-snapshot.at<300000,409)
      const data=exp?snapshot:await current(s,b.refresh)
      if(!exp&&b.snapshotId&&!data.unavailable)requireThat(data.id===b.snapshotId,409)
      const f=filters(b.filters??{},data.at)
      if(section==='users'||section==='overview'){
        requireThat(!f.subject&&f.grade===null)
        if(solo)f.scope='all'
      }
      if(section!=='learning')requireThat(f.source==='formal')
      criteria={section,...f,snapshot:data.id,metricVersion:solo&&['users','overview'].includes(section)?3:data.inventory?2:1}
      const k=JSON.stringify(criteria)
      if(exp)requireThat(responses.get(k)?.seen.has(session.stamp),409)
      if(!responses.has(k)){
        if(responses.size>=100)responses.delete(responses.keys().next().value)
        const job=compute(data,f,section,()=>data===snapshot)
        responses.set(k,{job,seen:new Set()})
      }
      const cached=responses.get(k)
      let model
      try{model=await cached.job}catch(e){if(responses.get(k)===cached)responses.delete(k);throw e}
      requireThat(data===snapshot&&responses.get(k)===cached,409)
      const output={...model,status:stale?'stale':data.unavailable&&!model.individual&&section!=='users'?'partial':'ready'}
      // The report cache is shared. Authorize both JSON and CSV on each request,
      // stripping only the response copy so a reader cannot change admin results.
      if(output.receipts&&(!canPrice()||currentOp()?.caseRole))delete output.receipts
      const content=exp?csv(output):null
      await record(200)
      requireThat(auth.resolve(sid)===session&&signature===configTag(config()),403)
      requireThat(data===snapshot,409)
      if(exp)requireThat(!stale&&now()-data.at<300000&&date(now())===date(data.at),409)
      if(!exp){cached.seen.add(session.stamp);return json(200,output)}
      res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="bos-'+section+'-'+f.end+'.csv"'})
      return res.end(content)
    }catch(e){
      let code=e.bosStatus||503
      if(!audited)try{await record(code)}catch{code=503}
      if(pages.has(p)&&code===403){
        res.writeHead(403,{'Content-Type':'text/html; charset=utf-8'});return res.end('<!doctype html><html lang="zh"><meta charset="utf-8"><title>无运营权限</title><h2>当前账号没有运营权限</h2><p>请先回到学习桌退出，再用运营账号登录。</p><a href="/">返回学习桌</a></html>')
      }
      if(op==='gift.list'&&code===422)return json(code,{error:'请检查账号关键词和筛选条件。'})
      if(op==='gift.lookup'||op==='gift.issue'){
        const message=code===409&&e.giftMessage||code===422&&'请核对账号、开通方式和结束日期。'
        return json(code,{error:message||messages[code]||messages[503]})
      }
      const quotaError=op==='reasonQuota'&&({503:'无法核对 MySQL 额度，付费追问暂不可用',409:'规则已变更，请刷新后再设置',422:'请检查额度和管理模式'})[code]
      return json(code,{error:quotaError||messages[code]||messages[503]})
    }
  }
  return {handle,signIn,context,reserved,resolve:auth.resolve,drop:auth.drop,reset,validVisit,view:tracking?.view,close:()=>{tracking?.close();return studio?.close()}}
}
