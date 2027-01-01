// Compare unpacked members to the same published package. No extraction or execution.
import {inflateRawSync,crc32} from 'node:zlib'
import {need} from './policy.mjs'
const decode=b=>new TextDecoder('utf8',{fatal:true}).decode(b)
function members(b){
  const u16=i=>b.readUInt16LE(i),u32=i=>b.readUInt32LE(i)
  const end=b.length-22, start=u32(end+16),count=u16(end+10)
  need(end>=0&&u32(end)===0x06054b50&&!u16(end+20)&&!u32(end+4)&&
    u16(end+8)===count&&count>0&&count<=256&&start+u32(end+12)===end,'zip-directory')
  let i=start,total=0
  const entries=new Map(),ranges=[]
  for(let n=0;n<count;n++){
    const off=u32(i+42),flags=u16(i+8),method=u16(i+10),packed=u32(i+20),size=u32(i+24)
    const len=u16(i+28),extra=u16(i+30),comment=u16(i+32)
    need(u32(i)===0x02014b50&&u32(off)===0x04034b50&&!(flags&~0x806)&&
      [0,8].includes(method)&&!comment&&!extra&&!u16(off+28)&&!u16(i+34)&&
      (u32(i+38)>>>28)!==10&&u16(off+6)===flags&&u16(off+8)===method&&
      u16(off+26)===len&&u32(off+18)===packed&&u32(off+22)===size,'zip-format')
    const nameBytes=b.subarray(i+46,i+46+len),name=decode(nameBytes)
    const data=off+30+len
    need(len&&nameBytes.equals(b.subarray(off+30,data))&&data+packed<=start&&
      !entries.has(name)&&!/[\\:\x00-\x1f]/.test(name)&&
      name.split('/').every(v=>v&&v!=='.'&&v!=='..'),'zip-path')
    total+=size
    need(total<=8388608&&size<=1048576&&size<=Math.max(1,packed)*250,'zip-size')
    const part=b.subarray(data,data+packed)
    const raw=method===8?inflateRawSync(part,{maxOutputLength:Math.max(size,1)}):part
    need(raw.length===size&&crc32(raw)===u32(i+16)&&u32(off+14)===u32(i+16),'zip-integrity')
    entries.set(name,raw)
    ranges.push([off,data+packed])
    i+=46+len
  }
  let next=0
  for(const [a,z]of ranges.sort((x,y)=>x[0]-y[0])){
    need(a===next,'zip-gap')
    next=z
  }
  need(next===start&&i===end,'zip-tail')
  return entries
}
export function checkPackage(previous,current,scan){
  const baseline=members(previous)
  for(const [name,data] of members(current)){
    if(baseline.get(name)?.equals(data))continue
    need(baseline.has(name)&&/(\.(?:md|txt|py|json|yaml|csv|sh)|LICENSE)$/i.test(name)&&!data.includes(0),'package-member')
    scan(name)
    scan(decode(data))
  }
}
