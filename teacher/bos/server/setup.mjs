// Local provisioning only. Reads password via stdin, never in command-line arguments.
import {writeFile} from 'node:fs/promises'
import {makeOperator} from './auth.mjs'
const [file,name,permission]=process.argv.slice(2)
if(!file||!name||!['read','export'].includes(permission)||process.stdin.isTTY)throw Error('通过本机安全提示设置运营账号')
const input=[]
for await(const s of process.stdin)input.push(s)
const operator=await makeOperator(name,Buffer.concat(input).toString('utf8').replace(/\r?\n$/,''),permission==='export')
const config={enabled:true,practice:true,legacy:true,island:true,schools:[],teachers:[],excluded:[],operators:[operator]}
await writeFile(file,JSON.stringify(config,null,2)+'\n',{mode:0o600,flag:'wx'})
console.log('已生成独立的本机运营授权')
