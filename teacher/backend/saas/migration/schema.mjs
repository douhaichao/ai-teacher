// C1 and C2 lab foundation. Never connect to an application server to install this module.
// DDL is one statement per round trip. Partial or unowned schemas are never adopted.
import {extension,rolePlan} from '../storage/schema.mjs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
const digest=s=>createHash('sha256').update(s).digest('hex')
export const domains=['local','live','catalog','editorial','ops','migration']
export function demand(ok,code){if(!ok)throw Object.assign(Error(code),{code})}
export const environment=e=>demand(['local','live'].includes(e),'BadEnvironment')
const base={
  schema_revision:`id TINYINT PRIMARY KEY, version_id INT NOT NULL, spec_hash CHAR(64) NOT NULL,
    deployed_hash CHAR(64) NOT NULL, CHECK(id=1)`,
  writer_epoch:`id TINYINT PRIMARY KEY, generation BIGINT UNSIGNED NOT NULL,
    writer ENUM('source','frozen','target') NOT NULL, CHECK(id=1)`,
  change_journal:`seq BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, generation BIGINT UNSIGNED NOT NULL,
    side ENUM('source','target') NOT NULL, request_id CHAR(64) NOT NULL UNIQUE,
    item_id CHAR(64) NOT NULL, previous_hash CHAR(64), record_hash CHAR(64) NOT NULL,
    payload JSON NOT NULL, INDEX item_history(item_id,seq)`,
  event_receipt:`side ENUM('source','target') NOT NULL, seq BIGINT UNSIGNED NOT NULL,
    record_hash CHAR(64) NOT NULL, PRIMARY KEY(side,seq), FOREIGN KEY(seq) REFERENCES change_journal(seq)`,
  replica:`side ENUM('source','target') NOT NULL, item_id CHAR(64) NOT NULL, record_hash CHAR(64) NOT NULL,
    seq BIGINT UNSIGNED NOT NULL, payload JSON NOT NULL, PRIMARY KEY(side,item_id),
    FOREIGN KEY(seq) REFERENCES change_journal(seq)`,
  transfer_log:`generation BIGINT UNSIGNED PRIMARY KEY, prior VARCHAR(12) NOT NULL, current_side VARCHAR(12) NOT NULL,
    cutoff BIGINT UNSIGNED NOT NULL, at_ms BIGINT NOT NULL`
}
const business={
  tenant:`space_id CHAR(64) PRIMARY KEY, origin_key CHAR(64) NOT NULL UNIQUE`,
  member:`space_id CHAR(64) NOT NULL, actor_id CHAR(64) NOT NULL, role_code ENUM('owner','student') NOT NULL,
    inactive BOOLEAN NOT NULL, grade TINYINT, owner_slot TINYINT GENERATED ALWAYS AS
    (CASE WHEN role_code='owner' AND inactive=0 THEN 1 ELSE NULL END) STORED,
    PRIMARY KEY(space_id,actor_id), UNIQUE(space_id,owner_slot),
    FOREIGN KEY(space_id) REFERENCES tenant(space_id), CHECK(inactive IN (0,1)),
    CHECK(role_code='owner' OR grade IS NOT NULL AND grade BETWEEN 1 AND 9)`,
  file_object:`space_id CHAR(64) NOT NULL, file_id CHAR(64) NOT NULL, revision CHAR(64) NOT NULL,
    byte_size BIGINT UNSIGNED NOT NULL, sha256 CHAR(64) NOT NULL,
    state ENUM('pending','uploaded','verified','ready','quarantine') NOT NULL,
    PRIMARY KEY(space_id,file_id,revision), FOREIGN KEY(space_id) REFERENCES tenant(space_id)`,
  file_ref:`space_id CHAR(64) NOT NULL, actor_id CHAR(64) NOT NULL, file_id CHAR(64) NOT NULL,
    revision CHAR(64) NOT NULL, revoked_ms BIGINT, PRIMARY KEY(space_id,actor_id,file_id,revision),
    FOREIGN KEY(space_id,actor_id) REFERENCES member(space_id,actor_id),
    FOREIGN KEY(space_id,file_id,revision) REFERENCES file_object(space_id,file_id,revision)`
}
const stage={
  migration_run:`batch_id VARCHAR(64) PRIMARY KEY, origin ENUM('local','live') NOT NULL, source_id VARCHAR(40) NOT NULL,
    source_version VARCHAR(80) NOT NULL, snapshot_id CHAR(64) NOT NULL, total BIGINT NOT NULL,
    checkpoint BIGINT NOT NULL DEFAULT 0, state ENUM('loading','blocked','staged') NOT NULL,
    CHECK(checkpoint BETWEEN 0 AND total)`,
  source_map:`origin ENUM('local','live') NOT NULL, source_id VARCHAR(40) NOT NULL, entity VARCHAR(64) NOT NULL,
    source_key CHAR(64) NOT NULL, target_id CHAR(64) NOT NULL UNIQUE, PRIMARY KEY(origin,source_id,entity,source_key)`,
  import_row:`batch_id VARCHAR(64) NOT NULL, pos BIGINT NOT NULL, target_id CHAR(64) NOT NULL, row_hash CHAR(64) NOT NULL,
    body JSON NOT NULL, PRIMARY KEY(batch_id,pos), UNIQUE(batch_id,target_id),
    FOREIGN KEY(batch_id) REFERENCES migration_run(batch_id), FOREIGN KEY(target_id) REFERENCES source_map(target_id)`,
  import_issue:`batch_id VARCHAR(64) NOT NULL, pos BIGINT NOT NULL, kind VARCHAR(40) NOT NULL,
    PRIMARY KEY(batch_id,pos,kind), FOREIGN KEY(batch_id) REFERENCES migration_run(batch_id)`
}
const special={
  ops:{rule_revision:'policy_id CHAR(64) NOT NULL, revision BIGINT NOT NULL, data JSON NOT NULL, PRIMARY KEY(policy_id,revision)'},
  catalog:{release_index:'release_id CHAR(64) PRIMARY KEY, digest CHAR(64) NOT NULL, approved BOOLEAN NOT NULL'},
  editorial:{review_event:'seq BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, entity_id CHAR(64) NOT NULL, revision CHAR(64) NOT NULL, approved BOOLEAN NOT NULL, INDEX entity_history(entity_id,seq)'},
  migration:stage,local:business,live:business
}
export function schema(domain,prefix='dt_c1'){
  demand(domains.includes(domain)&&/^(dt_c1|dt_lab_[a-f0-9]{12})$/.test(prefix),'BadSchema')
  const database=prefix+'_'+domain
  const roles=rolePlan(database)
  const tables={...base,...special[domain],...(roles.length?extension:{})}
  const ddl=Object.entries(tables).map(([name,body])=>'CREATE TABLE '+name+' ('+body+') ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_bin')
  const name='r_'+database
  const grants=Object.keys(special[domain]).map(t=>{
    const rights={migration:'SELECT,INSERT,UPDATE',ops:'SELECT',catalog:'SELECT',editorial:'SELECT,INSERT'}[domain]||'SELECT,INSERT,UPDATE'
    return 'GRANT '+rights+' ON '+database+'.'+t+' TO '+name
  })
  return {database,ddl,grants,name,roles,tables:Object.keys(tables).sort(),spec:digest(JSON.stringify({database,ddl,grants,roles}))}
}
async function fingerprint(db,plan){
  const [rows]=await db.execute('SELECT TABLE_NAME AS t FROM information_schema.tables WHERE table_schema=? ORDER BY TABLE_NAME',[plan.database])
  demand(JSON.stringify(rows.map(x=>x.t).sort())===JSON.stringify(plan.tables),'SchemaDrift')
  const definitions=[]
  for(const t of plan.tables){
    const [[def]]=await db.query('SHOW CREATE TABLE '+t)
    definitions.push(def['Create Table'].replace(/ AUTO_INCREMENT=\d+\b/g,''))
  }
  const [grants]=await db.query('SHOW GRANTS FOR '+plan.name)
  for(const role of plan.roles)grants.push(...(await db.query('SHOW GRANTS FOR '+role.name))[0])
  const rights=grants.flatMap(r=>Object.values(r)).sort()
  return digest(JSON.stringify({definitions,rights}))
}
// Installation is restricted to an isolated server (no network, unique lab directory).
export async function installLab(db,prefix,datadir){
  demand(/^dt_lab_[a-f0-9]{12}$/.test(prefix),'LabOnly')
  const [[v]]=await db.query('SELECT @@skip_networking AS offnet,@@datadir AS loc,VERSION() AS ver')
  const norm=s=>s.replaceAll('\\','/').replace(/\/$/,'').toLowerCase()
  demand(Number(v.offnet)===1&&norm(v.loc)===norm(datadir)&&/^8\./.test(v.ver),'LabOnly')
  for(const d of domains){
    const p=schema(d,prefix)
    const [old]=await db.execute('SELECT SCHEMA_NAME FROM information_schema.schemata WHERE SCHEMA_NAME=?',[p.database])
    if(!old.length){
      await db.query('CREATE DATABASE '+p.database+' CHARACTER SET utf8mb4 COLLATE utf8mb4_bin')
      await db.query('USE '+p.database)
      for(const sql of p.ddl)await db.query(sql)
      await db.query("INSERT INTO writer_epoch VALUES (1,1,'source')")
      await db.query('CREATE ROLE '+p.name)
      for(const sql of p.grants)await db.query(sql)
      for(const role of p.roles){
        await db.query('CREATE ROLE '+role.name)
        for(const sql of role.grants)await db.query(sql)
      }
      await db.execute('INSERT INTO '+p.database+'.schema_revision VALUES (1,1,?,?)',[p.spec,await fingerprint(db,p)])
    }else{
      await db.query('USE '+p.database)
      const current=await fingerprint(db,p)
      const [[row]]=await db.query('SELECT * FROM schema_revision WHERE id=1')
      demand(row?.spec_hash===p.spec&&row.deployed_hash===current&&row.version_id===1,'SchemaDrift')
    }
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  console.log(JSON.stringify(domains.map(d=>schema(d)),null,2))
}
