import {screenQuiz,quizItems} from './quiz-items.mjs'

// Original questions with independent Seed 2.0 Mini checks. The fourth calculation
// is simplified because the price difference is positive. Explanations edited for learners.
const questions=[
  {"id":1,"subject":"数学","skill":"整式化简求值","ref":0,"stem":"已知 x = -2。先化简，再求 3(2x - 1) - 2(x + 4) 的值。","correct":"-19","wrong1":"-3","wrong2":"-11"},
  {"id":2,"subject":"语文","skill":"结合细节推断人物心理","ref":0,"stem":"阅读片段，选出最有依据的一项。\n展板上，我的画旁边贴了一张蓝色便签，写着“这条河的颜色，怎么会这么灰？”我把便签取了下来。午休时，我又站在窗前望了望河面，翻开画夹，把上个月写生的三张小稿排在一起。放学前，我把那张便签重新贴回原处，还在旁边夹了一支铅笔。\n“我”前后两次处理便签的动作，最能说明怎样的心理变化？","correct":"起初有些介意，经过观察和比较，开始愿意听取更多意见。","wrong1":"起初不懂留言的含义，后来确认画错了，急于让同学替自己改画。","wrong2":"起初想保护画面，后来决定通过展示三张小稿证明自己没有画错。"},
  {"id":3,"subject":"英语","skill":"时间介词","ref":0,"stem":"The science club usually meets after school. This week, we will meet ___ Friday morning instead. Which preposition fits the sentence?","correct":"on","wrong1":"in","wrong2":"at"},
  {"id":4,"subject":"数学","skill":"一元一次方程实际应用","ref":0,"stem":"班级买了笔记本和文件夹共 18 件。笔记本每本 6 元，文件夹每个 4 元，一共付了 92 元。买了多少本笔记本？请先试着列出方程。","correct":"10","wrong1":"8","wrong2":"12"},
  {"id":5,"subject":"英语","skill":"一般现在时主谓一致","ref":0,"stem":"The two boys in our group take turns looking after the plants. Each of them ___ a short note in the garden diary every week.","correct":"writes","wrong1":"write","wrong2":"writing"}
]
const checks=[
  {"id":1,"calc":"3*(2*(-2)-1)-2*(-2+4)","pick":"-19","why":"先去括号，注意减号也要分配给括号里的 4。原式 = 6x−3−2x−8 = 4x−11。代入 x = −2，得到 −8−11 = −19。","sameSkill":true,"unique":true,"complete":true,"gradeFit":true,"novel":true,"confidence":"high"},
  {"id":2,"calc":"","pick":"起初有些介意，经过观察和比较，开始愿意听取更多意见。","why":"“取了下来”暗示“我”在意这条质疑。再看河面、对比小稿，说明“我”开始思考。最后贴回便签，还特意留下铅笔，说明“我”欢迎新的意见。文中没有说“我”认定自己画错了，也没有说“我”向同学展示了小稿。","sameSkill":true,"unique":true,"complete":true,"gradeFit":true,"novel":true,"confidence":"high"},
  {"id":3,"calc":"","pick":"on","why":"具体到某一天的上午、下午或晚上，用 on。这里是 on Friday morning（星期五上午）。只说“在上午”时，才用 in the morning。","sameSkill":true,"unique":true,"complete":true,"gradeFit":true,"novel":true,"confidence":"high"},
  {"id":4,"calc":"(92-4*18)/(6-4)","pick":"10","why":"设买了 x 本笔记本，文件夹就有 18−x 个。根据总价，6x + 4(18−x) = 92，化简得 2x = 20，所以 x = 10。剩下 8 个是文件夹。","sameSkill":true,"unique":true,"complete":true,"gradeFit":true,"novel":true,"confidence":"high"},
  {"id":5,"calc":"","pick":"writes","why":"找主语时，把 of them 暂时遮住，剩下 Each（每个人）。every week 表示经常发生，所以用一般现在时，动词用第三人称单数形式 writes。","sameSkill":true,"unique":true,"complete":true,"gradeFit":true,"novel":true,"confidence":"high"}
]
export const hasReserve=(grade,cal)=>grade===7&&cal.term==='上学期'&&cal.stage==='final'
export function reserveItems(ctx){
  if(!hasReserve(ctx.grade,ctx.cal))return []
  // The review ids refer to the original order. Do not use partial batches after filtering.
  const batch={...ctx,prompt:'',subject:'自动',sources:[],count:questions.length}
  const rows=screenQuiz(batch,questions)
  if(rows.length!==questions.length)return []
  const items=quizItems(batch,rows,checks)
  return items.length===questions.length?items.map(x=>({...x,source:'checked-local-g7-term1-v1'})):[]
}
