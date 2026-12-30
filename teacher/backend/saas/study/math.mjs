// Parse the displayed quantities and compute the answer without consulting the supplied key.
// Accepted forms are intentionally narrow. Other grammars stay in the editorial queue.
export function solveTopic(raw){
  const s=raw.normalize('NFKC').replaceAll('−','-').replaceAll('∣','|').replaceAll('°C','℃').replace(/\s+/gu,'')
  let m
  const result=(grade,form,value)=>[grade,form,String(value),m.slice(1)]
  if((m=/^在(\d)\.(\d)(\d)([1-9])中,数字(\d)表示多少个千分之一\?$/.exec(s))){
    if(m[4]===m[5]&&new Set(m.slice(1,5)).size===4)return result(4,'thousandths',m[4])
  }else if((m=/^位值表中,十分位是(\d),百分位是(\d),千分位是([1-9]),其余位为0。写出这个小数。$/.exec(s))){
    return result(4,'placeTable','0.'+m.slice(1).join(''))
  }else if((m=/^把1平均分成1000份,取其中([1-9])份。用小数表示。$/.exec(s))){
    return result(4,'split',Number(m[1])/1000)
  }else if((m=/^量尺每小格0\.001米,从0\.(\d\d0)米处向右移动([1-9])格,读数为多少米\?只写小数。$/.exec(s))){
    return result(4,'ruler',(Number(m[1])+Number(m[2]))/1000)
  }else if((m=/^一袋米重0\.(\d\d[1-9])千克,相当于多少个0\.001千克\?$/.exec(s))){
    return result(4,'mass',Number(m[1]))
  }else if((m=/^(\d)个十分之一与([1-9])个千分之一合起来是多少\?写成小数。$/.exec(s))){
    return result(4,'pieces',(Number(m[1])*100+Number(m[2]))/1000)
  }else if((m=/^电子表显示0\.(\d\d)([1-9])秒,最后一位代表多少秒\?只写小数。$/.exec(s))){
    return result(4,'timer',Number(m[2])/1000)
  }else if((m=/^一张方格图共1000格,整张表示1。涂色([1-9]\d{2})格,涂色部分用小数怎么写\?$/.exec(s))){
    return result(4,'mosaic',Number(m[1])/1000)
  }else if((m=/^把0\.(\d\d)([1-9])的千分位数字改为0,原数减少了多少\?$/.exec(s))){
    return result(4,'erase',Number(m[2])/1000)
  }else if((m=/^水瓶标签上的0\.(\d\d[1-9])升写成以千分之一升为单位的整数是多少\?$/.exec(s))){
    return result(4,'bottle',Number(m[1]))
  }else if((m=/^密码由([1-9]\d?)个百分之一和([1-9])个千分之一相加得到。写出这个小数。$/.exec(s))){
    return result(4,'cipher',(Number(m[1])*10+Number(m[2]))/1000)
  }else if((m=/^小数卡片0\.(\d)(\d)(\d)上,哪一个数字所在的数位比百分位低一位\?$/.exec(s))){
    return result(4,'neighbor',m[3])
  }else if((m=/^甲、乙的积分分别为(-\d+)和(-\d+)。用甲积分的绝对值减去乙积分的绝对值,结果是多少\?$/.exec(s))){
    return result(7,'scores',-m[1]+Number(m[2]))
  }else if((m=/^数轴上从0向左走(\d+)格到P,从0向右走(\d+)格到Q。距离OQ减OP是多少格\?O为原点。$/.exec(s))){
    return result(7,'steps',m[2]-m[1])
  }else if((m=/^若x=(-\d+),求\|x\|-\|x\+(\d+)\|的值。$/.exec(s))){
    return result(7,'translate',-m[1]-Math.abs(Number(m[1])+Number(m[2])))
  }else if((m=/^账本记录两笔变动为-(\d+)元和\+(\d+)元。第二笔变动的绝对值减去第一笔变动的绝对值是多少元\?只写数字。$/.exec(s))){
    return result(7,'payments',m[2]-m[1])
  }else if((m=/^a与(\d+)互为相反数,b=(-\d+)。求\|a\|-\|b\|。$/.exec(s))){
    return result(7,'opposites',Number(m[1])+Number(m[2]))
  }else if((m=/^两次称量相对标准值的偏差分别为\+(\d+)克、(-\d+)克。第二次的绝对误差减去第一次的绝对误差是多少克\?只写数字。$/.exec(s))){
    return result(7,'weighing',-m[2]-m[1])
  }else if((m=/^计算\|(-?[1-9]\d?)\|-\|(-?[1-9]\d?)\|。$/.exec(s))){
    return result(7,'difference',Math.abs(+m[1])-Math.abs(+m[2]))
  }else if((m=/^点A和B的坐标分别为(-\d+)和(\d+)。A到原点的距离比B到原点的距离多多少个单位\?$/.exec(s))&&-m[1]>+m[2]){
    return result(7,'axis',-m[1]-m[2])
  }else if((m=/^若a=(-\d+),b=(\d+),求\|b\|-\|a\|。$/.exec(s))){
    return result(7,'substitute',Number(m[2])+Number(m[1]))
  }else if((m=/^甲在起点以西(\d+)米,乙在起点以东(\d+)米。两人到起点的距离相差多少米\?只写数字。$/.exec(s))){
    return result(7,'direction',Math.abs(m[1]-m[2]))
  }else if((m=/^潜水员在海拔(-\d+)米处,无人机在海拔(\d+)米处。两者到海平面的距离相差多少米\?只写数字。$/.exec(s))){
    return result(7,'depth',Math.abs(-m[1]-m[2]))
  }else if((m=/^两次气温为(-\d+)℃和(\d+)℃。第一次与0℃的温差减去第二次与0℃的温差是多少摄氏度\?只写数字。$/.exec(s))){
    return result(7,'temperature',-m[1]-m[2])
  }
}
