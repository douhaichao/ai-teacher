// Mirrors openspec/private-tutor/curriculum.md. These IDs are a plan, never a grant.
export const targets=[4,7].flatMap(grade=>['M','C','E'].flatMap(subject=>
  [1,2,3,4,5].map(n=>'G'+grade+'-'+subject+n)))

export function coverage(groups,planned=targets){
  const complete=new Set(groups.filter(g=>g.items.length===6).map(g=>g.topic))
  const gaps=planned.filter(key=>!complete.has(key))
  return {total:planned.length,complete:planned.length-gaps.length,gaps}
}
