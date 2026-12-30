import {audioKey} from './audio-cache.mjs'
import {check} from '../validation.mjs'

// One course render at a time. Session checks run outside the CPU job's lifetime.
export function audioQueue(voice,{quiet=12000,max=160}={}){
  const jobs=new Map(),failed=new Map()
  let current,closed=false,live=0,until=0,timer
  function kick(){
    if(current||closed||live||!jobs.size||timer)return
    if(Date.now()<until){
      timer=setTimeout(()=>{timer=null;kick()},until-Date.now()+1).unref()
      return
    }
    const first=jobs.values().next().value
    const job=[...jobs.values()].find(x=>x.priority)||first
    current=job
    const ctrl=job.ctrl=new AbortController()
    async function work(){
      if(await voice.cache.read(job.cmd))return
      if(!await job.allowed()||ctrl.signal.aborted)return
      const {sid,text}=job.cmd
      const audio=await voice.speak({sid,text,engine:typeof sid==='number'?'kokoro':'qwen3',speed:1},undefined,ctrl.signal)
      if(!ctrl.signal.aborted&&await job.allowed())await voice.cache.write(job.cmd,audio)
    }
    work().then(()=>failed.delete(job.key),e=>{
      if(ctrl.signal.aborted)return
      if(e.status===429){until=Date.now()+quiet;ctrl.abort();return}
      if(failed.size>=max)failed.delete(failed.keys().next().value)
      failed.set(job.key,Date.now()+30000)
    }).finally(()=>{
      if(!ctrl.signal.aborted||closed)jobs.delete(job.key)
      current=null
      kick()
    })
  }
  async function request(cmd,allowed,priority=false){
    check(!closed,503,'本机朗读暂不可用')
    const hit=await voice.cache.read(cmd)
    if(hit)return hit
    if(typeof cmd.sid==='number')check(voice.paired,503,'老师的声音暂不可用')
    else check(voice.qwen,503,'本机尚未安装千问语音')
    const key=audioKey(cmd)
    check((failed.get(key)||0)<=Date.now(),503,'本机生成失败，请稍后重试')
    const same=jobs.get(key)
    if(same){
      if(priority){same.priority=true;same.allowed=allowed}
      return null
    }
    if(jobs.size>=max&&priority){
      const last=[...jobs.values()].reverse().find(j=>j!==current&&!j.priority)
      if(last)jobs.delete(last.key)
    }
    check(jobs.size<max,429,'本机正在准备其他内容，请稍后再试')
    jobs.set(key,{key,cmd,allowed,priority})
    kick()
    return null
  }
  return {
    request,
    async warm(commands,allowed){
      // Paired teachers synthesize on demand. Do not make every login render a
      // whole worksheet or every daily word for all the children on this server.
      if(voice.paired)return
      for(const cmd of commands){
        if(closed||jobs.size>=max)break
        await request(cmd,allowed).catch(()=>{})
      }
    },
    async speakLive(cmd,guard,signal){
      live++
      current?.ctrl.abort()
      try{return await voice.speak(cmd,guard,signal)}
      finally{live--;until=Date.now()+(voice.paired?0:quiet);kick()}
    },
    close(){closed=true;clearTimeout(timer);jobs.clear();failed.clear();current?.ctrl.abort()},
    get size(){return jobs.size}
  }
}
