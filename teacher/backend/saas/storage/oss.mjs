// Server-only transport. There is deliberately no public URL, delete or overwrite method.
import {createHash} from 'node:crypto'
import {hash} from '../migration/batch.mjs'
import {assertLocation} from '../migration/cloud-check.mjs'
import {requireThat,StoreError} from './mysql.mjs'
import {storage} from '../cloud/settings.mjs'

export const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
export function partition(environment,space){
  return hash(['attachment-scope',environment,space])
}
export function openPrivateObjects(environment,cfg){
  const {region,endpoint,secure,bucket}=cfg.oss
  requireThat(['local','live'].includes(environment)&&secure===true&&/^oss-cn-[a-z0-9-]+$/.test(region)
    &&endpoint==='https://'+region+(environment==='live'?'-internal':'')+'.aliyuncs.com','ObjectEndpoint')
  return versionedObjects(environment,storage({oss:{...cfg.oss,retryMax:0,timeout:30000}}),bucket)
}
function version(response){
  const id=response?.res?.headers?.['x-oss-version-id']
  requireThat(typeof id==='string'&&id.length>0&&id!=='null'&&Buffer.byteLength(id)<=1024,'VersionRequired',503)
  return id
}
// SDK injected only at the server composition root or by the offline contract tests.
export function versionedObjects(environment,client,bucket){
  requireThat(['local','live'].includes(environment)&&typeof bucket==='string'&&bucket.length>0)
  function address(space,part){
    requireThat(/^[a-f0-9]{64}$/.test(part))
    const tenant=partition(environment,space)
    const key=['deeptutor',environment,'attachments',tenant,part].join('/')
    assertLocation(environment,key,{domain:'attachments',tenant})
    return key
  }
  async function guarded(fn){
    try{
      requireThat((await client.getBucketACL(bucket)).acl==='private'&&
        (await client.getBucketVersioning(bucket)).versionStatus==='Enabled','BucketProtection',503)
      return await fn()
    }catch(e){
      if(e instanceof StoreError)throw e
      throw new StoreError(e.status===404?'ObjectMissing':'ObjectUnavailable')
    }
  }
  async function readVersion(key,versionId,bytes,digest){
    requireThat(typeof versionId==='string'&&versionId&&versionId!=='null','VersionRequired',503)
    requireThat((await client.getACL(key,{versionId})).acl==='private','ObjectPermission',503)
    const response=await client.get(key,{versionId})
    const data=response.content
    requireThat(version(response)===versionId&&Buffer.isBuffer(data)&&data.length===bytes&&sha(data)===digest,'ObjectCorrupt',503)
    return data
  }
  const read=(space,id,tag,size,digest)=>guarded(()=>readVersion(address(space,id),tag,size,digest))
  const put=(space,id,bytes)=>guarded(async()=>{
    const key=address(space,id),digest=sha(bytes)
    let tag
    // Resolve an uncertain previous PUT via a verified read. Do not re-send a known part.
    try{tag=version(await client.head(key))}
    catch(e){
      if(e.status!==404)throw e
      try{
        const response=await client.put(key,bytes,{headers:{'x-oss-object-acl':'private','x-oss-forbid-overwrite':'true',
          'Content-MD5':createHash('md5').update(bytes).digest('base64'),'Cache-Control':'private, no-store'},
          meta:{sha256:digest},mime:'application/octet-stream'})
        tag=version(response)
      }catch(err){
        if(err.status!==409)throw err
        tag=version(await client.head(key))
      }
    }
    await readVersion(key,tag,bytes.length,digest)
    return tag
  })
  return Object.freeze({environment,read,put})
}
