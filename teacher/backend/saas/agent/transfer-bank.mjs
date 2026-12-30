// Original S17.3 follow-ups. A scoring point spans several reasoning paths.
// Four independent exercises followed by two held-out contexts per point.
// IDs and shape names are never sent with an unissued preview.
import {calculations,parallelCalculations} from './calculation.mjs'
import {bank} from './math-bank.mjs'
import {extraPoints,languageItems} from './review-material.mjs'
import {dailyItems,dailyTopics} from './daily-bank.mjs'
export const clusters={
  ...dailyTopics,
  ...extraPoints,...calculations,
  locate:['distance','在数轴上找位置与距离','cross origin midpoint outside mirror moving walk cover hops reverse','先标出起点、方向和终点，再算两点间隔。'],
  boundary:['distance','分情况找全可行位置','integer-count subset two-roots ratio minimax median','把边界点单独代入，再分段检查看有没有漏解。'],
  balance:['equation','等式变形与验根','shift scale both bracket fraction negative identity','两边做同样的运算，最后把解代回原式。'],
  model:['equation','把条件列成方程','tickets age discount transfer tier sides average ratio-price digit','设出未知数，把另一种量也用它表示，再找相等关系。'],
  modulo:['groups','检查余数和除数的关系','left dividend max-remainder divisor both-left hidden interval scatter','先用除数乘商加余数还原，再检查余数范围。'],
  packing:['groups','按实际需要处理剩余量','full ceil cycle pack mixed blocks teams line','先算完整的组数，再想剩下的要不要另算一组。'],
  total:['relation','找出总量和各部分','rate time total mean capacity meeting fence undo change rows day profit','画出各部分，找出总量不变的那一步。'],
  compare:['relation','比较差量和倍数','gap times swap legs','先找一份是多少，注意谁和谁在比。']
}
const lookup=new Map(Object.entries(clusters).flatMap(([k,v])=>v[2].split(' ').filter(Boolean).map(x=>[x,k])))
export const pointOf=t=>t.point??lookup.get(t.shape)
const graph=[]
const range=(lo,hi,f)=>Array.from({length:hi-lo+1},(_,i)=>lo+i).filter(f)
const find=f=>{
  const xs=range(-500,500,f)
  if(xs.length!==1)throw Error('Ambiguous practice key')
  return xs[0]
}
const dist=(x,y)=>Math.abs(x-y)
function pool(point,rows){
  const [skill,,,hint]=clusters[point]
  for(const [i,[name,prompt,answer,key,why]] of rows.entries()){
    if(answer!==key||!Number.isSafeInteger(answer))throw Error('Check '+name)
    const shape='r3-'+name
    graph.push({id:shape,shape,point,skill,hint,prompt,answer,why,grade:bank.find(x=>x.skill===skill).grade,
      material:point+'/'+name,source:'original-17.3',revision:1,transfer:true,level:[2,2,3,3,3,3][i],reserved:i>3})
  }
}
pool('locate',[
['buoy','浮标在 −6 米处，水下探头比它再低 9 米。探头到海面 0 米有多远？',15,dist(-6-9,0),'位置为 −6−9＝−15，距海面 15 米。'],
['grid','数轴上每小格表示 3，从 −17 向右跨 9 小格，到达哪个数？',10,-17+9*3,'9 格代表 27 个单位，−17＋27＝10。'],
['station','A 在 −10，B 在 8，从 A 到 B 的路上走完了全程的三分之二，坐标是多少？',2,find(x=>3*(x+10)===2*18),'全长 18，走了 12，从 −10 走到 2。'],
['translate','一条线段的中点原来是 −4，整体向右平移 7。平移后右端是 12，左端在哪？',-6,find(x=>x+12===2*(-4+7)),'新中点在 3，左端是 3−9＝−6。'],
['ruler','尺子断了，图上的 −2 与 4 相隔 18 厘米。图上 −5 和 6 相隔多少厘米？',33,18/(4+2)*(6+5),'每单位 3 厘米，11 个单位共 33 厘米。'],
['tunnel','巡检员从 −8 出发，向右每分钟走 3 格。机器人从 14 出发向左每分钟走 2 格。6 分钟后相距几格？',8,dist(-8+18,14-12),'两者分别在 10 和 2，已经相遇过，相距 8 格。']
])
pool('boundary',[
['zone','到坐标 3 的距离不超过 4、且在 0 左侧或原点的整数点有几个？',2,range(-8,0,x=>dist(x,3)<=4).length,'允许的区间是 −1 到 7，和非正整数取交集得 −1、0。'],
['annulus','到点 −1 的距离至少 2、至多 4 的整数点有多少个？',6,range(-8,8,x=>dist(x,-1)>=2&&dist(x,-1)<=4).length,'距离可取 2、3、4，每种在左右各有一个点。'],
['rays','点 P 在 0 的右侧，且到 −2 的距离大于到 8 的距离。符合条件的最小整数坐标是多少？',4,range(1,10,x=>dist(x,-2)>dist(x,8))[0],'分界是 3，要离 8 更近，最小整数是 4。'],
['negative','整数 x 满足 |x−1|＋|x＋3|≤6，所有这样的 x 的和是多少？',-7,range(-10,10,x=>dist(x,1)+dist(x,-3)<=6).reduce((a,b)=>a+b,0),'在 −3 到 1 之间和为 4，两边各可多走 1 格。−4 至 2 的和为 −7。'],
['rescue','两座信号塔在 −4 和 6，覆盖半径分别为 7 和 5。能同时接到两塔信号的整数位置有几个？边界也有信号。',3,range(-12,12,x=>dist(x,-4)<=7&&dist(x,6)<=5).length,'第一座覆盖到 3，第二座从 1 开始。重叠为 1、2、3。'],
['choice','数轴上有 −6、0、10 三家店。在 −6 到 10 的整数位置中，到 0 店严格最近的位置有几个？',7,range(-6,10,x=>Math.abs(x)<Math.min(dist(x,-6),dist(x,10))).length,'不能含等距位置 −3、5。取 −2 至 4，共 7 个。']
])
pool('balance',[
['sign','若 −(2x＋5)＝9，求 x。',-7,find(x=>-(2*x+5)===9),'两边乘 −1，得 2x＋5＝−9，x＝−7。'],
['denominator','若 (x＋5)/4＝(x−1)/2，求 x。',7,find(x=>x+5===2*(x-1)),'同乘 4，x＋5＝2x−2，所以 x＝7。'],
['missing','已知 x＝−3 是 2(x−a)＝8 的解，求常数 a。',-7,find(a=>2*(-3-a)===8),'代入得 −3−a＝4，故 a＝−7。'],
['nest','求方程 2[5−(x−3)]＝x＋4 的解。',4,find(x=>2*(5-(x-3))===x+4),'从内向外化简，16−2x＝x＋4，所以 x＝4。'],
['share','方程 4x−1＝11 与 2x＋m＝−2 有相同的解，求 m。',-8,find(m=>2*3+m===-2),'第一式得 x＝3，代入第二式得 m＝−8。'],
['decimal','一条指令要求 0.4(x−5)＝0.7x＋1，输入哪个整数才能成立？',-10,find(x=>4*(x-5)===7*x+10),'整体乘 10，4x−20＝7x＋10，所以 −3x＝30。']
])
pool('model',[
['rent','租车先付 12 元，再按每小时 7 元收费。共付 54 元，租了几小时？',6,find(x=>12+7*x===54),'计时费用是 42 元，7x＝42。'],
['books','小然看完一本书的三分之一又看了 14 页，还剩 36 页。全书多少页？',75,find(x=>2*x===3*(14+36)),'剩下的三分之二共 50 页，全书 75 页。'],
['loss','进货 40 件，每件 8 元。部分按每件 12 元卖，其余按 6 元卖，全部卖完赚 40 元。卖了几件 12 元的？',20,find(x=>12*x+6*(40-x)===360),'总售价 360 元，12x＋6(40−x)＝360，得 x＝20。'],
['round','骑车走同一段路，去程每小时 12 千米，回程每小时 8 千米。来回共 5 小时。单程几千米？',24,find(x=>2*x+3*x===120),'设单程 x 千米，x/12＋x/8＝5，得 x＝24。'],
['salt','有 100 克浓度 12% 的盐水，只加入清水使浓度变成 8%。加了多少克清水？',50,find(x=>8*(100+x)===1200),'盐仍有 12 克，0.08(100＋x)＝12，所以加水 50 克。'],
['team','原计划若干人每人做 8 个模型。增加 4 人后每人只做 6 个就能完成同样任务。原来有几人？',12,find(x=>8*x===6*(x+4)),'设原来有 x 人，8x＝6(x＋4)，解得 12。']
])

pool('modulo',[
['mistake','小冬算 68÷9，写成商 6 余 14。改成正确的除法，余数是多少？',5,68%9,'余数要比 9 小，再分出 1 个 9，余 5。'],
['trim','一根彩带每 7 厘米剪一段后余 2 厘米。只加长这根彩带，最少再加几厘米才能刚好剪完？',5,range(1,7,x=>(2+x)%7===0)[0],'凑到下一个 7 的倍数还差 5。'],
['box','一个数除以 11 商是 9。这个数最大值和最小值相差多少？',10,109-99,'余数从 0 到 10，商不变时最大相差 10。'],
['calendar','某月 1 日是周三，这个月 29 日之后的第 3 天是星期几？星期一填 1，星期日填 7。',6,(2+31)%7+1,'相隔 31 天，4 周多 3 天，周三后 3 天是周六。'],
['defect','53 个球每盒同样多，装满若干盒后还剩 5 个。每盒多于 8 个但少于 15 个。每盒装几个？',12,range(9,14,x=>53%x===5)[0],'装满的有 48 个，9 至 14 中只有 12 能整除 48。'],
['move','糖果每 8 颗分一袋，剩 6 颗。又拿来 19 颗，重新分袋后还剩几颗？',1,(6+19)%8,'原来整袋的不影响余数，只看 25÷8 的余数。']
])
pool('packing',[
['frames','展板每块最多贴 6 张画，41 张画全部贴出至少要几块展板？',7,Math.ceil(41/6),'6 块只能放 36 张，还得用 1 块。'],
['ribbon','做一朵花用 9 厘米彩带。两段彩带长 34、38 厘米，不能拼接。最多做几朵？',7,Math.floor(34/9)+Math.floor(38/9),'两段分别能做 3 朵和 4 朵，不能把余下的拼起来。'],
['save','33 人去野营，每帐篷睡 4 人，已有 5 顶帐篷，至少还要借几顶？',4,Math.ceil(33/4)-5,'共需 9 顶，去掉已有的 5 顶，再借 4 顶。'],
['kit','每份材料要 3 枚钉子和 5 根木条。现有 38 枚钉子、54 根木条。最多配多少份？',10,Math.min(Math.floor(38/3),Math.floor(54/5)),'钉子够 12 份，木条只够 10 份，取较小值。'],
['buses','47 名学生和 5 位老师乘车，每车有 10 个座位，其中 1 个给司机。最少需要几辆车？',6,Math.ceil((47+5)/9),'52 名乘客，每车载客 9 人，5 辆还差 7 个座位。'],
['gift','每盒装 7 枚徽章，只有整盒才能出售。125 枚徽章留出 10 枚作样品后，最多能卖出多少枚？',112,7*Math.floor(115/7),'可用 115 枚，可装 16 整盒。问枚数，所以 16×7＝112。']
])
pool('total',[
['tickets2','3 张儿童票共 54 元。按这个价格买 7 张要多少元？',126,54/3*7,'每张 18 元，再乘 7。'],
['volume','水箱里有 38 升水，每分钟注入 7 升，12 分钟后共多少升？',122,38+7*12,'原来的 38 升加上新注入的 84 升。'],
['event','原计划 5 天每天读 24 页。前 2 天共读 45 页，剩下 3 天平均每天要读多少页？',25,(5*24-45)/3,'总共 120 页，还剩 75 页，分成 3 份。'],
['train','火车每小时行 84 千米，行驶 3 小时后还有全程的四分之一没走。全程多少千米？',336,find(x=>3*x===4*252),'行驶了 252 千米，是全程的四分之三。每份 84 千米。'],
['library','甲书架 36 本，乙书架 48 本。再买入一批书后，两个书架平均有 60 本。买入几本？',36,120-36-48,'现在一共 120 本，减去原来的 84 本。'],
['factory','两台机器每小时分别做 25 和 35 个零件，同时工作 4 小时后还差 52 个。任务共多少个？',292,(25+35)*4+52,'两台每小时共做 60 个。已完成的 240 个加上剩余的 52 个。']
])
pool('compare',[
['double','松树比柳树多 30 棵，松树棵数是柳树的 3 倍。松树多少棵？',45,find(x=>x===3*(x-30)),'2 份是 30，松树占 3 份，共 45 棵。'],
['divide','将 72 颗棋子分到两个盒中，大盒是小盒的 5 倍。两盒相差几颗？',48,72/6*4,'一共 6 份，相差 4 份，每份 12 颗。'],
['diff','甲、乙原来相差 34 元，甲较多。甲花掉 9 元，乙又得到 6 元。现在相差多少元？',19,34-9-6,'甲减少、乙增加，两次都使差变小。'],
['cats','白猫有 12 只，黑猫比白猫的 3 倍少 5 只。黑猫比白猫多几只？',19,12*3-5-12,'黑猫有 31 只，再减白猫的 12 只。'],
['adjust','两组共 72 人，从甲组调 6 人到乙组后两组相等。甲组原有几人？',42,find(x=>x-6===72-x+6),'调动后各有 36 人，甲组原来有 42 人。'],
['trees','果园中梨树是桃树的 4 倍。如果再种 24 棵桃树，梨树是桃树的 2 倍。原有桃树多少棵？',24,find(x=>4*x===2*(x+24)),'梨树不变，后来桃树正好是原来的 2 倍。增加的 24 棵是一份。']
])
export const variants=graph
export function matched(code,seen,source){
  const point=code.split('.')[0]
  if(Object.hasOwn(calculations,point))return parallelCalculations(code,seen,source)
  return graph.concat(languageItems,dailyItems,bank.filter(t=>t.reserved)).filter(t=>pointOf(t)===point&&!seen.has(t.shape))
}
export const pointName=code=>(clusters[code.split('.')[0]]?.[1]??'待匹配考点')+(code.endsWith('.steps')?' · 说清步骤':'')
export function inferred(skill,title=''){
  if(/数轴|距离|绝对值/.test(skill))return /区间|范围|所有|几个|至少/.test(title)?'boundary':'locate'
  if(/方程|移项|合并同类项/.test(skill))return /实际|应用|购买|价格|元钱/.test(title)?'model':'balance'
  if(/余数|分组/.test(skill))return /至少|最多|装满|坐满/.test(title)?'packing':'modulo'
  if(/数量关系|和差|平均数|行程|倍数关系/.test(skill))return /倍|相差/.test(title)?'compare':'total'
}
