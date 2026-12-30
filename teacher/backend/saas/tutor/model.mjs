import {id,scoped,hash} from '../db.mjs'
import {active,check,uuid} from '../validation.mjs'
import {settle,rate} from '../advisor.mjs'
import {localDay,fields} from './policy.mjs'
import {limits,reserveTeaching} from './allowance.mjs'
import {signalFor,coachContext,room,stoppedToday} from '../study/coaching.mjs'
import {branch,cardRevision,stepBranch} from '../study/cards.mjs'

const fallback={path:'local'}
export function selectCard(raw,card){
  if(typeof raw!=='string'||raw.length>384)return
  try{
    const v=JSON.parse(raw)
    if(Object.keys(v).sort().join(',')==='action,card,hypothesis,variant'&&v.variant===null&&
      v.card===card.code&&v.hypothesis===card.hypothesis&&card.actions.includes(v.action))return v.action
  }catch{}
}
async function authorized(q,c,b,config,studyCatalog){
  active(c)
  await studyCatalog(q,c)
  check(c.study?.coaching&&c.study.allowModel&&!c.owner&&c.kind==='family')
  check(!(await q.one('SELECT paused FROM study_preferences WHERE space=$1 AND student=$2',c.space,c.actor))?.paused)
  return scoped(q,c,async()=>{
    const {row,card,saved,target,prev,current}=await coachContext(q,c,b)
    const {p,time}=await room(q,c)
    check(time.usedMs<p.minutes*60000&&!await stoppedToday(q,c,target))
    check(row.course.pack&&saved?.reply?.suggest&&saved.previous===prev&&card?.code===saved.code&&p.model.includes(row.course.subject))
    if(c.catalog)check(c.catalog.packs.get(row.course.pack)?.revision===row.course.revision)
    let options,signal,context
    if(c.study.personalized){
      signal=await signalFor(q,c,target)
      check(saved.reply.canChange&&saved.version===cardRevision&&saved.consent===p.revision&&
        (!current||current.result==='incorrect')&&saved.proof===(signal?.version??null)&&!signal?.stopped&&time.left>=5)
      const alt=stepBranch(card,-1,null,null,row.course.passage,null,true)
      check(alt.changed&&alt.action!==saved.reply.action)
      options=[saved.reply,alt]
      context=signal?.failed?'retry':signal?.strong?'repeated':signal?.switchFrom?'change':'initial'
    }
    const stamp=hash(JSON.stringify([c.space,c.actor,c.stamp,c.period.ordered,localDay(c.now),c.grade,p.revision,prev,
      card.code,saved.at,c.catalog?.scope,row.id,row.course.revision,b.index,b.repeat,saved.proof,saved.version,context,options]))
    return {card:options?{...card,actions:options.map(o=>o.action)}:card,target,stamp,prev,context,options,row,saved}
  })
}
// The network call never holds the database writer. Late usage is settled even after consent is revoked.
export async function suggest(db,authorize,b,config,studyCatalog,reset=()=>{}){
  fields(b,['id','index','repeat','previous','request','round'])
  uuid(b.request)
  if(!config?.model?.enabled)return fallback
  let ticket
  try{
    ticket=await db.tx(async q=>{
      const c=await authorize(q)
      const info=await authorized(q,c,b,config,studyCatalog)
      await reserveTeaching(q,c,b.request,info.target,info.prev??id())
      const {card,target,stamp,context}=info
      return {card,target,stamp,context,space:c.space,actor:c.actor}
    })
  }catch(e){if([403,409,429].includes(e.status))return fallback;throw e}
  const {space,actor,card,stamp}=ticket
  const messages=[{role:'system',content:'只返回一个 JSON 对象，不要代码块。严格输出四个字段 {"card":"照抄输入card","hypothesis":"照抄输入hypothesis","action":"从actions原样选择一个字符串","variant":null}。initial 优先第一种讲法，retry、repeated 或 change 优先第二种。不要输出 actions 或 context。'},
    {role:'user',content:JSON.stringify({card:card.code,hypothesis:card.hypothesis,actions:card.actions,context:ticket.context})}]
  const log=path=>db.tx(q=>q.run('UPDATE study.model_calls SET path=$4 WHERE space=$1 AND student=$2 AND request=$3',space,actor,b.request,path))
  const query=async()=>{
    try{
      const response=await config.model.send({model:rate.model,messages,max_tokens:limits.output,response_format:{type:'json_object'},stream:false,thinking:{type:'disabled'}})
      const u=response?.usage
      await db.tx(q=>settle(q,space,actor,b.request,u?.prompt_tokens,u?.completion_tokens))
      reset()
      if(u.prompt_tokens>limits.input||u.completion_tokens>limits.output)return null
      return selectCard(response?.choices?.[0]?.message?.content,card)
    }catch{return null}
  }
  let timer
  const action=await Promise.race([query(),new Promise(resolve=>{
    timer=setTimeout(()=>resolve('timeout'),Math.min(limits.ms,config.model.timeoutMs??limits.ms))
  })])
  clearTimeout(timer)
  const picked=!!action&&action!=='timeout'
  try{
    return await db.tx(async q=>{
      const c=await authorize(q)
      const current=await authorized(q,c,b,config,studyCatalog)
      check(current.stamp===stamp)
      const {options,saved,row}=current
      let reply
      if(options){
        reply={...options[picked?card.actions.indexOf(action):0]}
        delete reply.suggest
        if(picked)reply.byModel=true
        saved.reply=reply
        saved.path=picked?'model':'fallback'
        await scoped(q,c,async()=>{
          await q.run('UPDATE assignments SET progress=$1 WHERE space=$2 AND student=$3 AND id=$4',JSON.stringify(row.progress),space,actor,row.id)
          if(current.prev&&!b.repeat)await q.run(`UPDATE study.coaching SET state=state||jsonb_build_object('teaching',$5::text)
            WHERE space=$1 AND student=$2 AND target=$3 AND local_day=$4 AND kind='probe' AND state->>'previous'=$6`,
            space,actor,current.target,localDay(c.now),reply.action,current.prev)
        })
      }else if(picked)reply=branch({...card,evidence:false},action===card.actions[0]?card.correct:-1)
      await q.run('UPDATE study.model_calls SET path=$4 WHERE space=$1 AND student=$2 AND request=$3',space,actor,b.request,picked?'model/'+action:action||'invalid')
      return picked?{path:'model',reply}:fallback
    })
  }catch{await log('stale');return fallback}finally{reset()}
}
