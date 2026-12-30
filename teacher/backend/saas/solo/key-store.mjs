import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,dirname} from 'node:path'
import {check} from '../validation.mjs'
import {ark,rate} from '../advisor.mjs'
import {id} from '../db.mjs'

// Self-hosted sites supply a separate 32-byte secret, never the provider key.
// A desktop install creates its own outside the source tree and the database.
export async function secretFor({dir,desktop,configured=process.env.DT_SOLO_VAULT_KEY}){
  if(configured!=null){
    if(!/^[a-f0-9]{64}$/i.test(configured))throw Error('DT_SOLO_VAULT_KEY must contain 64 hex characters')
    return Buffer.from(configured,'hex')
  }
  if(!desktop||!dir)return null
  const folder=join(dirname(dir),'secrets'),file=join(folder,'personal-model.key')
  await mkdir(folder,{recursive:true,mode:0o700})
  try{await writeFile(file,randomBytes(32),{mode:0o600,flag:'wx'})}
  catch(e){if(e.code!=='EEXIST')throw e}
  const key=await readFile(file)
  if(key.length!==32)throw Error('Invalid local model vault')
  return key
}
const binding=c=>Buffer.from('solo-model/v1/ark/'+c.space+'/'+c.actor)
function seal(master,c,value){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',master,iv)
  cipher.setAAD(binding(c))
  const bytes=Buffer.concat([cipher.update(value,'utf8'),cipher.final()])
  return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64')
}
function unlock(master,c,encrypted){
  try{
    const bytes=Buffer.from(encrypted,'base64')
    const decipher=createDecipheriv('aes-256-gcm',master,bytes.subarray(0,12))
    decipher.setAAD(binding(c))
    decipher.setAuthTag(bytes.subarray(12,28))
    return Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString('utf8')
  }catch{check(false,503,'无法读取个人密钥，请重新配置。未切换到官方额度。')}
}
const read=(q,c)=>q.one('SELECT revision,personal,hint,encrypted FROM solo_model_access WHERE space=$1 AND student=$2',c.space,c.actor)
const ready=x=>!!(x?.personal&&x.encrypted)
const publicData=(r,available,official)=>({available,official,mode:ready(r)?'personal':'official',revision:r?.revision??0,configured:!!r?.encrypted,hint:r?.hint??''})
const assertEnabled=async q=>check((await q.one('SELECT enabled FROM solo_policy WHERE singleton')).enabled,429,'运营已暂停 AI 服务。')
export function modelAccess(db,{master,official,provider=ark,canSubscribe=!!official,guard}){
  const available=Buffer.isBuffer(master)&&master.length===32
  const status=async(q,c)=>({...publicData(await read(q,c),available,canSubscribe),connected:!!official})
  async function configure(auth,b){
    check(b.confirmed===true&&['save','official','personal','remove'].includes(b.action)&&Number.isSafeInteger(b.revision),422,'请确认模型设置。')
    check(Object.keys(b).every(k=>['action','revision','confirmed'].includes(k)||b.action==='save'&&k==='key'),422,'仅支持配置火山方舟 API Key。')
    const load=async q=>{
      const c=await auth(q)
      const row=await read(q,c)
      check((row?.revision??0)===b.revision,409,'设置已变更，请刷新。')
      return {c,row}
    }
    const saving=b.action==='save',personal=saving||b.action==='personal'
    let key
    if(personal){
      check(available,503,'服务端暂未配置密钥保护。')
      if(saving)check(typeof b.key==='string'&&/^[a-zA-Z0-9._~-]{20,256}$/.test(b.key.trim()),422,'请输入有效的方舟 API Key。')
      const {c,row}=await db.tx(async q=>{const pair=await load(q);await assertEnabled(q);return pair})
      if(!saving)check(row?.encrypted,409,'请先配置个人密钥。')
      key=saving?b.key.trim():unlock(master,c,row.encrypted)
      // A fixed connectivity probe sends no user content or previous messages.
      let ok=false
      try{
        const result=await provider(key)({model:rate.model,messages:[{role:'user',content:'只回复 OK'}],max_tokens:8,stream:false,thinking:{type:'disabled'}})
        ok=!!result?.choices?.[0]?.message?.content?.trim()&&!!result?.usage
      }catch{}
      check(ok,422,'连接失败，请检查 Key、豆包 Seed 2.0 Mini 开通状态和方舟余额。已保留原设置。')
    }
    return db.tx(async q=>{
      const {c,row}=await load(q)
      if(personal)await assertEnabled(q)
      if(b.action==='official')check(canSubscribe,503,'当前部署未启用官方服务。')
      const remove=b.action==='remove'
      const encrypted=remove?null:saving?seal(master,c,key):row?.encrypted??null
      const hint=remove?null:saving?key.slice(-4):row?.hint??null
      await q.run(`INSERT INTO solo_model_access(space,student,revision,personal,encrypted,hint,changed)
        VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(space,student) DO UPDATE SET
        revision=excluded.revision,personal=excluded.personal,encrypted=excluded.encrypted,hint=excluded.hint,changed=excluded.changed`,
        c.space,c.actor,b.revision+1,personal,encrypted,hint,c.now)
      if(remove||saving&&row?.encrypted)await guard?.(q,c,['key'])
      await q.audit(c,'solo.model.'+b.action,c.actor)
      return status(q,c)
    })
  }
  return {status,configure,async connect(q,c){
    const row=await read(q,c)
    if(!ready(row))return {revision:row?.revision??0,personal:false,send:official}
    check(available,503,'个人密钥存储未就绪，未切换到官方额度。')
    // Only the account owning this request may decrypt its key. No global mutable provider.
    const send=async body=>provider(unlock(master,c,row.encrypted))(body)
    return {revision:row.revision,personal:true,send}
  }}
}

// Personal calls have independent anti-abuse limits, no orders or platform balance changes.
export async function reservePersonal(q,c,body,evidence,inputBytes,{workspace=false}={}){
  check(c.solo&&c.personalKey&&c.role==='student'&&!c.demo)
  await assertEnabled(q)
  check(body.model===rate.model&&!body.stream&&body.thinking?.type==='disabled'&&Number.isInteger(body.max_tokens)&&
    body.max_tokens>0&&body.max_tokens<=7500&&inputBytes>0&&inputBytes+640<=(workspace?131072:32000),422,'内容太长，请缩小范围。')
  const usage=await q.one(`SELECT count(*) FILTER(WHERE created>$3::bigint-60000) AS recent,
    count(*) FILTER(WHERE finished IS NULL AND created>$3::bigint-90000) AS busy FROM solo_personal_calls
    WHERE space=$1 AND student=$2 AND created>$3::bigint-90000`,c.space,c.actor,c.now)
  check(!Number(usage.busy)&&Number(usage.recent)<6,429,'个人 Key 请求频繁，请稍后再试。')
  const ref=id()
  await q.run('INSERT INTO solo_personal_calls(space,student,request,revision,created) VALUES($1,$2,$3,$4,$5)',c.space,c.actor,ref,c.personalKey,c.now)
  return {ref,space:c.space,student:c.actor,body,personal:true}
}
