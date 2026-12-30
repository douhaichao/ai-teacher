import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import iconv from 'iconv-lite'
import OSS from 'ali-oss'
import mysql from 'mysql2/promise'

export const prefix='deeptutor/library/v1'
export function valid(ok,code='BadConfig'){
  if(!ok)throw Object.assign(new Error(code),{code})
}
// Only emit bounded diagnostic codes. Provider messages can contain identifiers and URLs.
export function diagnostic(e){
  return /^[a-zA-Z][a-zA-Z_0-9]{1,45}$/.test(e?.code)?e.code:'CloudError'
}
export function decodeSettings(buffer){
  let raw=buffer.toString('utf8')
  if(raw.includes('\ufffd'))raw=iconv.decode(buffer,'gb18030')
  const lines=raw.replace(/^\uFEFF/,'').split(/\r?\n/).map(l=>l.trim())
  function field(reg){
    const matches=lines.flatMap(l=>{const m=l.match(reg);return m?[m[1]]:[]})
    valid(matches.length===1)
    return matches[0]
  }
  const ix=lines.findIndex(l=>l==='非公共读')
  valid(ix>0,'InvalidPrivateBucket')
  const bucket=lines[ix-1].match(/^桶\s*[:：]\s*([a-z0-9-]+)/)?.[1]
  const domain=lines.slice(ix+1,ix+5).find(l=>l.startsWith('外网访问'))?.split(/\s+/).at(-1)
  const region=domain?.match(/^[a-z0-9-]+\.(oss-cn-[a-z0-9-]+)\.aliyuncs\.com$/)?.[1]
  valid(bucket&&region&&domain===bucket+'.'+region+'.aliyuncs.com','InvalidPrivateBucket')
  return {
    bucket,region,accessKeyId:field(/^AccessKey\s*ID[\s:：]+(\S+)$/i),accessKeySecret:field(/^AccessKey\s*Secret[\s:：]+(\S+)$/i),
    database:field(/^数据库名称[\s:：]+(\S+)$/),user:field(/^账号[\s:：]+(\S+)$/),password:field(/^密码[\s:：]+(.+)$/),
    external:field(/^外网地址[\s:：]+(\S+)$/),internal:field(/^内网地址[\s:：]+(\S+)$/),
    publicPort:Number(field(/^外网端口[\s:：]*(\d+)$/)),privatePort:Number(field(/^内网端口[\s:：]*(\d+)$/))
  }
}
export function config(env=process.env){
  const prod=env.DT_CLOUD_ENV==='prod'
  valid(['local','prod'].includes(env.DT_CLOUD_ENV||'local'))
  const data=env.DT_CLOUD_CONFIG?decodeSettings(readFileSync(resolve(env.DT_CLOUD_CONFIG))):{
    bucket:env.DT_OSS_PRIVATE_BUCKET,region:env.DT_OSS_REGION,accessKeyId:env.DT_OSS_ID,accessKeySecret:env.DT_OSS_SECRET,
    external:env.DT_MYSQL_PUBLIC,internal:env.DT_MYSQL_PRIVATE,publicPort:Number(env.DT_MYSQL_PORT||3306),privatePort:Number(env.DT_MYSQL_PORT||3306),
    database:env.DT_MYSQL_DATABASE,user:env.DT_MYSQL_USER,password:env.DT_MYSQL_PASSWORD
  }
  const {bucket,region,accessKeyId,accessKeySecret,database,user,password}=data
  valid(bucket&&/^[a-z0-9-]{3,63}$/.test(bucket)&&/^oss-cn-[a-z0-9-]+$/.test(region)&&accessKeyId&&accessKeySecret)
  const host=prod?data.internal:data.external,port=prod?data.privatePort:data.publicPort
  const endpoint='https://'+region+(prod?'-internal':'')+'.aliyuncs.com'
  return {oss:{bucket,region,accessKeyId,accessKeySecret,endpoint,secure:true,authorizationV4:true,timeout:120000},
    sql:{host,port,database,user,password},ca:env.DT_MYSQL_CA}
}
export function storage(cfg){ return new OSS(cfg.oss) }
export async function connection(cfg){
  const {host,port,database,user,password}=cfg.sql
  valid(host&&/^[a-z0-9-]+\.mysql\.rds\.aliyuncs\.com$/i.test(host)&&port>0&&port<=65535&&database&&user&&password,'BadMysqlConfig')
  const ssl={rejectUnauthorized:true,verifyIdentity:true,minVersion:'TLSv1.2',...(cfg.ca?{ca:readFileSync(cfg.ca)}:{})}
  return mysql.createConnection({...cfg.sql,connectTimeout:6500,charset:'utf8mb4',multipleStatements:false,ssl,flags:'-LOCAL_FILES'})
}
