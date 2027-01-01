import net from 'node:net'
const original=net.Socket.prototype.connect
net.Socket.prototype.connect=function(...args){
 const cfg=Array.isArray(args[0])?args[0][0]:args[0]
 const host=typeof cfg==='object'?cfg.host:args[1]
 if(host&&typeof host==='string'&&!['localhost','127.0.0.1','::1'].includes(host))throw Error('non-local connection denied')
 return original.apply(this,args)
}
