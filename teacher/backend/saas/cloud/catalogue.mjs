import fs from 'node:fs/promises'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {localPapers} from '../../practice/papers.mjs'
import {textbooks} from '../../textbooks.mjs'
import {readBank} from '../bank.mjs'
import {prefix,valid} from './settings.mjs'
export const sha=buf=>createHash('sha256').update(buf).digest('hex')
export const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x
export const digest=x=>sha(JSON.stringify(canonical(x)))
export const objectKey=file=>file.ext==='json'?prefix+'/releases/'+file.sha256+'.json':prefix+'/assets/'+file.sha256.slice(0,2)+'/'+file.sha256+'.'+file.ext

export async function build(home){
  const data=async f=>JSON.parse((await fs.readFile(path.join(home,f),'utf8')).replace(/^\uFEFF/,''))
  const papers=localPapers(home),books=await textbooks(home),packs=[...readBank(home).values()]
  const sourcePapers=await data('数学选卷.json'),sourceBooks=await data('国家课标与同步教材/manifest.json')
  valid(papers.list().length===sourcePapers.length&&books.length===sourceBooks.length&&books.length&&sourcePapers.length&&packs.length,'IncompleteCatalogue')
  for(let n=1;n<=9;n++){
    const rows=await data('专项练习/g'+n+'.json')
    valid(rows.length>0&&rows.length===packs.filter(p=>p.grade===n).length,'IncompleteBank')
  }
  const assets=new Map(),materials=[]
  async function asset(rel,ext,expected){
    valid(typeof rel==='string'&&!/[:\\\0]/.test(rel)&&!rel.split('/').some(x=>!x||x.startsWith('.'))&&rel.endsWith('.'+ext),'BadPath')
    const src=path.join(home,rel)
    valid(path.relative(await fs.realpath(home),await fs.realpath(src)).split(path.sep).join('/')===rel,'BadPath')
    const stat=await fs.stat(src)
    valid(stat.isFile()&&stat.size>0&&stat.size<=(ext==='pdf'?180:4)*1024*1024,'BadFile')
    const bytes=await fs.readFile(src),sha256=sha(bytes)
    valid((!expected||expected===sha256)&&(ext!=='pdf'||bytes.subarray(0,5).toString()==='%PDF-'),'InvalidFileDigest')
    const file={sha256,ext,size:bytes.length}
    assets.set(objectKey(file),{src,file})
    return file
  }
  // Whitelist only approved fields. Do not export local paths, URLs with tokens or unrelated files.
  for(const [type,items,source] of [['paper',papers.list(),sourcePapers],['book',books,sourceBooks]]){
    for(const meta of items){
      const r=source.find(x=>x.id===meta.id),book=type==='book'
      valid(r&&r.sha&&r.id.endsWith(r.sha.slice(0,16)),'BadRecord')
      const base=book?'国家课标与同步教材/':''
      const pdf=await asset(base+r.path,'pdf',r.sha)
      if(book)valid(r.size===pdf.size,'BadFileSize')
      const text=book?await asset(base+r.text,'md',r.textSha):
        r.txt&&r.txt.startsWith('数学试卷增补/检索文档/')?await asset(r.txt,'txt'):null
      const url=/^https?:\/\//.test(r.url||'')?new URL(r.url):null
      const attribution=url?url.origin+url.pathname:''
      materials.push({type,meta,pdf,text,attribution})
    }
  }
  const bundle={format:1,packs,materials}
  return {bundle,assets,version:digest(bundle)}
}
export function stats({packs,materials}){
  const questions=packs.flatMap(x=>x.questions)
  return {packs:packs.length,questions:questions.length,variants:questions.filter(x=>x.alt).length,
    books:materials.filter(x=>x.type==='book').length,papers:materials.filter(x=>x.type==='paper').length,
    texts:materials.filter(x=>x.text).length}
}
