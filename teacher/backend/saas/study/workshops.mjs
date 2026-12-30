import {tenseExamples} from './words.mjs'
import {check} from '../validation.mjs'
import {localDay} from '../tutor/policy.mjs'

// These six original mini-lessons are dialogue prompts. No assessment or release slots.
const cards=[
  [4,'数学','小数的计数单位','你指的是整个数量，还是其中有多少份？',
    ['看方格','一张纸分成 100 个相同的格子。涂 8 格，每格是 0.01。','如果改成涂 13 格，如何写出涂色部分？'],
    ['按每份分组','把 0.4 米的彩带剪成每段 0.1 米的小段。每次剪走一份。','你会用总长度乘每段长度，还是除以每段长度？'],
    '一根 0.36 米长的纸条，每段 0.01 米，能剪几段？用段数乘每段长度验算。','想想拿掉一段后，总长减少了多少。'],
  [7,'数学','位置与绝对值','你写的负号表示方向，还是路程？',
    ['画数轴','标出 −3 和 0。从 −3 走到原点，数跨过的单位格。','换成从 3 出发，走的格数变了吗？'],
    ['以家为起点','小店在家西边 4 千米，球场在家东边 2 千米。用正负号标位置。','从小店到球场，哪两段路要连起来？'],
    '电梯从地下 2 层到地上 3 层。约定有 0 层，每层等高。起点离 0 层几层？一共移动几层？','分别画出到零的距离和两点间的距离。'],
  [4,'语文','比喻和拟人','看到“像”就能确定是比喻吗？先找是哪两个对象在比较。',
    ['比较两句话','“弟弟长得像爸爸”和“路灯像一串金豆子”里，前一句是同类相像。','后一句把什么比作什么？它们哪里相似？'],
    ['圈出动作','“柳树弯腰向我问好。”把“问好”换成“摇动”，读起来有什么变化？','哪个词把树当成人来写？'],
    '“湖面是一面镜子。岸边的小草向太阳招手。”分别用了什么写法？给每句找一个依据。','没有“像”也可以比较两种事物。把人的动作或心情写给事物时，圈出那个词。'],
  [7,'语文','区分事实和推测','这句话是文中直接写的，还是你根据细节猜到的？',
    ['标原文','“小夏收起画板，走出教室。”有人说她不想参加画展。','哪些动作可以看见？哪一句需要补充原因才能成立？'],
    ['删掉细节','“天色暗了，爸爸拿起雨伞。”删掉“天色暗了”，他也可能只是在整理东西。','原文能证明已经下雨吗？再想一种可能。'],
    '“发令前，小乔低头系了两次鞋带。”能否断定她一定紧张？请引用细节，再提出另一种解释。','分别用“文中写了……”和“也可能……”作答，不把可能性写成事实。'],
  [4,'英语','时间词和动词变化（已学过去时）','先找出动作发生的时间。说的是每天都会做，还是昨天做过？',
    ['画日历',tenseExamples[4].sample,'圈出两个时间词，找出第二个动作多出的字母。'],
    ['换一个地点',tenseExamples[4].alternate,'把公园换成学校，昨天发生的动作应该保留哪种形式？可以试着读一读。'],
    tenseExamples[4].transfer,'先对比 every 和 last，再想 visit 是不是规则动词。可以默读。'],
  [7,'英语','过去时的并列动作与提问','谁在表示过去时间，是动作本身，还是问句里的助动词？',
    ['拆开并列动作',tenseExamples[7].sample,'把 and 两边分别说成一句话。哪一个动词不能只加 ed？'],
    ['交换角色',tenseExamples[7].alternate,'把回答改写成问句，did 后面的动词还需要变成过去式吗？'],
    tenseExamples[7].transfer,'把两个动作连成一句，再用 did 提问。检查同一个动作有没有重复标记过去时间。']
].map(([grade,subject,title,ask,first,second,transfer,tip])=>({
  id:'workshop-'+grade+'-'+['语文','数学','英语'].indexOf(subject),grade,subject,title,ask,first,second,transfer,tip
}))
export const workshopList=grade=>cards.filter(v=>v.grade===grade).map(({id,subject,title})=>({id,subject,title}))
export function workshopFor(grade,subject,key){
  const card=cards.find(v=>v.grade===grade&&v.subject===subject&&v.id===key)
  check(card,422,'请确认当前年级、本课内容和已学范围')
  return card
}
export async function guide(q,c,row,b){
  const card=workshopFor(c.grade,row.subject,row.detail.workshop)
  const today=localDay(c.now),target='guide/'+row.revision
  const args=[c.space,c.actor,target,today]
  const stored=await q.one("SELECT state FROM study.coaching WHERE space=$1 AND student=$2 AND target=$3 AND local_day=$4 AND kind='workshop'",...args)
  const old=stored?.state??{step:0}
  let state=old
  if(b.move){
    check(b.previous===old.step&&b.day===today,409,'学习进度已变化，请重新打开')
    const allowed=[['first'],['another','try'],['try'],['help','clear'],[]]
    check(allowed[old.step].includes(b.move),422,'请按顺序学习')
    const next={first:1,another:2,try:3,help:4,clear:4}[b.move]
    state={step:next,workshop:card.id,subject:card.subject,grade:c.grade,again:old.again||next===2,
      ...(next===4?{need:b.move==='help'}:{})}
    await q.run(`INSERT INTO study.coaching VALUES($1,$2,$3,$4,'workshop',$5,$6)
      ON CONFLICT(space,student,target,local_day,kind) DO UPDATE SET state=excluded.state,updated=excluded.updated`,
      ...args,JSON.stringify(state),c.now)
  }
  const {step}=state
  const [label,example,question]=step===1?card.first:step===2?card.second:
    step===3?['换个情境','先自己尝试，写在纸上或说出想法。',card.transfer]:
    step===4?['回头检查',card.tip,state.need?'先休息，下次可以请老师一起看这一步。':'试着向家人讲清思路。']:
    ['先找卡点','先说说你是怎么想的。',card.ask]
  return {title:card.title,subject:card.subject,label,example,question,step,day:today,
    note:card.subject==='语文'?'开放表达请老师或家长复核，不自动判分。':'口头练习不计分，不影响掌握判定。'}
}
export function workshopSignals(history,grade,subject,today,revisions){
  return history.filter(v=>v.kind==='workshop'&&v.local_day>=today-6&&v.local_day<=today&&v.state.grade===grade&&
    (!subject||subject===v.state.subject)&&v.state.step===4&&revisions.has(v.target.slice(6)))
    .map(({state})=>({subject:state.subject,title:workshopFor(grade,state.subject,state.workshop).title,
      need:state.need,again:state.again}))
}
