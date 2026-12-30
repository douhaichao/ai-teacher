import test from 'node:test'
import assert from 'node:assert/strict'
import {choices,initialRegion,matchesRegion} from '../../../frontend/web/region-options.mjs'
import {region} from '../agent/quiz-calendar.mjs'
import {setup} from './solo-fixture.mjs'
import {id} from '../db.mjs'
test('所有省市区可联动，重庆的区和县归在同一城市，地级直管市不要求街道',()=>{
  const provinces=choices(0)
  assert.equal(provinces.length,34)
  let n=0
  for(const p of provinces){
    const cities=choices(1,p.path)
    assert.ok(cities.length,p.name)
    for(const c of cities){
      const districts=choices(2,c.path)
      assert.ok(districts.length,c.name)
      for(const d of districts){
        const r={province:p.name,city:c.name,district:d.name}
        assert.ok(matchesRegion(r),d.path.join('/'))
        assert.equal(region(r).district,d.name)
        n++
      }
    }
  }
  assert.equal(n,3398)
  assert.equal(choices(1,['重庆市']).length,1)
  assert.ok(matchesRegion({province:'重庆市',city:'重庆市',district:'巫山县'}))
  assert.deepEqual(choices(2,['广东省','东莞市']).map(v=>v.name),['全市'])
})
test('同名区县区分上级，旧资料回显和拼音查询',()=>{
  assert.deepEqual(initialRegion({city:'北京',district:'通州区'}),['北京市','北京市','通州区'])
  assert.deepEqual(initialRegion({province:'旧省名',city:'旧市名',district:'旧县名'}),['旧省名','旧市名','旧县名'])
  assert.deepEqual(choices(2,[],'通州').map(x=>x.path[1]),['北京市','南通市'])
  assert.equal(choices(0,[],'CHONGQING')[0].name,'重庆市')
  assert.equal(choices(2,['北京市','北京市'],'TZQ')[0].name,'通州区')
  assert.ok(!matchesRegion({province:'上海市',city:'北京市',district:'通州区'}))
  assert.ok(!matchesRegion({province:[],city:'北京市',district:'通州区'}))
})
test('学习中心只返回本人汇总，拒绝错配，修改地区保留学校和其他账号记录',async t=>{
  const {user}=await setup(t)
  await assert.rejects(user('badplace',{province:'广东省'}),{status:422})
  const a=await user(),b=await user('peer')
  await a.pay();await b.pay()
  await a.call('agentScan',{request:id(),confirmed:true,source:'She go home.'})
  const overview={overview:true}
  const mine=await a.call('agentNotebook',overview)
  assert.deepEqual(mine,{grade:7,completed:0,practice:1,waiting:0,due:0,mastered:0})
  assert.equal((await b.call('agentNotebook',overview)).practice,0)
  await assert.rejects(b.call('agentNotebook',{...overview,student:(await a.state()).actor}),{status:403})
  const area={province:'广东省',city:'深圳市',district:'南山区',grade:7}
  await assert.rejects(a.call('agentSheetRegion',{...area,district:'通州区'}),{status:422})
  await a.call('agentSheetRegion',area)
  const q=(await a.call('agentSheetDay')).quiz
  assert.deepEqual([q.province,q.city,q.district,q.school],['广东省','深圳市','南山区','实验校'])
  assert.equal((await b.call('agentSheetDay')).quiz.district,'通州区')
})
