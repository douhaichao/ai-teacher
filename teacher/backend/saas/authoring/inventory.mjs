import {inspectPilotSnapshot} from '../cloud/pilot-catalog.mjs'
import {mapping,roles} from '../study/release.mjs'
import {shapeOf} from '../study/rounds.mjs'
import {fingerprint} from '../cloud/rights.mjs'
import {pathToFileURL} from 'node:url'

const subjects=['语文','数学','英语']
export function summarize({version,generation,tag,entries}){
  const blank=()=>({groups:0,questions:0,pairs:0,same:0,mapped:0})
  const grades=Array.from({length:9},(_,index)=>({grade:index+1,...blank(),
    subjects:Object.fromEntries(subjects.map(s=>[s,blank()]))}))
  const total=blank(),unmapped=[],pairs=[],labels=new Set()
  for(const {pack:p} of entries){
    const row=grades[p.grade-1]
    const count=field=>{for(const dest of [total,row,row.subjects[p.subject]])dest[field]++}
    count('groups')
    for(const [i,x] of p.questions.entries()){
      count('questions')
      const ref=fingerprint([p.revision,i]),topic=mapping(p.grade,p.subject,x.prompt)
      labels.add(fingerprint([p.grade,p.subject,x.skill.normalize('NFKC').trim()]))
      if(topic)count('mapped')
      else unmapped.push({grade:p.grade,subject:p.subject,ref})
      if(p.subject==='数学'&&x.alt){
        count('pairs')
        const same=shapeOf(x.prompt)===shapeOf(x.alt.prompt)
        if(same)count('same')
        pairs.push({ref,grade:p.grade,same,topic})
      }
    }
  }
  return {version,generation,tag,roles,total,labels:labels.size,grades,pairs,unmapped}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const dir=process.argv[2]
  if(!dir)throw Error('请提供授权快照目录')
  const {pairs,unmapped,...stats}=summarize(inspectPilotSnapshot(dir))
  console.log(JSON.stringify({...stats,unmappedCount:unmapped.length,
    ...(process.argv.includes('--detail')?{pairs,unmapped}:{})},null,2))
}
