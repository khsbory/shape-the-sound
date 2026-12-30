import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {recordingLedger} from '../plaza/wav.js'
import {contextTrace,startupTrace,probeEnabled} from '../plaza/audio-start-probe.js'
import {wallSchedule} from '../plaza/acceptance.js'

function simulation(rate:number,target:number,warm:number,capacity=4096,policy='window'){
 const messages:any[]=[]
 let Processor:any
 class Base{port:any={onmessage:null,postMessage:(m:any)=>messages.push(m)}}
 const scope:any={AudioWorkletProcessor:Base,registerProcessor:(name:string,k:any)=>{assert.equal(name,'plaza-pcm');Processor=k},sampleRate:rate,currentFrame:0,ArrayBuffer,DataView}
 runInNewContext(readFileSync(new URL('../plaza/pcm-worklet.js',import.meta.url),'utf8'),scope)
 const node=new Processor({processorOptions:{policy,frames:target,warmFrames:warm,chunkFrames:capacity,buffers:Array.from({length:32},()=>new ArrayBuffer(capacity*4))}})
 const send=(type:string)=>node.port.onmessage({data:{type}})
 function render(at:number,size:number,value=0){
  scope.currentFrame=at
  const left=new Float32Array(size).fill(value),right=new Float32Array(size).fill(-value)
  const output=[new Float32Array(size),new Float32Array(size)]
  const active=node.process([[left,right]],[output])
  assert.ok(output.every(channel=>channel.every(x=>x===0)))
  return active
 }
 return {messages,node,send,render}
}

test('two seconds are counted after arming and reset independently at each startup jump',()=>{
 const p=simulation(48000,48000*180,96000)
 p.render(128,128)
 p.render(2176,128)
 p.send('start')
 p.render(2304,95999)
 assert.equal(p.messages.some(m=>m.type==='begin'),false)
 p.render(98431,128)
 p.render(98559,95872)
 assert.equal(p.messages.some(m=>m.type==='begin'),false)
 p.render(194431,128)
 const trace=startupTrace(48000)
 for(const m of p.messages.filter(m=>m.type==='monitor'||m.type.startsWith('preroll-')))trace.receive(m,1)
 const pre=trace.summary()
 assert.equal(pre.firstContextFrame,128)
 assert.equal(pre.gapCount,2)
 assert.equal(pre.missingFrames,2048)
 assert.equal(pre.gaps[0].offsetFrames,128)
 assert.equal(pre.gaps[0].durationMs,40)
 assert.equal(pre.gaps[1].offsetFrames,98175)
 assert.equal(pre.gaps[1].missingFrames,128)
 assert.equal(pre.contiguousFrames,96000)
 assert.equal(pre.contiguousSeconds,2)
 assert.equal(pre.observedFrames,192255)
 const begin=p.messages.find(m=>m.type==='begin')
 assert.equal(begin.frame,194431)
 assert.equal(p.node.frames,128)
 assert.equal(p.node.missing,0)
 const path=wallSchedule(180000,()=>({accepted:true}))
 path.advance(0,0,begin.frame/48000)
 path.advance(249,249,(begin.frame+11952)/48000)
 assert.equal(path.step,0)
 path.advance(250,250,(begin.frame+12000)/48000)
 assert.equal(path.step,1)
 path.advance(179999,179999,(begin.frame+8639952)/48000)
 assert.equal(path.step,719)
})

test('gap immediately after reaching threshold restarts warmup before begin',()=>{
 const p=simulation(8,16,16,8)
 p.send('start');p.render(0,16);p.render(20,8)
 assert.equal(p.messages.some(m=>m.type==='begin'),false)
 p.render(28,8);p.render(36,8)
 assert.equal(p.messages.find(m=>m.type==='begin').frame,36)
 assert.equal(p.messages.find(m=>m.type==='preroll-gap').missingFrames,4)
})

test('180-second window retains exact gap positions and captured-only stereo WAV across 4096-frame chunks',async()=>{
 const rate=48000,target=rate*180,origin=96000
 const p=simulation(rate,target,rate*2)
 const ledger=recordingLedger(rate,2,target,{policy:'window'})
 const pre=startupTrace(rate)
 let index=0,verdict:boolean|undefined
 function drain(){
  while(index<p.messages.length){
   const m=p.messages[index++]
   if(m.type==='monitor'||m.type.startsWith('preroll-'))pre.receive(m,index)
   else if(m.type==='begin')assert.ok(ledger.begin(m.frame))
   else if(m.type==='chunk'){
    assert.ok(ledger.append(m,index))
    p.node.port.onmessage({data:{type:'recycle',buffer:m.buffer}})
   }else if(m.type==='gap')assert.ok(ledger.gap(m,index))
   else if(m.type==='end')verdict=ledger.finish(m)
   else assert.fail(JSON.stringify(m))
  }
 }
 p.send('start');p.render(0,96000);drain()
 p.render(origin,128,.5);drain()
 let at=origin+2048
 while(at<origin+target){
  const active=p.render(at,4096,at===origin+2048?-.5:0)
  at+=4096;drain()
  assert.equal(active,at<origin+target)
 }
 const s=ledger.summary()
 assert.equal(verdict,false)
 assert.equal(s.windowComplete,true);assert.equal(s.complete,false);assert.equal(s.malformed,false)
 assert.equal(s.firstContextFrame,origin);assert.equal(s.endContextFrameExclusive,origin+target)
 assert.equal(s.coveredSeconds,180);assert.equal(s.frames,8638080);assert.equal(s.samples,17276160)
 assert.equal(s.missingFrames,1920);assert.equal(s.missingSeconds,.04);assert.equal(s.durationSeconds,179.96)
 assert.equal(s.gapCount,1);assert.equal(s.gaps[0].offsetFrames,128)
 assert.equal(s.gaps[0].durationMs,40);assert.equal(s.gaps[0].atFrame,128)
 assert.equal(s.chunks[0].count,128);assert.equal(s.chunks[1].offsetFrames,128)
 assert.equal(s.chunks[1].windowOffsetFrames,2048)
 assert.equal(s.chunkCount,1+Math.ceil((target-2048)/4096))
 assert.equal(s.chunks.at(-1)?.count,(target-2048)%4096||4096)
 assert.equal(pre.summary().gapCount,0)
 assert.throws(()=>ledger.blob())
 const blob=ledger.capturedBlob(),view=new DataView(await blob.arrayBuffer())
 assert.equal(blob.size,44+8638080*4)
 assert.equal(view.getUint32(40,true),8638080*4)
 assert.equal(view.getInt16(44+127*4,true),16384)
 assert.equal(view.getInt16(44+128*4,true),-16384)
 assert.equal(view.getInt16(44+128*4+2,true),16384)
 assert.equal(view.getInt16(blob.size-2,true),0)
 ledger.discard();assert.throws(()=>ledger.capturedBlob())
})

test('multiple gaps include a jump beyond the exclusive end without extending the measurement',async()=>{
 const p=simulation(10,20,20,16)
 p.send('start');p.render(0,20)
 p.render(20,3,.25);p.render(25,5,.5)
 assert.equal(p.render(45,4,.75),false)
 const l=recordingLedger(10,2,20,{policy:'window'})
 for(const m of p.messages){
  if(m.type==='begin')assert.ok(l.begin(m.frame))
  if(m.type==='chunk')assert.ok(l.append(m,1))
  if(m.type==='gap')assert.ok(l.gap(m,2))
  if(m.type==='end')assert.equal(l.finish(m),false)
 }
 const s=l.summary()
 assert.equal(s.endContextFrameExclusive,40);assert.equal(s.frames,8);assert.equal(s.missingFrames,12)
 assert.deepEqual(s.gaps.map((g:any)=>g.offsetFrames),[3,10])
 assert.deepEqual(s.gaps.map((g:any)=>g.missingFrames),[2,10])
 assert.equal(s.gaps[1].observedJumpFrames,15)
 assert.equal(s.windowComplete,true);assert.equal(s.unobservedFrames,0)
 assert.equal((await l.capturedBlob().arrayBuffer()).byteLength,76)
})

test('quiet callbacks count as observed audio and exact clean final partial quantum passes',()=>{
 const p=simulation(8,13,16,5)
 p.send('start');p.render(0,16);p.render(16,8)
 assert.equal(p.render(24,8),false)
 const l=recordingLedger(8,2,13,{policy:'window'})
 for(const m of p.messages){
  if(m.type==='begin')assert.ok(l.begin(m.frame))
  if(m.type==='chunk')assert.ok(l.append(m,1))
  if(m.type==='end')assert.ok(l.finish(m))
 }
 assert.equal(l.summary().complete,true);assert.equal(l.summary().frames,13)
 assert.deepEqual(l.summary().chunks.map((c:any)=>c.count),[5,5,3])
 assert.equal(l.blob().size,96)
})

test('window policy rejects undeclared jumps, forged counters, overlap, truncation and exhausted pools',()=>{
 const chunk=(seq:number,startFrame:number,count:number)=>({seq,startFrame,count,buffer:new ArrayBuffer(count*4)})
 for(const bad of [chunk(1,0,1),chunk(0,1,1),chunk(0,0,5),{...chunk(0,0,2),buffer:new ArrayBuffer(4)}]){
  const l=recordingLedger(8,2,4,{policy:'window'});l.begin(0)
  assert.equal(l.append(bad,1),false);assert.equal(l.summary().malformed,true);assert.throws(()=>l.blob())
 }
 const l=recordingLedger(8,2,4,{policy:'window'});l.begin(10);l.append(chunk(0,10,1),1)
 assert.equal(l.gap({kind:'context-frame-gap',expected:11,contextFrame:13,endFrame:13,missingFrames:1,offsetFrames:1,observedJumpFrames:2,frames:1,seq:1},2),false)
 assert.equal(l.summary().missingFrames,0);assert.equal(l.summary().errors.length,1)
 const short=recordingLedger(8,2,4,{policy:'window'});short.begin(0);short.append(chunk(0,0,2),1)
 assert.equal(short.finish({frames:2,chunks:1,endFrame:2,missingFrames:0,gapCount:0}),false)
 assert.equal(short.summary().unobservedFrames,2);assert.equal(short.summary().windowComplete,false)
 assert.equal(short.capturedBlob().size,52);assert.throws(()=>short.blob())
 const regression=simulation(8,16,16,8)
 regression.send('start');regression.render(0,16);regression.render(16,4);regression.render(19,4)
 assert.equal(regression.messages.at(-1).kind,'context-frame-regression')
 const pool=simulation(8,16,16,2);pool.node.pool.length=1
 pool.send('start');pool.render(0,16);pool.render(16,4)
 assert.equal(pool.messages.at(-1).kind,'transfer-pool-overflow')
 const bad=simulation(8,16,16);bad.send('start');bad.render(0,16,NaN)
 assert.equal(bad.messages.at(-1).kind,'non-finite-sample')
})

test('unstable startup never arms recording and cancellation stops callbacks',()=>{
 const p=simulation(8,16,16)
 p.send('start')
 for(let i=0;i<40;i++)p.render(i*9,8)
 assert.equal(p.messages.filter(m=>m.type==='preroll-gap').length,39)
 assert.equal(p.messages.some(m=>m.type==='begin'),false)
 const before=p.messages.length
 p.send('cancel');assert.equal(p.render(360,8),false)
 assert.equal(p.messages.length,before)
})

test('opt-in probe observes callback gaps without producing PCM or changing normal URL selection',()=>{
 for(const q of ['', 'audioStartProbe=0','audioStartProbe=1&record=180','audioStartProbe=1&fps=30','audioStartProbe=1&shot=eye','audioStartProbe=1&benchmark=map','audioStartProbe=1&audioStartProbe=1'])assert.equal(probeEnabled(new URLSearchParams(q)),false)
 assert.equal(probeEnabled(new URLSearchParams('audioStartProbe=1')),true)
 const p=simulation(8,40,0,8,'probe')
 p.render(16,8);p.render(28,8);p.render(36,20)
 assert.equal(p.render(56,8),false)
 const trace=startupTrace(8)
 for(const m of p.messages)trace.receive(m,1)
 assert.equal(trace.summary().gapCount,1);assert.equal(trace.summary().missingFrames,4)
 assert.equal(trace.summary().observedFrames,36)
 assert.equal(p.messages.some(m=>['begin','chunk','end'].includes(m.type)),false)
})

test('first context reading and first observed advance preserve absolute clock semantics and null absence',()=>{
 const trace=contextTrace()
 trace.observe(null,'request',10)
 assert.equal(trace.summary().firstEvent?.contextSeconds,null)
 assert.equal(trace.summary().firstContextSeconds,null)
 assert.equal(trace.summary().firstAdvancingContextSeconds,null)
 trace.observe({currentTime:0,state:'suspended'},'created',12)
 trace.observe({currentTime:0,state:'running'},'resumed',17)
 assert.equal(trace.summary().firstContextSeconds,0)
 assert.equal(trace.summary().firstAdvancingContextSeconds,null)
 trace.observe({currentTime:128/48000,state:'running'},'poll',19)
 trace.observe({currentTime:1,state:'running'},'poll',1000)
 assert.equal(trace.summary().firstAdvancingContextSeconds,128/48000)
 assert.equal(trace.summary().firstAdvancingEvent?.at,19)
 const late=contextTrace()
 late.observe({currentTime:.09,state:'running'},'first',300)
 assert.equal(late.summary().firstContextSeconds,.09)
 assert.equal(late.summary().firstAdvancingContextSeconds,null)
})
