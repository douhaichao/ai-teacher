// Original starter material shared by the timetable and the notebook. Hold back transfer items.
import {languageItems} from './review-material.mjs'
import {bank} from './math-bank.mjs'
export const dailyTopics={}
export const dailyItems=[]
function emit(point,subject,title,grade,i,level,prompt,answer,why,hint,choice=false){
  const shape=point+'-'+i
  dailyTopics[point]=[subject==='语文'?'chinese':subject==='英语'?'english':'math',title,'',hint]
  dailyItems.push({grade,point,title,subject,skill:point,shape,id:shape,material:shape,prompt,answer,why,hint,choice,
    source:'teacher-library',revision:1,level,reserved:i%4===3})
}
for(let grade=1;grade<=9;grade++){
  for(let i=0;i<24;i++){
    const y=2+Math.floor(i/6),x=(grade===6?6:3)+i%6,n=x*y,a=x+y
    const level=1+Math.floor(i/8),test=i%4===3
    const put=(title,question,answer,why,hint)=>emit('dailyMath'+grade,'数学',title,grade,i,level,question,answer,why,hint)
    if(grade===1)put('加减法与未知数',test?'一本画册有 '+a+' 页，剩 '+y+' 页没看。看了几页？':
      level===1?'盒里有 '+x+' 颗球，又放入 '+y+' 颗。一共几颗？':'有几支笔？送出 '+y+' 支后，还剩 '+x+' 支。',
      test?x:a,test?a+' − '+y+' = '+x:x+' + '+y+' = '+a,'先画出总数和两个部分。')
    if(grade===2)put('乘法与分组',test?n+' 人平均分成 '+y+' 队，每队几人？':
      '每排有 '+x+' 人，排成 '+y+' 排。'+(level===1?'一共有几人？':'又来了 '+x+' 人，现在有几人？'),
      test?x:level===1?n:n+x,test?n+' ÷ '+y+' = '+x:x+' × '+(level===1?y:y+1)+' = '+(level===1?n:n+x),'先数有几组，每组一样多吗？')
    if(grade===3)put('长方形周长',test?'长方形周长 '+(2*a)+' 米，宽 '+y+' 米。长多少米？':
      '花圃长 '+x+' 米，宽 '+y+' 米，围一圈'+(level===1?'需多少米篱笆？':'留一个 1 米宽的门，需多少米篱笆？'),
      test?x:2*a-(level===1?0:1),test?'周长的一半减去宽，得 '+x+' 米。':'两长两宽共 '+(2*a)+' 米。'+(level===1?'':'再减 1 米。'),'画出四条边，标出不需要篱笆的部分。')
    if(grade===4)put('单价、数量和总价',test?'用 '+(n+y)+' 元买了 '+y+' 本相同的本子，剩 '+y+' 元。每本几元？':
      '每本书 '+x+' 元，买 '+y+' 本。'+(level===1?'应付多少元？':'付 50 元，找回多少元？'),
      test?x:level===1?n:50-n,test?'实际用去 '+n+' 元，再除以 '+y+'。':'总价为 '+n+' 元。'+(level===1?'':'用 50 减去总价。'),'先算实际花了多少。')
    if(grade===5)put('三角形面积',test?'三角形面积 '+n+' 平方厘米，底 '+(2*y)+' 厘米。高多少厘米？':
      '三角形底 '+(2*x)+' 厘米，对应高 '+y+' 厘米。'+(level===1?'面积是多少平方厘米？':'若高不变，底增加 2 厘米，新面积是多少平方厘米？'),
      test?x:level===1?n:n+y,test?'面积乘 2 再除以底，得 '+x+'。':'底乘高再除以 2，原面积为 '+n+'，底每增加 2 厘米，面积增加 '+y+'。','两个相同三角形能拼成一个平行四边形。')
    if(grade===6)put('按比分配',test?'甲乙数量比为 '+x+'∶'+y+'，乙有 '+(y*y)+' 个，两人共多少个？':
      '甲乙共 '+a*y+' 枚邮票，数量比为 '+x+'∶'+y+'。'+(level===1?'甲有几枚？':'甲比乙多几枚？'),
      test?a*y:level===1?n:n-y*y,'每份有 '+y+' 枚，甲有 '+n+' 枚，乙有 '+y*y+' 枚。','先算总份数和每一份的数量。')
    if(grade===7)put('带括号的一元一次方程',test?'买 '+y+' 个相同的杯子，每个优惠 2 元，实付 '+(y*(x-2))+' 元。原价每个几元？':
      level===1?'解方程 '+y+'(x + 2) = '+(n+2*y)+'。':'解方程 '+(y+1)+'(x − 2) = x + '+(n-2*(y+1))+'。',
      x,test?'优惠后单价为 '+(x-2)+'，再加回 2。':'化简得 '+y+'x = '+n+'，所以 x = '+x+'。','先去括号，再合并同类项。')
    if(grade===8)put('一次函数中的变化率',test?'水箱匀速进水。'+y+' 分钟时有 '+(n+7)+' 升，'+(y+3)+' 分钟时有 '+(n+3*x+7)+' 升。每分钟增加几升？':
      level===1?'一次函数 y = '+x+'x + 7，当 x = '+y+' 时，y 是多少？':
      '直线经过 ('+y+', '+(n+7)+') 和 ('+(y+2)+', '+(n+2*x+7)+')，横坐标增加 5 时纵坐标增加多少？',
      test?x:level===1?n+7:5*x,'横坐标每增加 1，纵坐标增加 '+x+'。'+(level===1&&!test?'代入得 '+(n+7)+'。':''),'把纵坐标的差除以横坐标的差。')
    if(grade===9)put('二次函数的最值',test?'拱门高度 h = −(x − '+x+')² + '+(n+2)+'，其中 0 ≤ x ≤ '+(2*x)+'。最高处的高度是多少？':
      level===1?'求 y = (x − '+x+')² + '+y+' 的最小值。':
      '当 0 ≤ x ≤ '+(x-1)+' 时，求 y = x² − '+(2*x)+'x + '+(x*x+y)+' 的最小值。',
      test?n+2:level===1?y:y+1,test?'平方项最小是 0，取 x = '+x+' 时达到最高点。':'配方得 (x − '+x+')² + '+y+'。'+(level===1?'平方项最小为 0。':'区间内最接近顶点的是 '+(x-1)+'，平方项最小为 1。'),'先看对称轴是否落在给定区间内。')
  }
}
// Early readers need short, independently answerable prompts.
for(const [point,subject,title,rows] of [
 ['dailyEn','英语','看懂常用词',[['cat','猫','狗','鸟'],['book','书','笔','门'],['blue','蓝色','白色','黑色'],['milk','牛奶','水','米饭'],['tree','树','花','草'],['hand','手','脚','头'],['rice','米饭','面包','苹果'],['school','学校','家','公园'],['rain','雨','雪','太阳'],['pencil','铅笔','尺子','书包'],['fish','鱼','鸭','鸡'],['moon','月亮','星星','太阳']]],
 ['dailyZh','语文','从句子找线索',[['天一亮，爷爷就出门了。爷爷什么时候出门？','早晨','中午','晚上'],['风把树叶吹到了河里。树叶落在哪？','河里','树上','路边'],['雪停了，小秋戴着手套堆雪人。现在最可能是什么季节？','冬天','夏天','春天'],['雨点打在伞上，妹妹把伞往我这边挪。谁在挪伞？','妹妹','我','雨点'],['小猫躲到床下，尾巴却留在外面。什么露在外面？','尾巴','耳朵','爪子'],['小舟先看书，再画画。哪件事先做？','看书','画画','睡觉'],['小雨把红花送给奶奶。谁收到了花？','奶奶','小雨','妈妈'],['放学路上，天黑了，路灯亮了。什么亮了？','路灯','太阳','窗户'],['太阳落山，小鸟飞回窝。故事大概发生在什么时候？','傍晚','清晨','正午'],['小明渴了，跑去拿杯子。他最想做什么？','喝水','跳绳','睡觉'],['小鱼吐泡泡，青蛙唱歌。谁在唱歌？','青蛙','小鱼','泡泡'],['柳树的影子落进水里。水里有什么？','树影','柳树的根','鸟窝']]]
]){
  rows.forEach(([stem,right,w1,w2],i)=>{
    const n=(i*2+1)%3,opts=[w1,w2]
    opts.splice(n,0,right)
    emit(point,subject,title,0,i,1+Math.floor(i/4),(subject==='英语'?'单词 '+stem+' 表示什么？':stem)+'\n'+opts.map((v,j)=>'ABC'[j]+'. '+v).join('\n'),'ABC'[n],
      subject==='英语'?stem+' 的意思是“'+right+'”。':'读一遍前半句，线索指向“'+right+'”。','圈出问题里要找的事物或时间。',true)
  })
}
export function originalPool(grade){
  return [...dailyItems.filter(t=>t.grade===grade||!t.grade&&grade<4),...bank.filter(t=>t.grade===grade),
    ...languageItems.filter(t=>grade>=4&&(grade>=6||!['past','compareEn'].includes(t.point)))]
    .filter(t=>!t.reserved)
}
