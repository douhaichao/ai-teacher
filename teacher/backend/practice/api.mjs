import {randomUUID} from 'node:crypto'
import {digest,fail,openStore,wallet} from './store.mjs'
import {makeRule,assess,option,text} from './grading.mjs'
import {render,advise} from './tools.mjs'

const admin=u=>{if(!u.is_admin)fail(403,'只有家长可操作')}
const students=async call=>(await call('multi-user/users')).users.filter(x=>x.role==='user'&&x.preset==='learner'&&!x.disabled)
const select='SELECT a.*,p.delivered FROM assignments a LEFT JOIN payments p ON p.assignment=a.id '
function summary(a){
 return {id:a.id,title:a.title,grade:a.grade,learner:a.learner,state:a.state,version:a.version,mode:a.mode,
  created:a.created,paid:!!a.delivered}
}
export function practice(dir,deps){
 const store=openStore(dir)
 const {run,get,all,transaction}=store
 const pay=wallet(store,deps)
 const retry=setInterval(pay.deliver,60000)
 retry.unref();pay.deliver()
 function revision(item,owner){
  return get('SELECT * FROM revisions WHERE original=? AND owner=?',item,owner)
 }
 function affected(owner,item){
  return all('SELECT a.id,a.title,a.state,s.current_attempt FROM assignments a JOIN slots s ON s.assignment=a.id WHERE a.owner=? AND s.item=? ORDER BY a.created DESC',owner,item)
 }
 function itemId(learner,prompt,concept,hint,source,rule){
  return digest(JSON.stringify([learner,prompt,concept,hint,source,rule]))
 }
 function insertItem(q){
  run('INSERT OR IGNORE INTO items VALUES(?,?,?,?,?)',q.id,q.prompt,q.concept,q.hint,JSON.stringify(q.source))
  run('INSERT OR IGNORE INTO rubrics VALUES(?,?)',q.id,JSON.stringify(q.rule))
 }
 function correctKey(a,b){
  const item=get('SELECT i.* FROM slots s JOIN items i ON s.item=i.id WHERE s.id=? AND s.assignment=?',text(b.slot,64),a.id)
  if(!item)fail(404,'未找到本题')
  if(revision(item.id,a.owner))fail(409,'已存在修订记录，请刷新查看')
  const original=JSON.parse(get('SELECT rule FROM rubrics WHERE item=?',item.id).rule)
  const rule=makeRule({...original,answer:text(b.answer,300)})
  const source=JSON.parse(item.source)
  const id=itemId(a.learner,item.prompt,item.concept,item.hint,source,rule)
  if(id===item.id||revision(id,a.owner))fail(422,'新答案未变化，或已被其他版本替代')
  insertItem({...item,id,source,rule})
  run('INSERT INTO revisions VALUES(?,?,?,?,?)',item.id,a.owner,id,text(b.reason,300),Date.now())
  const rows=affected(a.owner,item.id)
  for(const row of rows){
   if(row.state==='cancelled')continue
   run("UPDATE assignments SET mode='manual',version=version+1 WHERE id=?",row.id)
   record(get('SELECT id,version FROM assignments WHERE id=?',row.id),'rubric.revised',id)
  }
  return {id:a.id,version:a.version,affected:rows}
 }
 const record=(a,kind,ref)=>run('INSERT INTO events(assignment,version,kind,ref,created) VALUES(?,?,?,?,?)',a.id,a.version,kind,ref,Date.now())
 function accessible(u,id){
  const a=get(select+'WHERE a.id=?',id)
  if(!a||(u.is_admin?a.owner!==u.user_id:a.learner!==u.user_id||a.state==='cancelled'))fail(404,'练习不可用')
  return a
 }
 function detail(u,a){
  const slots=all('SELECT * FROM slots WHERE assignment=? ORDER BY position',a.id)
  const questions=slots.map(s=>{
   const item=get('SELECT * FROM items WHERE id=?',s.item)
   const src=JSON.parse(item.source)
   const rule=JSON.parse(get('SELECT rule FROM rubrics WHERE item=?',s.item).rule)
   const history=all('SELECT * FROM attempts WHERE slot=? ORDER BY rowid',s.id).map(row=>{
    const decisions=all('SELECT * FROM decisions WHERE attempt=? ORDER BY seq',row.id)
    const changes=decisions.map(d=>({result:d.result,feedback:d.feedback,created:d.created,
     ...(u.is_admin?{actor:d.actor,evidence:JSON.parse(d.evidence)}:{})}))
    const out={id:row.id,answer:row.answer,helped:!!row.helped,certainty:row.certainty,created:row.created,changes}
    if(u.is_admin){
     const advice=get('SELECT response FROM advice WHERE attempt=?',row.id)
     if(advice)out.advice=JSON.parse(advice.response||'null')
    }
    return out
   })
   const out={id:s.id,status:s.status,helped:!!s.helped,prompt:item.prompt,concept:item.concept,
     kind:rule.kind,places:rule.places,unit:rule.unit,images:src.images||[],history}
   if(s.helped||u.is_admin)out.hint=item.hint
   if(u.is_admin){
    const {images,...source}=src
    Object.assign(out,{rule,source,itemVersion:item.id})
    const rev=revision(item.id,a.owner)
    if(rev){
     const updated=JSON.parse(get('SELECT rule FROM rubrics WHERE item=?',rev.replacement).rule)
     out.revision={answer:updated.answer,reason:rev.reason,affected:affected(a.owner,item.id)}
    }
   }
   return out
  })
  return {...summary(a),questions}
 }
 async function prepare(call,body){
  const child=(await students(call)).find(x=>x.id===body.learner)
  if(!child)fail(422,'请先选择一位学生')
  const level=(await call('auth/users/'+encodeURIComponent(child.username)+'/learner-profile')).learner_profile?.grade_level||''
  const grade=/七|初一|7/.test(level)?7:/四|4/.test(level)?4:0
  if(!grade)fail(422,'请先在学习档案填写年级')
  const title=text(body.title,80)
  const mode=option(body.mode,['manual','assist','auto'])
  if(mode==='auto'&&(body.allowAuto!==true||process.env.FAMILY_AUTO_GRADING==='0'))fail(422,'请确认允许自动判分')
  if(body.checked!==true||!Array.isArray(body.questions)||!body.questions.length||body.questions.length>12)fail(422,'请校对 1 至 12 道已学题目')
  const items=[]
  let imagesSize=0
  for(const [n,q] of body.questions.entries()){
   if(!q||typeof q!=='object')fail(422,'题目格式有误')
   const rule=makeRule(q)
   const prompt=text(q.prompt,1200),concept=text(q.concept,80),hint=text(q.hint??'',240,true)
   const source={kind:'original',grade,subject:'数学',edition:'未核',scope:'单个家庭指定学生',checked:true,
    region:text(body.region??'',40,true),schoolYear:text(body.schoolYear??'',20,true),
    term:option(body.term??'未核',['未核','上册','下册']),publisher:text(body.publisher??'',60,true),
    editionNote:text(body.editionNote??'',60,true),studied:true}
   if(q.material){
    if(!q.sha||!q.parts?.length||q.cropsChecked!==true)fail(422,'请先预览并核对题图片段')
    const {sha,parts,images}=await render(call,q.material,q.parts,q.sha)
    imagesSize+=images.join('').length
    if(imagesSize>6000000)fail(422,'题图较大，请缩小选区或分两份布置')
    Object.assign(source,{kind:'pdf',material:q.material,sha,parts,images,number:text(q.number||String(n+1),30)})
     const paper=call.paperMeta?.(q.material)
     if(paper){
      source.subject=paper.subject||'数学'
      source.region||=paper.area
      source.schoolYear||=paper.year
      if(source.term==='未核')source.term=({'上学期':'上册','下学期':'下册'})[paper.term]||source.term
     }
   }else if(q.parts?.length||q.sha)fail(422,'缺少原件')
   const id=itemId(child.id,prompt,concept,hint,source,rule)
   items.push({id,prompt,concept,hint,source,rule})
  }
  if(new Set(items.map(q=>q.id)).size!==items.length)fail(422,'同一份练习里有重复的题目')
  return {title,grade,items,mode}
 }
 function publish(u,body,ready){
  const id=randomUUID(),{title,grade,items,mode}=ready
  run('INSERT INTO assignments(id,learner,grade,owner,title,mode,created) VALUES(?,?,?,?,?,?,?)',
   id,body.learner,grade,u.user_id,title,mode,Date.now())
  for(const [i,q] of items.entries()){
   if(revision(q.id,u.user_id))fail(409,'此答案曾被修订，请使用核对后的参考答案')
   insertItem(q)
   run('INSERT INTO slots(id,assignment,position,item) VALUES(?,?,?,?)',randomUUID(),id,i,q.id)
  }
  record({id,version:1},'assignment.published',id)
  return {id,version:1}
 }
 function update(a){
  const states=all('SELECT status FROM slots WHERE assignment=?',a.id).map(s=>s.status)
  const state=states.includes('needs_review')?'review_pending':states.some(x=>['needs_help','incorrect'].includes(x))?'revise':
   states.length&&states.every(x=>x==='correct')?'approved':'assigned'
  run('UPDATE assignments SET version=?,state=? WHERE id=?',a.version,state,a.id)
  if(state==='approved'){
   record(a,'assignment.approved',a.id)
   pay.enqueue(a)
  }
  return {id:a.id,version:a.version,state}
 }
 function decide(a,s,id,actor,result,feedback,evidence,kind){
  run('INSERT INTO decisions(attempt,actor,result,feedback,evidence,created) VALUES(?,?,?,?,?,?)',
   id,actor,result,feedback,JSON.stringify(evidence),Date.now())
  run('UPDATE slots SET current_attempt=?,status=? WHERE id=?',id,result,s.id)
  record(a,kind,id)
 }
 function submit(a,s,b){
  if(!['todo','incorrect','needs_help'].includes(s.status))fail(409,'请等待批改或申请复核')
  const help=b.help===true
  if(help&&s.status==='needs_help')fail(409,'提示已打开')
  const answer=help?'':text(b.answer,1000)
  const certainty=option(b.certainty??'unsure',['sure','unsure'])
  const id=randomUUID()
  run('INSERT INTO attempts VALUES(?,?,?,?,?,?)',id,s.id,answer,certainty,Number(help||!!s.helped),Date.now())
  record(a,help?'help.requested':'attempt.recorded',id)
  if(help){
   run('UPDATE slots SET helped=1 WHERE id=?',s.id)
   decide(a,s,id,'student','needs_help','已请求提示',{},'help.opened')
  }else{
   const revised=revision(s.item,a.owner)
   const rule=JSON.parse(get('SELECT rule FROM rubrics WHERE item=?',revised?.replacement||s.item).rule)
   const verdict=assess(answer,rule)
   const automatic=a.mode==='auto'&&process.env.FAMILY_AUTO_GRADING!=='0'
   const result=automatic?verdict.result:'needs_review'
   const feedback=result==='incorrect'?'再检查一次，或者申请复核。':automatic?verdict.reason:'等待家长批改'
   decide(a,s,id,automatic?'rule':'pending',result,feedback,
    {item:revised?.replacement||s.item,engine:'literal-v1',...verdict},result==='needs_review'?'review.requested':'decision.finalized')
  }
  return {...update(a),attempt:id}
 }
 function revise(u,a,s,action,b){
  const feedback=text(b.feedback??'',450,true)
  if(s.status==='needs_help')fail(409,'请等待学生作答')
  if(action==='appeals'){
   if(!['incorrect','correct'].includes(s.status))fail(409,'该题正在等待复核')
   if(!feedback)fail(422,'请写下复核原因')
   decide(a,s,s.current_attempt,'student','needs_review',feedback,{},'appeal.created')
  }else{
   const result=option(b.result,['correct','incorrect'])
   if((result==='incorrect'||s.status!=='needs_review')&&!feedback)fail(422,'请写明订正或改判理由')
   const hasVerdict=get("SELECT 1 FROM decisions WHERE attempt=? AND result IN ('correct','incorrect')",s.current_attempt)
   if(hasVerdict&&!feedback)fail(422,'请留下复核依据')
   decide(a,s,s.current_attempt,u.user_id,result,feedback||'通过',{item:s.item},hasVerdict?'decision.corrected':'decision.finalized')
  }
  return update(a)
 }
 async function suggestion(u,a,s,body){
  if(a.mode!=='assist'||body.consent!==true||s.status!=='needs_review'||process.env.FAMILY_PRACTICE_AI==='0')fail(403,'本题暂不允许调用模型')
  const attempt=get('SELECT * FROM attempts WHERE id=?',s.current_attempt)
  const item=get('SELECT * FROM items WHERE id=?',s.item)
  const rule=JSON.parse(get('SELECT rule FROM rubrics WHERE item=?',s.item).rule)
  if(!rule.answer||JSON.parse(item.source).kind!=='original')fail(422,'仅支持有参考答案的纯文字题')
  const day=new Date(Date.now()+8*3600000).toISOString().slice(0,10)
  if(get('SELECT 1 FROM advice WHERE attempt=?',attempt.id))fail(409,'这次作答已请求过建议，请刷新或手工批改')
  if(get('SELECT count(*) n FROM advice WHERE day=?',day).n>=20)fail(429,'今天已达到 20 次试用上限，请手工批改')
  run('INSERT INTO advice(attempt,day) VALUES(?,?)',attempt.id,day)
  const data={ref:attempt.id,question:item.prompt,rule,answer:attempt.answer,helped:!!attempt.helped}
  const value=await (deps.advise||advise)(data)
  if(!value)fail(503,'未取得有效建议，原答已保存，请直接批改')
  const verdict=assess(attempt.answer,rule)
  if(verdict.result!=='needs_review'&&value.suggestion!==verdict.result){
   value.reason='AI 与本地规则不一致，请人工核对。'+value.reason
   value.suggestion='needs_review'
  }
  return value
 }
 async function route(call,u,req,path,body){
  const owner=u.is_admin
  if(!owner&&u.preset!=='learner')fail(403,'请使用家长或学生账号')
  if(req.method==='GET'){
   if(path==='roster'){
    admin(u)
    return (await students(call)).map(({id,username})=>({id,username}))
   }
   if(path==='notebook'){
    if(owner)fail(403,'请使用学生账号查看自己的错题')
    // Use the final decision for each attempt. A successful appeal removes
    // that miss, whereas a later correction keeps the original evidence.
    const rows=all(`SELECT a.id,a.grade,a.owner,a.title,s.position,s.status,i.concept,i.prompt
     FROM assignments a JOIN slots s ON s.assignment=a.id JOIN items i ON s.item=i.id
     WHERE a.learner=? AND a.state!='cancelled' AND EXISTS (
       SELECT 1 FROM attempts x WHERE x.slot=s.id AND x.answer!='' AND
       (SELECT d.result FROM decisions d WHERE d.attempt=x.id ORDER BY d.seq DESC LIMIT 1)='incorrect')
     ORDER BY (s.status='incorrect') DESC,a.created DESC,s.position`,u.user_id)
    const fresh=all(`SELECT a.id,a.grade,a.owner,s.position,i.concept,i.prompt FROM assignments a
     JOIN slots s ON s.assignment=a.id JOIN items i ON i.id=s.item
     WHERE a.learner=? AND a.state!='cancelled' AND s.status='todo'
     ORDER BY a.created DESC,s.position`,u.user_id)
    return rows.map(({owner,...row})=>{
     const match=fresh.find(f=>f.owner===owner&&f.grade===row.grade&&f.concept===row.concept&&f.prompt!==row.prompt)
     return {...row,next:match?{id:match.id,position:match.position}:null}
    })
   }
   if(path==='assignments'||path==='reviews'){
    if(path==='reviews')admin(u)
    const rows=all(select+'WHERE '+(owner?'a.owner':'a.learner')+'=? ORDER BY a.created DESC',u.user_id)
    return rows.filter(a=>(owner||a.state!=='cancelled')&&(path!=='reviews'||a.state==='review_pending')).map(summary)
   }
   if(/^assignments\/[\w-]+$/.test(path))return detail(u,accessible(u,path.slice(12)))
   fail(404,'没有找到练习')
  }
  if(req.method!=='POST'||!body||typeof body!=='object')fail(400,'请求有误')
  if(path==='preview'){
   admin(u)
   return render(call,body.material,body.parts,body.sha)
  }
  const key=req.headers['idempotency-key']
  if(typeof key!=='string'||!/^[\w-]{6,90}$/.test(key))fail(422,'缺少操作编号，请刷新')
  const version=req.headers['if-match']
  const sig=digest(JSON.stringify([path,version,body]))
  const replay=()=>{
   const r=get('SELECT * FROM requests WHERE actor=? AND key=?',u.user_id,key)
   if(r&&r.signature!==sig)fail(409,'同一编号的内容发生了变化，请重新提交')
   return r&&JSON.parse(r.response)
  }
  function commit(op){
   const result=transaction(()=>{
    const cached=replay()
    if(cached)return cached
    const data=op()
    run('INSERT INTO requests VALUES(?,?,?,?)',u.user_id,key,sig,JSON.stringify(data))
    return data
   })
   pay.deliver()
   return result
  }
  if(path==='assignments'){
   admin(u)
   const cached=replay()
   if(cached)return cached
   const ready=await prepare(call,body)
   const live=await call('auth/status')
   if(!live.authenticated||!live.is_admin||live.user_id!==u.user_id)fail(403,'请重新登录')
   if(!(await students(call)).some(c=>c.id===body.learner))fail(403,'学生状态已变化')
   return commit(()=>publish(u,body,ready))
  }
  const m=/^(assignments|attempts)\/([\w-]+)\/(attempts|decisions|appeals|advice|manual|cancel|corrections)$/.exec(path)
  if(!m)fail(404,'操作不可用')
  const [,target,id,action]=m
  if((target==='assignments')!==['attempts','manual','cancel','corrections'].includes(action))fail(404,'操作不可用')
  if(['attempts','appeals'].includes(action)){if(owner)fail(403,'只有学生本人可以提交')}
  else admin(u)
  const slot=target==='attempts'?get('SELECT s.* FROM slots s JOIN attempts t ON t.slot=s.id WHERE t.id=?',id):null
  if(target==='attempts'&&!slot)fail(404,'找不到该作答')
  const lookup=()=>accessible(u,slot?.assignment||id)
  const a=lookup()
  if(owner&&action!=='cancel'&&!(await students(call)).some(x=>x.id===a.learner))fail(403,'学生已停用，请先检查账号')
  const cached=replay()
  if(cached)return cached
  const check=cur=>{
   if(cur.state==='cancelled'||version!=='"'+cur.version+'"'||(slot&&slot.current_attempt!==id))
    fail(409,'记录已更新，请刷新后再操作')
  }
  check(a)
  if(action==='advice'){
   const value=await suggestion(u,a,slot,body)
   const live=await call('auth/status')
   if(!live.authenticated||live.user_id!==u.user_id||!live.is_admin||!(await students(call)).some(c=>c.id===a.learner))fail(403,'授权已失效')
   return commit(()=>{
    check(lookup())
    run('UPDATE advice SET response=? WHERE attempt=?',JSON.stringify(value),id)
    return {id:a.id,version:a.version}
   })
  }
  return commit(()=>{
   check(lookup())
   a.version++
   if(action==='corrections')return correctKey(a,body)
   if(action==='manual'||action==='cancel'){
    if(action==='cancel')run("UPDATE assignments SET state='cancelled',version=? WHERE id=?",a.version,a.id)
    else run("UPDATE assignments SET mode='manual',version=? WHERE id=?",a.version,a.id)
    record(a,'assignment.'+action,a.id)
    return {id:a.id,version:a.version}
   }
   if(action==='attempts'){
    const s=get('SELECT * FROM slots WHERE id=? AND assignment=?',text(body.slot,64),a.id)
    if(!s)fail(404,'题目不在本次作业内')
    return submit(a,s,body)
   }
   return revise(u,a,slot,action,body)
  })
 }
 route.close=()=>{clearInterval(retry);store.close()}
 return route
}
