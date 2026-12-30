import {readFileSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {allowed,fingerprint,validatePolicy,verifiedPacks,requireValid} from './rights.mjs'

function read(path,limit){
  const stat=statSync(path)
  requireValid(stat.isFile()&&stat.size>0&&stat.size<=limit)
  return readFileSync(path,'utf8')
}
// Only a verified private snapshot is installed here. A policy change takes effect on the next request,
// including when a task was created under an older edition. No implicit access to the complete library.
export function loadPilotCatalog(dir){
  let previous='',current,loaded,highest=0
  const rounds=new Map()
  function refresh(){
    try{
      const raw=read(join(dir,'policy.json'),2*1024*1024)
      if(previous!==raw){
        const policy=validatePolicy(JSON.parse(raw))
        requireValid(policy.generation>highest)
        current={...policy,byRevision:new Map(policy.grants.map(g=>[g.revision,g]))}
        previous=raw;highest=policy.generation
        rounds.clear()
      }
      return current
    }catch{return null}
  }
  function contents(policy){
    if(loaded?.version!==policy.version){
      const bundle=JSON.parse(read(join(dir,policy.version+'.json'),16*1024*1024))
      const rows=verifiedPacks(bundle,policy.version)
      loaded={version:policy.version,rows}
    }
    return loaded.rows
  }
  function status(){
    const policy=refresh()
    if(!policy)return {source:'unavailable'}
    if(!policy.enabled)return {source:'disabled'}
    try{
      const rows=contents(policy)
      const now=Date.now(),active=[...rows.values()].filter(row=>{
        const g=policy.byRevision.get(row.revision)
        return g?.pack===row.pack&&g.state==='active'&&g.from<=now&&(g.until===null||g.until>now)
      })
      const items=active.flatMap(row=>row.questions)
      return {source:'verified-cache',version:policy.version,generation:highest,groups:active.length,
        questions:items.length,variants:items.filter(x=>x.alt).length}
    }catch{return {source:'unavailable'}}
  }
  function forSession(c){
    const p=refresh(),packs=new Map()
    let unavailable=!p
    if(p?.enabled&&c.period){
      try{
        for(const item of contents(p).values()){
          const grant=p.byRevision.get(item.revision)
          if(grant?.pack===item.pack&&allowed(grant,c)&&(c.owner||item.grade===c.grade))packs.set(item.pack,item)
        }
      }catch{unavailable=true}
    }
    function canRead(course){
      if(!course.revision)return !course.pack
      const grant=p?.byRevision.get(course.revision)
      return !!grant&&grant.pack===course.pack&&allowed(grant,c,true)
    }
    function issue(item,keyFromOps){
      if(c.owner)return
      const key=keyFromOps??randomBytes(24).toString('hex')
      for(const [k,v] of rounds){if(v.expires<=c.now)rounds.delete(k)}
      if(rounds.size>=4096)rounds.delete(rounds.keys().next().value)
      rounds.set(key,{stamp:c.stamp,actor:c.actor,space:c.space,revision:item.revision,expires:c.now+2*3600000})
      return key
    }
    function validRound(item,key){
      const r=rounds.get(key)
      return r&&r.stamp===c.stamp&&r.actor===c.actor&&r.space===c.space&&r.expires>c.now&&r.revision===item.revision
    }
    const scope=fingerprint([p?.generation??0,unavailable,c.grade,[...packs.keys()],
      p?.grants.filter(g=>allowed(g,c,true)).map(g=>g.revision)])
    const tutorScope=grade=>fingerprint([p?.generation??0,unavailable,grade,
      [...packs.values()].filter(x=>x.grade===grade).map(x=>x.revision)])
    return {packs,canRead,issue,validRound,unavailable,scope,tutorScope,version:p?.version,
      canReplace:course=>!!(p&&c.period&&c.owner&&course.revision&&!canRead(course))}
  }
  function reporting(now){
    const policy=refresh()
    const visible=new Map((policy?.grants??[]).filter(g=>g.state!=='revoked'&&g.from<=now&&(g.until===null||now<g.until)).map(g=>[g.revision,g]))
    // This projection never leaves the server. No text, titles or answer keys enter BOS.
    const entries=[]
    let source=policy?policy.enabled?'verified-cache':'disabled':'unavailable'
    if(policy?.enabled){
      try{
        for(const item of contents(policy).values()){
          const g=visible.get(item.revision)
          if(g?.state!=='active'||g.pack!==item.pack)continue
          entries.push({grade:item.grade,subject:item.subject,revision:item.revision,
            questions:item.questions.length,variants:item.questions.filter(q=>q.alt).length,
            spaces:g.audience==='spaces'?g.spaces:null})
        }
      }catch{source='unavailable';entries.length=0}
    }
    return {
      inventory:{source,version:source==='verified-cache'?policy.version:null,entries},
      tag:fingerprint([source,policy?.version,policy?.generation??0,[...visible.keys()]]),
      canLabel(space,pack,revision){
        const grant=visible.get(revision)
        return !!grant&&grant.pack===pack&&(grant.audience==='paid-families'||grant.spaces.includes(space))
      }
    }
  }
  return {forSession,status,reporting}
}

// Offline inspection uses the same validators as the live reader. No fallback to an unverified file.
export function inspectPilotSnapshot(dir,now=Date.now(),{includeInactive=false}={}){
  const path=join(dir,'policy.json')
  const raw=read(path,2*1024*1024),policy=validatePolicy(JSON.parse(raw))
  requireValid(policy.enabled&&Number.isSafeInteger(now))
  const bundle=JSON.parse(read(join(dir,policy.version+'.json'),16*1024*1024))
  const verified=verifiedPacks(bundle,policy.version)
  const entries=[]
  for(const grant of policy.grants){
    if(grant.state!=='active'||!includeInactive&&(grant.from>now||grant.until!==null&&grant.until<=now))continue
    const pack=verified.get(grant.pack)
    requireValid(pack?.revision===grant.revision)
    entries.push({pack,grant})
  }
  requireValid(raw===read(path,2*1024*1024))
  const {version,generation}=policy
  return {version,generation,tag:fingerprint(policy),entries}
}
