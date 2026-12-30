import {text,option} from '../practice/grading.mjs'
import {fail} from '../practice/store.mjs'
export {text,option,fail}
export function check(valid,status=403,msg='当前身份没有此权限'){
  if(!valid)fail(status,msg)
}
export function uuid(value){
  check(typeof value==='string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value),422,'编号格式不正确')
  return value
}
export const active=c=>check(c.period,403,'服务未开通或已到期，请联系负责人')
export function grade(value){
  check(Number.isInteger(value)&&value>=1&&value<=9,422,'请选择年级')
  return value
}
