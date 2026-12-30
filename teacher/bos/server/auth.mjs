import {randomBytes,scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
import {readFileSync} from 'node:fs'
import {id,token,hash} from '../../backend/saas/db.mjs'
import {requireThat} from '../metrics/model.mjs'
const derive=(pw,salt)=>promisify(scrypt)(pw,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024})
export const normalize=x=>typeof x==='string'?x.trim().normalize('NFKC').toLowerCase():''
export async function makeOperator(login,password,allowExport=false){
  const name=normalize(login),salt=randomBytes(16).toString('hex')
  requireThat(/^[a-z0-9_-]{3,32}$/.test(name)&&typeof password==='string'&&password.length>=8&&password.length<=128)
  return {id:id(),name,salt,verifier:(await derive(password,salt)).toString('hex'),read:true,export:allowExport}
}
export function readConfig(file){
  try{
    const s=JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))
    if(typeof s.enabled!=='boolean'||!Array.isArray(s.operators)||!s.operators.length)return null
    if(!s.operators.every(o=>typeof o.name==='string'&&o.name===normalize(o.name)&&/^[a-z0-9_-]{3,32}$/.test(o.name)&&/^[a-f0-9]{64}$/.test(o.verifier)&&/^[a-f0-9]{32}$/.test(o.salt)&&/^[a-f0-9-]{36}$/.test(o.id)))return null
    if(['id','name'].some(field=>new Set(s.operators.map(o=>o[field])).size!==s.operators.length))return null
    if(s.operators.some(o=>o.caseRole!==undefined&&!['privacy','support','finance','technical'].includes(o.caseRole)))return null
    for(const k of ['teachers','schools','excluded'])if(s[k]!==undefined&&!Array.isArray(s[k]))return null
    return s
  }catch{return null}
}
export function authorization(getSettings,now){
  const sessions=new Map()
  const allowed=o=>o?.read===true&&(!o.expires||o.expires>now())&&!o.revoked
  function resolve(sid){
    const s=getSettings(),session=sessions.get(hash(sid||''))
    const op=s?.operators.find(o=>o.id===session?.actor)
    if(!s?.enabled||!session||session.until<=now()||!allowed(op)||hash(JSON.stringify(op))!==session.tag){
      if(session)sessions.delete(hash(sid))
      return null
    }
    return session
  }
  function drop(sid){return sessions.delete(hash(sid||''))}
  async function login(input){
    const settings=getSettings(),op=settings?.operators.find(o=>o.name===normalize(input.login))
    requireThat(op&&settings.enabled&&typeof input.password==='string'&&input.password.length<=128&&!input.binding,401)
    const match=timingSafeEqual(await derive(input.password,op.salt),Buffer.from(op.verifier,'hex'))
    requireThat(match&&allowed(op),401)
    const sid=token(),stamp=id()
    for(const [key,s] of sessions)if(s.until<=now())sessions.delete(key)
    const s={actor:op.id,until:Math.min(now()+8*3600000,op.expires||Infinity),stamp,allowExport:op.export===true,tag:hash(JSON.stringify(op))}
    sessions.set(hash(sid),s)
    requireThat(resolve(sid),403)
    return {sid,...s}
  }
  return {login,resolve,drop,known:sid=>sessions.has(hash(sid||''))}
}

// A report reader has no editorial capabilities by default.
export function contentRoles(settings,session,domain){
  const operator=settings?.operators.find(o=>o.id===session.actor)
  const grant=operator?.content
  if(!settings?.enabled||!grant||grant.domain!==domain||!Array.isArray(grant.roles)||
    hash(JSON.stringify(operator))!==session.tag)return []
  return ['author','review','publish','budget'].filter(r=>grant.roles.includes(r))
}
