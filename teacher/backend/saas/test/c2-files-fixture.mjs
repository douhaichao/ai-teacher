import {sha,versionedObjects} from '../storage/oss.mjs'
import {fileService} from '../storage/files.mjs'
export const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(140000,1)])
export const data=(b=png,changes={})=>({source:'book1',version:'v1',purpose:'excerpt',name:'已许可的单页.png',
  page:3,bytes:b.length,sha256:sha(b),...changes})
const response=v=>({res:{headers:{'x-oss-version-id':v}}})
function fail(status){throw Object.assign(Error('synthetic provider error'),{status})}
export function virtualBucket(store){
  const state={items:new Map(),headers:[],puts:0,reads:0,acl:'private',objectAcl:'private',versioning:'Enabled',permit:true}
  const get=(k,v)=>state.items.get(k)?.get(v)||fail(404)
  const client={
    async getBucketACL(){return {acl:state.acl}},
    async getBucketVersioning(){return {versionStatus:state.versioning}},
    async getACL(k,{versionId}){get(k,versionId);return {acl:state.objectAcl}},
    async head(k){if(!state.items.has(k))fail(404);return response([...state.items.get(k).keys()].at(-1))},
    async get(k,{versionId}){
      state.reads++
      await state.onRead?.()
      const v=get(k,versionId)
      return {content:state.bad?Buffer.alloc(v.length):Buffer.from(v),...response(versionId)}
    },
    async put(k,b,opt){
      if(state.items.has(k))fail(409)
      const n=++state.puts
      if(state.interrupt===n)fail(503)
      state.headers.push(opt.headers)
      const version='v'+n
      state.items.set(k,new Map([[version,Buffer.from(b)]]))
      if(state.lost===n)fail(503)
      return response(version)
    }
  }
  const start=()=>fileService(store,versionedObjects('local',client,'test-bucket'),{partSize:65536,
    authorize:e=>state.permit&&e.source!=='no-rights'&&e.purpose!=='recording'})
  return {state,start,files:start(),transport:versionedObjects('local',client,'test-bucket')}
}
