import {matchesRegion} from '../../../frontend/web/region-options.mjs'
import {day} from '../db.mjs'
import {localDay} from '../tutor/policy.mjs'
import {check} from '../validation.mjs'

export function region(input){
  const clean=x=>typeof x==='string'?x.normalize('NFKC').trim():''
  const city=clean(input.city),district=clean(input.district)
  const place=name=>/^[\p{Script=Han}·]{2,20}$/u.test(name)&&!/街道|小区|学校|中学|小学|门牌|社区|路口|身份证|姓名|电话/.test(name)
  // These two district names end in 社区. Keep rejecting street and neighbourhood details.
  const districtName=city==='高雄市'&&district==='大社区'||city==='台中市'&&district==='新社区'
  check(place(city)&&(place(district)||districtName),422,'请填写所在城市和区县，不要填写学校或详细地址。')
  return {city,district}
}
export async function setRegion(q,c,b){
  const area=region(b)
  if(b.province&&!matchesRegion(b)){
    const old=await q.one('SELECT city,district,local_province FROM family_quiz_region WHERE space=$1 AND student=$2',c.space,c.actor)
    check(old&&old.city===area.city&&old.district===area.district&&old.local_province===b.province,422,'请从下拉列表选择对应的省、市、区县。')
  }
  await q.run(`INSERT INTO family_quiz_region(space,student,city,district) VALUES($1,$2,$3,$4)
    ON CONFLICT(space,student) DO UPDATE SET city=excluded.city,district=excluded.district,
    revision=family_quiz_region.revision+1`,c.space,c.actor,area.city,area.district)
  return area
}
// Beijing compulsory education 2026-27, semesters only. The exam windows are estimates.
// https://jw.beijing.gov.cn/xxgk/2024zcwj/2024qtwj/202604/t20260417_4588623.html
const beijing=['2026-09-01','2027-01-18','2027-02-22','2027-07-06']
const phases={
  daily:['随堂测验',3,6,'在全部可考内容中少量抽题，优先反复失分的步骤和讲过仍未理解的考点，常规随堂测验穿插 1～2 道新方向题。'],
  mid:['期中小测',4,12,'在可考范围内跨单元抽样，兼顾前半学期基础和后续已学内容。'],
  final:['期末小测',5,20,'均衡抽查可考范围的前、中、后段，最后跨单元综合。'],
  break:['假期回顾',3,8,'回顾刚结束的一学期，轮换已学单元，不提前学习下学期。']
}
const formats=Object.fromEntries(Object.entries(phases).map(([k,[,count,minutes]])=>[k,{count,minutes}]))
const iso=d=>new Date(d*day).toISOString().slice(0,10)
// A projected promotion is a suggestion. Never move a learner's work to another
// grade, or use that grade's memory, without a fresh grade confirmation.
export function suggestGrade(now,grade,confirmed){
  if(!confirmed)return grade
  const year=ms=>{
    const date=new Date(localDay(Number(ms))*day)
    return date.getUTCFullYear()-(date.getUTCMonth()<8?1:0)
  }
  return Math.min(9,grade+Math.max(0,year(now)-year(confirmed)))
}
export function calendar(now,area={},prompt='',selected='auto'){
  const today=localDay(now),date=new Date(today*day).toISOString().slice(0,10)
  const month=Number(date.slice(5,7)),year=Number(date.slice(0,4))-(month<9?1:0)
  const bj=/^北京(市)?$/.test(area.city||area.province)&&year===2026
  const [sep,winter,spring,summer]=bj?beijing:[year+'-09-01',(year+1)+'-01-25',(year+1)+'-02-20',(year+1)+'-07-10']
  const first=date<spring,start=first?sep:spring,end=first?winter:summer
  const firstDay=Date.parse(start)/day,lastDay=Date.parse(end)/day
  const elapsed=today-firstDay,length=lastDay-firstDay
  let stage=elapsed>=length?'break':elapsed>=length-33?'final':
    elapsed>=Math.floor(length*.32)&&elapsed<=Math.floor(length*.56)?'mid':'daily'
  check(['auto','daily','mid','final','break'].includes(selected),422,'请选择复习阶段。')
  const explicit=selected!=='auto'?selected:/期末|全学期|整学期/.test(prompt)?'final':/期中|半学期/.test(prompt)?'mid':/日常|随堂|只考今天/.test(prompt)?'daily':''
  if(explicit)stage=explicit
  const [label,count,minutes,focus]=phases[stage]
  // Project only curriculum coverage. The term, grade, history and billing day
  // use the actual local date. Reserve the last week for consolidation.
  const teachingEnd=lastDay-1-7
  const ahead=21,through=Math.min(teachingEnd,today+ahead)
  const full=through===teachingEnd
  const released=full?100:Math.min(99,Math.ceil((through-firstDay+1)*100/(teachingEnd-firstDay+1)))
  const range=full?'本学期全册':'从开学到预计进度（约前 '+released+'%）'
  const todayOnly=/只考今天|只(?:根据|用|看|练)今天|只考刚才|仅限今天|只考这段对话/.test(prompt)
  const scope=todayOnly?'只结合今天的提问，按指定阶段难度。':range+'。'+focus
  return {today,date,month,formats,term:first?'上学期':'下学期',stage,label,count,minutes,scope,firstDay,lastDay,
    ahead,through:iso(through),full,released,range,since:todayOnly?today:firstDay,until:todayOnly?today:Math.min(today,lastDay-1),todayOnly,
    week:Math.min(Math.floor(elapsed/7)+1,Math.ceil(length/7)),manual:!!explicit,
    basis:bj?'北京义务教育校历':'通用学期日历'}
}
