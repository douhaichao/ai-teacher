import {hash} from '../db.mjs'
const skills=new Map([[4,'小数位值'],[7,'绝对值']])
export const skillKey=(grade,name)=>hash(JSON.stringify([grade,'数学',name.normalize('NFKC').trim()]))
export function target(grade){
  const name=skills.get(grade)
  return name?{name,key:skillKey(grade,name),grade}:null
}
