import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {wavHeader,wavBytes,pcm16,recordingLedger} from '../plaza/wav.js'
import {acceptanceMode,wallPose,wallSchedule,frameStats} from '../plaza/acceptance.js'
import {initial} from '../plaza/model.js'
import {home} from '../plaza/street.js'
import {edit,gameplayBlock,sweepBlock} from '../plaza/collision.js'

test('WAV header describes exact 180-second stereo PCM payload at each context rate',()=>{
 for(const rate of [44100,48000,96000]){
  const frames=rate*180,h=wavHeader(rate,2,frames),v=new DataView(h.buffer)
  const tag=(at:number)=>String.fromCharCode(...h.slice(at,at+4))
  assert.equal(h.length,44)
  assert.equal(tag(0),'RIFF');assert.equal(tag(8),'WAVE');assert.equal(tag(12),'fmt ');assert.equal(tag(36),'data')
  assert.equal(v.getUint32(4,true),36+frames*4)
  assert.equal(v.getUint32(16,true),16)
  assert.equal(v.getUint16(20,true),1)
  assert.equal(v.getUint16(22,true),2)
  assert.equal(v.getUint32(24,true),rate)
  assert.equal(v.getUint32(28,true),rate*4)
  assert.equal(v.getUint16(32,true),4)
  assert.equal(v.getUint16(34,true),16)
  assert.equal(v.getUint32(40,true),frames*4)
 }
 assert.throws(()=>wavHeader(48000,2,2**31),RangeError)
 assert.throws(()=>wavHeader(0,2,1),RangeError)
 assert.throws(()=>wavHeader(48000,0,1),RangeError)
 assert.throws(()=>wavBytes(48000,2,new Int16Array(3)),RangeError)
})

test('PCM16 clips endpoints and preserves signed little-endian channel order',()=>{
 const values=Int16Array.from([-2,2,-.5,.5,0,1],pcm16)
 assert.deepEqual([...values],[-32768,32767,-16384,16384,0,32767])
 const bytes=wavBytes(48000,2,values)
 assert.equal(bytes.length,56)
 assert.deepEqual([...bytes.slice(44)],[0,128,255,127,0,192,0,64,0,0,255,127])
 assert.throws(()=>pcm16(NaN),RangeError)
})

test('measurement URL is explicit, singular and isolated from still and benchmark modes',()=>{
 const mode=(q:string)=>acceptanceMode(new URLSearchParams(q))
 assert.equal(mode('record=180'),'record');assert.equal(mode('fps=30'),'fps')
 for(const q of ['', 'record=1','fps=180','record=180&fps=30','record=180&record=180','fps=30&shot=eye','record=180&benchmark=map','fps=30&fps=30'])assert.equal(mode(q),null)
})

test('both schedules use the same collision-approved half-metre wall path and exclusive end',()=>{
 const paths:number[][][]=[]
 for(const duration of [30000,180000]){
  let state=initial()
  const path=wallSchedule(duration,(pose:number[])=>{
   assert.equal(sweepBlock(state,1,pose,0,home,true),null)
   const result=edit(state,'pose',pose,home,true,0)
   assert.equal(result.reason,null)
   assert.equal(gameplayBlock(result.state,true,home),null)
   assert.deepEqual(result.state[1],pose)
   assert.equal(Math.abs(state[1][1]-pose[1]),.5)
   state=result.state
   return {accepted:true}
  })
  assert.deepEqual(wallPose(0),[-4,-6,0]);assert.deepEqual(wallPose(12),[-4,0,0]);assert.deepEqual(wallPose(24),wallPose(0))
  path.advance(0,100,0);path.advance(249.99,349.99,.24999)
  assert.equal(path.step,0)
  for(let ms=250;ms<=duration;ms+=250)path.advance(ms,100+ms,ms/1000)
  assert.equal(path.step,duration/250-1)
  assert.equal(path.events.length,path.expected)
  assert.ok(path.events.every((e:{lateMs:number,accepted:boolean})=>e.lateMs===0&&e.accepted))
  paths.push(path.events.map((e:{pose:number[]})=>e.pose))
 }
 assert.deepEqual(paths[1].slice(0,paths[0].length),paths[0])
 assert.throws(()=>wallPose(-1),RangeError)
})

test('delayed callbacks preserve ordered due steps and reveal lateness, clock regression and rejection',()=>{
 const p=wallSchedule(30000,()=>({accepted:true}))
 p.advance(810,900,.81)
 assert.deepEqual(p.events.map((e:{scheduledMs:number})=>e.scheduledMs),[250,500,750])
 assert.deepEqual(p.events.map((e:{lateMs:number})=>e.lateMs),[560,310,60])
 p.advance(810,901,.81);assert.equal(p.events.length,3)
 assert.throws(()=>p.advance(809,902,.809),RangeError)
 const blocked=wallSchedule(30000,()=>({accepted:false,reason:'listener'}))
 assert.throws(()=>blocked.advance(250,250,.25),/listener/)
 assert.equal(blocked.events[0].accepted,false)
})

test('page statistics use measured intervals and leave presentation unobserved',()=>{
 const s=frameStats([100,110,130,170,230])
 assert.equal(s.callbacks,5);assert.equal(s.intervals,4);assert.equal(s.elapsedMs,130)
 assert.equal(s.pageFps,4000/130);assert.equal(s.p50Ms,20);assert.equal(s.p95Ms,60)
 assert.equal(s.over50Ms,1);assert.equal(s.presentedFps,null);assert.equal(s.physicalDisplayPass,null)
 assert.equal(frameStats([]).pageFps,null)
 assert.throws(()=>frameStats([1,1]),RangeError)
})

function chunk(seq:number,startFrame:number,count:number,bytes:number[]=Array(count*4).fill(0)){
 return {seq,startFrame,count,buffer:Uint8Array.from(bytes).buffer}
}
test('ordered PCM ledger owns copied data and accepts an exact short final chunk',async()=>{
 const ledger=recordingLedger(48000,2,3)
 assert.ok(ledger.begin(128))
 const first=chunk(0,128,2,[1,2,3,4,5,6,7,8])
 assert.ok(ledger.append(first,100))
 new Uint8Array(first.buffer).fill(0)
 assert.ok(ledger.append(chunk(1,130,1,[9,10,11,12,99,99,99,99]),102))
 assert.ok(ledger.finish({frames:3,chunks:2,endFrame:131}))
 const report=ledger.summary()
 assert.equal(report.frames,3);assert.equal(report.samples,6);assert.equal(report.durationSeconds,3/48000)
 assert.equal(report.chunkCount,2);assert.equal(report.gaps.length,0)
 const wav=new Uint8Array(await ledger.blob().arrayBuffer())
 assert.equal(wav.length,56);assert.deepEqual([...wav.slice(44)],[1,2,3,4,5,6,7,8,9,10,11,12])
 ledger.discard();assert.throws(()=>ledger.blob())
})

test('gap, duplicate, overflow, malformed byte count and truncation cannot export a complete WAV',()=>{
 for(const bad of [chunk(1,128,1),chunk(0,129,1),chunk(0,128,3),chunk(0,128,1,[1,2])]){
  const l=recordingLedger(48000,2,2);l.begin(128)
  assert.equal(l.append(bad,1),false);assert.ok(l.summary().gaps.length)
  assert.throws(()=>l.blob())
 }
 const duplicate=recordingLedger(48000,2,2);duplicate.begin(0)
 duplicate.append(chunk(0,0,1),1)
 assert.equal(duplicate.append(chunk(0,0,1),2),false)
 const short=recordingLedger(48000,2,2);short.begin(0);short.append(chunk(0,0,1),1)
 assert.equal(short.finish({frames:1,chunks:1,endFrame:1}),false)
 assert.throws(()=>short.blob())
 const overflow=recordingLedger(48000,2,1);overflow.begin(0)
 overflow.fault('transfer-pool-overflow',{contextFrame:0})
 overflow.append(chunk(0,0,1),1)
 assert.equal(overflow.finish({frames:1,chunks:1,endFrame:1}),false)
})

// Exercise the actual processor with a simulated render quantum, without an audio device.
function processor(frames:number,capacity:number,pool:number){
 const messages:any[]=[]
 let Klass:any
 class Base{
  port:any={onmessage:null,postMessage:(m:any)=>messages.push(m)}
 }
 const scope:any={AudioWorkletProcessor:Base,registerProcessor:(name:string,k:any)=>{assert.equal(name,'plaza-pcm');Klass=k},
  currentFrame:64,sampleRate:48000,ArrayBuffer,DataView}
 runInNewContext(readFileSync(new URL('../plaza/pcm-worklet.js',import.meta.url),'utf8'),scope)
 const node=new Klass({processorOptions:{frames,chunkFrames:capacity,buffers:Array.from({length:pool},()=>new ArrayBuffer(capacity*4))}})
 const render=(at:number,left:number[],right:number[])=>{
  scope.currentFrame=at
  const output=[new Float32Array(left.length),new Float32Array(left.length)]
  const active=node.process([[Float32Array.from(left),Float32Array.from(right)]],[output])
  assert.ok(output.every(channel=>channel.every(sample=>sample===0)))
  return active
 }
 return {messages,node,render,start:()=>node.port.onmessage({data:{type:'start'}})}
}
test('worklet remains idle until armed, taps stereo, trims final quantum and reports absolute frames',()=>{
 const p=processor(3,2,2)
 assert.equal(p.render(60,[1,1],[1,1]),true);assert.equal(p.messages.length,0)
 p.start();assert.equal(p.render(64,[-1,0],[1,.5]),true)
 assert.equal(p.render(66,[.5,1],[-.5,1]),false)
 assert.deepEqual(p.messages.map(m=>m.type),['begin','chunk','chunk','end'])
 const l=recordingLedger(48000,2,3);l.begin(p.messages[0].frame)
 assert.ok(l.append(p.messages[1],1));assert.ok(l.append(p.messages[2],2));assert.ok(l.finish(p.messages[3]))
 assert.deepEqual([...new Uint8Array(p.messages[1].buffer)],[0,128,255,127,0,0,0,64])
 assert.equal(p.messages[2].count,1);assert.equal(p.messages[3].endFrame,67)
})
test('worklet detects exhausted transfer pool, non-finite input and quantum discontinuity',()=>{
 const p=processor(8,2,1);p.start();p.render(64,[0,0],[0,0]);p.render(66,[0,0],[0,0])
 assert.equal(p.messages.at(-1).kind,'transfer-pool-overflow')
 const gap=processor(8,4,2);gap.start();gap.render(64,[0,0],[0,0]);gap.render(68,[0,0],[0,0])
 assert.equal(gap.messages.at(-1).kind,'context-frame-gap');assert.equal(gap.messages.at(-1).missingFrames,2)
 const bad=processor(8,4,2);bad.start();bad.render(64,[NaN],[0])
 assert.equal(bad.messages.at(-1).kind,'non-finite-sample')
 const cancel=processor(8,4,2);cancel.start();cancel.node.port.onmessage({data:{type:'cancel'}})
 assert.equal(cancel.render(64,[0],[0]),false);assert.equal(cancel.messages.length,0)
})
