// Only complete integer expressions. No free-form evaluation or guessing about units.
const kinds={
  '+':['intAdd','整数加法','将相同数位对齐，从个位加起，别忘了进位。'],
  '-':['intSub','整数减法','先看每一位够不够减，最后用加法验算。'],
  '×':['intMul','整数乘法','把第二个因数按数位拆开，分别相乘再相加。'],
  '÷':['intDiv','整数除法 · 整除','先估商，再用商乘除数验算。']
}
export const calculations=Object.fromEntries(Object.values(kinds).map(([k,title,hint])=>[k,['calc',title,'',hint]]))
const value=(x,op,y)=>op==='+'?x+y:op==='-'?x-y:op==='×'?x*y:x/y
export function arithmetic(prompt){
  const m=prompt.normalize('NFKC').replace(/−/g,'-').match(/^(?:计算|求值)?[:：\s]*(\d{1,5})\s*([+\-×*÷/])\s*(\d{1,5})[\s=？?。_]*$/)
  if(!m)return null
  const [,a,s,b]=m,x=Number(a),y=Number(b),op=s==='*'?'×':s==='/'?'÷':s
  const key=value(x,op,y)
  if(!Number.isSafeInteger(key)||key<0||key>9999999)return null
  return {x,y,op,key,point:kinds[op][0],identity:x+op+y}
}
// Preserve the approximate operand size, and keep test values separate from practice.
export function parallelCalculations(code,seen,source){
  const point=code.split('.')[0]
  if(!Object.hasOwn(calculations,point))return []
  const op=Object.keys(kinds).find(op=>kinds[op][0]===point)
  const anchor=source&&arithmetic(source)
  const base=anchor?.point===point?anchor:arithmetic(op==='÷'?'84÷7':'38'+op+'6')
  const result=[],[skill,title,,hint]=calculations[point]
  for(let n=0;n<40;n++){
    const y=Math.max(1,base.y-2)+(n%5)
    const u=Math.max(1,(op==='÷'?base.key:base.x)-3)+Math.floor(n/5)
    const x=op==='÷'?u*y:op==='-'?Math.max(Math.max(1,base.y-2)+4,base.x-3)+Math.floor(n/5):u
    const answer=value(x,op,y),shape='calc-'+x+op+y
    if(!Number.isSafeInteger(answer)||answer>9999999||x>99999||y>99999||seen.has(shape)||shape==='calc-'+base.identity)continue
    const inverse=op==='+'?[answer,'-',y,x]:op==='-'?[answer,'+',y,x]:op==='×'?[answer,'÷',y,x]:[answer,'×',y,x]
    const [a,s,b,key]=inverse
    if(value(a,s,b)!==key)throw Error('invalid inverse')
    result.push({skill,title,hint,point,shape,id:shape,answer,material:shape,revision:1,transfer:true,
      source:'calculation',prompt:x+' '+op+' '+y+' = ?',level:x>100||y>=10?2:1,reserved:n%4===0,
      why:'用逆运算检查，'+a+' '+s+' '+b+' = '+key+'。'})
  }
  return result
}

// Strict, bounded arithmetic. Each value is a*x+b. Reject non-linear terms,
// inexact divisions, missing operands and any unparsed prose or units.
export function integerExercise(raw){
  let s=raw.normalize('NFKC').trim().replace(/−/g,'-').replace(/[×·]/g,'*').replaceAll('÷','/')
    .replace(/^(?:请)?(?:计算(?:下列算式)?|求值|解(?:下列)?方程|解一元一次方程)\s*:?\s*/,'')
    .replace(/[。?！!]+$/,'').trim().replace(/=$/,'').trim()
  if(s.length>120||/\d\s+\d/.test(s)||!/^[\dxX+\-*/()=\s]+$/.test(s))return
  s=s.toLowerCase().replace(/\s+/g,'').replace(/(\d)x/g,'$1*x')
  if(s.includes('x')!==s.includes('=')||!/[+*/=-]/.test(s))return
  let i=0
  function pair(a,b){
    if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b))throw RangeError()
    return [a,b]
  }
  function atom(){
    const token=s[i++]
    if(token==='('){
      const value=sum()
      if(s[i++]!==')')throw SyntaxError()
      return value
    }
    if(token==='x')return [1,0]
    if(token==='-'||token==='+'){
      const [a,b]=atom()
      return token==='-'?[-a,-b]:[a,b]
    }
    if(!token||!/\d/.test(token))throw SyntaxError()
    const start=i-1
    while(i<s.length&&/\d/.test(s[i]))i++
    return pair(0,Number(s.slice(start,i)))
  }
  function product(){
    let [a,b]=atom()
    while(s[i]==='*'||s[i]==='/'){
      const op=s[i++],[c,d]=atom()
      if(op==='/'?c||!d:a&&c)throw RangeError()
      ;[a,b]=op==='/'?pair(a/d,b/d):pair(a*d+b*c,b*d)
    }
    return [a,b]
  }
  function sum(){
    let [a,b]=product()
    while(s[i]==='+'||s[i]==='-'){
      const sign=s[i++]==='+'?1:-1,[c,d]=product()
      ;[a,b]=pair(a+sign*c,b+sign*d)
    }
    return [a,b]
  }
  try{
    const [a,b]=sum()
    if(!s.includes('='))return i===s.length?String(b):undefined
    if(s[i++]!=='=')return
    const [c,d]=sum()
    const [coefficient,total]=pair(a-c,d-b)
    const x=total/coefficient
    if(i===s.length&&Number.isSafeInteger(x))return String(x)
  }catch{return}
}
