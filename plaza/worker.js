import {compute} from './engine.js'
const send=(data,post)=>{
 const t=performance.now()
 const result=compute(data)
 result.serviceMs=performance.now()-t
 post(result)
}
if(typeof self!=='undefined')self.onmessage=e=>send(e.data,r=>self.postMessage(r))
else{
 const moduleName='node:worker_threads'
 import(/* @vite-ignore */ moduleName).then(({parentPort})=>
 parentPort.on('message',d=>send(d,r=>parentPort.postMessage(r))))
}

