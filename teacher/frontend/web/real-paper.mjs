// Photos stay in the current tab. Only the flattened selected pixels are sent.
const svg=(paths)=>`<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
const camera=svg('<path d="M4 6.5h3l1.8-3h6.4l1.8 3h3a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.5a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="4.2"/>')
const album=svg('<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.6"/><path d="m3 16 4-4 4 4 5-6 5 6"/>')
export const photoButton=`<button type="button" class="soft ft-photo" data-action="scanPaper" aria-label="拍题批改">${camera}拍题</button>`
const clip=(v,a,b)=>Math.min(b,Math.max(a,v))
const full=()=>[0,0,1,1]
const pct=n=>n*100+'%'
const frame=(el,[x,y,r,b])=>Object.assign(el.style,{left:pct(x),top:pct(y),width:pct(r-x),height:pct(b-y)})
function cropper(area,onChange){
  const rect=area.querySelector('.rp-frame')
  let bounds=full(),drag=null
  function update(next){
    bounds=next
    area.classList.toggle('rp-chosen',!next.every((n,i)=>n===full()[i]))
    frame(rect,next);onChange(bounds)
  }
  function position(e){
    const b=area.getBoundingClientRect()
    return [clip((e.clientX-b.left)/b.width,0,1),clip((e.clientY-b.top)/b.height,0,1)]
  }
  area.onpointerdown=e=>{
    if(e.button!==0||drag||area.inert)return
    e.preventDefault()
    const [x,y]=position(e)
    const mode=e.target.dataset.corner||(area.classList.contains('rp-chosen')&&e.target===rect?'move':'draw')
    drag={mode,x,y,bounds,id:e.pointerId}
    area.setPointerCapture(e.pointerId)
  }
  area.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return
    const [x,y]=position(e),{mode,x:a,y:b,bounds:[l,t,r,d]}=drag
    if(mode==='draw'){
      if(Math.abs(x-a)<.02||Math.abs(y-b)<.02)return
      update([Math.min(x,a),Math.min(y,b),Math.max(x,a),Math.max(y,b)])
    }else if(mode==='move'){
      const dx=clip(x-a,-l,1-r),dy=clip(y-b,-t,1-d)
      update([l+dx,t+dy,r+dx,d+dy])
    }else{
      const left=mode.includes('w'),top=mode.includes('n')
      update([left?clip(x,0,r-.02):l,top?clip(y,0,d-.02):t,left?r:clip(x,l+.02,1),top?d:clip(y,t+.02,1)])
    }
  }
  area.onlostpointercapture=area.onpointerup=area.onpointercancel=e=>{if(drag?.id===e.pointerId)drag=null}
  area.onkeydown=e=>{
    if(e.key==='Home'){e.preventDefault();update(full());return}
    if(!e.key.startsWith('Arrow'))return
    e.preventDefault()
    const horizontal=['ArrowRight','ArrowLeft'].includes(e.key)
    const i=(e.shiftKey?2:0)+(horizontal?0:1),n=[...bounds]
    n[i]=clip(n[i]+(['ArrowRight','ArrowDown'].includes(e.key)?.02:-.02),i>=2?n[i-2]+.03:0,i<2?n[i+2]-.03:1)
    update(n)
  }
  return {reset:()=>{drag=null;update(full())},read:()=>bounds}
}
function extract(canvas,bounds){
  const [l,t,r,b]=bounds
  const left=Math.ceil(canvas.width*l),top=Math.ceil(canvas.height*t)
  const out=document.createElement('canvas')
  out.width=Math.max(1,Math.floor(canvas.width*r)-left)
  out.height=Math.max(1,Math.floor(canvas.height*b)-top)
  out.getContext('2d').drawImage(canvas,-left,-top)
  return out
}
// Decode locally. Only the confirmed canvas passes through the image relay.
function waitFrame(video,event,start){
  return new Promise((ok,fail)=>{
    const timeout=setTimeout(error,12000)
    function clean(){
      clearTimeout(timeout)
      video.removeEventListener(event,done)
      video.removeEventListener('error',error)
    }
    function done(){clean();ok()}
    function error(){clean();fail(Error('无法读取此视频，请换用本机支持的 MP4 或 WebM。'))}
    video.addEventListener(event,done)
    video.addEventListener('error',error)
    try{start()}catch{error()}
  })
}
function contact(frames){
  if(frames.length===1)return frames[0].page
  const cols=frames.length===2&&frames[0].page.width>frames[0].page.height?1:2
  const rows=Math.ceil(frames.length/cols)
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
  const w=Math.min(2000/cols,Math.max(...frames.map(x=>x.page.width)))
  const h=Math.min(2000/rows,Math.max(...frames.map(x=>x.page.height)))
  canvas.width=cols*w;canvas.height=rows*h
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)
  frames.forEach(({page},i)=>{
    const scale=Math.min((w-8)/page.width,(h-8)/page.height,1)
    const a=page.width*scale,b=page.height*scale
    ctx.drawImage(page,(i%cols)*w+(w-a)/2,Math.floor(i/cols)*h+(h-b)/2,a,b)
  })
  return canvas
}
export function paperDialog({s,api,esc,uid,modal,dialog,button,coach,close,file,source,intent}){
  if(!s.agent?.scans){
    modal('拍题答疑',`<p>拍题功能尚未开启。请检查个人中心的拍题设置。</p>
      ${button('close','知道了','primary')}`)
    return
  }
  modal(source?'核对作业内容':'拍题答疑','<div class="rp"></div>',true)
  dialog.classList.add('rp-dialog')
  const box=dialog.querySelector('.rp'),find=k=>box.querySelector('[data-rp="'+k+'"]')
  const pick=(key,label,icon)=>`<label class="rp-file">${icon}${label}<input data-rp="${key}" type="file" accept="${key==='video'?'video/*':'image/*'}" ${key==='camera'?'capture="environment"':''}></label>`
  box.innerHTML=`
    ${source?`<p class="rp-text">${esc(source)}</p>`:`<div class="rp-welcome" data-rp="welcome">
      <h3>拍一道题，或整页作业</h3><p>写过的题帮你批改，空着的题带你想第一步。</p></div>
      <div class="rp-row" data-rp="files">${pick('camera','拍照',camera)+pick('file','从相册选择',album)}
        ${s.device?pick('video','视频识别',svg('<rect x="3" y="5" width="13" height="14" rx="3"/><path d="m16 10 5-3v10l-5-3"/>')):''}</div>
      <div data-rp="clip" class="rp-video" hidden>
        <div class="rp-tools"><b>选取画面</b><output data-rp="stamp"></output></div>
        <input type="range" min="0" step="0.01" value="0" data-rp="timeline" aria-label="视频时间点">
        <div class="flex"><button class="soft" type="button" data-rp="sample">自动取 3 帧</button>
        <button class="outline" type="button" data-rp="add">加入当前选区</button></div>
        <small>拖动进度条选画面，可框选后加入，最多 4 个。点击缩略图移除。仅发送本机合成的图片，不上传视频和声音。</small>
        <div data-rp="chosen" class="rp-tray"></div>
      </div>
      <div data-rp="pic" hidden>
        <div class="rp-tools"><b data-rp="scope">整张识别</b><button type="button" class="text" data-rp="reset">恢复整张</button>
          <button type="button" class="text" data-rp="rotate">旋转</button></div>
        <div class="rp-view"><div class="rp-area" data-rp="area" tabindex="0" role="group" aria-label="拖动框选范围。方向键调整左上角，按住 Shift 调整右下角，Home 恢复整张">
          <canvas data-rp="preview" aria-label="作业图片"></canvas><div class="rp-frame">${['nw','ne','se','sw'].map(k=>`<i data-corner="${k}"></i>`).join('')}</div>
        </div></div>
        <p class="rp-help">拖动框选要看的部分，拉四角调整。只发送框内内容。</p>
      </div>`}
    <div class="rp-send"><small>${source?'请先核对文字并去掉个人信息。':'请遮住姓名、学校和考号。每张最多 20 题。'}确认后发给豆包，${s.modelAccess?.mode==='personal'?'识别、出题和验题由你的方舟账号付费。':s.solo?'识别及缺题时自动出题和验题共用月卡 AI 额度，不额外扣款。':'可能产生费用。'}原图不存入题库。</small>
      <p data-rp="notice" role="status"></p>
      <button type="button" class="primary" data-rp="send" ${source?'':'hidden'}>确认发送给豆包</button></div>`
  const note=t=>{if(box.isConnected&&find('notice'))find('notice').textContent=t}
  let image=null,angle=0,seq=0,busy=false,loading=false
  const canvas=find('preview'),area=find('area'),send=find('send')
  const crop=area&&cropper(area,()=>{
    const inside=area.classList.contains('rp-chosen')
    find('scope').textContent=inside?'已框选':'整张识别'
    find('reset').hidden=!inside
    send.textContent=inside?'确认发送选区给豆包':'确认发送整张给豆包'
    if(video)refreshFrames()
    note('')
  })
  let video,url,frames=[]
  function resetVideo(){
    if(video){video.removeAttribute('src');video.load();URL.revokeObjectURL(url)}
    video=null;frames=[]
    if(find('clip')){find('clip').hidden=true;find('chosen').replaceChildren()}
  }
  function refreshFrames(){
    const tray=find('chosen')
    tray.replaceChildren()
    frames.forEach(({page,time},i)=>{
      const remove=document.createElement('button')
      remove.type='button';remove.className='outline'
      remove.append(page,time.toFixed(1)+' 秒 ×')
      remove.setAttribute('aria-label','移除第 '+(i+1)+' 个选区')
      remove.onclick=()=>{if(!busy&&!loading){frames.splice(i,1);refreshFrames()}}
      tray.append(remove)
    })
    find('add').disabled=frames.length>=4
    send.textContent=frames.length?'只发送已选的 '+frames.length+' 个选区给豆包':'确认发送当前画面给豆包'
    note('')
  }
  async function seek(t){
    if(!video)return
    if(Math.abs(t-video.currentTime)>.001)await waitFrame(video,'seeked',()=>{video.currentTime=t})
    if(!video)return
    find('stamp').textContent=video.currentTime.toFixed(1)+' / '+video.duration.toFixed(1)+' 秒'
    find('timeline').value=video.currentTime
    draw()
  }
  function addFrame(){
    if(!video||frames.length>=4)return
    const page=extract(canvas,crop.read())
    if(Math.min(page.width,page.height)<64)throw Error('请扩大选区。')
    if(frames.some(x=>x.time===video.currentTime&&x.bounds===crop.read().join()))throw Error('这个选区已加入。')
    frames.push({page,time:video.currentTime,bounds:crop.read().join()})
    refreshFrames()
  }
  async function videoAction(action){
    if(!video||busy||loading)return
    const clip=video
    loading=true;send.disabled=true;area.inert=true
    find('timeline').disabled=true
    try{
      if(action==='add')addFrame()
      else if(action==='sample'){
        if(frames.length)return note('请先移除已选画面，再自动取帧。')
        for(const n of [.12,.5,.88]){
          await seek(n*clip.duration)
          if(video!==clip||!box.isConnected)return
          addFrame()
        }
      }else await seek(Number(find('timeline').value))
    }catch(e){if(video===clip)note(e.message)}
    finally{
      if(video===clip){
        loading=false;area.inert=false;send.disabled=false;find('timeline').disabled=false
      }
    }
  }
  function draw(){
    const w=angle%2?image.height:image.width,h=angle%2?image.width:image.height
    const scale=Math.min(1,2000/Math.max(w,h))
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
    const g=canvas.getContext('2d')
    g.fillStyle='#fff';g.fillRect(0,0,canvas.width,canvas.height)
    g.translate(canvas.width/2,canvas.height/2);g.rotate(angle*Math.PI/2);g.scale(scale,scale)
    g.drawImage(image,-image.width/2,-image.height/2)
    find('welcome').hidden=true;find('pic').hidden=false;send.hidden=false
    area.style.width=`min(100%, ${(43*w/h).toFixed(2)}vh)`
    box.classList.add('rp-ready');crop.reset()
    dialog.scrollTop=0
  }
  async function select(f){
    if(!f||busy||loading)return
    const id=++seq
    image?.close?.();image=null;resetVideo()
    find('pic').hidden=true;find('welcome').hidden=false;send.hidden=true
    canvas.width=canvas.height=0;box.classList.remove('rp-ready')
    loading=true;send.disabled=true;note('正在本机打开图片…')
    try{
      if(s.device&&f.type.startsWith('video/')){
        if(f.size>256*1024*1024)throw Error('视频超过 256 MB，请先剪短。')
        note('正在本机读取视频…')
        const clip=video=document.createElement('video')
        clip.muted=true;clip.playsInline=true;clip.preload='auto'
        url=URL.createObjectURL(f)
        await waitFrame(clip,'loadeddata',()=>{clip.src=url})
        if(id!==seq||!box.isConnected)return
        if(!Number.isFinite(clip.duration)||clip.duration<=0||Math.min(clip.videoWidth,clip.videoHeight)<64)
          throw Error('请换一个清晰且有时长的视频文件。')
        clip.width=clip.videoWidth;clip.height=clip.videoHeight
        image=clip;angle=0;find('clip').hidden=false
        find('timeline').max=Math.max(0,clip.duration-.02)
        await seek(0)
        return
      }
      if(!f.type.startsWith('image/')||f.size>18000000)throw Error()
      const bitmap=await createImageBitmap(f)
      if(id!==seq||!box.isConnected){bitmap.close();return}
      if(bitmap.height*bitmap.width>50000000||Math.min(bitmap.width,bitmap.height)<64){bitmap.close();throw Error()}
      image=bitmap;angle=0
      draw()
    }catch(e){if(id===seq){resetVideo();image=null;note(f.type.startsWith('video/')?e.message:'图片没有打开，请换一张清晰的 JPG 或 PNG。')}}
    finally{if(id===seq){loading=false;send.disabled=false}}
  }
  if(!source){
    find('timeline').onchange=()=>videoAction('seek')
    for(const action of ['sample','add'])find(action).onclick=()=>videoAction(action)
    for(const name of (s.device?['file','camera','video']:['file','camera']))find(name).onchange=e=>{select(e.target.files[0]);e.target.value=''}
    box.onpaste=e=>{if(e.clipboardData?.files?.length){e.preventDefault();select(e.clipboardData.files[0])}}
    find('rotate').onclick=()=>{if(loading||busy)return;angle=(angle+1)%4;draw()}
    find('reset').onclick=crop.reset
    if(file)select(file)
  }
  dialog.addEventListener('close',()=>{seq++;image?.close?.();image=null;resetVideo()},{once:true})
  send.onclick=async()=>{
    if(busy||loading||!box.isConnected)return
    const data={request:uid(),grade:s.grade,confirmed:true}
    let page=null
    if(image){
      page=frames.length?contact(frames):extract(canvas,crop.read())
      if(video)data.frames=frames.length?frames.map(x=>x.time):[video.currentTime]
      if(Math.min(page.width,page.height)<64)return note('请扩大选区，保留完整题目和作答。')
      data.image=page.toDataURL('image/jpeg',.9).split(',')[1]
      if(data.image.length>2400000)data.image=page.toDataURL('image/jpeg',.72).split(',')[1]
      if(data.image.length>2400000)return note('图片过大，请框选一部分再发。')
    }else if(source)data.source=source
    else return
    busy=true
    const fields=box.querySelectorAll('button,input,select')
    fields.forEach(f=>f.disabled=true)
    if(area)area.inert=true
    note('正在识别学科，逐题核对作答…')
    try{
      const result=await api('agentScan',data)
      if(!box.isConnected)return
      const rows=result.records.map(v=>({...v,status:v.ruling?.verdict??v.status}))
      const view={rows,page,request:result.request||data.request,reused:result.reused,source:source||intent}
      image?.close?.();image=null;resetVideo()
      if(coach){
        close()
        coach.show(view)
      }else{
        renderPaper(box,view,{esc})
        dialog.scrollTop=0
      }
    }catch(e){
      note(e.message||'本次未完成，请重新确认后再试。')
      fields.forEach(f=>f.disabled=false)
      if(area)area.inert=false
    }finally{busy=false}
  }
}

export function renderPaper(host,{rows,page,request,reused},{esc,select}){
  const badges={miss:'已收错题',pass:'答对了',pending:'待核对',guide:'先想一想'}
  const count=k=>rows.filter(v=>v.status===k).length
  const wrong=count('miss'),guides=count('guide'),pending=count('pending')
  const first=['miss','guide','pending','pass'].map(k=>rows.findIndex(v=>v.status===k)).find(i=>i>=0)
  const head=guides===rows.length?'我们一起想一想':`已看完 ${rows.length} 道题`
  host.innerHTML=`<div class="rp-result"><div class="rp-head"><h3>${head}</h3>${reused?'<small>已复用上次结果</small>':''}</div>
    <div class="rp-stat">${['miss','pass','pending','guide'].filter(k=>count(k)).map(k=>`<span class="rp-${k}">${({miss:'错题',pass:'正确',pending:'待核对',guide:'未作答'})[k]} ${count(k)}</span>`).join('')}</div>
    ${page?'<div class="rp-view"><div class="rp-marked"></div></div>':''}
    ${wrong?'<small>错题已收好。点'+(page&&rows.some(v=>v.status==='miss'&&v.box)?'红圈或':'')+'下方题号看讲解，已收录的题不会重复计错。</small>':''}
    ${page&&rows.some(v=>v.status==='miss'&&!v.box)?'<small>部分错题没有定位到图片上，请按题号核对。</small>':''}
    ${pending?'<small>有些题还需要核对，暂不计错。</small>':''}
    ${rows.length>=20?'<small>本页已到 20 题上限，如有遗漏请框选剩余部分。</small>':''}
    ${rows.map((v,i)=>`<details data-paper-index="${i}" ${i===first?'open':''}><summary><b>${esc(v.no)} · ${esc(v.subject)}</b>
       <span>${esc(v.name)}</span><em class="rp-${v.status}">${v.duplicate?'已有记录':badges[v.status]}</em></summary>
       <p>${esc(v.prompt)}</p>
       ${v.answer?'<p>原答　'+esc(v.answer)+'</p>':''}
       ${v.key&&v.status!=='guide'&&v.status!=='pass'?'<p>参考　'+esc(v.key)+'</p>':''}
       ${v.why?'<p>'+esc(v.why)+'</p>':''}
       ${v.proof&&v.status!=='guide'?'<small>'+esc(v.proof)+'</small>':''}
       ${v.example?'<p class="rp-example">举个例子　'+esc(v.example)+'</p>':''}
       ${v.unknown&&v.status==='miss'?'<small>已保留原题。复习时如需补题，会先验题，再安排练习。</small>':''}
       ${select?`<button type="button" class="soft" data-rp="ask${i}">继续问这道题</button>`:''}</details>`).join('')}
    <button type="button" class="text" data-action="nav" data-value="memory">打开错题本</button></div>`
  const marked=host.querySelector('.rp-marked')
  if(page){
    marked.style.width=`min(100%, ${(48*page.width/page.height).toFixed(2)}vh)`
    page.setAttribute('aria-label','批改后的作业')
    marked.append(page)
  }
  const details=[...host.querySelectorAll('[data-paper-index]')]
  const choose=i=>select?.({scan:request,index:i,no:rows[i].no})
  rows.forEach((v,i)=>{
    const entry=details[i]
    if(marked&&v.status==='miss'&&Array.isArray(v.box)&&v.box.length===4){
      const ring=document.createElement('button')
      ring.type='button';ring.className='rp-ring';ring.dataset.rp='ring'+i
      ring.setAttribute('aria-label','第'+v.no+'题有误，查看讲解')
      ring.dataset.number=v.no
      const [l,t,r,b]=v.box.map(n=>clip(n/1000,0,1))
      frame(ring,[Math.max(0,l-.012),Math.max(0,t-.009),Math.min(1,r+.012),Math.min(1,b+.009)])
      marked.append(ring)
      ring.onclick=()=>{entry.open=true;choose(i);entry.scrollIntoView({block:'nearest'})}
    }
    if(select){
      entry.ontoggle=()=>{if(entry.open&&host.isConnected)choose(i)}
      entry.querySelector('button').onclick=()=>{select({scan:request,index:i,no:v.no},true)}
    }
  })
  if(first!==undefined)choose(first)
}
