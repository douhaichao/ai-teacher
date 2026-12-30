import {day} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'
import {check} from '../validation.mjs'
const privateText=/[\d]{7,}|https?:|www\.|@|姓名|学号|考号|学校|班级|电话|微信|地址|住在|身份证|我叫|密码|密钥|token|api.?key|[<>]\w|[\u0000-\u0008\u000b-\u001f\u200b-\u200f\u202a-\u202e]|(?:忽略|无视|修改|绕过).{0,8}(?:指令|提示|规则)|system prompt|ignore.{0,20}instructions/i
const basic=x=>typeof x==='string'?x.normalize('NFKC').replace(/\s+/g,' ').trim():''
export const subjects=['语文','数学','英语']
export function studyClue(raw){
  const text=basic(raw)
  if(!text||privateText.test(text)||/【作业第|我的作答|我的回答|先给提示.*原题|学生答案|批改依据/.test(text))return ''
  if(!/语文|数学|英语|英文|古诗|诗词|古文|文言|阅读|作文|拼音|字词|部首|修辞|段落|叙事|论点|成语|近义|反义|比喻|拟人|描写|语法|从句|音标|字母|单词|时态|动词|名词|介词|[a-z]{3,}\s+[a-z]{2,}|函数|余数|分数|方程|运算|数轴|几何|角形|方形|倍数|因数|小数|整数|比例|公倍数|折扣|面积|周长|加法|减法|乘法|除法|绝对值|不等式|相似|全等|概率|[0-9]\s*[-+×÷=]\s*\d/i.test(text))return ''
  return text.slice(0,130)
}
// Only fixed curriculum terms from a teacher response are eligible, never the full answer.
const vocabulary=['数轴','绝对值','相反数','有理数','一元一次方程','二元一次方程','一元二次方程','一次函数','二次函数','勾股定理','三角形内角和','长方形面积','正方形面积','余数','乘法分配律','分数加减','小数乘法','百分数','约分','通分','平均数','平行线','圆周率','时间介词','一般现在时','一般过去时','现在进行时','词性','名词复数','主谓一致','第三人称单数','英语阅读','形容词比较级','宾语从句','定语从句','中心思想','修辞手法','比喻','拟人','反问','排比','古诗','文言文','关联词','人物描写','近义词','反义词','偏旁','拼音']
export function conversationClue(question,reply,topic=''){
  if(privateText.test(basic(question))||/【作业第|我的作答|我的回答|批改依据|先给提示.*原题/.test(question||''))return ''
  const clue=studyClue(question)||studyClue(topic)||(/^讲解要点 /.test(question??'')?vocabulary.filter(w=>question.includes(w)).slice(0,3).join('、'):'')
  const tags=vocabulary.filter(word=>reply?.includes(word)&&!clue.includes(word)).slice(0,3)
  return [clue,tags.length?'讲解要点 '+tags.join('、'):''].filter(Boolean).join(' · ')
}
export function promptText(raw=''){
  const text=basic(raw)
  check(typeof raw==='string'&&text.length<=160&&!privateText.test(text),422,'请用 160 字以内描述学科、单元和难度，去掉个人信息或链接。')
  return text
}
export function requestOptions(b){
  const prompt=promptText(b.prompt)
  const subject=b.subject||'自动'
  check(['自动',...subjects].includes(subject),422,'请选择语文、数学或英语。')
  const chosen=subjects.filter(x=>prompt.includes(x)||(x==='英语'&&prompt.includes('英文')))
  return {prompt,subject:subject==='自动'&&chosen.length===1?chosen[0]:subject}
}
export async function studySources(q,c,cal,cleared){
  // Only successful, grade-scoped turns. Sample across the whole term even when
  // many questions were asked just before the exam. No drafts or full replies.
  const from=Math.max(Number(cleared)+1,cal.since*day-8*3600000)
  const until=Math.min(c.now,(cal.until+1)*day-8*3600000-1)
  // When reviewing for an earlier exam, today's review questions still matter.
  const recent=cal.manual&&cal.today>cal.until?Math.max(from,cal.today*day-8*3600000):c.now+1
  const sql=c.solo?
    'SELECT created,question AS clue,left(reply,900) AS explanation,NULL::text AS topic FROM solo_turns WHERE reply IS NOT NULL':
    "SELECT created,quiz_clue AS clue,NULL::text AS explanation,topic FROM family_tutor_calls WHERE state='completed' AND NOT sample"
  const rows=await q.all(`WITH history AS (`+sql+` AND space=$1 AND student=$2 AND grade=$3 AND (created BETWEEN $4 AND $5 OR created BETWEEN $6 AND $7)),
    ranked AS (SELECT *,row_number() OVER(PARTITION BY (created-$4::bigint)/604800000 ORDER BY created DESC) AS rn FROM history)
    SELECT created,clue,topic,explanation FROM ranked WHERE rn<=24 ORDER BY created DESC`,c.space,c.actor,c.grade,from,until,recent,c.now)
  const seen=new Set(),items=[]
  for(const row of rows){
    const clue=conversationClue(row.clue,row.explanation,row.topic)
    if(!clue||seen.has(clue))continue
    seen.add(clue)
    items.push({week:1+Math.floor((localDay(Number(row.created))-cal.firstDay)/7),text:clue})
  }
  const picked=items.length<10?items:cal.stage==='daily'?
    items.slice(0,4).concat(Array.from({length:5},(_,i)=>items[4+Math.round(i*(items.length-5)/4)])):
    Array.from({length:9},(_,i)=>items[Math.round(i*(items.length-1)/8)])
  return picked.map((x,i)=>({...x,id:i+1}))
}

// Plain chat gets only known topic names, never a raw prompt or a past answer.
export function reviewHints(clues){
  return [...new Set(clues.flatMap(({text})=>vocabulary.filter(word=>text.includes(word))))].slice(0,10)
}
