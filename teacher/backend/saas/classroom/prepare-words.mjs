import {dailyWords} from '../study/words.mjs'
import {diskAudio,wordLine,qwenDefaults} from './audio-cache.mjs'
import {localVoices} from './voices.mjs'

const sid=process.argv[2]||qwenDefaults.english
if(!['ryan','aiden'].includes(sid))throw Error('Use aiden or ryan')
const voice=localVoices()
const cache=diskAudio()
try{
  let count=0,rendered=0
  for(const entry of dailyWords(0,20)){
    const cmd={scope:'vocabulary',sid,text:wordLine(entry)}
    count++
    if(await cache.read(cmd))continue
    if(process.argv.includes('--check'))throw Error('Missing '+entry.word)
    const t=performance.now()
    const audio=await voice.speak({engine:'qwen3',sid,text:cmd.text})
    await cache.write(cmd,audio)
    console.log(count,entry.word,Math.round((performance.now()-t)/1000),'s',((Buffer.byteLength(audio,'base64')-44)/48000).toFixed(2),'audio seconds')
    rendered++
  }
  console.log(count,'ready,',rendered,'rendered')
}finally{voice.close()}
