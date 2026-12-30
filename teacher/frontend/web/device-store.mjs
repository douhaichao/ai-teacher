// One private index per opaque account. Question data is partitioned by Beijing day.
const name='ai-tutor-device-v1'
const blank=actor=>({format:name,actor,revision:crypto.randomUUID(),profile:null,grades:{},wallets:[]})
let db
function request(actor,mode,value){
  db??=new Promise((ok,fail)=>{
    const r=indexedDB.open(name,1)
    r.onupgradeneeded=()=>r.result.createObjectStore('accounts')
    r.onerror=()=>fail(Error('浏览器无法保存资料，请允许使用本地存储。'))
    r.onsuccess=()=>ok(r.result)
  })
  return db.then(conn=>new Promise((ok,fail)=>{
    const t=conn.transaction('accounts',mode),store=t.objectStore('accounts')
    const op=mode==='readonly'?store.get(actor):value?store.put(value,actor):store.delete(actor)
    t.oncomplete=()=>ok(op.result)
    t.onabort=()=>fail(Error('本机存储失败，请检查剩余空间。'))
  }))
}
// Storage keys are stable across branding changes, including existing user-selected folders.
const fileName=actor=>'AI家教-'+actor+'.json'
const missing='本机文件已移动或删除。可重新选择原目录，或断开后重新填写。'
async function readFile(handle,actor){
  if(await handle.queryPermission({mode:'readwrite'})!=='granted')throw Error('请重新允许浏览器访问学习目录。')
  const file=await handle.getFileHandle(fileName(actor))
  const data=JSON.parse(await (await file.getFile()).text())
  checkFile(data,actor)
  return data
}
function checkFile(v,actor){
  const bounded=(v,n)=>Number.isSafeInteger(v)&&v>=0&&v<=n
  const ref=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v)
  if(v?.format!==name||v.actor!==actor||!ref(v.revision)||!v.grades||!Array.isArray(v.wallets)||
      v.profile&&(!bounded(v.profile.grade,9)||v.profile.grade===0)||
      !v.wallets.every(w=>Number.isSafeInteger(w.delta)&&bounded(w.quantity,10000000)&&w.student===actor)||
      !Object.entries(v.grades).every(([i,g])=>/^[1-9]$/.test(i)&&Array.isArray(g.chats)&&Array.isArray(g.entries)&&
        Array.isArray(g.scans)&&Array.isArray(g.papers)&&g.papers.every(p=>ref(p.id)&&bounded(p.index,5)&&Array.isArray(p.items)&&Array.isArray(p.answers))&&
        g.entries.every(e=>ref(e.ref)&&bounded(e.day,1000000)&&bounded(e.index,20)&&bounded(e.revision,100000)&&
          ['scan','dialogue','quiz'].includes(e.part)&&['miss','pending','pass'].includes(e.status)&&
          ['数学','语文','英语','其他'].includes(e.subject))&&
        g.chats.every(t=>ref(t.chat)&&Array.isArray(t.messages))))
    throw Error('请选择当前账号导出的本机资料。')
}
// The account document is the commit point. Daily records are immutable until the
// next index is durable. No paths from an imported backup are used as file names.
const categories=['scans','papers','entries']
function datePath(ms){
  return new Date(ms+28800000).toISOString().slice(0,10).replaceAll('-','/')
}
function fragments(value){
  const days=new Map(),grades={}
  for(const [grade,g] of Object.entries(value.grades)){
    grades[grade]={...g}
    for(const key of categories){
      grades[grade][key]=[]
      for(const item of g[key]){
        const date=datePath(key==='entries'?item.day*86400000:item.at??Date.now())
        if(!days.has(date))days.set(date,{actor:value.actor,date,grades:{}})
        const group=days.get(date).grades[grade]??={scans:[],papers:[],entries:[]}
        group[key].push(item)
      }
    }
  }
  return {index:{...value,grades,days:[]},days}
}
function validateDay(part){
  if(!/^\d{4}\/\d\d\/\d\d$/.test(part?.date)||!/^[a-f0-9]{64}$/.test(part?.id))
    throw Error('日期索引异常，请恢复备份。')
}
async function fingerprint(text){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('')
}
const location=(actor,p)=>['AI家教-'+actor,...p.date.split('/'),'练习-'+p.id+'.json']
async function dailyFile(dir,actor,p,create=false){
  validateDay(p)
  const path=location(actor,p),file=path.pop()
  for(const name of path)dir=await dir.getDirectoryHandle(name,{create})
  return {dir,file}
}
async function putFile(dir,name,text){
  const file=await dir.getFileHandle(name,{create:true})
  const stream=await file.createWritable()
  try{await stream.write(text);await stream.close()}catch(e){await stream.abort().catch(()=>{});throw e}
}
async function unpack(index,dir){
  if(!index.days)return index // original single-file format
  const value=structuredClone(index)
  delete value.days
  for(const p of index.days){
    validateDay(p)
    let text
    if(dir){
      const target=await dailyFile(dir,value.actor,p)
      const f=await target.dir.getFileHandle(target.file)
      text=await (await f.getFile()).text()
    }else text=await request(location(value.actor,p).join('/'),'readonly')
    if(!text||await fingerprint(text)!==p.id)throw Error('本机练习文件不完整，请检查目录或恢复备份。')
    const part=JSON.parse(text)
    if(part.actor!==value.actor||part.date!==p.date)throw Error('练习与账号不匹配。')
    for(const [grade,g] of Object.entries(part.grades)){
      if(!/^[1-9]$/.test(grade)||!value.grades[grade])throw Error('年级索引异常。')
      for(const key of categories)value.grades[grade][key].push(...g[key])
    }
  }
  checkFile(value,value.actor)
  return value
}
async function removePart(dir,actor,p){
  validateDay(p)
  if(!dir)return request(location(actor,p).join('/'),'readwrite',null)
  const target=await dailyFile(dir,actor,p)
  // Never remove the parent directory or neighboring files.
  await target.dir.removeEntry(target.file)
}
async function persist(dir,value,previous){
  const {index,days}=fragments(value)
  const old=new Map((previous?.days||[]).map(p=>[p.date,p]))
  const retired=[],actor=value.actor
  for(const date of [...days.keys()].sort()){
    const d=days.get(date),text=JSON.stringify(d)
    const p={date,id:await fingerprint(text),counts:{}}
    for(const key of categories)p.counts[key]=Object.values(d.grades).reduce((n,g)=>n+g[key].length,0)
    index.days.push(p)
    if(old.get(date)?.id===p.id)continue
    if(dir){
      const target=await dailyFile(dir,actor,p,true)
      await putFile(target.dir,target.file,text)
    }else await request(location(actor,p).join('/'),'readwrite',text)
  }
  for(const p of old.values())if(!index.days.some(x=>x.id===p.id))retired.push(p)
  if(dir)await putFile(dir,fileName(actor),JSON.stringify(index))
  else await request(actor,'readwrite',{value:index})
  for(const p of retired)await removePart(dir,actor,p).catch(()=>{})
  return index
}
async function read(actor,head=false){
  const row=await request(actor,'readonly'),dir=row?.dir
  try{
    const index=dir?await readFile(dir,actor):row?.value||blank(actor)
    return {value:head?index:await unpack(index,dir),index,dir,empty:!row}
  }catch(e){return {dir,error:e.name==='NotFoundError'?missing:e.message,value:blank(actor)}}
}
const lock=(actor,fn)=>navigator.locks?navigator.locks.request(name+actor,fn):fn()
export async function openStore(actor){
  let row=await read(actor)
  const commit=v=>{row=v;return row.value}
  const current=async()=>{
    const fresh=await read(actor,true)
    if(row.error||fresh.error)throw Error(row.error||fresh.error)
    if(!(row.empty&&fresh.empty)&&fresh.value.revision!==row.value.revision)throw Error('本机资料已更改，请刷新后再操作。')
    if(!!row.dir!==!!fresh.dir)throw Error('本机目录已改变，请刷新。')
    return fresh
  }
  return {
    // A copied folder or restored file must never grant permission to spend AI quota.
    async assertCurrent(){await current()},
    async dailyMode(){return (await request('auto/'+actor,'readonly'))?.mode},
    async setDaily(mode){
      await lock(actor,async()=>{
        const key='auto/'+actor
        const previous=await request(key,'readonly')
        await request(key,'readwrite',{mode,last:previous?.last})
      })
    },
    async claimDaily(mode,today){
      return lock(actor,async()=>{
        await current()
        const key='auto/'+actor
        const pref=await request(key,'readonly')
        if(!pref||!mode||pref.mode!==mode||pref.last>=today)return false
        await request(key,'readwrite',{mode,last:today})
        return true
      })
    },
    get data(){return row.value},get error(){return row.error},
    get folder(){return row.dir?.name},get filename(){return fileName(actor)},
    async update(fn){
      return lock(actor,async()=>{
        const fresh=await current()
        const next=structuredClone(row.value)
        const result=fn(next)
        next.revision=crypto.randomUUID()
        const index=await persist(row.dir,next,fresh.index)
        commit({dir:row.dir,value:next,index})
        return result
      })
    },
    async allow(){
      if(await row.dir.requestPermission({mode:'readwrite'})!=='granted')throw Error('未取得目录权限。')
      commit(await read(actor))
    },
    async select(){
      const dir=await window.showDirectoryPicker({mode:'readwrite',id:'learning'})
      return lock(actor,async()=>{
        if(!row.error)await current()
        let value,index,exists=true
        try{index=await readFile(dir,actor)}catch(e){
          if(e.name!=='NotFoundError')throw e
          exists=false
          if(row.error)throw Error('请选择含有原资料的目录，或先断开。')
          value=structuredClone(row.value)
          value.revision=crypto.randomUUID()
          index=await persist(dir,value)
        }
        if(exists)value=await unpack(index,dir)
        if(exists&&value.revision!==row.value.revision&&row.value.profile&&!row.dir&&
           !confirm('将使用文件夹里的资料并移除浏览器内这份资料。请确认已导出备份。继续吗？'))return
        await request('auto/'+actor,'readwrite',null)
        await request(actor,'readwrite',{dir})
        if(!row.dir)for(const p of row.index?.days||[])await removePart(null,actor,p).catch(()=>{})
        commit({dir,value,index})
      })
    },
    async restore(file){
      const data=JSON.parse(await file.text())
      checkFile(data,actor)
      if(data.days)throw Error('这是目录索引，请通过选择保存目录打开，或导入完整导出文件。')
      if(!confirm('用所选备份替换当前账号的本机资料？'))return
      await this.setDaily(null)
      await this.update(v=>{v.grades=data.grades;v.wallets=data.wallets;v.profile=data.profile;v.ai=false;v.photo=false})
    },
    async clear(){
      return lock(actor,async()=>{
        if(row.error){
          const last=await request(actor,'readonly')
          if(!last?.dir||!await last.dir.isSameEntry(row.dir))throw Error('目录已更改，请刷新。')
        }else{
          const fresh=await current()
          for(const p of fresh.index.days||[])await removePart(row.dir,actor,p).catch(e=>{if(e.name!=='NotFoundError')throw e})
          if(row.dir)await row.dir.removeEntry(fileName(actor))
        }
        await request('auto/'+actor,'readwrite',null)
        await request(actor,'readwrite',null)
        commit({value:blank(actor),empty:true})
      })
    }
  }
}
export function download(data,filename){
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  const a=document.createElement('a')
  a.download=filename;a.href=url;a.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
