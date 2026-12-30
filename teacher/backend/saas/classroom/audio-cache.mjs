import {createHash,randomUUID} from 'node:crypto'
import {mkdir,readFile,writeFile,rename,unlink,readdir,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {check} from '../validation.mjs'

export const audioFolder=()=>join(process.env.FAMILY_MODELS||fileURLToPath(new URL('../../../FamilyModels/',import.meta.url)),'lesson-audio-v1')
export const wordLine=x=>x.word+'. '+x.sentence
export const qwenDefaults={math:'uncle_fu',chinese:'vivian',english:'aiden',general:'serena'}
export const audioKey=({scope,sid,text})=>createHash('sha256').update(JSON.stringify([typeof sid==='number'?'kokoro-1.1-zh-pcm24-v1':'qwen3-0.6b-pcm24-v1',scope,sid,text])).digest('hex')
function valid(w){
  return w.length>1000&&w.length<3100000&&w.toString('ascii',0,4)==='RIFF'&&w.readUInt32LE(4)===w.length-8&&
    w.toString('ascii',8,16)==='WAVEfmt '&&w.readUInt32LE(16)===16&&w.readUInt16LE(20)===1&&w.readUInt16LE(22)===1&&
    w.readUInt32LE(24)===24000&&w.readUInt16LE(34)===16&&w.toString('ascii',36,40)==='data'&&w.readUInt32LE(40)===w.length-44
}
export function diskAudio(directory=audioFolder(),maxBytes=512*1024*1024){
  const path=cmd=>join(directory,audioKey(cmd)+'.wav')
  async function trim(){
    const files=[]
    for(const name of await readdir(directory)){
      if(!/^[0-9a-f]{64}\.wav$/.test(name))continue
      const file=join(directory,name)
      const row=await stat(file).catch(()=>null)
      if(row?.isFile())files.push({file,size:row.size,time:row.mtimeMs})
    }
    let total=files.reduce((n,x)=>n+x.size,0)
    for(const x of files.sort((a,b)=>a.time-b.time)){
      if(total<=maxBytes&&Date.now()-x.time<90*86400000)break
      await unlink(x.file).catch(()=>{})
      total-=x.size
    }
  }
  let writes=0
  return {
    async read(cmd){
      try{
        const wav=await readFile(path(cmd))
        return valid(wav)?wav.toString('base64'):null
      }catch(e){if(e.code==='ENOENT')return null;throw e}
    },
    async write(cmd,audio){
      const wav=Buffer.from(audio,'base64')
      check(valid(wav),503,'音频格式错误，请重试')
      await mkdir(directory,{recursive:true,mode:0o700})
      const file=path(cmd),tmp=file+'.'+randomUUID()+'.part'
      try{
        await writeFile(tmp,wav,{mode:0o600,flag:'wx'})
        await rename(tmp,file)
      }finally{await unlink(tmp).catch(()=>{})}
      if(writes++%16===0)await trim()
    },trim
  }
}
