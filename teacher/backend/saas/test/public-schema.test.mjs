import test from 'node:test'
import assert from 'node:assert/strict'
import {readdir, readFile} from 'node:fs/promises'
import {DatabaseSync} from 'node:sqlite'
import {PGlite} from '@electric-sql/pglite'
import {readSQL} from '../../../sql.mjs'

const root = new URL('../../../../docs/script/', import.meta.url)
const groups = ['postgresql', 'postgresql/study', 'postgresql/live', 'postgresql/classroom',
  'editorial', 'sqlite', 'mysql']

async function files(group) {
  const names = await readdir(new URL(group + '/', root), {withFileTypes: true})
  return names.filter(f => f.isFile()).map(f => group + '/' + f.name).sort()
}

test('published scripts contain only schema and public defaults', async () => {
  // Report the path and rule only. Never print a potential credential or dump row.
  const forbidden = {
    credential: /\b(?:sk[-_][\w-]{8,}|LTAI\w{10,}|AKIA\w{12,}|password|passwd|access[_-]?key(?:secret|id)?|api[_-]?key|private key|secret|bearer)\b/i,
    address: /:\/\/|\b(?:\d{1,3}\.){3}\d{1,3}\b|@[\w.-]+\.\w+|\.aliyuncs\.com|[a-z]:[\\/]|\/(?:home|Users)\//i,
    connection: /\\(?:c|connect|i|include)\b|\b(?:connect|dblink\w*|attach|identified\s+by|create\s+(?:database|user|server)|user\s+mapping|foreign\s+data\s+wrapper)\b|(?:^|;)\s*(?:use|copy)\s+|(?:host|port|user|dbname|dsn|token)\s*=/im,
    data: /\b(?:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|[a-z0-9+/_=-]{44,}|1[3-9]\d{9})\b/i,
  }
  const defaults = new Set(['pilot_version','family_mastery_rule','tutor.meta','editorial.meta','solo_policy','solo_prices'])
  const entries = await readdir(root,{recursive:true,withFileTypes:true})
  for (const item of entries) {
    assert.ok(!item.isSymbolicLink(), 'Links are not allowed in the public schema directory')
    if (item.isFile()) assert.match(item.name,/^(?:README\.md|\d{2}-[a-z0-9-]+\.sql)$/)
  }
  const paths = (await Promise.all(groups.map(files))).flat()
  assert.equal(entries.filter(f => f.isFile()).length,paths.length + 1)
  for (const name of ['README.md', ...paths]) {
    const source = await readFile(new URL(name,root),'utf8')
    for (const [rule,pattern] of Object.entries(forbidden)) assert.ok(!pattern.test(source),name+' failed '+rule)
    if (!name.endsWith('.sql')) continue
    assert.equal(await readSQL(name),source)
    assert.ok(source.trimEnd().endsWith(';'),name)
    for (const [statement] of source.matchAll(/\binsert\s+into\b[^;]*;/gi)) {
      const match = /^insert\s+into\s+([\w.]+)\s+values\s*\(\s*(?:\d+|true|false)(?:\s*,\s*(?:\d+|true|false))*\s*\)(?:\s+on conflict do nothing)?;$/i.exec(statement)
      assert.ok(match && defaults.delete(match[1]),name+' contains non-default data')
    }
  }
  assert.equal(defaults.size,0)
  await assert.rejects(readSQL('../outside.sql'))
})

test('a clean business database installs with access policies, prices and no customer data',async t=>{
  const db=await PGlite.create()
  t.after(()=>db.close())
  for(const group of groups.slice(0,4)){
    await db.transaction(async tx=>{
      for(const name of await files(group))await tx.exec(await readSQL(name))
    })
  }
  const one=async sql=>(await db.query(sql)).rows[0]
  assert.equal((await one('SELECT version FROM pilot_version')).version,3)
  assert.deepEqual(await one('SELECT month,year,trial_on FROM solo_prices'),{month:990,year:9900,trial_on:false})
  assert.equal((await one("SELECT rolcanlogin FROM pg_roles WHERE rolname='pilot_work'")).rolcanlogin,false)
  assert.equal((await one('SELECT count(*) AS n FROM pg_policies')).n,68)
  for(const table of ['accounts','orders','receipts','sessions','audit','bos.audit','solo_model_access','solo_gifts']){
    assert.equal((await one('SELECT count(*) AS n FROM '+table)).n,0,table)
  }
})

test('editorial and practice schemas initialize independently',async t=>{
  const editor=await PGlite.create()
  t.after(()=>editor.close())
  await editor.exec(await readSQL('editorial/01-schema.sql'))
  const {rows}=await editor.query("SELECT version,to_regclass('public.accounts') AS business FROM editorial.meta")
  assert.deepEqual(rows,[{version:3,business:null}])
  const practice=new DatabaseSync(':memory:')
  t.after(()=>practice.close())
  practice.exec(await readSQL('sqlite/01-practice.sql'))
  assert.equal(practice.prepare('PRAGMA user_version').get().user_version,1)
  assert.equal(practice.prepare('SELECT count(*) AS n FROM payments').get().n,0)
})
