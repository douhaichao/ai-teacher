// The private catalogue is external to the code and is never served as a static directory.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'

function unavailable(){throw Object.assign(Error('本地试卷不可用，请检查资料目录或重新选卷'),{status:404})}
const allowed=(rel,supplement)=>typeof rel==='string'&&
 (supplement?/^北京三科试卷\/原件\/.+\.pdf$/i:/^(?:迁移包\/原件\/数学|数学试卷增补\/原件)\/.+\.pdf$/i).test(rel)&&
 !/[\\:\x00]/.test(rel)&&rel.split('/').every(part=>part&&!/[. ]$/.test(part))

// Only the original, release-eligible catalogue is consumed by cloud/catalogue.
export function localPapers(home){return catalogue(home,false)}
const privateDir='北京三科试卷'
// Only the local, manually selected PDFs use this list. Automatic tutoring has its own subject rules.
const privateSubjects=new Set(['语文','数学','英语','科学','道德与法治','历史','地理','生物学',
 '信息科技','音乐','美术','体育与健康','劳动','综合实践活动','书法'])
function catalogue(home,supplement){
 const validPath=rel=>allowed(rel,supplement)
 const records=new Map()
 if(home){
  const combined=path.join(home,'数学选卷.json')
  const manifest=supplement?path.join(home,privateDir,'manifest.json'):
   fs.existsSync(combined)?combined:path.join(home,'数学试卷增补','manifest.json')
  if(fs.existsSync(manifest)){
   try{
    for(const r of JSON.parse(fs.readFileSync(manifest,'utf8'))){
     if(!supplement&&manifest!==combined)r.path='数学试卷增补/'+r.path
     if(supplement&&(!privateSubjects.has(r.subject)||r.scope!=='local-private'||r.pages>180))continue
     if(!validPath(r.path)||!/^[a-f0-9]{64}$/.test(r.sha)||r.id!=='exam-'+r.sha.slice(0,16)||
      ![r.grade,r.kind,r.title,r.area,r.term,r.year,r.tags].every(s=>typeof s==='string')||
      !Number.isInteger(r.pages)||r.pages<1||r.pages>1500)continue
     records.set(r.id,r)
    }
   }catch{unavailable()}
  }
 }
 return {
  list:()=>Array.from(records.values(),({id,grade,term,area,kind,year,title,pages,tags,fresh,subject})=>
   ({id,grade,term,area,kind,year,title,pages,tags,fresh:!!fresh,...(supplement?{subject}:{})})),
  has:id=>records.has(id),
  previous:id=>records.get(id)?.sameAs,
  citation(id,page){
   const r=records.get(id)
   if(!r||!Number.isInteger(page)||page<1||page>r.pages)return null
   const original=r.pagesFromSource?.[page-1]??page
   if(!Number.isSafeInteger(original)||original<1)return null
   return {original,grade:r.grade,subject:r.subject||'数学',term:r.volume||r.term,area:r.area,kind:r.kind,
    edition:r.edition||'待核',warning:r.warning||'',ocr:r.ocrPages?.includes(original)??false}
  },
  outline(id){
   const r=records.get(id)
   if(!supplement||!r||!Array.isArray(r.headings)||r.headings.length!==r.pages)return null
   return r.headings.map((title,i)=>({page:i+1,title:String(title||'').slice(0,70),uncertain:true}))
  },
  async read(id){
   const entry=records.get(id)
   if(!entry)unavailable()
   try{
    const root=await fs.promises.realpath(home)
    const abs=await fs.promises.realpath(path.join(root,entry.path))
    if(!validPath(path.relative(root,abs).split(path.sep).join('/')))unavailable()
    const info=await fs.promises.stat(abs)
    if(!info.isFile()||info.size>32*1024*1024)unavailable()
    const bytes=await fs.promises.readFile(abs)
    if(createHash('sha256').update(bytes).digest('hex')!==entry.sha||
     (supplement&&bytes.subarray(0,5).toString()!=='%PDF-'))unavailable()
    return bytes
   }catch{unavailable()}
  }
 }
}

// Local admin only. Never add these files to the release builder or the SaaS pack bank.
export function deskPapers(home,primary){
 const base=primary??localPapers(home)
 let extra
 try{extra=catalogue(home,true)}catch{return base}
 return {
  list(){
   const additions=extra.list()
   const byId=new Map(base.list().map(p=>[p.id,{...p,subject:p.subject||'数学',fresh:!additions.length&&!!p.fresh}]))
   for(const row of additions){
    // Reviewed alternate scans share one picker entry. Existing IDs remain readable.
    const old=extra.previous(row.id)
    if(old&&byId.get(old)?.subject===row.subject&&!extra.has(old))byId.delete(old)
    byId.set(row.id,row)
   }
   return [...byId.values()]
  },
  read:id=>extra.has(id)?extra.read(id):base.read(id),
  citation:(id,page)=>extra.has(id)?extra.citation(id,page):base.citation?.(id,page),
  outline:id=>extra.outline(id)
 }
}
