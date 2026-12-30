import test from 'node:test'
import assert from 'node:assert/strict'
import {diagnosticKeepalive,keepaliveRms} from '../plaza/diagnostic-keepalive.js'

function fixture(){
 const edges=new Map<object,object[]>(),samples=new Float32Array(4096)
 function node(){
  const n={connect(to:object){edges.get(n)!.push(to);return to},disconnect(){edges.set(n,[])}}
  edges.set(n,[]);return n
 }
 const destination=node(),master=node(),cap=node(),monitor=node(),tap=node()
 master.connect(cap);cap.connect(monitor);monitor.connect(destination);cap.connect(tap);tap.connect(destination)
 let starts=0,stops=0
 const source={...node(),buffer:null,loop:false,start(){starts++},stop(){stops++}}
 const gain={...node(),gain:{value:0}}
 // Track the exact objects passed to connect, including the production branch.
 const sourceEdges:object[]=[],gainEdges:object[]=[]
 source.connect=(to:object)=>{sourceEdges.push(to);return to};source.disconnect=()=>{sourceEdges.length=0}
 gain.connect=(to:object)=>{gainEdges.push(to);return to};gain.disconnect=()=>{gainEdges.length=0}
 edges.set(source,sourceEdges);edges.set(gain,gainEdges)
 const ctx={sampleRate:48000,destination,createBuffer(ch:number,n:number,hz:number){assert.deepEqual([ch,n,hz],[1,4096,48000]);return {getChannelData:()=>samples}},createBufferSource:()=>source,createGain:()=>gain}
 function reachable(from:object){
  const seen=new Set<object>([from])
  for(const n of seen)for(const to of edges.get(n)!)seen.add(to)
  return seen
 }
 return {ctx,source,gain,master,cap,monitor,tap,destination,reachable,samples,counts:()=>[starts,stops]}
}

test('production keepalive connects only to its gain and destination and releases both edges',()=>{
 const f=fixture(),branch=diagnosticKeepalive(f.ctx,'record',false)!
 assert.deepEqual(f.counts(),[1,0]);assert.equal(f.source.loop,true)
 const reached=f.reachable(f.source)
 assert.equal(reached.size,3);assert.ok(reached.has(f.gain)&&reached.has(f.destination))
 for(const n of [f.master,f.cap,f.monitor,f.tap])assert.equal(reached.has(n),false)
 assert.ok(f.reachable(f.master).has(f.tap))
 assert.equal(f.gain.gain.value,1e-5)
 assert.equal(f.samples.reduce((s,x)=>s+x,0),0)
 assert.equal(Math.sqrt(f.samples.reduce((s,x)=>s+x*x,0)/f.samples.length)*f.gain.gain.value,keepaliveRms)
 const other=fixture(),second=diagnosticKeepalive(other.ctx,'record',false)!
 assert.deepEqual(other.samples,f.samples);second.stop()
 branch.stop();branch.stop()
 assert.deepEqual(f.counts(),[1,1]);assert.equal(f.reachable(f.source).size,1);assert.equal(f.reachable(f.gain).size,1)
})

test('all other modes and checked speakers allocate nothing',()=>{
 const forbidden=new Proxy({},{get(){throw Error('Unexpected graph access')}})
 for(const mode of ['fps','normal','intro','introRecord','stage1','cafe-on','wall'])assert.equal(diagnosticKeepalive(forbidden,mode,false),null)
 assert.equal(diagnosticKeepalive(forbidden,'record',true),null)
})
