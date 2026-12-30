import {levels,choices,exact,initialRegion} from './region-options.mjs'

const labels=['省份 / 直辖市','城市','区 / 县']
let counter=0,active
const fields=root=>levels.map(k=>root.querySelector('[data-geo="'+k+'"]'))
const parents=(root,index)=>fields(root).slice(0,index).map(el=>el.dataset.picked||'')
export function regionFields(p,esc,attribute='name'){
  return initialRegion(p).map((value,i)=>{
    const id='geo-'+(++counter),label=labels[i]
    return '<label class="geo-label">'+label+'<span class="geo-input">'+
      '<input '+attribute+'="'+levels[i]+'" data-geo="'+levels[i]+'" required autocomplete="off" maxlength="56" '+
      'role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="'+id+'" '+
      'placeholder="'+(i===0?'搜索省份或拼音':i===1?'搜索城市':'搜索区县')+'" value="'+esc(value)+'" data-picked="'+esc(value)+'">'+
      '<span aria-hidden="true"></span></span></label>'
  }).join('')
}
function close(){
  if(!active)return
  const {input,box,observer}=active
  active=null
  observer.disconnect()
  input.setAttribute('aria-expanded','false')
  input.removeAttribute('aria-activedescendant')
  box.remove()
}
function set(el,value){
  el.value=value
  el.dataset.picked=value
  el.setCustomValidity('')
  el.removeAttribute('aria-invalid')
}
function choose(input,row){
  const root=input.closest('[data-areas]'),inputs=fields(root)
  const last=row.path.length-1
  const changed=row.path.some((value,i)=>inputs[i].dataset.picked!==value)
  row.path.forEach((value,i)=>set(inputs[i],value))
  if(changed){
    for(let i=last+1;i<3;i++){
      const options=choices(i,parents(root,i))
      const single=options.length===1&&!!inputs[i-1].value
      set(inputs[i],single?options[0].name:'')
    }
  }
  if(active?.input===input)close()
}
function settle(input){
  const root=input.closest('[data-areas]'),i=levels.indexOf(input.dataset.geo)
  if(input.value===input.dataset.picked){
    input.setCustomValidity('')
    input.removeAttribute('aria-invalid')
    return
  }
  const row=exact(i,parents(root,i),input.value)
  if(row)choose(input,row)
  else if(!input.value){
    for(const el of fields(root).slice(i))set(el,'')
  }else{
    input.setCustomValidity('请选择列表中的'+labels[i]+'，重名地区请核对上一级。')
    input.setAttribute('aria-invalid','true')
  }
}
export function readRegion(root){
  const group=root.matches('[data-areas]')?root:root.querySelector('[data-areas]')
  const inputs=fields(group)
  for(const input of inputs){
    settle(input)
    if(!input.reportValidity())return null
  }
  return Object.fromEntries(inputs.map(el=>[el.dataset.geo,el.value]))
}
function position(){
  if(!active)return
  const {box,input}=active
  if(!input.isConnected||!input.getClientRects().length)return close()
  const r=input.getBoundingClientRect(),v=window.visualViewport
  const left=v?.offsetLeft||0,top=v?.offsetTop||0
  const width=v?.width||innerWidth,bottom=top+(v?.height||innerHeight)
  const w=Math.min(Math.max(r.width,236),width-20)
  const above=r.top-top>bottom-r.bottom&&bottom-r.bottom<200
  box.style.width=w+'px'
  box.style.maxHeight=Math.max(60,Math.min(270,(above?r.top-top:bottom-r.bottom)-14))+'px'
  box.style.left=Math.max(left+10,Math.min(r.left,left+width-w-10))+'px'
  box.style.top=(above?r.top-5-box.offsetHeight:r.bottom+5)+'px'
}
function highlight(index){
  const {box,input,rows}=active
  if(!rows.length)return
  const next=Math.max(0,Math.min(rows.length-1,index))
  box.children[active.index]?.setAttribute('aria-selected','false')
  active.index=next
  const option=box.children[next]
  option.setAttribute('aria-selected','true')
  input.setAttribute('aria-activedescendant',option.id)
  if(option.offsetTop<box.scrollTop)box.scrollTop=option.offsetTop
  else if(option.offsetTop+option.offsetHeight>box.scrollTop+box.clientHeight)box.scrollTop=option.offsetTop+option.offsetHeight-box.clientHeight
}
function show(input,filter=false){
  const root=input.closest('[data-areas]'),level=levels.indexOf(input.dataset.geo)
  if(active?.input!==input){
    close()
    const box=document.createElement('div')
    box.className='geo-list'
    box.id=input.getAttribute('aria-controls')
    box.setAttribute('role','listbox')
    box.setAttribute('aria-label',labels[level])
    if(box.showPopover)box.popover='manual'
    root.append(box)
    box.showPopover?.()
    input.setAttribute('aria-expanded','true')
    const observer=new ResizeObserver(position)
    observer.observe(input)
    active={input,box,observer}
    box.addEventListener('mousedown',e=>e.preventDefault())
    box.addEventListener('click',e=>{
      const item=e.target.closest('[role=option]')
      if(!item||active?.box!==box)return
      choose(input,active.rows[Number(item.dataset.index)])
    })
  }
  const {box}=active,scope=parents(root,level)
  const query=filter?input.value:''
  const all=choices(level,scope,query)
  const global=scope.some(x=>!x)
  const rows=global?all.slice(0,60):all
  active.rows=rows
  active.index=-1
  input.removeAttribute('aria-activedescendant')
  box.replaceChildren()
  for(const [i,row] of rows.entries()){
    const option=document.createElement('div')
    option.setAttribute('role','option')
    option.id=box.id+'-'+i
    option.dataset.index=i
    option.textContent=row.name
    if(global){
      const path=document.createElement('small')
      path.textContent=[...new Set(row.path.slice(0,-1))].join(' · ')
      option.append(path)
    }
    box.append(option)
  }
  if(!rows.length||all.length>rows.length){
    const hint=document.createElement('div')
    hint.className='geo-note'
    hint.setAttribute('role','status')
    hint.textContent=rows.length?'输入名称或拼音缩小范围':'没有匹配结果，请修改关键词或上级地区'
    box.append(hint)
  }
  box.scrollTop=0
  position()
  const selected=rows.findIndex(x=>x.name===input.value)
  if(selected>=0||query&&rows.length===1)highlight(Math.max(0,selected))
}
export function watchRegions(){
  const geo=el=>el?.matches?.('input[data-geo]')
  document.addEventListener('focusin',e=>{
    if(!geo(e.target))return
    show(e.target)
    e.target.select()
  })
  document.addEventListener('click',e=>{
    if(geo(e.target)&&active?.input!==e.target)show(e.target)
  })
  document.addEventListener('input',e=>{
    if(!geo(e.target))return
    e.target.setCustomValidity('')
    e.target.removeAttribute('aria-invalid')
    show(e.target,true)
  })
  document.addEventListener('focusout',e=>{
    if(!geo(e.target))return
    if(active?.input===e.target)close()
    if(e.target.isConnected)settle(e.target)
  })
  document.addEventListener('keydown',e=>{
    const input=e.target
    if(!geo(input)||e.isComposing||e.keyCode===229)return
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault()
      if(active?.input!==input)show(input)
      highlight(active.index+(e.key==='ArrowDown'?1:-1))
    }else if(active?.input===input&&e.key==='Enter'){
      e.preventDefault()
      const row=active.rows[Math.max(0,active.index)]
      if(row)choose(input,row)
    }else if(active?.input===input&&e.key==='Escape'){
      e.preventDefault();e.stopPropagation()
      set(input,input.dataset.picked)
      close()
    }
  },true)
  document.addEventListener('submit',e=>{
    if(e.target.querySelector('[data-areas]')&&!readRegion(e.target)){e.preventDefault();e.stopImmediatePropagation()}
  },true)
  document.addEventListener('scroll',e=>{if(active&&e.target!==active.box)position()},true)
  window.addEventListener('resize',position)
  window.visualViewport?.addEventListener('resize',position)
  window.visualViewport?.addEventListener('scroll',position)
}
