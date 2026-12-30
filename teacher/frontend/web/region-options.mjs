import {areaData} from './region-data.mjs'

export const levels=['province','city','district']
const lists=[[],[],[]]
function add(label,parent=[]){
  const [name,...syllables]=label.split(' ')
  const entry={name,path:[...parent,name],pinyin:syllables.join(''),initials:syllables.map(s=>s[0]).join('')}
  lists[parent.length].push(entry)
  return entry.path
}
for(const [label,cities] of Object.entries(areaData)){
  const province=add(label)
  for(const [city,districts] of Object.entries(cities)){
    const path=add(city,province)
    for(const district of districts)add(district,path)
  }
}
const fold=value=>value.normalize('NFKC').trim().toLowerCase().replace(/[\s'·]/g,'').replaceAll('ü','v')
const short=name=>name.replace(/(?:特别行政区|维吾尔自治区|回族自治区|壮族自治区|自治区|省|市|区|县)$/,'')
export function choices(level,parents=[],query=''){
  const term=fold(query)
  const rows=lists[level].filter(x=>parents.every((name,i)=>!name||name===x.path[i]))
  if(!term)return rows
  const result=[[],[],[]]
  for(const row of rows){
    const {name,pinyin,initials}=row
    if(name===term||short(name)===term||pinyin===term||initials===term)result[0].push(row)
    else if(name.startsWith(term)||pinyin.startsWith(term)||initials.startsWith(term))result[1].push(row)
    else if(name.includes(term)||pinyin.includes(term)||row.path.join('').includes(term))result[2].push(row)
  }
  return result.flat()
}
export function exact(level,parents,query){
  if(!query)return
  const term=fold(query)
  const matches=choices(level,parents,term)
  const hit=matches.filter(r=>r.name===term||short(r.name)===term)
  if(hit.length===1)return hit[0]
  if(matches.length===1&&(matches[0].pinyin===term||matches[0].initials===term))return matches[0]
}
// Preserve unmatched legacy strings. A profile may have been saved before province was collected.
export function initialRegion(p={}){
  const values=levels.map(k=>typeof p?.[k]==='string'?p[k].trim():'')
  for(let i=0;i<3;i++){
    const row=exact(i,values.slice(0,i),values[i])
    if(row)row.path.forEach((name,j)=>{values[j]=name})
  }
  return values
}
export function matchesRegion(p){
  const parents=[]
  for(const [i,k] of levels.entries()){
    if(typeof p[k]!=='string'||p[k].length>20)return false
    const row=exact(i,parents,p[k])
    if(!row)return false
    parents.push(row.name)
  }
  return true
}
