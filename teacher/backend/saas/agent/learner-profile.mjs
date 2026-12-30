import {check} from '../validation.mjs'
import {setRegion} from './quiz-calendar.mjs'

export function studyName(value){
  const name=typeof value==='string'?value.normalize('NFKC').trim():''
  check(/^[\p{L}\p{M}\d ·._-]{1,24}$/u.test(name)&&/\p{L}/u.test(name)&&!/\d{7}/.test(name),422,'请填写 1 至 24 字的学习姓名或昵称，不填联系方式。')
  return name
}
export function profileFields(b,signup=false){
  check(typeof (b.school??'')==='string'&&typeof (b.province??'')==='string',422,'请检查学校和省份。')
  const school=(b.school??'').trim(),province=(b.province??'').trim()
  check(!signup&&!province||/^[\p{Script=Han}·]{2,20}$/u.test(province),422,'请填写省份或直辖市。')
  check(school.length<=80&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(school),422,'学校最多 80 字，请使用单行文字。')
  check(!signup||school,422,'请填写学校或简称。')
  check(!school||b.schoolConsent===true,422,'填写学校后请单独确认保存，或清空学校。')
  return {province,school}
}
export async function localFields(q,c,b){
  const {province,school}=profileFields(b)
  await q.run('UPDATE family_quiz_region SET local_province=$3,local_school=$4 WHERE space=$1 AND student=$2',c.space,c.actor,province,school)
}
export async function rename(q,c,name){
  await q.run("UPDATE members SET label=$3 WHERE space=$1 AND actor=$2 AND role='student' AND revoked IS NULL",c.space,c.actor,studyName(name))
}
export async function localProfile(q,c,b){
  const r=await q.one('SELECT city,district,revision,local_province,local_school FROM family_quiz_region WHERE space=$1 AND student=$2',c.space,c.actor)
  const {login}=await q.one('SELECT login FROM accounts WHERE id=$1',c.actor)
  if(b.action==='read')return {name:c.name,login,grade:c.grade,province:r?.local_province||'',school:r?.local_school||'',city:r?.city||'',district:r?.district||'',revision:r?.revision||0}
  check(b.action==='profile',422)
  check(b.previous===c.grade&&b.revision===(r?.revision||0),409,'档案已变更，请重新打开个人中心。')
  await rename(q,c,b.name)
  await setRegion(q,c,b)
  await localFields(q,c,b)
  await q.audit(c,'learner.profile',c.actor)
}
