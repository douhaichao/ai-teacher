import {id} from '../db.mjs'
import {check,text,uuid} from '../validation.mjs'
import {fields,localDay} from '../tutor/policy.mjs'
import {reservedDay} from './exam-guard.mjs'

// Fixed, original cards. No answer key, automatic grader, uploaded media or free-text speech.
const cards=[
  {code:'shadow1',grades:[4],subject:'科学',title:'影子一直在变短吗？',
    prompt:'同一根木棒，上午九点的影长是三十厘米，中午十二点是十二厘米，下午三点是二十六厘米。小明说，影子从早到晚一直变短。你同意吗？',
    labels:['你的观察','用两个时刻的影长说明理由'],guide:'比较中午和下午的读数。提醒孩子区分测量到的时段和一整天。'},
  {code:'slope1',grades:[7],subject:'地理',title:'哪条登山路线更陡？',
    prompt:'从同一个山脚到同一座山顶，甲乙两条路线都上升二百米。甲的水平距离为四百米，乙为八百米。哪条路线平均坡度更大？',
    labels:['你会选哪条路线','列出材料中的数据，说明比较的条件'],guide:'检查是否先固定上升高度，再比较水平距离。平均坡度不能说明每一段的坡度。'},
  {code:'pencils1',grades:[4,7],subject:'劳动',title:'整理自己的文具盒',
    prompt:'选几件常用文具，按自己的使用顺序整理。合上文具盒，再打开找一支笔。想一想，下次怎样能更快找到？',
    labels:['你怎样分类和摆放','试用后发现了什么，准备怎样改进'],guide:'只点评整理过程和试用后的调整。请孩子现场演示一次，不比较外观。'}
]
const args=(c,m)=>[c.space,m.actor,m.grade,c.study.epochs.get(m.actor)??0]
const enabled=(c,m)=>c.study?.individual&&!c.study.online&&c.study.control?.live&&!c.study.paused.has(m.actor)
const pick=(m,code)=>cards.find(v=>v.code===code&&v.grades.includes(m.grade))
export async function fieldList(q,c,m){
  if(!enabled(c,m)||await reservedDay(q,c,m.actor,localDay(c.now)))return
  const menu=cards.filter(v=>v.grades.includes(m.grade))
  if(!menu.length)return
  const rows=await q.all('SELECT id,code,work,feedback FROM study.fieldwork WHERE space=$1 AND student=$2 AND grade=$3 AND epoch=$4',...args(c,m))
  return menu.flatMap(({grades,guide,...card})=>{
    const r=rows.find(x=>x.code===card.code)
    return r||c.owner?[{...card,...r,...(c.owner?{guide}:{})}]:[]
  })
}
// Resolve again when warming, playing and before releasing cached bytes.
export async function fieldAudio(q,c,key){
  check(!c.owner&&enabled(c,c)&&!await reservedDay(q,c,c.actor,localDay(c.now)),403)
  const row=await q.one('SELECT code FROM study.fieldwork WHERE space=$1 AND student=$2 AND grade=$3 AND epoch=$4 AND id=$5',...args(c,c),uuid(key))
  const card=pick(c,row?.code)
  check(card,404,'请重新打开任务')
  return card.prompt
}
export async function fieldAction(q,c,m,action,b){
  check(enabled(c,m)&&!await reservedDay(q,c,m.actor,localDay(c.now)),409,'今日暂停观察任务')
  const common=['student','version'],who=args(c,m)
  if(action==='lessonFieldAssign'){
    fields(b,[...common,'code','confirmed'])
    check(c.owner&&b.confirmed===true&&pick(m,b.code))
    await q.run('INSERT INTO study.fieldwork (space,student,grade,epoch,code,id,assigned) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING',...who,b.code,id(),c.now)
    return {ok:true,student:m.actor,field:(await q.one('SELECT id FROM study.fieldwork WHERE space=$1 AND student=$2 AND grade=$3 AND epoch=$4 AND code=$5',...who,b.code)).id}
  }
  const row=await q.one('SELECT * FROM study.fieldwork WHERE space=$1 AND student=$2 AND grade=$3 AND epoch=$4 AND id=$5 FOR UPDATE',...who,uuid(b.id))
  check(row&&pick(m,row.code),404,'请重新打开任务')
  if(action==='lessonFieldWithdraw'){
    fields(b,[...common,'id'])
    check(c.owner&&!row.work,409,'只可撤回尚未提交的任务')
    await q.run('DELETE FROM study.fieldwork WHERE id=$1 AND work IS NULL',row.id)
  }else{
    const review=action==='lessonFieldReview'
    check((review||action==='lessonFieldSubmit')&&review===c.owner)
    fields(b,[...common,'id','first','second'])
    check(!review||row.work,409,'还没收到作品')
    const pair=[text(b.first,300),text(b.second,300)]
    const previous=review?row.feedback:row.work
    if(previous)check(pair.every((x,i)=>x===previous[i]),409,'已经提交，请刷新查看')
    else await q.run(review?'UPDATE study.fieldwork SET feedback=$1,reviewed=$2 WHERE id=$3':
      'UPDATE study.fieldwork SET work=$1,submitted=$2 WHERE id=$3',JSON.stringify(pair),c.now,row.id)
  }
  return {ok:true}
}
