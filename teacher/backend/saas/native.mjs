import {check} from './validation.mjs'
import {hash} from './db.mjs'
export const cookieValue=(req,key)=>(req.headers.cookie??'').split(/;\s*/).find(x=>x.startsWith(key+'='))?.slice(key.length+1)??''
export function deepTutor(req,api,origin){
  const existing=cookieValue(req,'dt_token')
  let token=''
  async function send(path,data,admin=false){
    const r=await fetch('http://127.0.0.1:'+api+'/api/auth/'+path,{
      method:admin?'PUT':'POST',headers:{origin,'content-type':'application/json',...(admin?{cookie:'dt_token='+existing}:{})},
      body:JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(15000)})
    check(r.ok,r.status===401?(admin?403:401):r.status,r.status===401?'账号或密码不匹配':'本机账号服务未能完成操作')
    return r
  }
  async function authenticate(user,password){
    const r=await send('login',{username:user.login,password})
    const info=await r.json()
    check(info.user_id===user.native_id&&info.username===user.login&&info.is_admin===user.native_admin,403,'身份或权限有变化，请检查原账号')
    const value=r.headers.getSetCookie().find(line=>line.startsWith('dt_token='))?.split(';',1)[0].slice(9)
    check(value,503,'原版会话未建立')
    return value
  }
  return {
    matches:digest=>!!existing&&!!digest&&hash(existing)===digest,
    async login(user,password){
      token=await authenticate(user,password)
      return hash(token)
    },
    async verify(user,password){
      try{await authenticate(user,password)}
      catch(e){if(e.status===401)check(false,403,'当前密码不匹配');throw e}
    },
    async changeOwn(current_password,new_password,digest){
      check(this.matches(digest),403,'请重新登录。')
      await send('profile/password',{current_password,new_password},true)
    },
    async reset(target,password,digest){
      check(this.matches(digest),403,'请家长重新登录')
      await send('users/'+encodeURIComponent(target.login)+'/password',{new_password:password},true)
    },
    cookie:()=>token
  }
}
