import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {audio} from '../plaza/audio.js'
import {bandTarget,calibration,bandControl} from '../plaza/audio-dsp.js'
import {recordingLedger} from '../plaza/wav.js'

function parameter(){
 const events:any[]=[]
 return {value:0,events,setTargetAtTime(v:number,t:number,tau:number){this.value=v;events.push(['target',v,t,tau])}}
}
function graph(){
 const nodes:any[]=[],sources:any[]=[],filters:any[]=[],delays:any[]=[],gains:any[]=[],panners:any[]=[],fields:any[]=[]
 let connections=0,disconnections=0
 function node(kind:string){
  const n:any={kind,next:[],connect(target:any){connections++;this.next.push(target);return target},disconnect(){disconnections++;this.next.length=0}}
  nodes.push(n);return n
 }
 const ctx:any={sampleRate:48000,currentTime:0,state:'running',destination:node('destination'),
  createGain(){const n=node('gain');n.gain=parameter();gains.push(n);return n},
  createDelay(){const n=node('delay');delays.push(n);return n},
  createConvolver(){const n=node('field');fields.push(n);return n},
  createBiquadFilter(){const n=node('filter');n.frequency=parameter();n.Q=parameter();filters.push(n);return n},
  createStereoPanner(){const n=node('panner');n.pan=parameter();panners.push(n);return n},
  createWaveShaper(){return node('shaper')},
  createBuffer(c:number,length:number){const channels=Array.from({length:c},()=>new Float32Array(length));return {getChannelData:(i:number)=>channels[i]}},
  createBufferSource(){const n=node('source');n.starts=0;n.stops=0;n.start=()=>n.starts++;n.stop=()=>n.stops++;sources.push(n);return n},
  async close(){this.state='closed'},async resume(){this.state='running'}}
 function counts(){return {nodes:nodes.length,filters:filters.length,delays:delays.length,gains:gains.length,panners:panners.length,fields:fields.length,connections,disconnections}}
 function events(){return nodes.reduce((total,n)=>total+['gain','frequency','Q','pan'].reduce((sum,key)=>sum+(n[key]?.events.length??0),0),0)}
 return {ctx,nodes,sources,filters,delays,gains,panners,fields,counts,events}
}
function item(source:number,id:string,delay=.01,kind='reflection'){
 return {source,id,path:{kind,delay,power:[1e6,4e5,1e5],points:[[1,0,0],[0,0,0]]}}
}
test('unchanged aggregate powers avoid matrix evaluation and redundant target events',()=>{
 const raw=calibration(48000),params=[parameter(),parameter(),parameter()]
 let evaluations=0
 const matrix=new Proxy(raw,{get(target,key,receiver){if(key==='map')evaluations++;return Reflect.get(target,key,receiver)}})
 const control=bandControl(params,matrix),power=[1e6,4e5,1e5]
 assert.equal(control.update(power,0),3)
 for(let i=0;i<500;i++)assert.equal(control.update([...power],i/100),0)
 assert.equal(evaluations,1)
 power[1]=2e5;control.update(power,7)
 assert.equal(evaluations,2);assert.deepEqual(params.map(p=>p.value),bandTarget(power,raw).gains)
 assert.ok(params.every(p=>p.events.every(e=>e[0]==='target'&&e[3]===.05)))
})
test('moving wall cadence and simultaneous ID replacement never grow or reconnect the source graph',async()=>{
 const g=graph(),bus=audio(g.ctx,{speakers:false})
 try{
  const baseline=g.counts()
  // Three sources, each with two nine-biquad crossovers and four fixed
  // eighth-order Butterworth sections on the wet return (four biquads).
  const sourceCount=3,crossoverFilters=9,wetSections=4
  const expectedFilters=sourceCount*(2*crossoverFilters+wetSections)
  assert.equal(baseline.filters,expectedFilters);assert.equal(baseline.delays,0);assert.equal(baseline.panners,3)
  assert.equal(baseline.fields,3);assert.equal(baseline.gains,20);assert.equal(baseline.disconnections,0)
  assert.equal(g.sources.length,sourceCount)
  const sections=new Set<any>()
  for(const source of g.sources){
   assert.equal(source.starts,1);assert.equal(source.next.length,3)
   assert.deepEqual(source.next.map((n:any)=>n.kind).sort(),['field','filter','filter'])
   const field=source.next.find((n:any)=>n.kind==='field')
   assert.ok(g.fields.includes(field))
   let upstream=field
   for(let k=0;k<wetSections;k++){
    assert.equal(upstream.next.length,1)
    const filter=upstream.next[0]
    assert.equal(filter.kind,'filter');assert.equal(filter.type,'highpass')
    assert.equal(filter.frequency.value,250)
    assert.ok(!sections.has(filter));sections.add(filter)
    upstream=filter
   }
   // The last section inherits the two original crossover input edges.
   assert.equal(upstream.next.length,2)
   assert.ok(upstream.next.every((n:any)=>n.kind==='filter'))
   assert.notEqual(upstream.next[0],upstream.next[1])
  }
  assert.equal(sections.size,sourceCount*wetSections)
  // Inserting four serial sections adds exactly four edges per return.
  // Count the unchanged graph with those chains contracted back to fields.
  const unchangedEdges=g.nodes.reduce((sum,n)=>sum+(sections.has(n)||n.kind==='field'?0:n.next.length),0)
  const originalConnections=unchangedEdges+sourceCount*2
  assert.equal(baseline.connections,originalConnections+sourceCount*wetSections)
  for(let step=0;step<=719;step++){
   g.ctx.currentTime=step*.25
   const paths=Array.from({length:12+step%57},(_,i)=>item(i%3,`${step}/${i}`,.01+(step%24)*.003,i<3?'direct':'reflection'))
   bus.update({paths});assert.deepEqual(g.counts(),baseline)
   const stable=g.events();bus.update({paths});assert.equal(g.events(),stable)
   assert.ok(bus.pathState.pending<=1)
   assert.deepEqual(g.counts(),baseline)
  }
  assert.ok(g.events()<=720*3*7)
 }finally{await bus.close()}
 assert.ok(g.sources.every(n=>n.starts===1&&n.stops===1));assert.equal(g.ctx.state,'closed')
})

// Exercise the unchanged production processor with the reported absolute
// frame pairs. No duplicate quantum may enter an otherwise valid ledger.
for(const [actual,expected] of [[144000,144128],[144640,144768],[192640,192768]]){
 test(`duplicate context frame ${actual} fails with expected frame ${expected}`,()=>{
  const messages:any[]=[]
  let Processor:any
  class Base{port:any={onmessage:null,postMessage:(m:any)=>messages.push(m)}}
  const scope:any={AudioWorkletProcessor:Base,registerProcessor:(_name:string,k:any)=>{Processor=k},sampleRate:48000,currentFrame:0,ArrayBuffer,DataView}
  runInNewContext(readFileSync(new URL('../plaza/pcm-worklet.js',import.meta.url),'utf8'),scope)
  const processor=new Processor({processorOptions:{policy:'window',frames:48000*180,warmFrames:96000,chunkFrames:4096,buffers:Array.from({length:32},()=>new ArrayBuffer(4096*4))}})
  const left=new Float32Array(128).fill(.25),right=new Float32Array(128).fill(-.25)
  const outputs=[[new Float32Array(128),new Float32Array(128)]]
  function render(frame:number){scope.currentFrame=frame;return processor.process([[left,right]],outputs)}
  processor.port.onmessage({data:{type:'start'}})
  for(let at=actual-96000;at<=actual;at+=128)assert.equal(render(at),true)
  assert.equal(render(actual),false)
  const fault=messages.at(-1)
  assert.equal(fault.type,'fault');assert.equal(fault.kind,'context-frame-regression')
  assert.equal(fault.contextFrame,actual);assert.equal(fault.expected,expected)
  assert.equal(fault.missingFrames,-128);assert.equal(fault.frames,128)
  assert.equal(messages.some(m=>m.type==='end'||m.type==='gap'),false)
  const ledger=recordingLedger(48000,2,48000*180,{policy:'window'})
  for(const m of messages){
   if(m.type==='begin')assert.ok(ledger.begin(m.frame))
   if(m.type==='chunk')assert.ok(ledger.append(m,1))
   if(m.type==='fault')ledger.fault(m.kind,{...m,receivedAt:2})
  }
  const summary=ledger.summary()
  assert.equal(summary.complete,false);assert.equal(summary.frames,128)
  assert.throws(()=>ledger.blob())
  assert.equal(ledger.capturedBlob().size,44+128*4)
  assert.equal(render(expected),false)
  assert.equal(messages.at(-1),fault)
 })
}
