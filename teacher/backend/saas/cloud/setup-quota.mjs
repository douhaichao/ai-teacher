// Run once as the private deployment account. Never output connection strings.
import mysql from 'mysql2/promise'
import {authPlugins} from 'mysql2'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {installQuota,quotaConnection,quotaStore} from './reason-quota.mjs'
import {connection,config,diagnostic} from './settings.mjs'

let db
try{
  if(process.argv[2]==='--pipe'){
    const home=process.argv[3],c=JSON.parse(await readFile(join(home,'client.json'),'utf8'))
    if(!/^DeepTutorQuota_[a-f0-9]{16}$/.test(c.pipe)||!/^[a-f0-9]{64}$/.test(c.password))throw Error()
    const root=JSON.parse(await readFile(join(home,'admin.json'),'utf8'))
    db=await mysql.createConnection({
      // Windows named pipes require the full caching_sha2 exchange on cold start.
      authPlugins:{caching_sha2_password:authPlugins.caching_sha2_password({overrideIsSecure:false})},
      socketPath:'\\\\.\\pipe\\'+c.pipe,user:'root',password:root.password,connectTimeout:4500,flags:'-LOCAL_FILES'})
    const [[network]]=await db.query('SELECT @@skip_networking AS disabled')
    if(!network.disabled)throw Error('Local only')
    await db.query('CREATE DATABASE IF NOT EXISTS deeptutor_ops CHARACTER SET utf8mb4')
    await db.query('USE deeptutor_ops')
    await installQuota(db)
    await db.query("CREATE USER IF NOT EXISTS 'dt_quota'@'localhost' IDENTIFIED BY ?",[c.password])
    await db.query("GRANT SELECT, INSERT ON deeptutor_ops.dt_ops_reason_quota_v1 TO 'dt_quota'@'localhost'")
    const service=quotaStore(()=>quotaConnection({DT_REASON_MYSQL_FILE:join(home,'client.json')}))
    const {mode,revision}=await service.read()
    console.log('Verified MySQL · named pipe · TCP disabled',mode,revision)
  }else if(['--check-ssh','--ssh'].includes(process.argv[2])){
    const home=process.argv[3],remote={DT_REASON_MYSQL_TUNNEL:join(home,'ssh.json')}
    db=await quotaConnection(remote)
    const [[probe]]=await db.query({sql:'SELECT 1 AS ok',timeout:4000})
    if(probe.ok!==1)throw Error()
    if(process.argv[2]==='--check-ssh')console.log('Verified public RDS via SSH · read only')
    else{
      const local=quotaStore(()=>quotaConnection({DT_REASON_MYSQL_FILE:join(home,'client.json')}))
      const seed=await local.read()
      await installQuota(db,seed)
      const current=await quotaStore(()=>quotaConnection(remote)).read()
      const latest=await local.read()
      if(['mode','revision','dailyFen','cycleFen'].some(k=>latest[k]!==current[k]))
        throw Object.assign(Error(),{code:'QuotaSourceConflict'})
      console.log('Verified public RDS via ECS · same rule',current.mode,current.revision)
    }
  }else if(process.argv[2]==='--tls'){
    db=await connection(config())
    const {mode,revision}=await installQuota(db)
    console.log('Verified MySQL · TLS',mode,revision)
  }else throw Error('Choose --pipe, --check-ssh, --ssh or --tls')
}catch(error){console.error('MySQL setup:',diagnostic(error));process.exitCode=1}
finally{if(db)await db.end()}
