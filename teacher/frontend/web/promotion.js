// Site-only, first-party attribution. Never forward URLs, browser details or user content.
;(()=>{
  if(location.origin!=='https://s.xiats.com'||window.top!==window.self)return
  const args=new URLSearchParams(location.search)
  if(args.get('next')?.startsWith('/bos'))return
  const key='site.acquisition.v1',sources=['douyin','tiktok','youtube']
  const blocked=()=>navigator.globalPrivacyControl===true||navigator.doNotTrack==='1'
  if(blocked()){
    try{localStorage.removeItem(key)}catch{}
    return
  }
  function inbound(){
    const tag=args.get('utm_source')?.toLowerCase()
    if(sources.includes(tag))return tag
    try{
      const host=new URL(document.referrer).hostname
      for(const [source,domains] of Object.entries({
        douyin:['douyin.com','iesdouyin.com'],tiktok:['tiktok.com'],youtube:['youtube.com','youtu.be']
      }))if(domains.some(d=>host===d||host.endsWith('.'+d)))return source
    }catch{}
  }
  const day=86400000
  let memory={},active=false
  function current(campaign){
    if(blocked())return null
    const now=Date.now(),d=Math.floor((now+28800000)/day)
    let saved=memory
    try{saved=JSON.parse(localStorage.getItem(key))||saved}catch{}
    const last=sources.includes(saved.src)&&Number.isSafeInteger(saved.until)&&saved.until>now&&saved.until<=now+30*day
    const src=campaign||(last?saved.src:'direct')
    const until=campaign?now+30*day:last?saved.until:0
    const token=saved.d===d&&/^[0-9a-f]{32}$/.test(saved.token)?saved.token:
      Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
    memory={src,d,until,token}
    try{localStorage.setItem(key,JSON.stringify(memory))}catch{}
    return src+'.'+token
  }
  function count(){
    if(active||document.visibilityState!=='visible')return
    active=true
    const visit=current(inbound())
    if(!visit)return
    for(const a of document.querySelectorAll('a[download]')){
      const url=new URL(a.href)
      if(url.origin===location.origin&&url.pathname.startsWith('/download/')&&url.pathname.endsWith('.exe')){
        url.searchParams.set('via',memory.src)
        a.href=url.href
      }
    }
    fetch('/v1/promotion',{method:'POST',credentials:'omit',keepalive:true,referrerPolicy:'no-referrer',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({visit})}).catch(()=>{})
  }
  window.promoVisit=()=>current()
  document.addEventListener('visibilitychange',count)
  count()
})()
