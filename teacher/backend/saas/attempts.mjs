// Keep submission time immutable. A correction to the verdict updates that attempt only.
export function groupAttempts(history){
  const seen=new Set(),attempts=[]
  for(const e of history){
    if(seen.has(e.event))continue
    seen.add(e.event)
    if(e.action==='submit'||e.action==='help')attempts.push({...e,markedAt:e.at})
    else if(attempts.length){
      const attempt=attempts.at(-1)
      if(attempt.result!==e.result)attempt.markedAt=e.at
      attempt.result=e.result
    }
  }
  return attempts
}
export const needsPractice=attempts=>attempts.some(a=>a.action==='help'||a.assisted||a.result==='incorrect')
