import {randomBytes,randomInt,createHmac,timingSafeEqual} from 'node:crypto'
import {check} from './validation.mjs'

export function address(input){
  const email=typeof input==='string'?input.trim().toLowerCase():''
  const [local,domain,...others]=email.split('@')
  check(email.length<=254&&domain&&others.length===0&&local.length<=64&&/^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*$/.test(local)
    &&domain.includes('.')&&domain.split('.').every(x=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x)),422,'请输入有效的邮箱地址')
  return email
}

// Single-process gateway. No code or reusable proof survives a restart.
export function registration(transport,now=Date.now){
  const key=randomBytes(32),codes=new Map(),requests=[]
  const digest=(email,nonce,code)=>createHmac('sha256',key).update(JSON.stringify([email,nonce,code])).digest()
  const enabled=()=>!!transport?.enabled()
  async function send(input){
    check(enabled(),503,'尚未启用邮箱验证')
    const email=address(input.email),time=now()
    while(requests.length&&requests[0].time<=time-3600000)requests.shift()
    for(const [addr,t] of codes)if(t.expires<=time)codes.delete(addr)
    const recent=requests.filter(x=>x.email===email)
    check(!recent.length||recent.at(-1).time<=time-60000,429,'请等待 60 秒再重新发送')
    check(requests.length<40&&recent.length<5,429,'验证邮件请求过多，请稍后再试')
    requests.push({time,email})
    const nonce=randomBytes(24).toString('base64url'),code=String(randomInt(1000000)).padStart(6,'0')
    try{await transport.send(email,code)}
    catch{check(false,503,'邮件暂时无法发送，请稍后重试或联系管理员。')}
    codes.set(email,{nonce,secret:digest(email,nonce,code),expires:now()+600000,left:5})
    return {challenge:nonce,retryAfter:60}
  }
  function verify(input){
    if(!enabled())return null
    const email=address(input.email)
    const current=codes.get(email)
    check(current&&current.expires>now()&&input.challenge===current.nonce,422,'请重新获取该邮箱的验证码。')
    const code=typeof input.code==='string'?input.code.trim():''
    if(!/^[0-9]{6}$/.test(code)||!timingSafeEqual(current.secret,digest(email,current.nonce,code))){
      current.left--
      if(!current.left)codes.delete(email)
      check(false,422,current.left?'验证码有误，请重新输入。':'错误次数过多，请重新获取验证码。')
    }
    return {email,consume:()=>{if(codes.get(email)===current)codes.delete(email)}}
  }
  let updating=false
  async function configure(b){
    check(transport?.setup,403,'仅本机管理员可以设置发信账号')
    check(!updating,409,'正在验证发件邮箱，请稍候')
    const sender=address(b.sender)
    const secret=typeof b.appPassword==='string'?b.appPassword.replaceAll(' ',''):''
    check(/^[a-zA-Z0-9]{16}$/.test(secret),422,'请填写 Google 生成的 16 位应用专用密码')
    updating=true
    try{await transport.setup(sender,secret);codes.clear();return {enabled:enabled()}}
    finally{updating=false}
  }
  return {enabled,send,verify,configure}
}
