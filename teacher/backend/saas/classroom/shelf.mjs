import {booksForGrade} from '../../ui/reader-books.mjs'
import {guides} from './book-guides.mjs'
import {check} from '../validation.mjs'
import {sentences} from './voices.mjs'

function plain(s){
  return s.replace(/<[^>]*>/g,' ').replace(/&(?:amp|quot|apos|nbsp|lt|gt|#39);/g,
    m=>({'&amp;':'&','&quot;':'"','&apos;':"'",'&#39;':"'",'&nbsp;':' ','&lt;':'<','&gt;':'>'})[m]).replace(/\s+/gu,' ').trim()
}
export function pictureText(book,html){
  const license=html.match(/rel="license" href="(https:\/\/creativecommons\.org\/licenses\/by\/[34]\.0\/)"/)?.[1]
  const credit=label=>plain(html.match(new RegExp('alt="'+label+'"></span>([^<]+)</h3>'))?.[1]||'')
  const author=credit('Written by'),translator=credit('Translated by')
  const pages=Array.from(html.matchAll(/<div class="[^"]*level\d-txt def"><h3>([\s\S]*?)<\/h3>/g),m=>plain(m[1]))
  check(license&&author&&pages.length===book.pages&&pages.every(t=>t&&t.length<1600),502,'暂时无法确认绘本正文，请在原站阅读。')
  return {pages,license,author,translator}
}

async function picture(book,request){
  // Network requests are only made on play, for a fixed, server-owned URL.
  check(/^https:\/\/www\.storybookscanada\.ca\/stories\/(zh|en)\/\d{4}\/$/.test(book.url),404)
  const r=await request(book.url,{redirect:'error',signal:AbortSignal.timeout(12000)})
  check(r.ok&&r.body,502)
  const parts=[]
  let length=0
  for await(const bytes of r.body){
    length+=bytes.length
    check(length<512000,502)
    parts.push(bytes)
  }
  return pictureText(book,Buffer.concat(parts).toString('utf8'))
}

export function shelfAudio({asStudent,queue,request=fetch}){
  const stories=new Map()
  function source(book){
    if(book.guide){
      const guide=guides.get(book.title)
      check(guide,404,'该书暂时没有导读')
      return {pages:[guide]}
    }
    if(!stories.has(book.url)){
      stories.set(book.url,picture(book,request).catch(()=>{
        stories.delete(book.url)
        check(false,502,'绘本暂时无法加载，请稍后再试或使用原站朗读。')
      }))
    }
    return stories.get(book.url)
  }
  return async function clip(auth,{url,part}){
    check(Number.isSafeInteger(part)&&part>=0&&part<500,422,'请选择朗读段落')
    const resolve=()=>asStudent(auth,(_q,c,_packs,fixed)=>{
      const book=booksForGrade(c.grade).find(b=>b.url===url)
      check(book,404,'请重新选择本年级的图书')
      const subject=book.lang==='en'?'english':'chinese'
      return {book,subject,...fixed[subject]}
    })
    const {book,subject,sid}=await resolve()
    const {pages,...credits}=await source(book)
    const lines=pages.flatMap((raw,i)=>sentences(raw,subject,'qwen3').map(text=>({text,page:i+1})))
    const line=lines[part]
    check(line,422,'请选择朗读段落')
    const cmd={scope:'shelf-v1',sid,text:line.text}
    const verify=async()=>{try{return (await resolve()).sid===sid}catch{return false}}
    const audio=await queue.request(cmd,verify,true)
    const latest=await resolve()
    check(sid===latest.sid,409,'朗读设置已变化，请重新打开图书。')
    // Only look ahead one chunk after an authorized playback request.
    if(audio&&lines[part+1])queue.request({...cmd,text:lines[part+1].text},verify).catch(()=>{})
    return {...credits,...line,count:lines.length,pages:pages.length,guide:book.guide,
      teacher:subject==='english'?'英语女老师':'语数男老师',playbackRate:latest.speed,...(audio?{audio}:{pending:true})}
  }
}
