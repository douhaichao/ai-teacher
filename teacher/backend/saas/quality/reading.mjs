const normalized=s=>s.normalize('NFKC').toLowerCase().replace(/[\s。，、,.!?！？]/gu,'')
export function sentences(s){
  return s.replace(/\r\n?/g,'\n').split(/(?<=[。！？!?])|(?<=\.)\s+|\n+/u).map(x=>x.trim()).filter(Boolean)
}

// A quotation is evidence of location only. The independent editor still checks the inference.
export function readingCheck(c,x,add){
  if(!x.passage||!x.quote||!x.passageRev||!x.quoteRev||!x.materialId){
    add('reject','missing_evidence','passage');return
  }
  const lines=sentences(x.passage)
  const matches=lines.flatMap((line,i)=>line.includes(x.quote)?[i+1]:[])
  if(x.quoteRev!==x.passageRev||!matches.length)add('reject','evidence_stale','quote')
  else if(!matches.includes(x.sentence))add(matches.length===1?'repair':'manual','quote_index','sentence')
  if(!x.rubric||!x.level)add('manual','rubric_required','rubric')
  if(x.kind!=='choice'){
    if(!x.alternatives?.length)add('manual','alternatives_required','alternatives')
    add('manual','open_response','kind')
    return {matches,autoGrade:false}
  }
  const options=x.options??[],evidence=x.evidence??[]
  if(options.length<2||options.length>4||!/^[A-D]$/.test(x.answer)||x.answer.charCodeAt(0)-65>=options.length||
     evidence.length!==options.length){
    add('reject','choice_incomplete','options');return
  }
  const key=x.answer.charCodeAt(0)-65
  if(new Set(options.map(normalized)).size!==options.length)add('reject','duplicate_option','options')
  const supported=evidence.flatMap((a,i)=>a.verdict==='support'?[i]:[])
  if(supported.length!==1||evidence.some(a=>a.verdict==='uncertain'))
    add('manual','multiple_or_uncertain','evidence')
  else if(supported[0]!==key)add('reject','key_contradiction','answer')
  if(new Set(evidence.map(e=>normalized(e.basis))).size!==options.length)add('manual','generic_rationale','evidence')
  if(c.subject==='英语'&&/\b(usually|normally|often)\b/i.test(x.passage)&&
    /\b(this (week|morning|time)|today|instead)\b/i.test(x.passage)&&
    !/\b(usually|normally|this (week|morning|time)|today|instead)\b|通常|这周|今天|本周/i.test(x.prompt))
    add('manual','ambiguous_time','prompt')
  if(c.subject==='语文'&&/他|她/.test(x.prompt)&&/(?:小[\p{Script=Han}]).*(?:小[\p{Script=Han}])/u.test(x.passage))
    add('manual','ambiguous_actor','prompt')
  return {matches,supported,autoGrade:false}
}
