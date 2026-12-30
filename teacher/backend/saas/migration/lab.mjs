// A private, disposable Windows named pipe. No service installation, TCP, or inherited DB options.
import {mkdtemp,rm,mkdir,writeFile,readFile,unlink,realpath} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,basename,dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomBytes} from 'node:crypto'
import {spawn} from 'node:child_process'
import tls from 'node:tls'
import {once} from 'node:events'
import {setTimeout as pause} from 'node:timers/promises'
import mysql from 'mysql2/promise'
import {authPlugins} from 'mysql2'
import {demand,installLab,schema} from './schema.mjs'
const base=process.env.TEACHER_MYSQL_LAB_HOME||fileURLToPath(new URL('../../../storage/service/ops-mysql/mysql/',import.meta.url))
export const binary=resolve(base,'bin','mysqld.exe')
const token=n=>randomBytes(n).toString('hex')
function start(home,args){
  const child=spawn(binary,args,{cwd:home,stdio:'ignore',windowsHide:true,env:{
    SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:home,TMP:home}})
  const done=new Promise(resolve=>{
    child.once('error',()=>resolve(-1));child.once('exit',code=>resolve(code))
  })
  return {child,done}
}
export async function laboratory(fn){
  demand(process.platform==='win32','LabWindowsOnly')
  const tmp=await realpath(tmpdir())
  const home=await mkdtemp(join(tmp,'dt-c1-lab-')),datadir=join(home,'db')
  const init=join(home,'bootstrap.sql'),prefix='dt_lab_'+token(6)
  const pipe='DeepTutorLab_'+token(16)
  const password=token(32)
  const connect=(user='root',pw=password)=>mysql.createConnection({
    socketPath:'\\\\.\\pipe\\'+pipe,user,password:pw,
    authPlugins:{caching_sha2_password:authPlugins.caching_sha2_password({overrideIsSecure:false})},
    connectTimeout:2500,charset:'utf8mb4',multipleStatements:false,flags:'-LOCAL_FILES',supportBigNumbers:true,bigNumberStrings:true})
  const args=['--no-defaults','--basedir='+base,'--datadir='+datadir,'--skip-networking','--mysqlx=OFF',
    '--local-infile=OFF','--secure-file-priv=NULL','--skip-log-bin','--skip-name-resolve','--max-connections=26',
    '--innodb-buffer-pool-size=32M','--innodb-redo-log-capacity=32M','--performance-schema=OFF',
    '--key-buffer-size=1M','--table-open-cache=64','--pid-file='+join(home,'lab.pid'),'--log-error='+join(home,'lab.log')]
  let proc,db,ours=false
  try{
    await mkdir(datadir)
    const initCode=await start(home,[...args,'--initialize-insecure']).done
    demand(initCode===0,'LabInit')
    await writeFile(init,"ALTER USER 'root'@'localhost' IDENTIFIED BY '"+password+"';\n",{flag:'wx',mode:0o600})
    proc=start(home,[...args,'--enable-named-pipe','--socket='+pipe,'--init-file='+init])
    for(let i=0;i<160&&!db&&proc.child.exitCode===null;i++){
      await pause(120)
      try{db=await connect()}catch{}
    }
    demand(db,'LabUnavailable')
    const [[server]]=await db.query('SELECT @@datadir AS loc')
    ours=resolve(server.loc).toLowerCase()===resolve(datadir).toLowerCase()
    demand(ours,'UnexpectedInstance')
    await unlink(init)
    const install=()=>installLab(db,prefix,datadir)
    const table=d=>schema(d,prefix).database
    async function provision(d,scope){
      const pw=token(32),name='dt_'+token(6)
      const plan=schema(d,prefix)
      const role=scope?plan.roles.find(x=>x.scope===scope)?.name:plan.name
      demand(role,'UnknownRole')
      await db.query("CREATE USER '"+name+"'@'localhost' IDENTIFIED BY '"+pw+"'")
      await db.query("GRANT "+role+" TO '"+name+"'@'localhost'")
      await db.query("SET DEFAULT ROLE "+role+" TO '"+name+"'@'localhost'")
      return {user:name,password:pw}
    }
    async function restricted(d){
      const u=await provision(d)
      return connect(u.user,u.password)
    }
    async function scopedPool(d,scope){
      demand(!!scope,'MissingRole')
      return mysql.createPool({...await provision(d,scope),database:table(d),socketPath:'\\\\.\\pipe\\'+pipe,
        authPlugins:{caching_sha2_password:authPlugins.caching_sha2_password({overrideIsSecure:false})},
        connectTimeout:3500,charset:'utf8mb4',multipleStatements:false,flags:'-LOCAL_FILES',
        supportBigNumbers:true,bigNumberStrings:true,decimalNumbers:false,connectionLimit:5,queueLimit:40})
    }
    await install()
    // MySQL's Windows named-pipe transport cannot negotiate a TLS upgrade.
    // Exercise its disposable certificate over a separate TLS-only pipe, never TCP.
    const badTLS=async trustLabCA=>{
      const path='\\\\.\\pipe\\'+pipe+token(6)
      const pem=name=>readFile(join(datadir,name+'.pem'))
      const server=tls.createServer({cert:await pem('server-cert'),key:await pem('server-key')},c=>c.end())
      const ca=trustLabCA?await pem('ca'):undefined
      server.listen(path)
      await once(server,'listening')
      let client
      try{
        client=tls.connect({path,servername:'wrong-name.invalid',ca,rejectUnauthorized:true,minVersion:'TLSv1.2'})
        await once(client,'secureConnect')
        return 'unexpected'
      }catch(e){
        if(e.code==='ERR_TLS_CERT_ALTNAME_INVALID')return 'hostname'
        if(['UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','SELF_SIGNED_CERT_IN_CHAIN'].includes(e.code))return 'issuer'
        return 'other'
      }finally{
        client?.destroy()
        await new Promise(resolve=>server.close(resolve))
      }
    }
    await fn({db,install,table,connect,restricted,badTLS,scopedPool})
  }finally{
    if(proc){
      if(db){
        if(ours)try{await db.query('SHUTDOWN')}catch{}
        db.destroy()
      }
      const closed=await Promise.race([proc.done.then(()=>true),pause(5000,false,{ref:false})])
      if(!closed){proc.child.kill();await proc.done}
    }
    const actual=await realpath(home)
    if(dirname(actual)===tmp&&actual===home&&/^dt-c1-lab-[\w-]{6}$/.test(basename(actual)))
      await rm(home,{force:true,recursive:true,maxRetries:6,retryDelay:150})
  }
}
