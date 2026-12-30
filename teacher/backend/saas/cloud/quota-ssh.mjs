import {spawn} from 'node:child_process'
import {readFile} from 'node:fs/promises'
import {isAbsolute} from 'node:path'
import {Duplex} from 'node:stream'
import {fileURLToPath} from 'node:url'
import mysql from 'mysql2/promise'
import {config,valid} from './settings.mjs'

const bridge=fileURLToPath(new URL('./quota-ssh.py',import.meta.url))
export async function viaTunnel(file){
  const target=JSON.parse(await readFile(file,'utf8'))
  valid(isAbsolute(file)&&isAbsolute(target.python)&&isAbsolute(target.settings))
  const {sql}=config({DT_CLOUD_ENV:'local',DT_CLOUD_CONFIG:target.settings})
  valid(target.transport==='tls'||target.transport==='approved-public')
  const ssl=target.transport==='tls'
    ? {rejectUnauthorized:true,verifyIdentity:true,minVersion:'TLSv1.2',...(target.ca?{ca:await readFile(target.ca)}:{})}
    : undefined
  valid(/^[a-zA-Z0-9-]+\.mysql\.rds\.aliyuncs\.com$/.test(sql.host)&&Number.isInteger(sql.port)&&sql.port>0&&sql.port<=65535)
  // One child per short-lived connection. Only non-secret parameters on argv.
  const child=spawn(target.python,['-I','-B',bridge,file,sql.host,String(sql.port)],
    {stdio:['pipe','pipe','ignore'],windowsHide:true,env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH}})
  const stream=Duplex.from({readable:child.stdout,writable:child.stdin})
  const stop=()=>{if(child.exitCode===null&&!child.killed)child.kill()}
  const fail=()=>stream.destroy(Object.assign(Error('SSH MySQL unavailable'),{code:'TunnelUnavailable'}))
  const timer=setTimeout(stop,30000)
  timer.unref()
  child.once('error',fail)
  child.once('close',code=>{clearTimeout(timer);if(code!==0&&!stream.writableEnded&&!stream.destroyed)fail()})
  stream.once('close',stop)
  // Always supply an explicit stream. mysql2 must never dial RDS directly.
  try{
    const db=await mysql.createConnection({...sql,stream,ssl,connectTimeout:9500,charset:'utf8mb4',
      flags:'-LOCAL_FILES',multipleStatements:false})
    db.on('error',stop)
    return db
  }catch(e){stream.destroy();stop();throw e}
}
