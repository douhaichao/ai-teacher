// Original, isolated M2 examples. No grant for real families is created here.
import {approvalOf,contractOf} from '../study/verification.mjs'
import {solveTopic} from '../study/math.mjs'

const cases={
  4:[
    ['一袋米重0.274千克，相当于多少个0.001千克？','274','把一千克分成一千份，零点二七四千克正好占二百七十四份。'],
    ['把1平均分成1000份，取其中6份。用小数表示。','0.006','一份是千分之一，六份写作零点零零六。'],
    ['一张方格图共1000格，整张表示1。涂色318格，涂色部分用小数怎么写？','0.318','每格是千分之一，三百一十八格占整体的千分之三百一十八。'],
    ['水瓶标签上的0.532升写成以千分之一升为单位的整数是多少？','532','每十分之一升有一百个单位，百分之一升有十个单位，合计五百三十二个。'],
    ['4个十分之一与9个千分之一合起来是多少？写成小数。','0.409','先把四个十分之一改写成四百个千分之一，再加九份。'],
    ['量尺每小格0.001米，从0.120米处向右移动7格，读数为多少米？只写小数。','0.127','起点是一百二十小格，再向右数七小格，换算成以米为单位的读数。'],
    ['在2.456中，数字6表示多少个千分之一？','6','小数点右边第三位是千分位，这一位上的数字表示六个千分之一。']
  ],
  7:[
    ['计算|−9|−|4|。','5','两个点到原点的距离分别是九和四，按顺序相减。'],
    ['点A和B的坐标分别为−12和5。A到原点的距离比B到原点的距离多多少个单位？','7','先分别量到原点的距离，再用十二减五。'],
    ['账本记录两笔变动为−8元和+3元。第二笔变动的绝对值减去第一笔变动的绝对值是多少元？只写数字。','-5','变化幅度分别为八和三，题目要求用第二笔的幅度减第一笔。'],
    ['甲在起点以西14米，乙在起点以东9米。两人到起点的距离相差多少米？只写数字。','5','比较两人各自到起点的距离，较大距离减较小距离。'],
    ['潜水员在海拔−18米处，无人机在海拔6米处。两者到海平面的距离相差多少米？只写数字。','12','海平面对应零，两段距离是十八米和六米，比较两段的长度。'],
    ['两次称量相对标准值的偏差分别为+16克、−7克。第二次的绝对误差减去第一次的绝对误差是多少克？只写数字。','-9','绝对误差均为非负值，求差时仍需按第二次减第一次计算。'],
    ['若a=−4，b=6，求|b|−|a|。','2','分别看两个点到原点的距离，再用六减四。']
  ]
}
export function signSample(topic){
  const contract=contractOf(topic)
  topic.verification.slots.forEach((slot,i)=>{slot.review=approvalOf(contract,i,slot)})
  return topic
}
export function sampleTopic(grade){
  const items=cases[grade].map(([prompt,answer,explanation])=>({prompt,answer,explanation}))
  const example=items.pop()
  return signSample({id:'L'+grade+'M4',skill:grade===4?'千分之一的份数与总量':'到原点的距离与比较',
    hint:grade===4?'先说清一小份有多大。':'标出零点，先分别求出两个距离。',items,
    verification:{goal:'G'+grade+'-M1',revision:'synthetic-v1',prerequisite:grade===4?'小数的数位顺序':'数轴与绝对值',example,
      slots:items.map((x,i)=>({form:solveTopic(x.prompt)[1],purpose:['diagnose','transfer','verify'][Math.floor(i/2)],
        state:'active',reviewer:'synthetic-check',publisher:'test-only',license:'isolated-test'}))}})
}
