import {diskAudio} from './audio-cache.mjs'
import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {readFile} from 'node:fs/promises'
import {createInterface} from 'node:readline'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {check} from '../validation.mjs'

const samples={
  math:'把零点四写成零点四零，数的大小会改变吗？',
  chinese:'雨停了。小树叶上的水珠，一颗一颗落了下来。',
  english:'Good morning! Would you like to read a story with me?',
  general:'你好，今天想一起解决哪个问题？我们可以一步一步来。'
}
export const defaultVoices={general:{sid:3,speed:1},math:{sid:58,speed:1},chinese:{sid:12,speed:0.8},english:{sid:0,speed:1}}
// Stable Kokoro v1.1-zh profiles. Keep the student's speed, not a client-supplied voice ID.
export function teacherFor(subject,speed=1){
  check(Object.hasOwn(samples,subject)&&[0.8,1,1.2].includes(speed),422,'请选择学科和朗读速度')
  return {sid:subject==='english'?1:96,speed}
}
const qwenZh=['serena','vivian','uncle_fu','dylan','eric'],qwenEn=['ryan','aiden']
export const qwenExample=subject=>subject==='english'?'If we cut a cake into four equal pieces, how many pieces make one half?':'把一张纸平均分成四份，涂上三份。涂色部分占几分之几呢？'
export function validateVoice({subject,sid,speed,engine}){
  if(engine==='qwen3'){
    check(Object.hasOwn(samples,subject)&&(subject==='english'?qwenEn:qwenZh).includes(sid)&&[0.8,1,1.2].includes(speed),422,'请选择本学科的千问音色和语速')
    return {sid,speed,engine}
  }
  check((engine===undefined||engine==='kokoro')&&Object.hasOwn(samples,subject)&&Number.isInteger(sid)&&sid>=0&&sid<=102&&
    (subject==='english'?sid<=2:sid>=3)&&[0.8,1,1.2].includes(speed),422,'请选择当前语言的音色和语速')
  return {sid,speed}
}
export const sample=key=>samples[key]
export function sentences(raw,subject,engine){
  let value=raw.normalize('NFC').replace(/https?:\/\/\S+/g,' ').replace(/[*`_#~]/g,' ')
  if(subject!=='english'){
    const digits='零一二三四五六七八九'
    value=value.replace(/\|(-?\d+(?:\.\d+)?)\|/g,'$1的绝对值').replace(/(-?\d+)\/(\d+)/g,'$2分之$1')
      .replace(/(\d+)\.(\d+)/g,(_,a,b)=>a+'点'+[...b].map(n=>digits[n]).join(''))
      .replace(/(^|[（(，、\s])-(?=\d)/g,'$1负').replaceAll('×','乘以').replaceAll('÷','除以').replaceAll('=','等于')
  }
  const max=engine==='qwen3'?(subject==='english'?84:30):subject==='english'?136:66,parts=[]
  value=value.replace(/\s+/gu,' ').trim()
  while(value){
    let n=Math.min(max,value.length)
    if(n<value.length){
      const prefix=value.slice(0,n)
      const i=Math.max(...[...'。？！；，.!?; '].map(d=>prefix.lastIndexOf(d)))
      if(i>max/3)n=i+1
      if(/[\uD800-\uDBFF]$/.test(value.slice(0,n)))n--
    }
    const part=value.slice(0,n).trim()
    if(/[\p{L}\p{N}]/u.test(part))parts.push(part)
    value=value.slice(n).trimStart()
  }
  return parts
}
export function kokoro(root=process.env.FAMILY_MODELS||fileURLToPath(new URL('../../../FamilyModels/',import.meta.url))){
  const model=join(root,'kokoro-multi-lang-v1_1')
  const python=join(root,'kokoro-env',process.platform==='win32'?'Scripts/python.exe':'bin/python')
  const enabled=[python,...['model.onnx','voices.bin','tokens.txt','espeak-ng-data','lexicon-us-en.txt','lexicon-zh.txt'].map(x=>join(model,x))].every(x=>existsSync(x))
  return worker({enabled,python,model,script:'kokoro.py'})
}

export function localVoices(root=process.env.FAMILY_MODELS||fileURLToPath(new URL('../../../FamilyModels/',import.meta.url))){
  const quick=kokoro(root)
  const model=join(root,'Qwen3-TTS-12Hz-0.6B-CustomVoice')
  const python=join(root,'qwen3-env',process.platform==='win32'?'Scripts/python.exe':'bin/python')
  const available=process.env.FAMILY_QWEN_TTS!=='0'&&[python,join(model,'config.json'),join(model,'model.safetensors'),
    join(model,'speech_tokenizer','model.safetensors')].every(x=>existsSync(x))
  const qwen=worker({enabled:available,python,model,script:'qwen_voice.py',timeout:360000,limit:1,idleMs:60000})
  return {
    enabled:quick.enabled||available,paired:quick.enabled&&process.env.FAMILY_TEACHER_VOICES!=='legacy',
    qwen:available,cache:diskAudio(join(root,'lesson-audio-v1')),
    async speak(cmd,guard,signal){
      if(cmd.engine!=='qwen3'){
        // A cancelled background worker may still be draining its Promise.
        qwen.release(true)
        return quick.speak(cmd,guard,signal)
      }
      check(available,503,'本机未配置千问语音')
      check([...qwenZh,...qwenEn].includes(cmd.sid),422)
      if(cmd.preview){
        const wav=await readFile(join(root,'Qwen3-samples',cmd.sid+'.wav')).catch(()=>null)
        if(wav&&wav.length>44&&wav.length<=3100000&&wav.toString('ascii',0,4)==='RIFF'&&wav.toString('ascii',8,12)==='WAVE'){
          await guard?.()
          return wav.toString('base64')
        }
      }
      quick.release()
      return qwen.speak(cmd,guard,signal)
    },
    close(){quick.close();qwen.close()}
  }
}

function worker({enabled,python,model,script,timeout=45000,limit=5,idleMs=180000}){
  let child,job,idle,closed=false,queued=0,tail=Promise.resolve()
  function kill(){
    clearTimeout(idle)
    const old=child;child=null;old?.kill()
    job?.finish()
  }
  function start(){
    const env=Object.fromEntries(['SystemRoot','WINDIR','TEMP','TMP','PATH','HOME','USERPROFILE','LANG'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
    const worker=child=spawn(python,['-I','-B','-u',fileURLToPath(new URL('./'+script,import.meta.url)),model],
      {stdio:['pipe','pipe','ignore'],env,windowsHide:true,cwd:model})
    const fail=()=>{if(child===worker)kill()}
    worker.once('error',fail);worker.once('exit',fail);worker.stdin.on('error',fail)
    createInterface({input:worker.stdout}).on('line',line=>{
      if(worker!==child||!job)return
      try{job.finish(JSON.parse(line).audio)}catch{kill()}
    })
  }
  function speak(cmd,guard=async()=>{},signal){
    check(enabled&&!closed,503,'本机语音暂不可用')
    check(queued<limit,429,'老师正在朗读，请稍后再试')
    queued++
    const task=tail.then(async()=>{
      await guard()
      check(!closed&&!signal?.aborted,503)
      clearTimeout(idle)
      if(!child)start()
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(kill,timeout)
        signal?.addEventListener('abort',kill,{once:true})
        job={finish(audio){
          signal?.removeEventListener('abort',kill)
          clearTimeout(timer);job=null
          if(child)idle=setTimeout(kill,idleMs).unref()
          if(typeof audio==='string'&&audio.startsWith('UklG')&&audio.length<4200000)resolve(audio)
          else reject(Object.assign(Error('合成未完成，请重试或使用设备朗读'),{status:503}))
        }}
        child.stdin.write(JSON.stringify(cmd)+'\n')
      })
    }).finally(()=>{queued--})
    tail=task.catch(()=>{})
    return task
  }
  return {enabled,speak,release(interrupt=false){
    check(interrupt||!queued,429,'另一个声音正在生成，请稍后再试')
    if(child)kill()
  },close(){closed=true;kill()}}
}
