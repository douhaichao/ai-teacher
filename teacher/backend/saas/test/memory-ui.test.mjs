import test from 'node:test'
import assert from 'node:assert/strict'
import {gradeDesk} from '../../../frontend/web/grade-desk.mjs'

test('S12 前端静态资源先更新时仍能打开旧服务的分级练习',async()=>{
  let html=''
  const view={grade:4,mode:'mix',minutes:10,topics:[],selected:[],reason:'unconfirmed',schedule:'manual'}
  const handle=gradeDesk({state:{owner:false,actor:'kid',students:[],name:'测试'},dialog:{querySelector:()=>null},
    api:async()=>view,modal:(_,body)=>{html=body},button:action=>action,esc:s=>s,grade:String,uid:()=>''})
  await handle('gradeHome')
  assert.match(html,/已经学过的知识点/)
  assert.doesNotMatch(html,/gradeMemory/)
  view.memory=[]
  await handle('gradeHome')
  assert.match(html,/gradeMemory/)
  await handle('gradeMemory')
  assert.match(html,/先请家长确认已学范围/)
  await handle('gradeBackPlan')
  assert.match(html,/gradeMode/)
})
