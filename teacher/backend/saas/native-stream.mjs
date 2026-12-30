import {Transform} from 'node:stream'

// A native connection may outlive a session, an account switch or an exam lock.
// Keep backpressure and check each outgoing block, including the first delayed reply.
export function nativeStream(allowed){
  return new Transform({
    transform(chunk,encoding,done){
      Promise.resolve().then(allowed).then(ok=>{
        if(ok===true)done(null,chunk)
        else done(Error('Native access ended'))
      },()=>done(Error('Native access unavailable')))
    }
  })
}
