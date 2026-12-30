import {check} from '../validation.mjs'
import {hash} from '../db.mjs'

// Closed families only. No model-written prompts or explanations are auto-released.
// Descriptor: skill, inclusive A/B bounds, postfix recipe, independent value,
// basic and applied stems, non-revealing hint, original reasoning.
const rules={
  L1M2:['十几减几',[11,14,5,9],'A B -',(a,b)=>a-b,
    '从 A 开始往回数 B 步，停在哪个数？','图书角原有 A 本绘本，借走 B 本后还剩多少本？',
    '先看看个位够不够减。','把被减数拆成十和个位，先从十里减掉减数，再加回个位。'],
  L2M1:['乘法口诀',[3,6,7,9],'A B *',(a,b)=>a*b,
    '有 A 个相同的加数 B，它们的和是多少？','一架小木梯有 A 级，每级贴 B 枚星星，一共贴多少枚？',
    '确认有几组，每组有多少。','每组数量相同，用每组的数量乘组数，再用口诀算出积。'],
  L3M2:['长方形周长',[12,27,3,9],'A B + 2 *',(a,b)=>2*a+2*b,
    '长方形两条邻边分别是 A 厘米和 B 厘米，周长是多少厘米？','用丝带沿长 A 厘米、宽 B 厘米的长方形书签围一圈，不重叠，需要多少厘米丝带？',
    '沿边走一圈，看每种长度走过几次。','长边和宽边各有两条，先把相邻两边长度相加，再乘二。'],
  L4M1:['小数比较',[2,4,6,9],'B 10 /',(a,b)=>b/10,
    '零点后的数字不同，0.A 与 0.B 这两个小数中较大的是多少？','两个纸飞机分别飞了 0.A 米和 0.B 米，更远的距离是多少米？',
    '先对齐小数点，按顺序比较数位。','整数部分相同，十分位数字大的小数更大。'],
  L4M2:['求平均数',[10,24,26,48],'A B + 2 /',(a,b)=>(b-a)/2+a,
    '两个记录值为 A 和 B，把它们均分后每份是多少？','小队上午收集 A 枚松果，下午收集 B 枚。平均每半天收集多少枚？',
    '想想要把总数分成几份。','先把两个记录值相加，再除以记录的个数二。'],
  L5M1:['小数乘法',[11,39,3,8],'A 10 / B *',(a,b)=>a*b/10,
    '把 A 个十分之一扩大到原来的 B 倍，结果是多少？','一根彩绳长 A 分米，同样的 B 根首尾相接，不重叠共长多少米？',
    '先把十分之一换成小数，再看倍数。','先用第一个数除以十得到小数，再乘以份数。'],
  L6M1:['百分数应用',[20,90,12,36],'A B * 100 /',(a,b)=>a*b/100,
    '把 A 的 B% 换成普通小数或整数，值是多少？','一条步道长 A 千米，已完成全程的 B%，走了多少千米？',
    '先弄清百分之百对应哪个量。','用总量乘百分率，百分率可先写成分母是一百的分数。'],
  L7M1:['数轴距离',[2,23,3,18],'A B +',(a,b)=>b-(-a),
    '数轴上坐标为 −A 和 B 的点相隔多少个单位长度？','在数轴上从 −A 出发，向右走到 B，一共走了多少个单位长度？',
    '想想这两个点在原点的哪一边。','两个点在原点两侧，把它们到原点的距离相加。'],
  L7M2:['移项',[4,17,22,49],'B A -',(a,b)=>b-a,
    '方程 x + A = B 中，未知数 x 的值是多少？','小组记分从 x 分开始，增加 A 分后达到 B 分，用方程求 x。',
    '等式两边怎样同时变化才能单独留下未知数？','等式两边同时减去增加的数，得到原来的值。'],
  L8M1:['函数求值',[2,9,11,28],'A B * 3 +',(a,b)=>3+b*a,
    '已知一次函数 y = A x + 3，当 x = B 时，求 y。','某打印服务的费用满足 y = A x + 3，其中 x 是份数，y 是元数。打印 B 份需要多少元？',
    '先找到自变量的取值。','将给定的自变量代入函数式，先乘以系数再加常数项。'],
  L9M1:['根的判别式',[3,12,2,18],'A A * 4 B * -',(a,b)=>a**2-4*b,
    '方程 x² + A x + B = 0 的根的判别式的值是多少？','要判断抛物线 y = x² + A x + B 和横轴的交点个数，先求相应方程根的判别式的值。',
    '先识别二次项系数、一次项系数和常数项。','用一次项系数的平方减去二次项系数与常数项乘积的四倍。']
}
export const proofVersion='closed-math-1'
export function challenge(t,level){
  const r=rules[t.id]
  if(!r||t.verification||t.subject!=='数学'||t.skill!==r[0]||t.grade!==Number(t.id[1])||![1,2].includes(level))return null
  const [,bounds,formula]=r
  const [lo,hi,min,max]=bounds
  const prompt=`为固定数学题型“${r[level+3]}”选择两个整数参数 A（${lo} 到 ${hi}）、B（${min} 到 ${max}）并独立计算。只返回 JSON 对象，仅含三个字段。values 是整数数组 [A,B]，answer 是结果的十进制数值字符串，不带单位，去掉无意义的末尾零。steps 是后缀算式“${formula}”按空格拆分的字符串数组，每个 A 和 B 都替换为选定数字的字符串，运算符和次序不得变化。不要返回题干、解释或其他字段。`
  return {prompt,bounds,formula}
}
export function compile(t,level,content){
  const spec=challenge(t,level)
  if(!spec)return null
  const ok=value=>check(value,422,'参数题未通过独立复核，未加入练习')
  ok(typeof content==='string'&&content.length<=3600)
  let v
  try{v=JSON.parse(content)}catch{ok(false)}
  if(!v||!Object.hasOwn(v,'values'))return null
  ok(Object.keys(v).sort().join()==='answer,steps,values'&&Array.isArray(v.values)&&v.values.length===2)
  const [a,b]=v.values,[lo,hi,min,max]=spec.bounds,r=rules[t.id]
  ok(Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&a>=lo&&a<=hi&&b>=min&&b<=max)
  const steps=spec.formula.split(' ').map(x=>x==='A'?String(a):x==='B'?String(b):x)
  ok(JSON.stringify(steps)===JSON.stringify(v.steps)&&String(r[3](a,b))===v.answer)
  const prompt=r[level+3].replaceAll('A',String(a)).replaceAll('B',String(b))
  return JSON.stringify({prompt,answer:v.answer,steps,hint:r[6],explanation:r[7]+' 结果为 '+v.answer+'。'})
}
const stamp=item=>hash(JSON.stringify([proofVersion,item.strand,item.level,item.prompt,item.rule.answer,item.steps,item.hint,item.explanation]))
export function seal(item,permit){
  item.autoProof={version:proofVersion,permit,digest:stamp(item)}
}
export function reviewed(rows,rights){
  for(const row of rows){
    const proof=row.item?.autoProof
    if(proof&&row.state==='approved'&&(!rights?.review||proof.permit!==rights.review||proof.version!==proofVersion||proof.digest!==stamp(row.item)))row.state='draft'
  }
  return rows
}
