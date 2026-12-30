/** Real Tauri + WebView2 and a disposable account database. All requests stay on loopback. */
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {randomBytes,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {createServer,request} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'

process.env.TEACHER_ORIGIN='https://zhiban.test'
process.env.TEACHER_PAYMENT_URL='https://merchant.test/create'
const {gateway}=await import('../../gateway.mjs')
const {makeOperator}=await import('../../bos/server/auth.mjs')
const {site,signature,verify}=await import('../../backend/saas/live/payments.mjs')
const host='127.0.0.1',port=49373,local='http://'+host+':'+port
const answer=reply=>({choices:[{message:{role:'assistant',content:JSON.stringify({reply})}}],
  usage:{prompt_tokens:36,completion_tokens:8}})
async function listen(server,port=0){
  server.listen(port,host)
  await once(server,'listening')
  return server.address().port
}

let executable
async function buildTest(){
  const build=spawn('cargo',['test','--locked','--no-run','--bin','zhiban-desktop','--message-format=json'],{
    cwd:new URL('../',import.meta.url),windowsHide:true,stdio:['ignore','pipe','inherit']})
  let output=''
  build.stdout.on('data',s=>output+=s)
  const [code]=await once(build,'close')
  assert.equal(code,0)
  const path=output.trim().split('\n').map(line=>JSON.parse(line)).find(x=>x.profile?.test&&x.executable)?.executable
  assert.ok(path)
  return path
}

for(const mode of ['local','month','year','account']){
  test('WebView2 · '+mode,{skip:process.platform!=='win32'},async t=>{
    const live=mode!=='local'
    const origin=live?site:local
    const dir=await mkdtemp(join(tmpdir(),'zhiban-webview-'))
    const operatorFile=join(dir,'bos.json')
    const admin=randomUUID(),password=randomUUID(),key=randomUUID()
    const login='learner'+randomBytes(5).toString('hex')
    const secret=randomBytes(32).toString('hex')
    const signed=(action,body)=>{
      const time=String(Math.floor(Date.now()/1000))
      return {'x-dt-time':time,'x-dt-signature':signature(secret,action,time,body)}
    }
    await writeFile(operatorFile,JSON.stringify({enabled:true,operators:[await makeOperator('admin',admin,true)]}))
    const orders=[],calls=[],events=[],http=[]
    let done=false
    const send=async(_,options)=>{
      verify(secret,'create',Object.fromEntries(new Headers(options.headers)),options.body,Date.now())
      const {trade,amount}=JSON.parse(options.body)
      orders.push({trade,amount})
      const body=JSON.stringify({trade,amount,qr:'https://api.xunhupay.com/test-only.png'})
      return new Response(body,{headers:signed('qr',body)})
    }
    const g=await gateway({origin,operatorFile,bridge:randomUUID(),master:randomBytes(32),
      publicSite:live?{origin,secret,send,profiles:true,operatorFile}:null,
      official:async body=>{calls.push('official:'+body.model);return answer('官方模型测试回复')},
      sendPersonal:async(row,body)=>{
        if(row.key!==key)throw Object.assign(Error('个人 API Key 无效或已过期。'),{personalStatus:422})
        calls.push(row.provider+(body.messages?.at(-1)?.content==='Reply OK'?':verify':':chat'))
        return answer('个人模型测试回复')
      }})
    const gatewayPort=await listen(g.server)
    async function callback(){
      assert.equal(orders.length,1)
      const body=JSON.stringify({...orders[0],status:'OD',currency:'CNY',txn:randomUUID(),event:randomUUID()})
      for(let i=0;i<2;i++){
        const req=request({hostname:host,port:gatewayPort,path:'/internal/deeptutor/paid',method:'POST',
          headers:{host:new URL(origin).host,'content-type':'application/json',...signed('paid',body)}})
        req.end(body)
        const [r]=await once(req,'response')
        r.resume()
        assert.equal(r.statusCode,200)
      }
    }
    // Exercise the public site's real order and receipt handlers behind an in-process test proxy.
    // Never resolve the merchant QR URL in WebView2.
    const proxy=createServer(async(req,res)=>{
      try{
        assert.equal(req.headers.host,new URL(local).host)
        if(req.headers.origin)assert.equal(req.headers.origin,local)
        const path=new URL(req.url,local).pathname
        if(path==='/__test/session')return res.end(JSON.stringify({mode,login,password,admin,key}))
        if(path==='/__test/paid'&&live&&req.method==='POST'){
          await callback()
          return res.end('ok')
        }
        if(path==='/__test/event'&&req.method==='POST'){
          let text=''
          for await(const chunk of req)text+=chunk
          const event=text.slice(0,280)
          events.push(event)
          console.log(mode+': '+event)
          if(event==='finished')done=true
          return res.end('ok')
        }
        const headers={...req.headers,host:new URL(origin).host,'x-real-ip':'127.0.0.1'}
        if(headers.origin)headers.origin=origin
        const forward=request({hostname:host,port:gatewayPort,path:req.url,headers,method:req.method})
        req.pipe(forward)
        const [up]=await once(forward,'response')
        if(path.startsWith('/v1/')||path.startsWith('/bos/api/')||path.startsWith('/account/'))
          http.push(path+' '+up.statusCode)
        const chunks=[]
        for await(const chunk of up)chunks.push(chunk)
        let response=Buffer.concat(chunks)
        if(path==='/v1/checkout'&&up.statusCode===200){
          response=Buffer.from(JSON.stringify({...JSON.parse(response),qr:'/account/preview.svg'}))

        }
        delete up.headers['transfer-encoding']
        delete up.headers['connection']
        up.headers['content-length']=response.length
        res.writeHead(up.statusCode,up.headers)
        res.end(response)
      }catch(e){
        events.push('test proxy: '+e.message.slice(0,110))
        res.writeHead(500).end()
      }
    })
    t.after(async()=>{
      proxy.close();proxy.closeAllConnections()
      await g.close()
      await rm(dir,{recursive:true})
    })
    await listen(proxy,port)
    executable??=await buildTest()
    const run=spawn(executable,['webview_flow','--ignored','--exact'],{
      cwd:new URL('../',import.meta.url),windowsHide:true,
      env:{...process.env,ZHIBAN_TEST_GATEWAY:'fixture'}})
    let log=''
    run.stdout.on('data',s=>log+=s)
    run.stderr.on('data',s=>log+=s)
    const [code]=await once(run,'close')
    assert.ok(done && code===0,[events.join(' | '),http.slice(-18).join(', '),log.slice(-990)].join('\n'))
    assert.equal(http.filter(x=>x==='/v1/order 200').length,live?1:0)
    assert.deepEqual(orders.map(o=>o.amount),live?[mode==='year'?9900:990]:[])
    if(live)assert.ok(calls.includes('official:doubao-seed-2-0-mini-260428'),calls.join(' '))
    else {
      assert.ok(calls.includes('qwen:verify')&&calls.includes('doubao:verify')&&calls.includes('doubao:chat'),calls.join(' '))
      assert.ok(http.includes('/bos/api/gift 200'))
      assert.equal(http.filter(x=>x==='/bos/api/loginControl 200').length,2)
    }
  })
}
