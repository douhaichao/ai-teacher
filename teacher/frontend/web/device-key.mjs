// The learning directory and JSON backups never contain this database.
// No plaintext credential is cached on the device client or exposed in modelAccess.
const database='ai-tutor-keys-v1'
const encode=value=>new TextEncoder().encode(value)
const changed=()=>Error('此账号的方舟 Key 设置已更改，请刷新页面后重试。')
const unavailable=()=>Error('无法使用本机加密存储，请允许浏览器保存站点数据后重试。')
const unreadable=()=>Error('本机方舟 Key 无法解密，请在个人中心更换或删除。')

function connect(){
  return new Promise((resolve,reject)=>{
    const op=indexedDB.open(database,1)
    op.onupgradeneeded=()=>op.result.createObjectStore('accounts')
    op.onsuccess=()=>resolve(op.result)
    op.onerror=()=>reject(unavailable())
  })
}
async function record(actor,write){
  const db=await connect()
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('accounts',write?'readwrite':'readonly')
      const table=tx.objectStore('accounts')
      const read=table.get(actor)
      let conflict=false
      read.onsuccess=()=>{
        if(!write)return
        // Compare inside the write transaction. A late verification must not undo a deletion.
        if((read.result?.version??null)!==write.previous){
          conflict=true
          return tx.abort()
        }
        if(write.next)table.put(write.next,actor)
        else table.delete(actor)
      }
      tx.oncomplete=()=>resolve(read.result)
      tx.onabort=()=>reject(conflict?changed():unavailable())
    })
  }finally{db.close()}
}
function algorithm(actor,row){
  return {name:'AES-GCM',iv:row.iv,additionalData:encode(JSON.stringify([database,actor,row.version,row.mode]))}
}
async function seal(actor,key,mode){
  if(!globalThis.isSecureContext||!crypto.subtle)throw unavailable()
  const cipher=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const row={version:crypto.randomUUID(),mode,cipher,iv:crypto.getRandomValues(new Uint8Array(12))}
  const bytes=encode(key)
  try{row.data=await crypto.subtle.encrypt(algorithm(actor,row),cipher,bytes)}
  finally{bytes.fill(0)}
  return row
}
async function unlock(actor,row){
  if(!row)throw changed()
  try{
    const bytes=new Uint8Array(await crypto.subtle.decrypt(algorithm(actor,row),row.cipher,row.data))
    try{return new TextDecoder().decode(bytes)}finally{bytes.fill(0)}
  }catch{throw unreadable()}
}

export function localKey(actor){
  let version=null,broken=false
  async function load(){
    const row=await record(actor)
    if((row?.version??null)!==version)throw changed()
    return row
  }
  return {
    async status(){
      const row=await record(actor)
      version=row?.version??null
      broken=false
      if(!row)return {mode:'official',configured:false,hint:''}
      try{
        const hint=(await unlock(actor,row)).slice(-4)
        return {mode:row.mode,configured:true,hint}
      }catch{
        broken=true
        return {mode:'unavailable',configured:true,hint:'',error:unreadable().message}
      }
    },
    async credentials(expectedMode){
      const row=await load()
      if(broken)throw unreadable()
      if((row?.mode??'official')!==expectedMode)throw changed()
      return row?.mode==='personal'?{billing:'personal',personalKey:await unlock(actor,row)}:{billing:'official'}
    },
    async change(action,value,verify){
      const previous=version
      const old=await load()
      let next=null
      if(action!=='remove'){
        if(!['personal','official','save'].includes(action))throw changed()
        const key=action==='save'?value:await unlock(actor,old)
        const mode=action==='official'?'official':'personal'
        next=await seal(actor,key,mode)
        if(mode==='personal')await verify(key)
      }
      await record(actor,{previous,next})
      version=next?.version??null
      broken=false
      return next?.mode??'official'
    }
  }
}
