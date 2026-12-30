// Only files referenced by the local publisher's catalogue can be selected.
import path from 'node:path'
import fs from 'node:fs/promises'
import {createHash} from 'node:crypto'
function unavailable(){throw Object.assign(Error('找不到这份资料，请检查本地教材库'),{status:404})}
const within=(root,file)=>{
 const rel=path.relative(root,file)
 return rel&&!path.isAbsolute(rel)&&!rel.startsWith('..')&&!rel.includes(':')
}
async function locate(base,relative){
 const full=await fs.realpath(path.join(base,relative))
 if(!within(base,full))unavailable()
 return full
}
export async function textbooks(home,id,part){
 if(!home)return id?unavailable():[]
 try{
  const root=await fs.realpath(home)
  const base=await locate(root,'国家课标与同步教材')
  const list=JSON.parse(await fs.readFile(await locate(base,'manifest.json'),'utf8'))
  const entries=list.filter(x=>/^[0-9a-f]{64}$/.test(x.sha)&&x.id==='book-'+x.sha.slice(0,16)
   &&['grade','term','kind','subject','edition','title','path','text'].every(k=>typeof x[k]==='string')
   &&/^原件\/[^:\\]+\.pdf$/.test(x.path)&&/^检索文档\/[^:\\]+\.md$/.test(x.text)
   &&Number.isSafeInteger(x.size)&&x.size>0&&x.size<=180*1024*1024)
  if(!id)return entries.map(({id,title,grade,subject,term,pages,kind,edition,size})=>
    ({id,title,grade,subject,term,pages,kind,edition,size}))
  const r=entries.find(x=>x.id===id)
  if(!r||!['pdf','md'].includes(part))unavailable()
  const isPDF=part==='pdf',file=await locate(base,isPDF?r.path:r.text)
  const rel=path.relative(base,file).split(path.sep).join('/')
  if(rel!==(isPDF?r.path:r.text))unavailable()
  const stat=await fs.stat(file)
  if(!stat.isFile()||(isPDF?stat.size!==r.size:stat.size>4*1024*1024))unavailable()
  const data=await fs.readFile(file)
  if(isPDF&&(!data.subarray(0,5).equals(Buffer.from('%PDF-'))||createHash('sha256').update(data).digest('hex')!==r.sha))unavailable()
  if(!isPDF&&(!/^[a-f0-9]{64}$/.test(r.textSha)||createHash('sha256').update(data).digest('hex')!==r.textSha))unavailable()
  return data
 }catch(e){
  if(!id&&e.code==='ENOENT')return []
  unavailable()
 }
}
