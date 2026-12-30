// Compiled only by cargo test. This WebView2 profile and every account are disposable.
(async()=>{
  if(location.origin!=='http://127.0.0.1:49373')return
  const report=text=>fetch('/__test/event',{method:'POST',body:text})
  const $=selector=>document.querySelector(selector)
  const check=(ok,label)=>{if(!ok)throw Error(label)}
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  async function wait(fn,label){
    for(let end=Date.now()+9500;Date.now()<end;){
      const result=fn()
      if(result)return result
      await pause(70)
    }
    throw Error('等待 '+label)
  }
  const find=selector=>wait(()=>$(selector),selector)
  const contains=(selector,text)=>wait(()=>$(selector)?.textContent.includes(text),selector+' '+text)
  const click=async selector=>{
    const el=await wait(()=>{const el=$(selector);return el&&!el.disabled&&!el.closest('[aria-busy=true]')&&el},selector)
    el.click()
    await Promise.resolve()
  }
  async function fill(selector,text){
    const el=await find(selector)
    el.value=text
    el.dispatchEvent(new Event('input',{bubbles:true}))
    el.dispatchEvent(new Event('change',{bubbles:true}))
  }
  const stage=sessionStorage.step||'start'
  const next=(step,selector)=>{
    sessionStorage.step=step
    return click(selector)
  }
  const finish=async()=>{
    await report('finished')
    location.replace('/__zhiban_smoke_ok')
  }
  try{
    const {login,password,mode,admin,key}=await (await fetch('/__test/session')).json()
    const local=mode==='local'
    const profile='form[data-form=completeProfile]'
    const submit=profile+' [type=submit]'
    const personal='.model-option[data-value=personal]'
    const official='.model-option[data-value=official]'
    const status=async()=>await (await fetch('/account/status')).json()
    const account=async()=>await (await fetch('/v1/state',{method:'POST',body:'{}',headers:{'Content-Type':'application/json'}})).json()
    const signIn=async(user,pass)=>{
      await find('form[data-form=login]')
      await fill('input[name=login]',user)
      await fill('input[name=password]',pass)
      await click('form[data-form=login] [type=submit]')
    }
    const ask=async expected=>{
      await find('.ft-brand')
      await click('.first-ask [data-value=privacy]')
      await find(profile+' [name=ai]')
      check($(profile+' [name=grade]').value==='6','profile not restored')
      check(!$(profile+' [name=ai]').checked,'unexpected consent')
      await click(profile+' [name=ai]')
      await click(submit)
      await wait(()=>!$('textarea[data-ft=input]')?.readOnly&&$('textarea[data-ft=input]:enabled'),'chat enabled')
      await fill('textarea[data-ft=input]','请讲一下 2 加 2 为什么等于 4')
      await click('[data-ft=send]')
      await contains('[data-ft=messages]',expected)
      await report('辅导授权、提问和回复通过')
    }
    const preview=async(plan,price)=>{
      await click('.plan-card:has(input[value='+plan+'])')
      await contains('[data-action=soloOrder]',price)
      await click('[data-action=soloOrder]')
      await contains('.payqr',price)
      await wait(()=>$('.payqr img')?.naturalWidth>0,'preview QR')
      await click('[data-preview-end]')
      await contains('.payqr','没有实际扣款')
      await click('.payqr button')
    }
    await report('进入 '+stage)
    if(stage==='start'){
      await click('#tab-register')
      await find('form[data-form=register]')
      await fill('[name=login]',login)
      await fill('[name=password]',password)
      await fill('[name=confirmPassword]',password)
      await click('form[data-form=register] [type=submit]')
      await find(profile)
      await fill(profile+' [name=grade]','6')
      for(const name of ['province','city','district']){
        await click('[data-geo='+name+']')
        await click('[role=option]')
      }
      await fill(profile+' [name=name]','小橘')
      await click(submit)
      await find('.model-switcher')
      await report('注册与完善信息通过')
      if(local){
        await click('[data-action=logout]')
        await signIn(login,'incorrect-'+crypto.randomUUID())
        await contains('#login-error','当前使用本机账号')
        check(!$('input[name=password]').value,'bad password not cleared')
        await signIn(login,password)
        await find('.model-switcher')
        await report('退出、重新登录和本机档案通过')
        await preview('month','9.90')
        await preview('year','99.00')
        check((await account()).orders.length===0,'preview made an order')
        await report('两档本机预览无订单')
        await click(personal)
        await fill('[name=key]','invalid-'+crypto.randomUUID())
        await click('.key-actions [type=submit]')
        await contains('.key-error','无效')
        check(!$('[name=key]').value,'invalid key retained')
        check(!(await status()).provider,'invalid key changed account')
        return next('configure','.key-actions a')
      }
      if(mode==='account')return next('checkout','.service-links a[href^="/account"]')
      const price=mode==='month'?'9.90':'99.00'
      await click('.plan-card:has(input[value='+mode+'])')
      await contains('[data-action=soloOrder]',price)
      check((await account()).orders.length===0,'order created without confirmation')
      await click('[data-action=soloOrder]')
      await contains('.payqr',price)
      await wait(()=>$('.payqr img')?.naturalWidth>0,'QR')
      const pending=await account()
      check(pending.orders.length===1&&pending.orders[0].status==='pending'&&!pending.period,'pending status')
      await report('订单金额与待支付状态通过')
      if(mode==='year'){
        await click('dialog .close')
        await click('[data-action=checkout]')
        await contains('.payqr',price)
      }
      check((await fetch('/__test/paid',{method:'POST'})).ok,'receipt failed')
      if(mode==='month')await click('[data-action=confirmPayment]')
      await contains('.pay-result','已开通')
      const paid=await account()
      check(paid.orders.length===1&&paid.orders[0].status==='granted'&&paid.period,'grant failed')
      await click('dialog [data-action=useOfficial]')
      await wait(()=>!$('dialog[open]')&&$('.ft-brand'),'official chat ready')
      check((await status()).provider==='official','official selection')
      await report('签名回调、去重开通与官方模型选择通过')
      await ask('官方模型测试回复')
      return finish()
    }
    if(stage==='checkout'){
      await contains('#plans .primary','9.90')
      await click('#plans .primary')
      await wait(()=>$('#payment #qr')?.naturalWidth>0,'account QR')
      await click('#payment .close')
      check((await fetch('/__test/paid',{method:'POST'})).ok,'late receipt failed')
      await contains('#plans button','继续微信付款')
      await click('#plans button')
      await contains('#payment','订阅已开通')
      check(!$('#payment #qr'),'charged order should not show a QR')
      await report('订单关闭后到账，继续付款直接显示开通')
      return next('paidAccount','#paidActivate')
    }
    if(stage==='paidAccount'){
      await find('.ft-brand')
      check((await status()).provider==='official','account official activation')
      await ask('官方模型测试回复')
      return finish()
    }
    if(stage==='configure'){
      await find('#personal:not([hidden])')
      check($('#official').hidden&&!$('[name=key]').value,'skipped tab')
      await click(official)
      await click('#plans .plan-card:has(input[value=year])')
      await click('#plans button')
      await contains('.local-qr','99.00')
      await click('#payment .close')
      await click(personal)
      await fill('[name=provider]','qwen')
      await fill('[name=key]',key)
      return next('personal','#personal .primary')
    }
    if(stage==='personal'){
      await find('.ft-brand')
      check((await status()).provider==='qwen','personal switch')
      await click('.ft-side [data-value=subscription]')
      await click(personal)
      await fill('[name=provider]','doubao')
      await fill('[name=key]','invalid-'+crypto.randomUUID())
      await click('.key-actions [type=submit]')
      await contains('.key-error','无效')
      check((await status()).provider==='qwen','invalid replacement lost active provider')
      await fill('[name=key]',key)
      await click('.key-actions [type=submit]')
      await find('.ft-brand')
      check((await status()).provider==='doubao','doubao switch')
      await report('无效 Key、跳过、千问与个人豆包切换通过')
      await ask('个人模型测试回复')
      await click('[data-action=logout]')
      await find('form[data-form=login]')
      check(!(await status()).provider,'session still enabled')
      return next('bosLogin','a[href="/bos/users"]')
    }
    if(stage==='bosLogin'){
      sessionStorage.step='bos'
      await signIn('admin',admin)
      return
    }
    if(stage==='bos'){
      await contains('.account-table',login)
      check($('[data-label=登录]').textContent.includes('2 次'),'login count')
      await fill('.lookup-form [name=login]',login)
      await click('.lookup-form [type=submit]')
      await contains('[data-directory-items]:not([aria-busy]) .account-table',login)
      await report('BOS 登录、用户查询与登录统计通过')
      window.confirm=msg=>msg.includes(login)
      await click('[data-login-control]')
      await contains('[data-login-control]','恢复登录')
      check($('[data-message]').textContent.includes('登录权限已更新'),'block not saved')
      await click('[data-login-control]')
      await contains('[data-login-control]','停用登录')
      await report('临时用户停用与恢复通过')
      return next('afterBos','[data-act=exit]')
    }
    if(stage==='afterBos'){
      await find('form[data-form=login]')
      check((await fetch('/bos/api/access',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status>=400,'operator session remained')
      await signIn(login,password)
      await find('.model-switcher')
      check(!(await status()).provider,'key leaked across logout')
      return finish()
    }
    throw Error('unexpected step')
  }catch(e){
    await report('失败 '+stage+' '+e.message+' '+location.pathname)
    location.replace('/__zhiban_smoke_ok')
  }
})()
