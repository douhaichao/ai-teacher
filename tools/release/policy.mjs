// Public history is an ancestry boundary, not a list of safe blobs.
import {spawnSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {createPublicKey} from 'node:crypto'
import {project,templatePath} from './schema.mjs'
import {checkPackage} from './packages.mjs'
import {resolve,relative} from 'node:path'
export const BASE='9a4b9579140276f76765e53c91ebd00338149698'
const upstream='514d192bbfa519726a69214016abbd80fce349e9'
const zero='0'.repeat(40)
const env={...process.env,GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1',
  GIT_TERMINAL_PROMPT:'0',GIT_OPTIONAL_LOCKS:'0',GIT_GRAFT_FILE:process.platform==='win32'?'NUL':'/dev/null'}
export class Rejected extends Error {}
export function need(ok,reason='git') {
  if(!ok)throw new Rejected(reason)
}
export function bytes(args,input){
  const r=spawnSync('git',['--no-replace-objects',...args],{
    env,input,stdio:['pipe','pipe','pipe'],windowsHide:true,maxBuffer:256*1024*1024
  })
  need(!r.error&&r.status===0)
  return r.stdout
}
const utf8=b=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b)
export const git=(...args)=>utf8(bytes(args)).trimEnd()
const oid=s=>/^[a-f0-9]{40}$/.test(s)
export function root(){
  const r=git('rev-parse','--show-toplevel')
  need(r&&relative(resolve(r),process.cwd())===''&&git('rev-parse','--is-shallow-repository')==='false','repository')
  need(git('rev-parse','--show-object-format')==='sha1','repository')
  need(!existsSync(git('rev-parse','--git-path','info/grafts')),'grafts')
  return r
}
export function entries(ref){
  const list=utf8(bytes(ref?['ls-tree','-rz','--full-tree',ref]:['ls-files','--stage','-z','--full-name'])).split('\0')
  need(list.pop()==='')
  const files=new Map()
  for(const s of list){
    const m=ref?/^(100644|100755) blob ([0-9a-f]{40})\t(.+)$/u.exec(s):
      /^(100644|100755) ([0-9a-f]{40}) 0\t(.+)$/u.exec(s)
    need(m&&!files.has(m[3])&&m[2]!==zero,'tree-entry')
    files.set(m[3],{mode:m[1],id:m[2]})
  }
  need(files.size,'empty')
  return files
}
const blockedDir=/(?:^|\/)(?:\.git|\.ssh|\.aws|\.ai-teacher|\.venv|\.next|__pycache__|node_modules|site-packages|private(?:-runtime)?|secrets?|credentials|backups?|archives?|dumps?|cache|\.cache|runtime-data|logs?|sessions?|workspaces|accounts|students?|uploads?|learning-data|chat-history|user-data|privacy-journal|pg|ops-mysql|redis-data|model-weights|checkpoints?|dist|build|target|artifacts?|coverage)(?:\/|$)/i
const blockedFile=/(?:^|\/)(?:\.env(?:\..*)?|\.npmrc|\.pypirc|\.netrc|\.gitmodules|\.gitattributes|id_(?:rsa|dsa|ed25519|ecdsa).*|(?:deployment|credentials?|service[-_]account|client[_-]secret|auth|config\.local|private|legacy|users?|students?|history|payment|tokens?|accounts?|sessions?|ssh|bos|client|model_catalog|settings\.local)\.(?:jsonc?|ya?ml|toml|ini|csv|jsonl)|pg_version|.*\.(?:db(?:3)?|sqlite(?:3)?|rdb|mdb|wal|pkl|gguf|safetensors|onnx|ckpt|pth|pt|h5|log|dump|backup|bak|pem|key|crt|csr|p12|pfx|jks|kdbx|keystore|dpapi|bin|local|zip|tar|tgz|gz|7z|rar|exe|dll|dmg|msi|apk|aab|ipa|msix|whl|jar|iso|map|pyc)(?:[-.].*)?)$/i
const patterns=[
  ['private-key', /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|PuTTY[-]User-Key-File-|-----BEGIN PGP PRIVATE KEY BLOCK[-]----/i],
  ['provider', /(?:^|[^a-z0-9])(?:sk[-_](?:(?:ant|proj|or|live|test)[-_])?[\w-]{12,}|gh[pousr]_[\w-]{15,}|github_pat_[\w-]{18,}|hf_[a-z0-9]{12,}|AIza[\w-]{24,}|(?:AKIA|ASIA|LTAI)[A-Z0-9]{14,}|xox[baprs]-[\w-]{10,}|(?:rk_live_|pplx-|gsk_|qianfan-|xai-|nvapi-|glpat-)[\w-]{12,}|wx[a-z0-9]{16}\b)/i],
  ['token', /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}|(?:bearer|basic)\s+[a-zA-Z0-9/_+=.-]{12,}/i],
  ['dsn', /(?:mysql|postgres(?:ql)?|redis[s]?|mqtt|amqps?|mongodb|mssql|jdbc|oracle|mariadb|memcached|clickhouse|sqlite|sqlserver|cockroachdb|snowflake|redshift)(?:\+[a-z\d._-]+)?:(?:\/\/|[a-z]+:)[^\s"'<>]+|https?:\/\/[^\s"'\/@]+:[^/\s"'@]+@/i],
  ['database-config', /(?:^|[;\s"'])(?:pwd|password|user\s*id|uid|data\s*source|initial\s*catalog|driver|server|dsn)\s*=\s*[^;\n]{1,500};\s*(?:server|port|database|uid|user\s*id|pwd|password|initial\s*catalog|integrated\s*security|trusted_connection|data\s*source|driver|encrypt|trustservercertificate)\s*=/i],
  ['filesystem', /(?:[a-z]:[\\/]+(?:users|documents and settings|study|workspace|pro)[\\/]+|\/(?:Users|home)\/)[^/\s"'{}$<>\\]+[\\/]/i],
  ['archive-pointer', /^version https:\/\/git-lfs\.github\.com\/spec\//m],
  ['signed-url', /[?&](?:X-Amz-(?:Credential|Signature)|signature|access_token|api_key|token|ossaccesskeyid|x-oss-signature)=[\w%+/.-]{6,}/i],
  ['dump', /(?:^|\n)(?:-- (?:MySQL|PostgreSQL) database dump|COPY .{1,120} FROM stdin;|BEGIN TRANSACTION;[\r\n]+CREATE TABLE)/i]
]
// Treat spelling variants identically for quoted literals, plain scalars and
// block scalars. Keep UI metadata such as "key" separate from credentials.
function credential(name){
  const id=name.replace(/([a-z\d])([A-Z])/g,'$1_$2').toLowerCase().replace(/[.\s-]+/g,'_')
  const flat=id.replaceAll('_','')
  return /(?:private|secret|vault|signing|sign|encryption|encrypt|decrypt|decryption|master|access|ssh|auth|hmac|jwt|api(?:v\d+)?|client|app|merchant|mch|payment|crypto|cipher|kms|aes|rsa|session|s3|storage|webhook|service|server|consumer|shared|tls|ssl|pgp|secretaccess)key(?:id|secret|value|data|content|material|text|base64|pem)?$/.test(flat)||
    /(?:passphrase|password|passwd|dbpass|apipass|secret|token|connectionstring|databaseurl|databaseuri|dburl|dburi|accesssignature|accountkey)(?:val(?:ue)?|secret|id|key|code|str|data|text|hash|base64)?$/.test(flat)||
    /(?:^|_)(?:pass|pwd|dsn|authorization|bearer|signature|token(?:_\w+)?|secret_key|(?:redis|mysql|db|oss|s3)_(?:host|url|user|bucket|id))$/.test(id)
}
const metadata=/(?:^|[_-])(?:key|app[_-]?id|mch[_-]?id|merchant[_-]?(?:id|no)|account[_-]?id|payment[_-]?(?:url|host)|phone|mobile|email|student[_-]?id|real[_-]?name|openid|login|user(?:name)?|student|account|auth|contact|operator|origin)$/i
const setting=/(?:^|[\s"'.,{(;])([\w-]+)["']?[ \t]*(?:[:]|=(?![=>]))[ \t]*(?:["'\x60]([^"'\x60\r\n]+)["'\x60]|(\$\{[A-Z0-9_]+\}|<[^<>\r\n]+>|[^\s,;#{}[\]'")]+))/ig
const marker=/^(?:INVALID_[A-Z0-9_]+|REPLACE_ME|<[A-Za-z][\w .-]{0,63}>|\$\{[A-Z0-9_]+\})$/
function structuredRisk(text,plain){
  const lines=text.split(/\r\n?|\n/)
  for(let i=0;i<lines.length;i++){
    const m=/^([ \t]*(?:-[ \t]+)*)(?:["']([\w. -]+)["']|([\w.-]+))[ \t]*([:=])[ \t]*(.*)$/.exec(lines[i])
    if(!m)continue
    const field=m[2]||m[3]
    const tail=m[5].trimEnd()
    const block=/^(?:[!&][^ \t]+[ \t]+)*[|>](?:[+-]?[1-9]?|[1-9][+-]?)[ \t]*(?:#.*)?$/.test(tail)
    if(!credential(field)&&!(block&&metadata.test(field)))continue
    if(!block&&!plain)continue
    // A comment in the header is syntax. An indented '#' in a block is data.
    // Never accept a safe first line followed by a non-placeholder continuation.
    let value=block?'':tail.replace(/(?:^|\s+)#.*$/,'').trim()
    for(let j=i+1;j<lines.length;j++){
      const line=lines[j],trimmed=line.trim()
      if(!trimmed)continue
      if(line.length-line.trimStart().length<=m[1].length)break
      if(!block&&trimmed.startsWith('#'))continue
      if(value)return true
      value=trimmed
    }
    if(!block&&/^(['"]).*\1$/.test(value))value=value.slice(1,-1)
    if(value&&!marker.test(value))return true
  }
  return false
}
const placeholder=/^(?:INVALID_[A-Z0-9_]+|[a-z-]+@[a-z-]+\.invalid|https:\/\/[a-z-]+\.invalid\/[a-z-]+|REPLACE_ME|<[^<>]+>|\$\{[A-Z0-9_]+\})$/
const publicHost=/(?:^|\.)(?:invalid|test|example|localhost|example\.(?:com|org|net)|nextjs\.org|react\.dev|fastapi\.tiangolo\.com|developer\.mozilla\.org|typescriptlang\.org|rust-lang\.org|docs\.rs|tauri\.app|docs\.docker\.com|vite\.dev|w3\.org|sitemaps\.org|github\.com|githubusercontent\.com|github\.io|npmjs\.(?:org|com)|opencollective\.com|schema\.org|creativecommons\.org|gutenberg\.org|crates\.io|tauri\.app|microsoft\.com|volcengine\.com|volces\.com|openai\.com|deepseek\.com|anthropic\.com|googleapis\.com|python\.org|pypi\.org|tiktok\.com|youtube\.com|apache\.org|qq\.com|huggingface\.co|nodejs\.org|wikipedia\.org|wikisource\.org|wikimedia\.org)$/i
export function issues(text,strict=true,plain=strict){
  const risks=new Set()
  const normalized=text.normalize('NFKC').replaceAll('\\/','/').replace(/\\u00([0-9a-f]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16)))
  for(const [name,rx] of patterns)if(rx.test(normalized))risks.add(name)
  // Decoded wrappers are inspected only in memory. No payload is logged.
  if(/(?:[A-Za-z0-9+/_-]{32})/.test(normalized)){
    for(const m of normalized.matchAll(/[A-Za-z0-9+/_-]{32,}={0,2}/g)){
      let b=Buffer.from(m[0],'base64')
      for(let level=0;level<2;level++){
        const inner=b.toString('latin1').replaceAll('\0','')
        if(patterns.slice(0,5).some(([,rx])=>rx.test(inner)))risks.add('encoded-secret')
        if(!/^[a-z0-9+/_=-]+$/i.test(inner))break
        b=Buffer.from(inner,'base64')
      }
    }
  }
  if(structuredRisk(normalized,plain))risks.add('yaml-secret')
  if(strict){
    for(const m of normalized.matchAll(setting)){
      const field=m[1].toLowerCase()
      const secret=credential(m[1])
      if(!secret&&!metadata.test(field))continue
      const value=m[2]??m[3]
      if(m[3]&&/^[|>](?:[+-]?[1-9]?|[1-9][+-]?)$/.test(value))continue
      if(secret&&marker.test(value))continue
      if(secret&&m[2]){risks.add('literal-configuration');continue}
      if(secret&&plain&&!/^(?:process\.env\.|env\.|os\.|getenv\(|secrets\.)/.test(value)){risks.add('secret-value');continue}
      if(/^(?:login|account|key|user|student|origin)$/.test(field)&&
        (/^\/(?!\/)[\w/#.-]*$/.test(value)||
         (field==='key'&&/^[a-z][a-z-]{1,23}$/.test(value)&&!/(secret|token|pass)/i.test(value))))continue
      if(placeholder.test(value)||value==='Fixture'||value==='http://')continue
      if(value==='demo'&&normalized.slice(m.index+m[0].length).startsWith('+randomBytes('))continue
      if(m[3]&&/^current\.[a-z]+\|\|/.test(value))continue
      if(m[3]&&(/^[A-Z0-9_]+\s*=/.test(m[0].trim())||/^(?:db_|redis_|mysql_|api_)/i.test(m[0].trim()))&&!/^(?:process\.|env\.|os\.|\$|[a-zA-Z_]+\(|\{|null$|undefined$|None$|true$|false$)/.test(value)){risks.add('literal-configuration');continue}
      if(m[3]&&(/^(?:null|None|undefined|true|false|process\.env[.[]|env[.[]|os\.|getenv|secrets\.|random\w*\(|crypto\.|new$|await$|this\.|self\.|\$|[A-Za-z_$][\w$]*(?:\.\w+)*$)/.test(value)||/[()<>?]/.test(value)))continue
      if(m[2]&&value.length<4&&!/\d/.test(value))continue
      if(m[2]&&/^(?:https?:\/\/)?[a-z-]+\.invalid$/.test(value))continue
      risks.add('literal-configuration')
    }
    if(/(?<!\d)1[3-9]\d{9}(?!\d)|(?<!\d)\d{17}[0-9X](?!\d)|(?<![\w.])[\w.+-]+@(?:[\w-]+\.)+(?!invalid\b|test\b)[a-z]{2,}\b/i.test(normalized))risks.add('personal-data')
    if(/(?:^|[^.\d])(?:10|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.(?:\d{1,3}\.){1,2}\d{1,3}(?![\d.])/.test(normalized))risks.add('private-address')
    for(const m of normalized.matchAll(/(?:https?:\/\/|(?<![\w.-]))([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|cn|org|net|io|xyz|vip|cloud|internal|corp|private|local|top|dev|tech|edu|cc|me|ai|co))\b/ig)){
      if(!/^(?:window\.top|g\.internal)$/i.test(m[0])&&!publicHost.test(m[1])&&!/^(?:[A-Za-z_$][\w$]*\.)?(?:local|me|ai|io|dev)$/.test(m[0]))risks.add('unreviewed-host')
    }
    if(/(?:^|\n)[^\n]{0,80}(?:学号|姓名|手机号|收件地址|家庭住址|学习记录|student_name|chat_history)["']?\s*[:,=，：]\s*["']?[\p{L}\d]{2,}/u.test(normalized))risks.add('learning-data')
  }
  return [...risks]
}

// No saved private strings, hashes or exception fingerprints. Compare in memory against
// the public boundary to prevent bringing back its deployment constants verbatim.
function retired(){
  const old=git('show',BASE+':teacher/backend/saas/live/payments.mjs')
  const legal=git('show',BASE+':teacher/backend/saas/live/legal.mjs')
  const hosts=[...old.matchAll(/process\.env\.TEACHER_\w+\|\|'https:\/\/([^/']+)/g)]
  const identity=[...legal.matchAll(/^const (?:operator|email)='([^']+)'/gm)]
  need(hosts.length===2&&identity.length===2,'baseline')
  return [...hosts.flatMap(m=>{const parts=m[1].split('.').slice(-2);return [parts.join('.'),parts[0],parts.reverse().join('.')]}),...identity.map(m=>m[1])].map(x=>x.toLowerCase())
}
export function literalRisk(s,denied){
  const norm=s.normalize('NFKC').toLowerCase().replace(/\\u00([a-f\d]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16)))
  return denied.some(x=>norm.includes(x))
}
function batch(list,fn){
  for(let n=0;n<list.length;n+=240){
    const group=list.slice(n,n+240)
    const data=bytes(['cat-file','--batch'],group.join('\n')+'\n')
    let pos=0
    for(const id of group){
      const end=data.indexOf(10,pos)
      const [actual,type,size]=data.toString('ascii',pos,end).split(' ')
      need(end>pos&&actual===id&&type==='blob'&&/^\d+$/.test(size),'object')
      pos=end+1
      const buf=data.subarray(pos,pos+Number(size))
      need(buf.length===Number(size)&&data[pos+buf.length]===10,'truncated')
      fn(id,buf)
      pos+=buf.length+1
    }
    need(pos===data.length,'object')
  }
}
// Only these repository directories contain source under otherwise private
// path names. Match complete parents (including literal route brackets).
const pyRoots=new Set(['deeptutor/services/session','tests/services/session'])
const webRoots=new Set([
  'web/app/(shell)/(utility)/space/chat-history',
  'web/app/(shell)/(workspace)/learning/mastery/[pathId]/sessions',
  'web/app/(shell)/(workspace)/learning/reading/[workspaceId]/sessions',
  'web/app/api/knowledge-bases/[kbName]/upload',
  'web/components/sessions','web/components/workspaces'
])
function sourcePath(name,prior){
  const at=name.lastIndexOf('/'),dir=name.slice(0,at),leaf=name.slice(at+1)
  if(pyRoots.has(dir))return /^[A-Za-z_]\w*\.py$/.test(leaf)
  if(webRoots.has(dir))return /^[\w-]+(?:\.(?:test|spec))?\.tsx?$/.test(leaf)
  // Compatibility for the nested turns and dynamic route files only.
  return prior&&/^(?:deeptutor\/services\/session\/turns\/\w+\.py|web\/app\/\(shell\)\/\(workspace\)\/learning\/(?:mastery\/\[pathId\]|reading\/\[workspaceId\])\/sessions\/\[sessionId\]\/[\w-]+\.tsx?)$/.test(name)
}
export function inspector(){
  const published=entries(BASE), inherited=entries(upstream), denied=retired()
  const done=new Set(), oldLines=new Map()
  let trees=0,checked=0
  function scan(text,strict=true,plain=false){
    need(!literalRisk(text,denied),'deployment')
    const risks=issues(text,strict,plain)
    need(!risks.length,risks[0])
  }
  function tree(ref,legacy=false){
    const files=entries(ref), pending=new Map(),folded=new Set()
    trees++
    for(const [name,obj] of files){
      const canonical=name.normalize('NFKC').toLowerCase()
      need(!folded.has(canonical)&&!/[\\:\x00-\x1f]/.test(canonical)&&
        !canonical.split('/').some(c=>!c||c==='.'||c==='..'||/[. ]$/.test(c)),'unsafe-name')
      folded.add(canonical)
      const prior=published.get(name),base=inherited.get(name)
      const identical=prior?.id===obj.id&&prior.mode===obj.mode
      // Only byte-for-byte public upstream files at their original path and mode
      // skip inspection. Neither renaming nor copying a blob gets that privilege.
      if(identical&&(legacy||base?.id===obj.id&&base.mode===obj.mode))continue
      const entryKey=name+'\0'+obj.id+'\0'+obj.mode
      if(done.has(entryKey))continue
      const source=sourcePath(name,prior)
      const exception=prior&&(['.gitattributes','.env.example','apps/desktop/assets/runtime-public.pem'].includes(name)||
        /^eduhub\/packages\/[^/]+\/[^/]+\/[^/]+\.zip$/.test(name))
      need((!blockedDir.test(canonical)||source)&&(!blockedFile.test(canonical)||exception)&&
        !/(?:^|\/)[^/]*(?:[._-]env[._-](?:local|prod|private)|[._-](?:backup|bak|bkp|old|orig|swp|save|dump)(?:[._-]|\d|$)|~$)/i.test(canonical),'forbidden-path')
      scan(name)
      if(!pending.has(obj.id))pending.set(obj.id,[])
      pending.get(obj.id).push({name,prior,identical,entryKey})
    }
    // Read each predecessor once, including when the same blob has several names.
    const originals=new Set()
    for(const rows of pending.values())for(const item of rows){
      if(item.prior&&!item.identical&&!oldLines.has(item.prior.id))originals.add(item.prior.id)
    }
    batch([...originals],(id,old)=>{
      const lines=new Map()
      if(!old.includes(0))for(const line of utf8(old).split(/\r?\n/))lines.set(line,(lines.get(line)??0)+1)
      oldLines.set(id,lines)
    })
    batch([...pending.keys()],(id,b)=>{
      for(const {name,prior,identical,entryKey} of pending.get(id)){
        checked++
        if(name===templatePath)need(project(b).equals(b),'template-raw')
        if(name==='apps/desktop/assets/runtime-public.pem'){
          need(/^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/\r\n=]+\r?\n-----END PUBLIC KEY-----\s*$/.test(utf8(b))&&
            createPublicKey(b).type==='public','public-key')
        }
        if(name.endsWith('.zip')&&prior){
          checkPackage(bytes(['cat-file','blob',prior.id]),b,scan)
        }else if(b.includes(0)){
          need(identical&&/\.(?:png|ico)$/i.test(name),'binary')
        }else{
          need(b.length<=8*1024*1024,'large-file')
          const text=utf8(b)
          // Legacy pre-commit only: compare the existing path line-by-line below.
          // Push, check and publication never allow a retained deployment literal.
          if(!legacy||!prior)need(!literalRisk(text,denied),'deployment')
          const plain=/\.(?:txt|ya?ml|ini|toml|properties|env|conf|cfg)$/i.test(name)
          if(!prior||identical)scan(text,false)
          else need(!structuredRisk(text.normalize('NFKC'),plain),'yaml-secret')
          if(!identical){
            // Existing public documentation, vendor URLs and test literals are
            // allowed only at the same pathname, at most their original multiplicity.
            let delta=text
            if(prior){
              const budget=new Map(oldLines.get(prior.id))
              delta=text.split(/\r?\n/).filter(l=>{
                const remaining=budget.get(l)??0
                if(!remaining)return true
                budget.set(l,remaining-1)
                return false
              }).join('\n')
            }
            scan(delta,true,plain)
          }
        }
        done.add(entryKey)
      }
    })
    if(!legacy)need(files.has(templatePath),'missing-template')
    return files
  }
  function history(tips){
    const commits=new Set()
    for(const tip of tips){
      let cur=tip
      need(oid(cur),'ref')
      let type=git('cat-file','-t',cur)
      for(let depth=0;type==='tag';depth++){
        need(depth<32,'tag-depth')
        const tag=git('cat-file','tag',cur)
        scan(tag.replace(/^tagger .*$/m,''))
        cur=/^object ([a-f0-9]{40})\n/.exec(tag)?.[1]
        need(cur&&oid(cur),'tag')
        type=git('cat-file','-t',cur)
      }
      need(type==='commit'&&cur!==BASE,'target')
      git('merge-base','--is-ancestor',BASE,cur)
      commits.add(cur)
    }
    if(!commits.size)return
    const list=git('rev-list','--topo-order','--reverse',...commits,'^'+BASE)
    need(list,'range')
    for(const id of list.split('\n')){
      need(oid(id),'commit')
      const msg=git('cat-file','commit',id)
      scan(msg.slice(msg.indexOf('\n\n')+2))
      tree(id)
    }
  }
  function push(input){
    need(input.endsWith('\n')||!input,'stdin')
    const tips=[]
    for(const row of input?input.slice(0,-1).split('\n'):[]){
      const fields=row.split(' ')
      const [src,id,dst,old]=fields
      need(fields.length===4&&src&&oid(id)&&oid(old)&&/^refs\/(?:heads|tags)\/.+/.test(dst),'ref-input')
      git('check-ref-format',dst)
      scan(dst)
      if(id===zero){need(src==='(delete)'&&old!==zero,'deletion');continue}
      need(src!=='(delete)','ref-input')
      tips.push(id)
    }
    history(tips)
  }
  return {tree,history,push,metrics:()=>({trees,checked})}
}
