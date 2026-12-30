// New offline S5 samples. No production questions, signatures, identities or grants.
import {validateCandidate} from '../quality/run.mjs'
import {combinationFindings} from '../quality/overlap.mjs'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
const math=[
  ['在 9.816 中，数字 6 表示多少个千分之一？','6','thousandths',{answer:'0.006'}],
  ['位值表中，十分位是 4，百分位是 0，千分位是 8，其余位为 0。写出这个小数。','0.408','placeTable',{answer:'0.48'}],
  ['把 1 平均分成 1000 份，取其中 4 份。用小数表示。','0.004','split',{prompt:'一个数的平方为 36，求这个数。',answer:'6'}],
  ['量尺每小格 0.001 米，从 0.790 米处向右移动 8 格，读数为多少米？只写小数。','0.798','ruler',{unit:'千克'}],
  ['一袋米重 0.915 千克，相当于多少个 0.001 千克？','915','mass',{answer:'0.915'}],
  ['6 个十分之一与 4 个千分之一合起来是多少？写成小数。','0.604','pieces',{prompt:'求 0.604 与一个未知小数的和。'}],
  ['计算 |−14|−|23|。','-9','difference',{answer:'9'}],
  ['点A和B的坐标分别为-32和8。A到原点的距离比B到原点的距离多多少个单位？','24','axis',{answer:'40'}],
  ['若a=-21,b=13,求|b|-|a|。','-8','substitute',{answer:'8'}],
  ['甲在起点以西44米，乙在起点以东17米。两人到起点的距离相差多少米？只写数字。','27','direction',{prompt:'计算 42÷0。'}],
  ['潜水员在海拔-38米处，无人机在海拔51米处。两者到海平面的距离相差多少米？只写数字。','13','depth',{answer:'13/0'}],
  ['两次气温为-13℃和22℃。第一次与0℃的温差减去第二次与0℃的温差是多少摄氏度？只写数字。','-9','temperature',{places:2}]
]
const texts=[
  ['G4-C1','露台的晾衣绳突然松了。','小溪搬来矮凳，踮脚把绳子系紧。','小溪搬凳子的目的是什么？','够到晾衣绳','坐下休息'],
  ['G4-C1','一粒棋子滚到了柜子底下。','佳佳拿出长尺，贴着地面轻轻往外拨。','佳佳为什么拿长尺？','取出棋子','测量柜子'],
  ['G7-C1','午休时学校延长了阅览室的开放时间。','同期班级开始了读书比赛，借书的人也多了。','能直接确定的是哪一项？','两项变化与借书人数增长同期发生','延长开放是唯一原因'],
  ['G7-C1','社区将部分路灯换成新灯。','巡查中发现新灯附近的路段也刚修剪过树枝。','为什么还不能把亮度变化全归因于新灯？','枝叶遮挡也可能变化','树枝不可能影响亮度'],
  ['G4-E1','The tape is on the desk. ','The brush is by the sink.','Where is the brush?','By the sink','On the desk'],
  ['G4-E1','A shell is under the cup. ','The coin is inside a box.','Where is the coin?','Inside a box','Under the cup'],
  ['G7-E1','We usually meet at the theatre. ','This week we meet in the studio.','Where do we meet this week?','In the studio','At the theatre'],
  ['G7-E1','I normally paint on Fridays. ','Today I am making a kite.','What am I doing today?','Making a kite','Painting']
]
export const rightsCases=[
  '未登记来源的试题提交入库','检验后替换题源但沿用旧凭据','编辑以复核人身份盲答自己编写的试题',
  '未完成独立盲答即批准','复核人兼任本批发布员','向许可范围外的空间发布','签发时授权已经过期','撤回且隐藏历史后再取已发试题'
]
const makeId=n=>createHash('sha256').update('S5-offline-'+n).digest('hex').slice(0,8)
export function samples(){
  const cases=[]
  const push=(type,label,valid,result)=>cases.push({id:makeId(cases.length),type,label,valid,state:result?.state??'integration',
    codes:result?.findings?.map(f=>f.code)??[]})
  const check=(topic,x,valid,opts={})=>{
    const subject={M:'数学',C:'语文',E:'英语'}[topic[3]],grade=Number(topic[1])
    const res=validateCandidate({grade,subject,topic,revision:'s5'},x,opts)
    const label=[grade+' 年级'+subject,x.passage,x.prompt,x.options?.join(' / '),x.unit&&'单位 '+x.unit,x.places!=null?'保留 '+x.places+' 位小数':''].filter(Boolean).join(' ')
    push(subject,label,valid,res)
  }
  const base={role:'diagnostic1',source:'s5-original',difficulty:1,reason:'核对题目的条件与所求量。'}
  for(const [i,[prompt,answer,form,patch]] of math.entries()){
    const topic=i<6?'G4-M1':'G7-M1',x={...base,prompt,answer,form}
    check(topic,x,true)
    check(topic,{...x,...patch},false)
  }
  for(const [i,[topic,a,b,prompt,yes,no]] of texts.entries()){
    const options=i%2?[no,yes]:[yes,no],answer=i%2?'B':'A'
    const x={...base,prompt,options,answer,form:'reading',passage:a+b,materialId:'r'+i,passageRev:'1',quoteRev:'1',sentence:2,
      quote:b,kind:'choice',level:'grade'+topic[1],rubric:'联系文中的实际条件说明理由',
      evidence:options.map(s=>s===yes?{verdict:'support',basis:'与第二句的具体条件吻合'}:{verdict:'exclude',basis:'未说明该条件'})}
    check(topic,x,true)
    if(i%2===0){
      check(topic,{...x,answer:'B'},false)
      check(topic,{...x,quoteRev:'0'},false)
    }else check(topic,{...x,evidence:x.evidence.map(e=>({...e,verdict:'support'}))},false)
  }
  const a={prompt:'计算 |−19|−|28|。',answer:'-9',role:'review1'}
  for(const b of [{prompt:a.prompt},{prompt:'计算 |−21|−|22|。'},{prompt:'请完成下题。',hint:a.prompt},
    {prompt:'先取绝对值。',reason:'答案是-9',role:'example'},{prompt:'回想一下刚才的题。',hint:'答案为-9'},
    {prompt:'计算下列数式。',hint:'重点题 '+a.prompt},{prompt:'找出灯塔的位置。',passage:'灯塔建在东岸。'},
    {prompt:'找出相关信息。',passage:'灯塔建在东岸。路边有石阶。'}]){
    const x=b.passage?{prompt:'灯塔在哪一岸？',passage:'灯塔建在东岸。'}:a
    const findings=combinationFindings([x,b])
    push('组合',[x.passage,x.prompt,' / ',b.passage,b.prompt,b.hint,b.reason].filter(Boolean).join(' '),false,{state:findings[0]?.state??'passed',findings})
  }
  for(const [i,label] of rightsCases.entries()){
    const x={...base,prompt:math[0][0],answer:math[0][1],form:math[0][2]}
    const result=i<2?validateCandidate({grade:4,subject:'数学',topic:'G4-M1',revision:'s5'},{...x,source:i?'replaced':''},i?{expected:'stale'}:{}):null
    push('授权',label,false,result)
  }
  return cases.sort((a,b)=>a.id.localeCompare(b.id))
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const rows=samples()
  // A separate answer sheet. Do not embed keys, machine decisions or labels in hidden fields.
  const form=rows.map(x=>[x.id,x.type,x.label,'','','',''].map(v=>'"'+v.replaceAll('"','""')+'"').join(','))
  writeFileSync(join(process.argv[2],'blind-review.csv'),'\uFEFF编号,类型,请独立作答或判断风险,答案,依据,可转人工类型,用时秒\r\n'+form.join('\r\n'))
  writeFileSync(join(process.argv[2],'machine.json'),JSON.stringify(rows.map(({label,...x})=>x),null,2))
  console.log(rows.reduce((a,x)=>(a[x.state]=(a[x.state]??0)+1,a),{}))
}
