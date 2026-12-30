import {readSQL} from '../../../sql.mjs'
import {readFile} from 'node:fs/promises'
import {rate} from '../advisor.mjs'
import {check} from '../validation.mjs'

const maxFen=Math.floor(rate.limit/100000)
const keys=['action','confirmed','mode','revision','dailyFen','cycleFen'].sort().join()
const columns='revision,mode,daily_fen AS dailyFen,cycle_fen AS cycleFen,saved_ms AS savedMs'
const table='dt_ops_reason_quota_v1'
const marker='DeepTutor.Ops.ReasonQuota.v1'
const failure=(status=503)=>Object.assign(new Error('运营追问规则暂不可用'),{status})
function valid(row){
  if(!row||!Number.isSafeInteger(row.revision)||row.revision<1)return false
  const {mode,dailyFen:d,cycleFen:c}=row
  if(mode==='family'||mode==='paused')return d===null&&c===null
  return mode==='limited'&&Number.isSafeInteger(d)&&Number.isSafeInteger(c)&&d>0&&d<=c&&c<=maxFen
}
export function validateChange(b){
  check(b?.action==='update'&&b.confirmed===true&&Object.keys(b).sort().join()===keys&&valid(b),422,'请核对运营额度')
}
export function enforceQuota(rule,use,bound){
  check(valid(rule),503,'追问规则暂不可用，请使用本机提示')
  check(rule.mode!=='paused',403,'运营端已暂停豆包追问，请使用本机提示')
  check(rule.mode==='family'||(use.today+bound<=rule.dailyFen*100000&&use.used+bound<=rule.cycleFen*100000),
    429,'追问额度不足，请使用本机提示')
}
async function latest(db){
  const [rows]=await db.query({sql:`SELECT ${columns} FROM ${table} ORDER BY revision DESC LIMIT 1`,timeout:4000})
  const row=rows[0]
  if(!valid(row)||!Number.isSafeInteger(row.savedMs)||row.savedMs<=0)throw failure()
  return {...row,maxFen}
}
// Explicit, idempotent migration. Runtime credentials only need SELECT and INSERT.
export async function installQuota(db,seed={mode:'family',dailyFen:null,cycleFen:null,revision:1}){
  if(!valid(seed))throw failure()
  const [prior]=await db.execute('SELECT TABLE_COMMENT AS label,ENGINE AS engine FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name=?',[table])
  if(prior.length&&(prior[0].label!==marker||prior[0].engine!=='InnoDB'))throw failure()
  if(!prior.length)await db.query(await readSQL('mysql/02-reason-quota.sql'))
  const [rows]=await db.query('SELECT revision FROM '+table+' LIMIT 1')
  if(!rows.length)await db.execute("INSERT INTO "+table+" (revision,mode,daily_fen,cycle_fen,saved_ms) VALUES (?,?,?,?,?)",
    [seed.revision,seed.mode,seed.dailyFen,seed.cycleFen,seed.savedMs??Date.now()])
  return latest(db)
}
export function quotaStore(connect){
  async function run(fn){
    let db
    try{
      db=await connect()
      return await fn(db)
    }catch(error){
      if(error?.code==='ER_DUP_ENTRY'||error?.status===409)throw failure(409)
      if(error?.status===403||error?.bosStatus===403)throw failure(403)
      throw failure()
    }finally{if(db)db.destroy()}
  }
  return {
    read:()=>run(latest),
    update(b,authorized){
      validateChange(b)
      return run(async db=>{
        const previous=await latest(db)
        if(previous.revision!==b.revision)throw failure(409)
        if(!authorized())throw failure(403)
        // The next revision is unique, including across multiple processes.
        const savedMs=Date.now(),revision=b.revision+1
        await db.execute({sql:'INSERT INTO '+table+' (revision,mode,daily_fen,cycle_fen,saved_ms) VALUES (?,?,?,?,?)',timeout:4000},
          [revision,b.mode,b.dailyFen,b.cycleFen,savedMs])
        return {revision,mode:b.mode,dailyFen:b.dailyFen,cycleFen:b.cycleFen,savedMs,maxFen}
      })
    }
  }
}
export async function quotaConnection(env=process.env){
  if(env.DT_REASON_MYSQL_TUNNEL){
    if(env.DT_REASON_MYSQL_FILE||env.DT_REASON_MYSQL_TLS==='1')throw failure()
    const {viaTunnel}=await import('./quota-ssh.mjs')
    return viaTunnel(env.DT_REASON_MYSQL_TUNNEL)
  }
  if(env.DT_REASON_MYSQL_FILE){
    const c=JSON.parse(await readFile(env.DT_REASON_MYSQL_FILE,'utf8'))
    if(!/^DeepTutorQuota_[a-f0-9]{16}$/.test(c.pipe)||!/^[a-f0-9]{64}$/.test(c.password)||process.platform!=='win32')throw failure()
    const {default:mysql}=await import('mysql2/promise')
    const {authPlugins}=await import('mysql2')
    return mysql.createConnection({
      // Windows named pipes require the full caching_sha2 exchange on cold start.
      authPlugins:{caching_sha2_password:authPlugins.caching_sha2_password({overrideIsSecure:false})},
      socketPath:'\\\\.\\pipe\\'+c.pipe,database:'deeptutor_ops',user:'dt_quota',
      password:c.password,multipleStatements:false,flags:'-LOCAL_FILES',connectTimeout:3000})
  }
  // Missing local credentials must never implicitly switch to the catalog server.
  if(env.DT_REASON_MYSQL_TLS!=='1')throw failure()
  const {connection,config}=await import('./settings.mjs')
  return connection(config(env))
}
