import fs from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {objectKey,sha} from './catalogue.mjs'
import {valid} from './settings.mjs'

export async function allowPrivateBucket(client,bucket){
  valid((await client.getBucketACL(bucket)).acl==='private','BucketNotPrivate')
}
export async function confirm(client,file){
  const key=objectKey(file)
  const h=await client.head(key)
  valid(h.meta?.sha256===file.sha256&&Number(h.res.headers['content-length'])===file.size,'ObjectMismatch')
  valid((await client.getACL(key)).acl==='private','ObjectNotPrivate')
}
export async function storeOnce(client,{src,file}){
  const key=objectKey(file)
  for(let attempt=0;;attempt++){
    try{
      try{await confirm(client,file);return 'existing'}catch(e){if(e.status!==404)throw e}
      const bytes=Buffer.isBuffer(src)?src:await fs.readFile(src)
      valid(sha(bytes)===file.sha256,'LocalChanged')
      const headers={'x-oss-object-acl':'private','x-oss-forbid-overwrite':'true',
        'Content-MD5':createHash('md5').update(bytes).digest('base64'),'Cache-Control':'private, no-store'}
      try{await client.put(key,bytes,{headers,meta:{sha256:file.sha256},mime:'application/octet-stream',timeout:300000})}
      catch(e){if(e.status!==409)throw e}
      await confirm(client,file)
      return 'stored'
    }catch(e){
      if(attempt>=3||!(e.status>=500||e.status<0||e.status===429||['ETIMEDOUT','ECONNRESET','ConnectionTimeoutError','RequestTimeoutError'].includes(e.code)))throw e
      await sleep(800*2**attempt)
    }
  }
}
export async function retrieve(client,file){
  valid(file&&/^[0-9a-f]{64}$/.test(file.sha256)&&['pdf','txt','md','json'].includes(file.ext)&&file.size>0&&file.size<=180*1024*1024,'InvalidAsset')
  const {content}=await client.get(objectKey(file))
  valid(content.length===file.size&&sha(content)===file.sha256,'AssetMismatch')
  return content
}
export async function upload(client,assets,progress,workers=3){
  const list=Array.from(assets.values()),count=list.length
  let current=0,done=0,bytes=0,reused=0,failure
  await Promise.all(Array.from({length:workers},async()=>{
    while(!failure&&current<count){
      const asset=list[current++]
      try{
        const mode=await storeOnce(client,asset)
        if(mode==='existing')reused++
        bytes+=asset.file.size
        done++
        if(done===1||done%20===0||done===count)progress({done,count,bytes,reused})
      }catch(e){failure=e}
    }
  }))
  if(failure)throw failure
}
