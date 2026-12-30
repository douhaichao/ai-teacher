// Isolated A13 records only. All accounts, prompts and graded decisions are synthetic.
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {day,hash,id} from '../../backend/saas/db.mjs'
import {content} from '../../backend/saas/learning.mjs'
import {buildPilot,fingerprint} from '../../backend/saas/cloud/rights.mjs'
import {loadPilotCatalog} from '../../backend/saas/cloud/pilot-catalog.mjs'
import {install,birth} from '../server/store.mjs'
function math(grade,skill='小数加法',n=1){
  return {grade,...content({subject:'数学',id:'g'+grade+'-math-'+n,title:'内部模拟',questions:[
    {skill,kind:'number',prompt:'测试题干 1.5+2',answer:'3.5',explanation:'内部解析',
      repeat:{prompt:'备用 2.3+1',answer:'3.3',explanation:'变式解析'}}]},true)}
}
function reading(grade,en){
  return {grade,...content({id:'g'+grade+(en?'-en-':'-cn-')+1,subject:en?'英语':'语文',title:'测试',passage:'内部材料',questions:[
    {skill:'定位',kind:'choice',prompt:'模拟提问',options:['甲','乙','丙','丁'],answer:'B',explanation:'内部解析'}]},true)}
}
const grant=p=>({pack:p.pack,revision:fingerprint(p),from:0,until:null,spaces:[],state:'active',
  purpose:'family-practice',audience:'paid-families',evidence:'synthetic'})
export function sampleLibrary(dir,mirror=false){
  const original=math(4,'整数加法')
  const older=buildPilot([original],[grant(original)])
  let packs=Array.from({length:9},(_,i)=>[math(i+1),reading(i+1),reading(i+1,true)]).flat()
  packs.push(math(4,'小数减法',2))
  // Match only the public count distribution in screenshots. Use synthetic text throughout.
  if(mirror){
    packs=[]
    for(let g=1;g<=9;g++){
      const focus=g===4||g===7
      for(const key of ['cn','math','en']){
        const count=key==='en'?(focus?3:0):(focus?6:1)
        for(let n=1;n<=count;n++){
          const row=key==='math'?math(g):reading(g,key==='en')
          row.pack='g'+g+'-'+key+'-'+n
          row.questions=Array.from({length:key==='math'?5:3},(_,i)=>({...row.questions[0],prompt:row.questions[0].prompt+' #'+i}))
          packs.push(row)
        }
      }
    }
  }
  const p=packs.find(x=>x.pack===original.pack)
  const grants=[...packs.map(grant),{...grant(original),state:'history'}]
  const {version,bundle}=buildPilot(packs,grants)
  const save=(name,data)=>writeFileSync(join(dir,name+'.json'),JSON.stringify(data))
  save(version,bundle)
  let generation=0
  const update=(list=grants,enabled=true)=>save('policy',{version,format:1,generation:++generation,enabled,grants:list})
  update()
  const library=loadPilotCatalog(dir)
  const course=(row,catalogVersion)=>({...row,revision:fingerprint(row),catalogVersion,
    questions:row.questions.map(x=>({...x,skillId:hash(JSON.stringify([row.grade,row.subject,x.skill]))}))})
  return {library,version,grants,update,current:course(p,version),old:course(original,older.version)}
}
export async function seed(db,sample,now,scale=5,withRounds=false,withTeaching=false){
  const start=now-10*day,issued=now-5*day,first=now-4*day,done=now-3*day,again=now-day
  const owner=id(),space=id()
  await install(db,{},start-10*day)
  await db.tx(async q=>{
    async function add(actor){
      await q.run('INSERT INTO accounts(id,login) VALUES($1,$2)',actor,'sim-'+actor)
    }
    await add(owner)
    await q.run("INSERT INTO spaces VALUES($1,'模拟家庭','family',$2,false,$3)",space,owner,start)
    await q.run("INSERT INTO members(space,actor,label,role,joined) VALUES($1,$2,'模拟','owner',$3)",space,owner,start)
    await birth(q,owner,start,'register','parent')
    async function bundle(course,created){
      const b=id()
      await q.run('INSERT INTO bundles VALUES($1,$2,$3,$4,$5,$6)',space,b,id(),id(),JSON.stringify(course),created)
      return b
    }
    const order=id()
    if(withTeaching)await q.run("INSERT INTO orders(space,id,request,kind,amount,created,status,paid) VALUES($1,$2,$3,'family',1990,$4,'paid',$4)",space,order,id(),start)
    const current=await bundle(sample.current,issued),old=await bundle(sample.old,start)
    for(let i=0;i<10*scale;i++){
      const student=id(),j=i%10
      await add(student)
      // A grade change after publication must not move the student to a different cohort.
      await q.run("INSERT INTO members(space,actor,label,role,grade,joined) VALUES($1,$2,'内部学生','student',7,$3)",space,student,start)
      await birth(q,student,start,'created','student')
      async function assign(b,created,completed,trouble){
        const task=id()
        await q.run('INSERT INTO assignments(space,student,id,bundle,created,completed,progress,grade_snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,4)',
          space,student,task,b,created,completed,JSON.stringify({0:{trouble}}))
        if(withRounds&&b===old){
          const due=start+1000+7*day,correction=id(),decision=j===4?null:j===2?'incorrect':'correct'
          const progress={trouble:true,correction,result:'correct',verified:j<2,due:j===2||j===3?again+7*day:due}
          await q.run('UPDATE assignments SET progress=$1 WHERE space=$2 AND student=$3 AND id=$4',JSON.stringify({0:progress}),space,student,task)
          await q.run(`INSERT INTO study.rounds(space,student,task,idx,correction,due,round,position,mark,shape,decision,assisted,updated)
            VALUES($1,$2,$3,0,$4,$5,$6,1,$7,$8,$9,$10,$11)`,space,student,task,correction,due,id(),hash(task),hash(task),decision,j===3,again)
        }
        return async(at,result,repeat=false,assisted=false)=>{
          const entry={action:'submit',answer:'私人答案',result,repeat,assisted}
          if(withTeaching&&b===old&&!repeat&&result==='correct'&&j<4){
            entry.teaching='number-line'
            entry.teachingPath=['model','local','fallback','local'][j]
            if(j===3)entry.mixed=true
            if(j===0||j===2){
              const request=id()
              await q.run("INSERT INTO usage VALUES($1,$2,$3,'coaching',$4,$5,4800,600,$6,$7)",space,student,request,order,id(),JSON.stringify({input:100,output:20}),at)
              await q.run('INSERT INTO study.model_calls VALUES($1,$2,$3,1,$4,$5,$6)',space,student,request,hash(task),j?'invalid':'model/number-line',at)
            }
          }
          await q.run('INSERT INTO evidence(space,student,task,question,request,fingerprint,id,entry,created) VALUES($1,$2,$3,0,$4,$5,$6,$7,$8)',
            space,student,task,id(),id(),id(),JSON.stringify(entry),at)
        }
      }
      const submit=await assign(current,issued,j<4||j===5||j===6?done:null,j<5)
      if(j<8)await submit(first,j<5?'incorrect':j===7?'needs_review':'correct')
      if(j<4)await submit(done,'correct')
      if(j<5){
        const repeat=await assign(old,start,start+1000,true)
        await repeat(start,'incorrect');await repeat(start+1000,'correct')
        if(j<4)await repeat(again,j===2?'incorrect':'correct',true,j===3)
      }
    }
  })
}
