// The only managed path is the public deployment template. Work on Git's
// input bytes, never on a second copy read from the working tree.
import {need} from './policy.mjs'
export const templatePath='teacher/deployment.example.json'
export const mask='INVALID_REPLACE_OR_REMOVE'
export const names=[
  'TEACHER_ORIGIN',
  'TEACHER_PAYMENT_URL',
  'TEACHER_PAYMENT_HOST',
  'TEACHER_OPERATOR',
  'TEACHER_CONTACT',
  'TEACHER_PAYMENT_SECRET',
  'TEACHER_PROMOTION_FILE',
  'DT_SOLO_KEY',
  'DT_SOLO_USE_CLASSROOM',
  'DT_SOLO_VAULT_KEY',
  'DT_REASON_MYSQL_FILE',
  'DT_REASON_MYSQL_TUNNEL',
  'DT_REASON_MYSQL_TLS',
  'DT_CLOUD_ENV',
  'DT_CLOUD_CONFIG',
  'DT_MYSQL_PUBLIC',
  'DT_MYSQL_PRIVATE',
  'DT_MYSQL_PORT',
  'DT_MYSQL_CA',
  'DT_MYSQL_USER',
  'DT_MYSQL_PASSWORD',
  'DT_MYSQL_DATABASE',
  'DT_OSS_REGION',
  'DT_OSS_PRIVATE_BUCKET',
  'DT_OSS_ID',
  'DT_OSS_SECRET',
  'TEACHER_NATIVE_USERS',
  'TEACHER_REGISTER',
]
export function parse(buf,template=false){
  need(buf.length<131072,'profile-size')
  const text=new TextDecoder('utf8',{fatal:true}).decode(buf)
  const raw=text.trim()
  const values=Object.create(null)
  const obj=JSON.parse(raw)
  need(obj&&typeof obj==='object'&&!Array.isArray(obj),'profile-shape')
  const pair=/\s*"([A-Z][A-Z_0-9]*)"\s*:\s*("(?:[^"\\]|\\.)*")\s*([,}])/y
  let at=1
  while(at<raw.length&&!/^\s*}$/.test(raw.slice(at))){
    pair.lastIndex=at
    const m=pair.exec(raw)
    need(m&&names.includes(m[1])&&!Object.hasOwn(values,m[1]),'profile-key')
    const v=JSON.parse(m[2])
    need(v&&!v.includes('\0')&&(!v.startsWith('INVALID_')||(template&&v===mask)),'profile-value')
    values[m[1]]=v
    at=pair.lastIndex
  }
  need(Object.keys(obj).length===Object.keys(values).length,'profile-keys')
  if(template)need(names.every(k=>Object.hasOwn(values,k)),'incomplete-template')
  return values
}
export function project(template,profile={},env={}){
  const values=parse(template,true)
  for(const key of names){
    values[key]=env[key]??profile[key]??values[key]
    need(typeof values[key]==='string'&&values[key].length>0,'profile-value')
    values[key]=mask
  }
  // Keep JSON key order, which also preserves intentional staging of reordering.
  return Buffer.from(JSON.stringify(values,null,2)+'\n')
}
