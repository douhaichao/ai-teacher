// Authoring templates use integer quantities. The separate quality service solves the displayed stem.
import {check} from '../validation.mjs'
import {roles} from '../study/release.mjs'
import {fingerprint} from '../cloud/rights.mjs'

export const mathForms={
  'G4-M1':['thousandths','placeTable','split','ruler','mass','pieces'],
  'G7-M1':['difference','axis','substitute','direction','depth','temperature']
}
const decimal=n=>'0.'+String(n).padStart(3,'0')
export function mathDraft({topic,form,role,seed,difficulty,topicRev=1}){
  check(mathForms[topic]?.includes(form)&&roles.includes(role)&&Number.isSafeInteger(seed)&&seed>=0,422,'未知数学表征')
  const hex=fingerprint([topic,form,seed])
  const pick=(index,size)=>parseInt(hex.slice(index*4,index*4+4),16)%size
  const d=1+pick(0,9),t=1+pick(1,7),h=pick(2,10),quantity=t*100+h*10+d
  const a=2+pick(3,7),b=a+1+pick(4,8),delta=b-a
  const pack=(prompt,answer,expression,reason,hint,mistake,unit='')=>({
    item:{role,topicRev,difficulty,form,prompt,answer:String(answer),hint,reason,source:'math-template-v1',kind:'number',
      ...(['ruler','axis','direction','depth','temperature'].includes(form)?{unit}:{})},
    teaching:{expression,unit,mistake,action:hint}
  })
  switch(form){
    case 'thousandths':{
      const digits=[1,2,3,4,5,6,7,8,9].filter(n=>n!==d)
      const n=pick(5,7)
      return pack(`在 0.${digits[n]}${digits[n+1]}${d} 中，数字 ${d} 表示多少个千分之一？`,d,
        d+' × 0.001 ÷ 0.001',`小数点右边第三位上的数字是 ${d}，表示 ${d} 个千分之一。`,
        '从小数点向右数，哪一位表示千分之一？','把份数当成数值','个')
    }
    case 'placeTable':return pack(`位值表中，十分位是 ${t}，百分位是 ${h}，千分位是 ${d}，其余位为 0。写出这个小数。`,
      decimal(quantity),`(${t}×100+${h}×10+${d})/1000`,'三个数字按十分位、百分位、千分位排列，空位也要写 0。',
      '先画一个三列的数位表，逐位填数。','漏写占位零','小数')
    case 'split':return pack(`把 1 平均分成 1000 份，取其中 ${d} 份。用小数表示。`,decimal(d),
      d+'/1000',`每份是 0.001，取 ${d} 份得到 ${decimal(d)}。`,'先说清楚一小份是多少。','把千分之一当成百分之一','小数')
    case 'ruler':return pack(`量尺每小格 0.001 米，从 ${decimal(quantity-d)} 米处向右移动 ${d} 格，读数为多少米？只写小数。`,
      decimal(quantity),`(${quantity-d}+${d})/1000`,'把起点读数换成小格数，加上移动格数，再换回米。','读数从零开始吗？','只算移动距离','米')
    case 'mass':return pack(`一袋米重 ${decimal(quantity)} 千克，相当于多少个 0.001 千克？`,quantity,
      decimal(quantity)+'/0.001','把千克数换成 0.001 千克的份数，相当于乘 1000。','求的是有多少份，还是一份有多重？','单位数与质量混淆','个')
    case 'pieces':return pack(`${t} 个十分之一与 ${d} 个千分之一合起来是多少？写成小数。`,decimal(t*100+d),
      `(${t}×100+${d})/1000`,'把十分之一换成一百个千分之一，再合并。','哪个数位没有给数字？','把两个计数单位直接相加','小数')
    case 'difference':return pack(`计算 |−${a}|−|${b}|。`,-delta,a+'−'+b,
      `分别取绝对值，按题目中的顺序算 ${a}−${b}，得到 ${-delta}。`,'先圈出两组竖线之间的运算符。','把有序作差当成求距离')
    case 'axis':return pack(`点A和B的坐标分别为-${b}和${a}。A到原点的距离比B到原点的距离多多少个单位？`,delta,
      b+'−'+a,`A、B 到零的距离分别是 ${b} 和 ${a}，用前者减后者。`,'两条线段的共同端点在哪里？','求成两点间距','单位')
    case 'substitute':return pack(`若 a=-${a}，b=${b}，求 |b|-|a|。`,delta,b+'−'+a,
      '把数代入竖线内，先求各自的绝对值，再按 b 在前的顺序相减。','表达式最左边写的是哪个字母？','按赋值顺序计算')
    case 'direction':return pack(`甲在起点以西${a}米，乙在起点以东${b}米。两人到起点的距离相差多少米？只写数字。`,delta,
      b+'−'+a,'方向只决定位置，比较两段路程要用较长的减较短的。','分别画出两人到起点的路线。','把两段距离相加','米')
    case 'depth':return pack(`潜水员在海拔-${b}米处，无人机在海拔${a}米处。两者到海平面的距离相差多少米？只写数字。`,delta,
      b+'−'+a,'海平面对应零点。先比较两者离海平面的距离，再用大的减小的。','题目问的是两者之间的距离吗？','把负海拔看成负距离','米')
    case 'temperature':return pack(`两次气温为-${a}℃和${b}℃。第一次与0℃的温差减去第二次与0℃的温差是多少摄氏度？只写数字。`,-delta,
      a+'−'+b,'两次温差都非负，第一次温差更小，按指定顺序相减后结果为负。','把两次温差分两列，保留原顺序。','误以为两个绝对值的差必为正','℃')
  }
}

export function mathGroup(topic,seed=17,difficulty=1){
  check(Object.hasOwn(mathForms,topic),422)
  const rows=mathForms[topic].map((form,i)=>mathDraft({topic,seed,difficulty,form,role:roles[i]}))
  return {grade:Number(topic[1]),topic,subject:'数学',revision:'template-v1-'+seed,
    items:rows.map(r=>r.item),teaching:rows.map(r=>r.teaching)}
}
