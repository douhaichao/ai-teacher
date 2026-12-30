// Bounded, local teaching plans. Never persist a task prompt or infer mastery from chat.
const strategies={
  units:{
    first:'先分清题目问的是“有几份”还是“合起来有多大”。把 1 分成 1000 个小格，每格是 0.001。你打算数格子，还是写它们合起来的数？',
    examples:[
      '换成串珠子。每颗珠子重 0.001 克，三颗共重 0.003 克。问“几颗”答 3，问“多重”答 0.003 克。原题的答案应该带“个”还是表示总量？',
      '换成纸带。每小段长 0.001 米，0.01 米能排 10 段。把 0.012 米拆成 0.010 和 0.002 两部分，先数第一部分能排几段。'
    ],
    checks:[
      [/总量|小数当|写(成|了)?\s*0\.\d+|0\.\d+\s*为(什|啥)/,'先检验一种可能。你写的是所有小份合起来的量吗？比如 0.004 是总量，0.001 是一份。题目问的是总量，还是装得下多少份？'],
      [/最后一位|末位|只看|个位|位数/,'不能只看末位。0.010 里虽然末位是 0，却已经有一整组 10 个千分之一。你能把前面的百分之一也换成千分之一吗？']
    ],
    easier:'先只看两颗同样的珠子。一颗重 0.001 克，问“几颗”时应该回答颗数还是重量？说清这一步就可以先休息。'
  },
  place:{
    first:'先找小数点。小数点右边第一格表示十分之一，第二格表示百分之一。你要找的数字在哪一格？',
    examples:['换成积木。一个整体切成十块，再把其中一块切成十小份。大块和小份分别对应小数点右边的哪一位？','用钱来想，一元分成十角，一角分成十分。元的小数点后第一位是角，第二位是分。先找一找表示角的那一位。'],
    checks:[],easier:'先只看 0.2，小数点右边第一位表示几个十分之一？可以先说数字，再说单位。'
  },
  absolute:{
    first:'在数轴上先标出 0，再标出这个数。负号指位置在左边，绝对值要数到原点有几格。你写的是位置还是距离？',
    examples:[
      '把家当作 0 号。向西走 3 格到 −3，向东走 3 格到 3。两个位置方向不同，回家的路各有多长？',
      '想象车站在 0，两个站牌分别在 −4 和 4。两边各走到车站要走几格？从一个站牌走到另一个站牌又要走几格？'
    ],
    checks:[
      [/负数|负号|小于零|写(成|了)?\s*[−-]|为(什么|啥).*负/,'在数轴上，负号说明这个点在 0 的左边。比如 −2 回到原点要走两格。试着数数自己的这段路，格数能是负数吗？'],
      [/两个|两点|相反数|两倍|加起来|翻倍|另一边/,'先把两个端点圈出来。绝对值的一个端点固定是 0，算到相反数的路会多走一段。原题的终点在哪里？']
    ],
    easier:'只看 0 左边紧挨着的 −1。从那里走回家需要几步？想不清可以先在纸上画一个箭头，再休息一下。'
  },
  distance:{
    first:'把出发点和终点分别标在数轴上。两个点在 0 的同侧，还是在两侧？先找较小的坐标。',
    examples:['把车站记为 0。甲在西边 2 格，乙在东边 3 格。从甲走到乙，中间经过车站吗？可以分成哪两段？','把家记为 0。两家商店都在东边，一家离家 2 格，一家 5 格。从第一家到第二家，需要把走过的 2 格再走一次吗？'],
    checks:[],easier:'先在纸上画出两个刻度，用手指从左往右走，数经过的间隔。先画出来就可以休息。'
  }
}
const fold=text=>String(text).normalize('NFKC').replace(/\s+/g,'')
function identify(text){
  const s=fold(text)
  if(/绝对值|[|｜][−-]?\d+(?:\.\d+)?[|｜]|到(数字)?[0零原]点?(的)?(距离|有多远|有几格)|离(原点|零|0)/.test(s))return 'absolute'
  if(/数轴|两点.*(距离|相隔)|坐标.*单位长度/.test(s))return 'distance'
  if(/千分之一|千分位.*个|0\.001.*(个|份)/.test(s))return 'units'
  if(/小数位值|十分位|百分位|几个十分之一|几个百分之一/.test(s))return 'place'
  return null
}
export function taskPlan(subject,prompt,skill,code){
  if(subject!=='math')return null
  return identify(prompt)||identify(skill)||({'G4-M1':'place','G7-M1':'absolute'})[code]||null
}
export function teach({question,subject,origin,prior}){
  const s=fold(question)
  const follow=/还是|没听懂|没懂|不懂|不明白|不会|再讲|换.*(例|方法|讲|说|方式)|举.*例|为什么|怎么想|刚才|下一步|说简单|能再|为啥|哪[里步]错|提示|继续/.test(s)
  const direct=subject==='math'||subject==='general'?identify(s):null
  if(/(另一个孩子|别的孩子|其他同学|弟弟|哥哥|妹妹|姐姐|同桌|同学)(的)?(那道|这道|上次|刚才|作业|[问题]|错题|试卷|答案|记录)/.test(s)){
    return {reply:'我只能跟进你自己的练习。请从自己的作业选一道题，或者新建会话把问题说清楚。'}
  }
  const freshTopic=/换.*(题|问题)|另外一道|新问题/.test(s)
  const carry=!freshTopic&&s.length<=80&&follow&&!/[a-zA-Z]{3,}|比喻|拟人|诗词|三角形|分数|方程|面积|周长|平均数|英语|语文/.test(s)
  const topic=origin?origin.topic:direct||(carry?prior?.topic:null)
  const plan=strategies[topic]
  if(!plan){
    if(origin)return {reply:'我还不能确定是哪一步出了问题。挑出题目里的一个条件，用自己的话说说它和要找的答案有什么关系。也可以先回原题试一试。'}
    if(carry)return {reply:'我还不确定你指的是哪道题。可以说说题目问什么、你试了哪一步，或从作业里点“问老师”。'}
    return null
  }
  if(origin&&(freshTopic||direct&&direct!==topic))return {reply:'这段讲解只跟进当前题。要问其他题，请新建会话，原题的草稿会保留。'}
  const last=prior?.topic===topic?prior:null
  const misconception=plan.checks.find(([re])=>re.test(s))
  const askAnother=/(举|换|再来).*(例|讲|方法|方式|说)|再(讲|解释)|还是|听不懂|没懂|不明白|不懂|简单点/.test(s)
  const n=last?.examples??0
  let reply=plan.first,examples=n
  if(askAnother&&(origin||last||direct)){
    reply=!n&&origin?.example?'换道例题。'+origin.example+' 回到自己的题目，第一步要找什么？':plan.examples[n]??plan.easier
    examples=Math.min(n+1,plan.examples.length)
  }else if(misconception)reply=misconception[1]
  else if(last&&carry){reply=plan.examples[n]??plan.easier;examples=Math.min(n+1,plan.examples.length)}
  return {reply,lesson:{topic,examples}}
}
