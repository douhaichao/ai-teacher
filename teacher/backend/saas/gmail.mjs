import {spawn} from 'node:child_process'
import {statSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {check} from './validation.mjs'

export function gmail(dir){
  const vault=resolve(dir,'../gmail.dpapi')
  const helper=fileURLToPath(new URL('./gmail.py',import.meta.url))
  const enabled=()=>{
    try{statSync(vault);return true}
    catch(e){if(e.code==='ENOENT')return false;throw e}
  }
  function execute(command){
    return new Promise(resolveCode=>{
      const python=process.env.FAMILY_PYTHON
      if(!python||process.platform!=='win32')return resolveCode(4)
      const child=spawn(python,['-I',helper,vault],{
        windowsHide:true,stdio:['pipe','ignore','ignore'],timeout:25000,
        env:Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(systemroot|windir|userprofile|appdata|localappdata|temp|tmp|programdata)$/i.test(k)))
      })
      child.on('error',()=>resolveCode(4))
      child.on('close',status=>resolveCode(status??4))
      child.stdin.on('error',()=>{})
      child.stdin.end(JSON.stringify(command))
    })
  }
  return {
    enabled,
    async setup(sender,password){
      const result=await execute({action:'setup',sender,password})
      check(result!==2,422,'Gmail 未接受发信凭据。请检查地址、两步验证和应用专用密码。')
      check(result!==3,503,'无法连接 Gmail SMTP，请检查本机网络或代理。')
      check(result===0&&enabled(),503,'发信配置保存失败，原有设置未变。')
    },
    async send(recipient,code){
      check(await execute({action:'send',recipient,code})===0,503,'邮件发送失败')
    }
  }
}
