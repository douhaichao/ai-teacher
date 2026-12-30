import test from 'node:test'
import assert from 'node:assert/strict'
import {validateChange,enforceQuota,quotaStore,quotaConnection} from '../cloud/reason-quota.mjs'

const change={action:'update',mode:'family',revision:1,confirmed:true,dailyFen:null,cycleFen:null}
const limited={...change,mode:'limited',dailyFen:3,cycleFen:50}
test('追问规则按分校验，只允许平台范围的完整变更',()=>{
  for(const b of [change,limited,{...change,mode:'paused'}])validateChange(b)
  for(const patch of [{revision:0},{student:'x'},{dailyFen:4.1},{dailyFen:0},{dailyFen:51},{cycleFen:401},{confirmed:false},{mode:'paused'},{mode:'family'}])
    assert.throws(()=>validateChange({...limited,...patch}),{status:422})
})
test('无个人限额、关闭、按天或周期截断以及规则服务离线',async()=>{
  const use={today:290000,used:4990000}
  enforceQuota(change,use,900000)
  enforceQuota(limited,use,10000)
  for(const input of [use,{...use,today:0},{...use,used:290000}])
    assert.throws(()=>enforceQuota(limited,input,10001),{status:429})
  assert.throws(()=>enforceQuota({...change,mode:'paused'},use,1),{status:403})
  assert.throws(()=>enforceQuota(null,use,1),{status:503})
  await assert.rejects(quotaConnection({DT_CLOUD_CONFIG:'must-not-fall-back'}),{status:503})
  await assert.rejects(quotaStore(async()=>{throw Error('private')}).read(),{status:503,message:'运营追问规则暂不可用'})
})
