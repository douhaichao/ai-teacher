/* View preference stays on this device. No household information is stored. */
const themeKey='deeptutor-appearance'
function paintTheme(value){
  const dark=value==='dark'
  document.documentElement.dataset.appearance=dark?'dark':'light'
  document.querySelectorAll('[data-theme-toggle]').forEach(el=>{
    el.title=dark?'切换到浅色模式':'切换到深色模式'
    el.setAttribute('aria-label',el.title)
    el.setAttribute('aria-pressed',String(dark))
  })
}
try{paintTheme(localStorage.getItem(themeKey))}catch{paintTheme('light')}
export function themeControl(){
  const on=document.documentElement.dataset.appearance==='dark',label=on?'切换到浅色模式':'切换到深色模式'
  return `<button class="appearance" data-theme-toggle type="button" title="${label}" aria-label="${label}" aria-pressed="${on}">
    <svg class="night-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 14a9.3 9.3 0 0 1-11-11A9.4 9.4 0 1 0 21 14Z"/></svg>
    <svg class="day-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/></svg>
  </button>`
}
document.addEventListener('click',event=>{
  if(!event.target.closest('[data-theme-toggle]'))return
  const next=document.documentElement.dataset.appearance==='dark'?'light':'dark'
  paintTheme(next)
  try{localStorage.setItem(themeKey,next)}catch{}
})
window.addEventListener('storage',e=>{if(e.key===themeKey)paintTheme(e.newValue)})
