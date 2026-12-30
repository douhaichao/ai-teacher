import {execFile} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {digest,fail} from './store.mjs'
const helper=fileURLToPath(new URL('helper.py',import.meta.url))
function run(mode,body,opts=[]){
 const exe=process.env.FAMILY_PYTHON
 if(!exe)fail(503,'未配置本机运行环境')
 return new Promise((resolve,reject)=>{
  const p=execFile(exe,['-I','-X','utf8',helper,mode,...opts],
   {timeout:mode==='render'?12000:22000,windowsHide:true,maxBuffer:18*1024*1024},(err,out)=>{
    if(err)return reject(Error('tool unavailable'))
    try{resolve(JSON.parse(out))}catch{reject(Error('invalid response'))}
   })
  p.stdin.on('error',()=>{})
  p.stdin.end(body)
 })
}
export async function render(call,id,segments,expected){
 if(typeof id!=='string'||!/^[\w-]{1,128}$/.test(id)||!Array.isArray(segments)||segments.length<1||segments.length>4)
  fail(422,'请选择有效的 PDF 和 1 到 4 个片段')
 const parts=segments.map(s=>{
  const a=s?.rect
  if(!Number.isInteger(s?.page)||s.page<1||s.page>1500||!Array.isArray(a)||a.length!==4||
    a.some(v=>!Number.isFinite(v)||v<0||v>1)||a[2]<0.01||a[3]<0.01||a[0]+a[2]>1.000001||a[1]+a[3]>1.000001)fail(422,'请重新框选题目')
  return {page:s.page,rect:a}
 })
 const bytes=await call.raw(id)
 const sha=digest(bytes)
 if(expected!==undefined&&expected!==sha)fail(409,'原件已发生变化，请重新校对')
 try{
  const data=await run('render',bytes,[JSON.stringify(parts)])
  return {...data,sha,parts}
 }catch{fail(422,'无法读取这一页，请检查页码、文件格式和加密状态')}
}
export function validateAdvice(obj,ref){
 if(!obj||Object.keys(obj).sort().join(',')!=='hint,reason,ref,suggestion'||obj.ref!==ref||
   !['correct','incorrect','needs_review'].includes(obj.suggestion)||
   [obj.reason,obj.hint].some(v=>typeof v!=='string'||v.length>180||!v.trim()))return null
 return obj
}
export async function advise(data){
 try{return validateAdvice(await run('advise',JSON.stringify(data)),data.ref)}catch{return null}
}
