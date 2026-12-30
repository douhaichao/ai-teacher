// Metadata only. No tunnel downgrade, bucket changes, table creation or user content.
import {config,connection,storage} from '../cloud/settings.mjs'
import {pathToFileURL} from 'node:url'
const allowed=['local','live']
export function assertLocation(env,key,{domain,tenant}={}){
  const parts=key.split('/')
  if(!allowed.includes(env)||parts[0]!=='deeptutor'||parts[1]!==env||parts.length!==5||
    !domain||!tenant||parts[2]!==domain||parts[3]!==tenant||
    parts.some(x=>!/^[-a-zA-Z0-9_]{1,128}$/.test(x)))throw Error('ScopeDenied')
}
export function readiness({db,oss,network,backup,quota,rights}){
  const blocks=[]
  if(db?.verified!==true||!['TLSv1.2','TLSv1.3'].includes(db.tls))blocks.push('TLS_IDENTITY')
  if(!/^8\./.test(db?.version)||db.charset!=='utf8mb4')blocks.push('MYSQL_COMPATIBILITY')
  if(oss?.acl!=='private'||oss.https!==true)blocks.push('PRIVATE_OBJECTS')
  if(oss?.versioning!=='Enabled'||oss.lifecycle!=='none')blocks.push('VERSION_RETENTION_REVIEW')
  if(network!=='private-verified')blocks.push('PRIVATE_ROUTE')
  if(backup!=='restored')blocks.push('RESTORE_PROOF')
  if(quota!=='confirmed')blocks.push('CAPACITY_COST')
  if(rights!=='isolated')blocks.push('LEAST_PRIVILEGE')
  return blocks
}
function safeError(e){
  const code=e?.code
  return ['ENOTFOUND','ECONNREFUSED','ETIMEDOUT','HANDSHAKE_NO_SSL_SUPPORT','HANDSHAKE_SSL_ERROR',
    'ERR_TLS_CERT_ALTNAME_INVALID','CERT_HAS_EXPIRED','ER_ACCESS_DENIED_ERROR','AccessDenied','NoSuchBucket',
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE','NoSuchLifecycle','NoSuchLifecycleConfiguration'].includes(code)?code:'UNVERIFIED'
}
export async function inspect(env,settings){
  if(!allowed.includes(env))throw Error('InvalidEnvironment')
  const cfg=config({...settings,DT_CLOUD_ENV:env==='live'?'prod':'local'})
  const result={environment:env,db:{verified:false},oss:{},network:'unverified',backup:'unverified',
    quota:'unverified',rights:'unverified',writes:false}
  const {region,endpoint}=cfg.oss
  if(!cfg.oss.secure||endpoint!=='https://'+region+(env==='live'?'-internal':'')+'.aliyuncs.com')throw Error('InvalidEndpoint')
  const client=storage({oss:{...cfg.oss,timeout:8000,retryMax:0}})
  const oss=result.oss
  try{
    const name=cfg.oss.bucket
    const a=await client.getBucketACL(name)
    oss.https=true
    oss.acl=['private','public-read','public-read-write'].includes(a.acl)?a.acl:'unknown'
    if(oss.acl==='private'){
      const v=await client.getBucketVersioning(name)
      oss.versioning=['Enabled','Suspended'].includes(v.versionStatus)?v.versionStatus:'not-enabled'
      try{
        const rules=await client.getBucketLifecycle(name)
        oss.lifecycle=rules.rules?.length?'review':'none'
      }catch(e){
        oss.lifecycle=['NoSuchLifecycle','NoSuchLifecycleConfiguration'].includes(e.code)?'none':'unknown'
      }
    }
  }catch(e){oss.error=safeError(e)}
  let db
  try{
    db=await connection(cfg)
    const [[v]]=await db.query({sql:"SHOW SESSION STATUS LIKE 'Ssl_version'",timeout:4500})
    if(!['TLSv1.2','TLSv1.3'].includes(v?.Value))throw Error('TLS')
    const [[server]]=await db.query({sql:'SELECT VERSION() AS ver,@@character_set_database AS charset,@@max_allowed_packet AS packet,@@max_connections AS connections',timeout:4500})
    result.db={verified:true,tls:v.Value,version:server.ver.match(/^\d+\.\d+\.\d+/)?.[0]??'unknown',
      charset:server.charset==='utf8mb4'?'utf8mb4':'other',packet:Number(server.packet),connections:Number(server.connections)}
  }catch(e){result.db.error=safeError(e)}finally{db?.destroy()}
  return {...result,blocks:readiness(result),readyToSwitch:false}
}
// Integer byte estimates. Rates are supplied explicitly per deployment, never guessed.
export function estimate({assets,verified=0,restore,db,monthlyGB,requests,rates}){
  const values=[assets,verified,restore,db,monthlyGB,requests]
  if(values.some(x=>!Number.isSafeInteger(x)||x<0)||verified>assets)throw Error('InvalidSize')
  const gb=1024**3
  const size={uploadBytes:assets-verified,readbackBytes:assets,restoreBytes:restore,dbBytes:db}
  const fields=['dbPerMonth','ossGiBMonth','backupGiBMonth','egressGiB','per10k','restoreOnce']
  if(!rates||fields.some(x=>!Number.isFinite(rates[x])||rates[x]<0))return {...size,oneOff:null,monthly:null}
  const round=x=>Math.ceil(x*100)/100
  return {...size,oneOff:round(rates.restoreOnce+assets/gb*rates.egressGiB),
    monthly:round(rates.dbPerMonth+assets/gb*rates.ossGiBMonth+restore/gb*rates.backupGiBMonth+
      monthlyGB*rates.egressGiB+Math.ceil(requests/10000)*rates.per10k)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [action,env,...extra]=process.argv.slice(2)
  if(!action)console.log(JSON.stringify({mode:'offline',writes:false,blocks:readiness({})}))
  else try{
    if(action!=='--network-readonly'||extra.length)throw Error('Arguments')
    const report=await inspect(env,process.env)
    console.log(JSON.stringify(report))
    if(report.blocks.length)process.exitCode=2
  }catch{console.error('CloudPreflightBlocked');process.exitCode=2}
}
