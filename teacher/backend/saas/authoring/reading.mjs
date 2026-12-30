import {fingerprint} from '../cloud/rights.mjs'
import {check} from '../validation.mjs'
import {sentences} from '../quality/reading.mjs'

// Each form is a distinct editorial brief. A review slot for reading is always adult-arranged.
export const readingForms={
  'G4-C1':['助人','照顾动物','保护作品','维护秩序','节约用水','尊重同伴'],
  'G7-C1':['控制变量','季节变化','样本偏差','时间先后','共同原因','替代解释'],
  'G4-E1':['教室物品','操场失物','厨房用品','图书馆','旅行背包','公园野餐'],
  'G7-E1':['社团通知','公交改线','体育课','开放时间','周末行程','送餐安排']
}

export const readingFields=['passage','prompt','quote','sentence','options','answer','evidence','rubric','alternatives','hint','reason']
export function readingDraft(plan,reply,source){
  const {role,form,topic,topicRev,difficulty}=plan
  const materialId=fingerprint(['passage',reply.passage])
  const passageRev=fingerprint([materialId,'reading-v1'])
  const item={...reply,role,form,topicRev,difficulty,source,kind:'choice',materialId,passageRev,
    quoteRev:passageRev,level:'G'+topic[1]+'-D'+difficulty}
  const teaching={action:reply.hint,mistake:{
    'G4-C1':'只复述动作，没有用细节说明动机','G7-C1':'从相关或先后关系直接推断因果',
    'G4-E1':'混淆不同物品及其位置','G7-E1':'忽略临时变更的时间限定'
  }[topic],manualReview:true}
  return {item,teaching}
}

// Only local approved texts are eligible. This path never accepts audio or calls a provider.
export function openResponse(reference,{kind,prompt,rubric,alternatives,quote},now=Date.now()){
  check(['dictation','poetry','oral'].includes(kind)&&reference?.allowed===true&&
    reference.from<=now&&(reference.until===null||now<reference.until)&&reference.purposes?.includes(kind)&&
    typeof reference.text==='string'&&reference.text.includes(quote),403,'缺少适用的文本许可')
  const fields=[prompt,rubric,quote]
  check(Array.isArray(alternatives)&&alternatives.length>=1&&alternatives.length<=12&&
    fields.concat(alternatives).every(v=>typeof v==='string'&&v.trim()&&v.length<=500),422)
  const lines=sentences(reference.text)
  const matches=lines.flatMap((s,i)=>s.includes(quote)?[i+1]:[])
  check(matches.length===1,422,'证据位置不唯一')
  return {kind,prompt,quote,sentence:matches[0],passage:reference.text,materialId:fingerprint(reference.text),
    rubric,alternatives,autoGrade:false,recording:false,maySkip:true,
    next:'manual',manualWhen:'合理异答、无音频或证据有争议时保留原答，交成人复核'}
}
