// A deployer must supply both the public HTTPS origin and an exact allow-list.
// Never derive a share URL from a Host or a forwarded header.
export function trustedSite(site,allow=''){
  if(!site||!allow.split(',').map(x=>x.trim()).includes(site))return null
  try{
    const u=new URL(site)
    if(u.origin!==site||u.protocol!=='https:')return null
    if(!/^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/.test(u.hostname))return null
    if(/(^|\.)(localhost|local|internal)$/.test(u.hostname))return null
    return site
  }catch{return null}
}
export function shareLinks(site,data){
  if(!site||data.guardian)return data
  if(data.binding)return {...data,link:site+'/device#device='+encodeURIComponent(data.binding)}
  if(data.ticket)return {...data,link:site+'/invite#join='+encodeURIComponent(data.ticket)}
  return data
}
