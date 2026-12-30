import {pageCandidate,approvedPage} from '../authoring/intake.mjs'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {hash,id} from '../db.mjs'
import {check,text} from '../validation.mjs'
import {textbooks} from '../../textbooks.mjs'
import {deskPapers} from '../../practice/papers.mjs'

export const limit=6*1024*1024
const extractor=fileURLToPath(new URL('outline.py',import.meta.url))
let workers=0
async function outline(bytes,python,page=null){
  check(workers<2,429,'资料正在处理，请稍后重试')
  workers++
  try{
    const {code,output}=await new Promise(resolve=>{
      const child=spawn(python,['-I',extractor,...(page?[String(page)]:[])],{
        windowsHide:true,timeout:12000,stdio:['pipe','pipe','ignore'],
        env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:process.env.TEMP,TMP:process.env.TMP}
      })
      let output=''
      child.stdout.on('data',b=>{output+=b;if(output.length>(page?6500000:256000))child.kill()})
      child.stdin.on('error',()=>{})
      child.once('error',()=>resolve({code:3}))
      child.once('close',code=>resolve({code,output}))
      child.stdin.end(bytes)
    })
    check(code!==3,503,'本机缺少 PDF 解析组件，请检查 Python 和 PyMuPDF')
    check(code===0,422,'PDF 损坏、加密、超过 180 页或解析超时，请检查文件后重试')
    const list=JSON.parse(output)
    if(page){
      check(list?.page===page&&Array.isArray(list.lines)&&typeof list.preview==='string',422,'未读到原页')
      return list
    }
    check(Array.isArray(list)&&list.length&&list.length<=180,422,'未读到有效目录')
    return list
  }finally{workers--}
}
export async function sources(q,c){
  if(!c.owner||!c.native_digest||c.study.online)return []
  const row=await q.one('SELECT native_admin FROM accounts WHERE id=$1',c.actor)
  if(!row?.native_admin)return []
  const {library,papers}=c.study
  const books=await (library?.books?.()??textbooks(papers))
  const exams=deskPapers(papers,library?.papers).list()
  return [...books,...exams].filter(x=>/^(book|exam)-[a-f0-9]{16}$/.test(x.id))
    .map(x=>({id:x.id,title:x.title||x.name||x.id,subject:x.subject||'数学',pages:Number(x.pages)||null}))
}
// Authorization is checked before parsing, and checked again by the write transaction.
export async function prepareFile(c,b,existing,source){
  let bytes,reference=null,title,localOutline
  if(source){
    check(!c.study.online,404,'不可用的资料引用')
    const {library,papers}=c.study
    reference=source.id
    title=source.title.slice(0,120)
    if(reference.startsWith('book-')){
      const md=await (library?.books?.(reference,'md')??textbooks(papers,reference,'md'))
      const headings=Buffer.from(md).toString('utf8').split(/\r?\n/).filter(x=>/^#{1,5} /.test(x)).slice(0,80)
      const pages=source.pages
      check(pages&&Number.isSafeInteger(pages)&&pages>=1,422,'请先核对教材页数')
      return {title,reference,pages,digest:hash(reference),outline:headings.map(t=>({page:null,title:t.replace(/^#+\s*/,'').slice(0,70),uncertain:true}))}
    }
    const catalog=deskPapers(papers,library?.papers)
    bytes=await catalog.read(reference)
    // The local import already parsed this exact digest. Keep scans and large
    // references local, without raising the web upload or parser size limit.
    localOutline=catalog.outline?.(reference)
  }else{
    title=text(b.title,120)
    check(/\.pdf$/i.test(title)&&typeof b.data==='string'&&b.data.length<=limit*4/3,422,'请选择不超过 6 MB 的 PDF')
    bytes=Buffer.from(b.data,'base64')
    check(bytes.toString('base64')===b.data,422,'资料格式不完整，请重选文件')
  }
  check((localOutline||bytes.length<=limit)&&bytes.subarray(0,5).toString()==='%PDF-',422,'请选择不超过 6 MB 的 PDF')
  const digest=hash(bytes)
  if(existing.includes(digest))return {digest}
  const rows=localOutline??await outline(bytes,c.study.python)
  return {digest,title,reference,pages:rows.length,outline:rows,bytes:reference?null:bytes}
}

export async function storeFile(q,c,prepared){
  check(c.owner&&prepared?.actor===c.actor&&prepared.space===c.space)
  const f=prepared.file
  const prev=await q.one('SELECT id FROM study.materials WHERE space=$1 AND digest=$2',c.space,f.digest)
  if(prev)return {...prev,replayed:true}
  check(f.title,409,'资料已变更，请重新选择')
  const used=await q.one('SELECT count(*) AS n,sum(octet_length(body)) AS bytes FROM study.materials WHERE space=$1',c.space)
  check(used.n<60&&Number(used.bytes)+(f.bytes?.length??0)<=64*1024*1024,409,'本空间资料已满，请先清理')
  const key=id()
  await q.run('INSERT INTO study.materials VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',c.space,key,f.digest,f.title,f.pages,JSON.stringify(f.outline),f.reference,f.bytes,c.now)
  return {id:key}
}

// Only a parent can see the original. A learner reads the approved text via a
// separate query bound to a live, same-grade lesson. Nothing is indexed globally.
export async function pageFor(q,c,file,page,refs){
  check(c.owner&&!c.study.online&&c.kind==='family')
  const doc=await q.one('SELECT digest,reference,pages,body FROM study.materials WHERE space=$1 AND id=$2',c.space,file)
  check(doc&&Number.isSafeInteger(page)&&page>0&&page<=doc.pages,404,'找不到这份资料或页码')
  let bytes,meta
  if(doc.reference){
    const r=refs.find(v=>v.id===doc.reference)
    check(r,403,'原件已撤销或不可用')
    const {library,papers}=c.study
    const catalog=deskPapers(papers,library?.papers)
    const book=doc.reference.startsWith('book-')
    bytes=Buffer.from(await (book?(library?.books?.(r.id,'pdf')??textbooks(papers,r.id,'pdf')):catalog.read(r.id)))
    if(!book)check(hash(bytes)===doc.digest,409,'资料版本已变化')
    meta=book?{subject:r.subject,original:page,kind:'教材'}:catalog.citation?.(r.id,page)
  }else{
    bytes=Buffer.from(doc.body)
    check(hash(bytes)===doc.digest,409,'原件版本已变化')
  }
  check(bytes.length<=64*1024*1024,422,'原件过大，请在本地核对原页')
  const view=await outline(bytes,c.study.python,page)
  check(view.pages===doc.pages,409,'原件页数有变化')
  const digest=hash(bytes)
  // Do not split a teacher key around the answer marker, or accept image OCR as verified text.
  const restricted=doc.reference||view.images||!view.lines.length||view.lines.some(line=>
    /答案|解答|解析|教师|评分|答题卡|参考解|正确选项|answer\s*(?:key|:)|solution|key\s*:|\uFFFD/iu.test(line))
  const options=restricted?[]:view.lines.flatMap((value,i)=>
    value.length>=5&&!/[<>]|https?:|\b\d{11}\b|如图|见图|下图|下表|听录音|听力|图中|听对话/iu.test(value)?
      [{number:i+1,value,stamp:hash(JSON.stringify([c.space,file,digest,page,i+1,value]))}]:[])
  const reason=doc.reference?'题库原件仅供家长核对，不随课时分享。':view.images?'扫描或含图页面仅供核对。':
    !options.length?'未找到可独立引用的文字，或页面可能包含答案。':'仅可授权本人有权分享的一行文字。'
  return {page,preview:view.preview,meta,figures:view.figures,reason,options,digest}
}

export async function clipAction(q,c,m,current,action,b,refs){
  check(c.kind==='family'&&!c.study.online&&b.version===current.version,409,'已学范围已变化，请刷新')
  const row=current.lessons.find(v=>v.id===b.id)
  check(row?.source&&row.detail.page,404,'原课时或来源已移除')
  const args=[c.space,m.actor,row.id,row.revision]
  if(action==='lessonSource'||action==='lessonShare'){
    check(c.owner)
    const {digest,...page}=await pageFor(q,c,row.source,row.detail.page,refs)
    const prior=await q.one('SELECT token FROM study.clips WHERE space=$1 AND student=$2 AND lesson=$3 AND revision=$4',...args)
    if(action==='lessonSource')return {...page,token:prior?.token??null}
    check(b.confirmed===true&&b.rights===true&&b.checked===true,403,'请核对文字、权利及学生范围')
    const option=page.options.find(x=>x.number===b.line&&x.stamp===b.stamp)
    check(option&&!prior,409,'原文有变化或已经分享，请先重新核对')
    const selection={digest,page:page.page,line:option.number,stamp:option.stamp,text:option.value,
      grade:m.grade,subject:row.subject,term:row.detail.term??'待核',edition:row.detail.edition||'待核',
      kind:'家庭自有资料',area:'通用',purpose:'family-read',status:'confirmed'}
    await q.run('INSERT INTO study.clips VALUES ($1,$2,$3,$4,$5,$6,$7)',...args,id(),JSON.stringify(selection),c.now)
    return {id:row.id}
  }
  const clip=await q.one('SELECT token,selection FROM study.clips WHERE space=$1 AND student=$2 AND lesson=$3 AND revision=$4',...args)
  check(clip&&clip.token===b.token,404,'分享已撤销，请刷新课时')
  if(action==='lessonRevoke'){
    check(c.owner&&b.confirmed===true)
    await q.run('DELETE FROM study.clips WHERE space=$1 AND student=$2 AND lesson=$3 AND revision=$4',...args)
    // Rotate the lesson version so pending previews and old confirmations cannot be replayed.
    const revision=id()
    await q.run('UPDATE study.lessons SET revision=$5,updated=$6 WHERE space=$1 AND student=$2 AND id=$3 AND revision=$4',...args,revision,c.now)
    await q.run('INSERT INTO study.lesson_versions SELECT * FROM study.lessons WHERE space=$1 AND student=$2 AND id=$3',...args.slice(0,3))
    return {id:row.id,revision}
  }
  const s=clip.selection
  check(s.status==='confirmed'&&s.purpose==='family-read'&&s.grade===m.grade&&s.subject===row.subject,403)
  if(action==='lessonExcerpt')return {page:s.page,line:s.line,text:s.text,subject:s.subject}
  check(c.owner&&['lessonCandidate','lessonAssignClip'].includes(action)&&b.confirmed===true)
  const candidate=pageCandidate(c.space,m.actor,row,clip)
  const {ticket,status,note}=candidate
  if(action==='lessonCandidate'){
    if(status==='pending'&&c.study.pageResolver){
      try{
        await approvedPage(candidate,s,c.study.pageResolver)
        return {id:row.id,ticket,status:'approved',note:'已通过独立验题和签收，可向这名孩子布置一道题。'}
      }catch(e){if(![403,409].includes(e.status))throw e}
    }
    return {id:row.id,ticket,status,note}
  }
  check(b.ticket===ticket&&c.study.individual&&!c.study.control?.silent,409,'授课范围已变化，请重新核对')
  const approved=await approvedPage(candidate,s,c.study.pageResolver)
  return {approved,request:clip.token,skill:row.detail.skill,ticket}
}
