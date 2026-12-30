import test from 'node:test'
import assert from 'node:assert/strict'
import {day} from '../db.mjs'
import {classifyPoint,pointCodes,recallFor,firstWriting,dateOf} from '../study/reading-recall.mjs'
import {chooseReading,profileFor} from '../study/reading-path.mjs'
import {gradeShelf,readingPayload} from '../study/reading.mjs'
import {validateWriting} from '../study/reading-written.mjs'
import {readingDesk} from '../../../frontend/web/reading-work.mjs'

const child={actor:'a',grade:4}
const correct={hit:true}
function row(n,hit,mode=null,extra={}){
  return {submitted:n*day,created:n*day,student:'a',grade:4,book:'zh-book'+n,
    quiz:['A','A','A'].map(answer=>({answer})),answers:['A','A','A'],
    writing:{skill:1,prompt:'在哪里发生？ 为什么迟到？',points:[{},{}],rounds:[
      {items:[correct,{hit}],result:hit?'correct':'incorrect'},
      {items:[correct,correct],result:'correct'}]},
    ...(mode?{teacher:{target:{code:'cause',mode,due:mode==='retest'?dateOf(11):null}}}:{}),...extra}
}
const ready=()=>[row(1,false),row(2,false),row(3,true,'practice'),row(4,true,'practice')]
const state=(rows,today=11)=>recallFor(rows,today).points.find(p=>p.code==='cause')

test('中英文题干按采分点分类，历史题干仅在能拆分时关联，优先使用已存代码',()=>{
  const pairs=[
    ['detail','他们在什么地方集合？','Where did the bus stop?'],
    ['intent','他这么做的目的是什么？','What was his purpose?'],
    ['cause','为什么他后来改变了想法？','Why did she change her mind?'],
    ['sequence','改造前后有什么变化？','What happened next?'],
    ['feeling','他的心情如何？','How did Jo feel?'],
    ['evidence','什么能证明她很担心？','What evidence supports her view?'],
    ['main','这篇文章主要介绍了什么？','What is the main idea?'],
    ['effect','提到竹子有什么作用？','What effect does the last line have?']
  ]
  for(const [code,zh,en] of pairs)assert.deepEqual([classifyPoint(zh),classifyPoint(en)],[code,code])
  assert.deepEqual(pointCodes(row(2,false).writing),['detail','cause'])
  assert.deepEqual(pointCodes({prompt:'单个老题？',points:[{},{code:'main'}]}),[null,'main'])
})

test('同日、旧文、订正、争议、人工改判、提示、低置信度和切换年级不能刷首答',()=>{
  const a=row(1,false)
  const b=row(2,false)
  const c=row(3,false)
  c.writing.rounds[0].result='needs_review'
  const dispute={...b,audit:[{action:'submit'},{action:'appeal'}]}
  const adult={...b,audit:[{action:'submit'},{action:'decide'}]}
  const help={...b,audit:[{action:'submit',assisted:true}]}
  for(const r of [c,dispute,adult,help])assert.equal(firstWriting(r),null)
  const rows=[a,{...a,book:'zh-second'},row(2,false,null,{book:a.book}),c,dispute,adult,help]
  assert.equal(state(rows).days,1)
  assert.equal(state(rows).phase,'observe')
  assert.equal(state([a,b]).phase,'practice')
  assert.equal(state([a,row(2,true),row(3,true),row(4,true),row(5,false)]).phase,'observe')
  assert.equal(state([a,row(2,true),row(3,true),row(4,false)]).phase,'practice')
  assert.equal(state([a,b,row(3,true,'practice'),row(4,false,'practice')]).streak,0)
  for(const change of [{grade:5},{student:'b'},{cancelled:123},{book:'en-second'}]){
    assert.equal(profileFor([a,{...b,...change}],child)[0].target.mode,'followup')
    assert.equal(profileFor([{...b,...change}],child)[0].target,null)
  }
  assert.equal(profileFor([a,b],child,day*2)[0].target.mode,'followup')
  const en=profileFor([a,b].map(r=>({...r,book:'en-'+r.book})),child)[1]
  assert.equal(en.target.code,'cause')
  assert.equal(en.focus,null)
})

test('七天按北京时间，提前、重读、普通作业和旧复测不能顶替；通过后需再次反复失分才重开',()=>{
  const rows=ready()
  assert.equal(state(rows,10).phase,'waiting')
  assert.equal(state(rows).phase,'retest')
  assert.equal(state(rows).due,dateOf(11))
  for(const other of [row(10,true,'retest'),row(11,true),row(11,true,'retest',{book:rows[0].book}),
    row(12,true,null,{teacher:{target:{mode:'retest',code:'cause',due:dateOf(10)}}})]){
    assert.equal(state([...rows,other],13).phase,'retest')
  }
  rows.push(row(13,true,'retest'))
  assert.equal(state(rows,13).phase,'mastered')
  rows.push(row(14,false))
  assert.equal(state(rows,14).phase,'mastered')
  rows.push(row(15,false))
  assert.equal(state(rows,15).phase,'practice')
  const before=row(4,true,'practice',{submitted:4*day+16*3600000-1})
  assert.equal(state([...ready().slice(0,3),before]).due,dateOf(11))
  before.submitted++
  assert.equal(state([...ready().slice(0,3),before]).due,dateOf(12))
})

test('多个弱项交替训练，先处理到期复测；同篇另一点没有命中不抹掉已答到的目标',()=>{
  const rows=ready()
  rows[0].writing.rounds[0].items[0]={hit:false}
  rows[1].writing.rounds[0].items[0]={hit:false}
  assert.equal(recallFor(rows.slice(0,3),3).target.code,'detail')
  assert.equal(recallFor(rows,10).target.code,'detail')
  assert.equal(recallFor(rows,11).target.code,'cause')
  const r=row(11,true,'retest')
  r.writing.rounds[0].items[0]={hit:false}
  r.writing.rounds[0].result='incorrect'
  rows.push(r)
  assert.equal(state(rows).phase,'mastered')
  assert.equal(recallFor(rows,12).target.code,'detail')
})

test('留出新篇供复测，不能用旧版同一本书、自由阅读或家长预约凑数',()=>{
  const all=gradeShelf(4),b=all.get('zh-newbus')
  const books=new Map([[b.id,b]])
  const pick=(n,extra={})=>chooseReading({books,rows:[],free:[],seconds:660,
    profile:profileFor(ready(),child,0,n)[0],...extra})
  assert.equal(pick(9).reason,'reserved')
  assert.equal(pick(11).teacher.target.mode,'retest')
  assert.equal(pick(11,{seconds:30}).reason,'time')
  assert.equal(pick(11,{free:[{book:b.id,edition:'v0'}]}).reason,'exhausted')
  assert.equal(pick(11,{rows:[{book:b.id,scheduled:15,edition:b.version}]}).reason,'exhausted')
  assert.ok(pick(11,{rows:[{book:b.id,cancelled:123}]}).book)
  const book=pick(10,{books:all})
  const msg=readingPayload({...book.book,job:{teacher:book.teacher}},true).messages[0].content
  assert.match(msg,/避免重复考查解释原因与结果/)
  assert.doesNotMatch(msg,/第二问围绕训练目标追问为什么/)
})

test('专项要求写入出题约束，拒绝偏题，不把过往错题或身份传给模型',()=>{
  const source=gradeShelf(4).get('zh-newbus')
  const target={code:'cause',mode:'retest',name:'private',due:'1970-01-12'}
  const book={...source,job:{teacher:{skills:[0,1,2],level:1,target}}}
  const msg=JSON.stringify(readingPayload(book,true))
  assert.match(msg,/解释原因与结果/)
  assert.match(msg,/独立复测/)
  assert.doesNotMatch(msg,/private|1970-01-12|为什么迟到/)
  const run=(a,b)=>validateWriting(book,{choices:[{finish_reason:'stop',message:{content:JSON.stringify({
    written:{sample:'他坐公交车，因为下雨了。',points:[{ask:a,key:'公交车',evidence:1},{ask:b,key:'下雨',evidence:2}]}})}}]},
    [{page:1,quote:'他坐公交车。'},{page:1,quote:'外面在下雨。'}],[])
  assert.throws(()=>run('他坐什么？','后来发生了什么？'),/偏离/)
  assert.throws(()=>run('为何没走路？','为什么坐车？'),/过于接近/)
  assert.equal(run('他坐什么？','为什么没有走路？').points[1].code,'cause')
  assert.deepEqual(run('为什么没有走路？','他坐什么？').points.map(p=>p.code),['cause','detail'])
  target.code='detail'
  assert.equal(run('他坐什么？','后来发生了什么？').points[0].code,'detail')
})

test('家长和孩子看到同一进度、日期与通过状态，家长可以按学科筛选',()=>{
  const student={...child,label:'用户'}
  const state={owner:true,students:[student],readWork:{today:dateOf(10),catalog:{4:[]},jobs:[],guides:[]}}
  const ui={esc:x=>x,button:()=>'',grade:g=>g+'年级'}
  const report={student:'a',subject:'语文',start:day}
  for(const [rows,n,expected] of [[ready().slice(0,3),3,/连续命中 1\/2/],[ready(),10,/1970-01-12 起换篇复测/],
    [ready(),11,/已到复测日/],[[...ready(),row(11,true,'retest')],12,/复测通过 · 已停练/]]){
    state.readWork.guides=[{student:'a',grade:4,profiles:profileFor(rows,child,0,n)}]
    assert.match(readingDesk(state,ui).report(report),expected)
    assert.doesNotMatch(readingDesk(state,ui).report({...report,subject:'英语'}),expected)
    assert.match(readingDesk({...state,owner:false},ui).board('a'),expected)
  }
})

test('整篇库存紧张时只借用同年级未读短文，最后一篇仍优先留给复测',()=>{
  const long=gradeShelf(4).get('zh-newbus')
  const short=gradeShelf(4).get('zh-stone')
  const books=new Map([[long.id,long],[short.id,short]])
  const pick=(n,rows)=>chooseReading({books,rows,free:[],seconds:660,profile:profileFor(ready(),child,0,n)[0]})
  assert.equal(pick(9,[]).book.id,short.id)
  assert.equal(pick(10,[{book:short.id}]).reason,'reserved')
  assert.equal(pick(11,[{book:short.id}]).book.id,long.id)
  assert.equal(pick(11,[{book:long.id}]).book.id,short.id)
  assert.equal(pick(11,[{book:long.id},{book:short.id}]).reason,'exhausted')
})

test('一到九年级语文和英语八种采分点都有可用的新篇与相应出题要求',()=>{
  for(let grade=1;grade<=9;grade++){
    const books=gradeShelf(grade)
    for(const p of profileFor([],{...child,grade})){
      for(const code of ['detail','sequence','cause','intent','feeling','evidence','main','effect']){
        const rows=[]
        for(const mode of ['practice','practice','retest']){
          const profile={...p,target:{code,mode,streak:0}}
          const x=chooseReading({books,rows,free:[],profile,seconds:390})
          assert.equal(x.book.lang,p.lang)
          assert.ok(!rows.some(r=>r.book===x.book.id))
          const body=readingPayload({...x.book,job:{teacher:x.teacher}},true)
          assert.match(body.messages[0].content,/严格考查/)
          rows.push({book:x.book.id,edition:x.book.version})
        }
      }
    }
  }
})
