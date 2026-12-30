import test from 'node:test'
import assert from 'node:assert/strict'
import {acceptanceMode,wallPose,wallSchedule} from '../plaza/acceptance.js'
import {soundMode,soundTime,soundFrames,soundDurationMs,fixedWall,checkGeometry,diagnosticContext,pathTargets,summarizeTargets,coherentTransfer,soundTelemetry} from '../plaza/sound-case.js'
import {initial} from '../plaza/model.js'
import {home,tramY} from '../plaza/street.js'
import {compute} from '../plaza/engine.js'
import {edit,gameplayBlock,sweepBlock} from '../plaza/collision.js'
import {recordingLedger} from '../plaza/wav.js'
import {audio,mix} from '../plaza/audio.js'

test('sound diagnostics require one exact isolated query and preserve previous selection',()=>{
 const select=(q:string)=>acceptanceMode(new URLSearchParams(q))
 for(const mode of ['still','wall','tram']){
  assert.equal(select('soundCase='+mode),mode)
  for(const extra of ['record=180','fps=30','shot=eye','benchmark=map','release=1','audioStartProbe=1','soundCase='+mode,'other=1'])assert.equal(select('soundCase='+mode+'&'+extra),null)
 }
 for(const q of ['','soundCase=','soundCase=Still','soundCase=all','soundCase=180','shot=eye','benchmark=worker','release=1','audioStartProbe=1'])assert.equal(select(q),null)
 assert.equal(select('record=180'),'record');assert.equal(select('fps=30'),'fps')
 assert.equal(soundMode(new URLSearchParams('record=180')),null)
})

test('exact twenty second PCM window with a final partial block and independent pre-roll',async()=>{
 assert.equal(soundDurationMs,20000)
 for(const rate of [44100,48000,96000]){
  const n=soundFrames(rate),warm=Math.ceil(rate*2/128)*128
  assert.equal(n,rate*20);assert.ok(warm>=rate*2&&warm<rate*2+128)
  const l=recordingLedger(rate,2,n,{policy:'window'})
  const origin=warm+256
  assert.ok(l.begin(origin))
  let offset=0,seq=0
  while(offset<n){
   const count=Math.min(4096,n-offset)
   assert.ok(l.append({seq:seq++,count,startFrame:origin+offset,buffer:new ArrayBuffer(4096*4)},offset))
   offset+=count
  }
  assert.ok(l.finish({frames:n,chunks:seq,endFrame:origin+n,missingFrames:0,gapCount:0}))
  assert.equal(l.summary().durationSeconds,20);assert.equal(l.summary().missingFrames,0)
  assert.equal(l.blob().size,44+4*n)
  const header=new DataView(await l.blob().slice(0,44).arrayBuffer())
  assert.equal(header.getUint32(40,true),4*n)
  l.discard()
 }
 assert.throws(()=>soundFrames(0));assert.throws(()=>soundFrames(NaN))
})

function frame(state:any,time:number,revision=1){return compute({state,walker:home,present:true,overview:true,time,revision})}

test('still and tram keep the initial wall and listener while the track uses the existing trajectory',()=>{
 for(const mode of ['still','tram']){
  const state=initial(),path=fixedWall()
  for(const t of [0,.25,2,6,9.7,15,19.99]){
   path.advance(t*1000,t*1000,t)
   const f=frame(state,soundTime(mode,t))
   checkGeometry(mode,f,wallPose(0))
   assert.equal(f.scene.sources[0].at[1],mode==='tram'?tramY(t):0)
   assert.deepEqual(f.state[1],wallPose(0));assert.deepEqual(f.walker,home)
  }
  assert.deepEqual(path.events,[]);assert.equal(path.expected,0)
 }
 assert.throws(()=>soundTime('unknown',0));assert.throws(()=>soundTime('tram',-1))
 assert.throws(()=>checkGeometry('still',frame(initial(),1),wallPose(0)),/track clock/)
 const bad=frame(initial(),0);bad.scene.listener[0]+=1
 assert.throws(()=>checkGeometry('still',bad,wallPose(0)),/listener/)
})

test('wall uses all 79 legal production edits with the tram held at zero',()=>{
 let state=initial()
 const path=wallSchedule(soundDurationMs,(pose:number[])=>{
  assert.equal(sweepBlock(state,1,pose,0,home,true),null)
  const result=edit(state,'pose',pose,home,true,0)
  assert.equal(result.reason,null);assert.equal(gameplayBlock(result.state,true,home),null)
  state=result.state
  return {accepted:true}
 })
 for(let step=0;step<80;step++){
  path.advance(step*250,step*250,step/4)
  const f=frame(state,soundTime('wall',step/4),step+1)
  checkGeometry('wall',f,wallPose(step))
  assert.equal(f.scene.sources[0].at[1],0)
 }
 path.advance(20000,20000,20)
 assert.equal(path.step,79);assert.equal(path.expected,79);assert.equal(path.events.at(-1).scheduledMs,19750)
})

function sourceFixture(){
 const starts:number[]=[]
 class Context{
  state='suspended'
  sampleRate=8
  currentTime=16
  createBufferSource(){
   assert.equal(this,ctx)
   return {buffer:{sampleRate:8,length:64,numberOfChannels:1,getChannelData:()=>new Float32Array(64).fill(.25)},loop:true,start:(t?:number)=>starts.push(t??0)}
  }
 }
 const ctx=new Context()
 return {ctx,starts}
}

test('source scheduling uses a shared suspended context epoch and rejects phase mismatch',()=>{
 const {ctx,starts}=sourceFixture()
 const original=ctx.createBufferSource
 const c=diagnosticContext(ctx)
 assert.equal(c.context,ctx)
 assert.equal(ctx.createBufferSource,original)
 assert.throws(()=>c.initialize(()=>{}),/initialization/)
 assert.equal(c.arm(),128)
 assert.equal(ctx.createBufferSource,original)
 c.initialize(()=>{
  assert.notEqual(ctx.createBufferSource,original)
  assert.equal(Object.getPrototypeOf(ctx).createBufferSource,original)
  for(let i=0;i<3;i++)ctx.createBufferSource().start()
 })
 assert.equal(ctx.createBufferSource,original)
 assert.equal(Object.getOwnPropertyDescriptor(ctx,'createBufferSource'),undefined)
 assert.deepEqual(starts,[16,16,16]);assert.equal(c.sources.length,3)
 assert.equal(c.sources[0].rms,.25);assert.equal(c.sources[0].peak,.25)
 assert.deepEqual(c.sources.map((s:any)=>s.startFrame),[128,128,128])
 assert.equal(c.verify(144,16).sourcePhaseFrames,16)
 assert.throws(()=>c.verify(145,16),/phase/)
 assert.throws(()=>c.arm())
 assert.throws(()=>c.initialize(()=>{}),/initialization/)
 ctx.state='running'
 ctx.createBufferSource().start(17)
 assert.deepEqual(starts,[16,16,16,17])
 assert.equal(c.sources.length,3)
})

test('diagnostic initialization restores inherited and own factories after failures',()=>{
 for(const own of [false,true]){
  for(const failure of ['callback','start','state','clock','buffer','count']){
   const {ctx}=sourceFixture()
   const factory=ctx.createBufferSource
   if(own)Object.defineProperty(ctx,'createBufferSource',{value:factory,configurable:true,writable:false,enumerable:true})
   const original=Object.getOwnPropertyDescriptor(ctx,'createBufferSource')
   const c=diagnosticContext(ctx)
   c.arm()
   let escaped:(()=>unknown)|undefined
   assert.throws(()=>c.initialize(()=>{
    assert.notEqual(ctx.createBufferSource,factory)
    const node=ctx.createBufferSource()
    escaped=()=>node.start()
    if(failure==='callback')throw Error('Initialization failed')
    if(failure==='start')node.start(1)
    if(failure==='state')ctx.state='running'
    if(failure==='clock')ctx.currentTime+=1
    if(failure==='buffer')node.loop=false
    node.start()
   }),/Initialization failed|Uncontrolled diagnostic source start|Unexpected source buffer|Unexpected diagnostic source count/)
   assert.deepEqual(Object.getOwnPropertyDescriptor(ctx,'createBufferSource'),original)
   assert.equal(ctx.createBufferSource,factory)
   assert.equal(Object.getPrototypeOf(ctx).createBufferSource,factory)
   assert.ok(escaped)
   assert.throws(escaped,/Uncontrolled diagnostic source start/)
   assert.throws(()=>c.initialize(()=>{}),/initialization/)
   assert.deepEqual(Object.getOwnPropertyDescriptor(ctx,'createBufferSource'),original)
   assert.throws(()=>c.verify(144,16),/phase/)
  }
 }
})

test('diagnostic context preserves the branded receiver through deferred production audio',async()=>{
 const branded=new WeakSet<object>()
 const requireBrand=(value:object)=>{
  if(!branded.has(value))throw TypeError('Expected native BaseAudioContext identity')
 }
 const starts:number[]=[]
 const graphNode=()=>({gain:{value:0},connect(target:any){return target},disconnect(){}})
 class Context{
  sampleRate=44100
  currentTime=256/44100
  state='suspended'
  destination={}
  createGain(){requireBrand(this);return graphNode()}
  createWaveShaper(){requireBrand(this);return graphNode()}
  createBuffer(channels:number,length:number,rate:number){
   requireBrand(this)
   const data=new Float32Array(length)
   return {numberOfChannels:channels,length,sampleRate:rate,getChannelData:()=>data}
  }
  createBufferSource(){
   requireBrand(this)
   return {buffer:null,loop:false,start:(when:number)=>starts.push(when),stop(){},disconnect(){}}
  }
  async close(){requireBrand(this);this.state='closed'}
 }
 const ctx=new Context()
 branded.add(ctx)
 const original=ctx.createBufferSource
 const c=diagnosticContext(ctx)
 assert.equal(c.context,ctx)
 assert.throws(()=>requireBrand(new Proxy(ctx,{})),/BaseAudioContext/)
 const sound=audio(c.context,{speakers:false,deferSources:true})
 try{
  assert.equal(sound.context,ctx)
  requireBrand(sound.context)
  assert.equal(ctx.createBufferSource,original)
  assert.deepEqual(starts,[])
  const epoch=c.arm()
  assert.equal(epoch,256)
  c.initialize(()=>sound.initialize())
  assert.equal(ctx.createBufferSource,original)
  assert.equal(Object.getOwnPropertyDescriptor(ctx,'createBufferSource'),undefined)
  assert.deepEqual(starts,[epoch/ctx.sampleRate,epoch/ctx.sampleRate,epoch/ctx.sampleRate])
  assert.equal(c.sources.length,3)
  for(const source of c.sources){
   assert.equal(source.startFrame,epoch)
   assert.equal(source.loopFrames,ctx.sampleRate*8)
   assert.equal(source.channels,1)
   assert.ok(Number.isFinite(source.rms)&&source.rms>0)
   assert.match(source.floatWordHash,/^[0-9a-f]{8}$/)
  }
  const warm=Math.ceil(ctx.sampleRate*2/128)*128
  const phase=c.verify(epoch+warm,warm)
  assert.equal(phase.sourcePhaseFrames,warm)
  assert.equal(phase.sourcePhaseSeconds,warm/ctx.sampleRate)
  assert.throws(()=>c.verify(epoch+warm+1,warm),/phase/)
  for(const mode of ['still','wall','tram']){
   assert.equal(acceptanceMode(new URLSearchParams('soundCase='+mode)),mode)
   assert.equal(soundDurationMs,20000)
   assert.equal(soundFrames(ctx.sampleRate),882000)
   assert.equal(soundTime(mode,0),0)
   assert.equal(soundTime(mode,20),mode==='tram'?20:0)
  }
 }finally{await sound.close()}
 assert.equal(ctx.state,'closed')
})

test('diagnostic initialization restores a pre-existing own descriptor on success',()=>{
 const {ctx}=sourceFixture()
 const factory=ctx.createBufferSource
 Object.defineProperty(ctx,'createBufferSource',{value:factory,configurable:true,writable:false,enumerable:false})
 const original=Object.getOwnPropertyDescriptor(ctx,'createBufferSource')
 const c=diagnosticContext(ctx)
 c.arm()
 c.initialize(()=>{
  for(let i=0;i<3;i++)ctx.createBufferSource().start()
 })
 assert.deepEqual(Object.getOwnPropertyDescriptor(ctx,'createBufferSource'),original)
 assert.equal(ctx.createBufferSource,factory)
})

test('diagnostic clock rejects running, fractional and displaced epochs before interception',()=>{
 const {ctx}=sourceFixture()
 const original=ctx.createBufferSource
 const c=diagnosticContext(ctx)
 ctx.state='running'
 assert.throws(()=>c.arm(),/suspended/)
 ctx.state='suspended';ctx.currentTime=16.01
 assert.throws(()=>c.arm(),/epoch/)
 ctx.currentTime=16
 assert.equal(c.arm(),128)
 ctx.currentTime=17
 assert.throws(()=>c.initialize(()=>{}),/initialization/)
 assert.equal(ctx.createBufferSource,original)
 assert.equal(Object.getOwnPropertyDescriptor(ctx,'createBufferSource'),undefined)
})

test('solver targets retain unrounded production gains and reconstruct every active ID',()=>{
 const t=soundTelemetry('tram',48000),active=new Map<number,number[]>()
 for(const [i,time] of [0,0,.25,1,3,7].entries()){
  const f=frame(initial(),time,i+1),rows=pathTargets(f.paths)
  const update=t.record(f,1000+i,2+time,2+time,wallPose(0),96000)
  const catalog=t.summary().catalog
  for(const k of update.removed)active.delete(k)
  for(const [k,...values] of update.changes)active.set(k,values)
  assert.equal(active.size,f.paths.length)
  if(i===1){assert.equal(update.changes.length,0);assert.equal(update.added.length,0);assert.equal(update.removed.length,0)}
  for(const [k,v] of active){
   const original=f.paths.find((p:any)=>p.id===catalog[k].id)!
   const m=mix(original.path)
   assert.deepEqual(v,[m.delay,m.gain,m.pan,...original.path.power])
  }
  assert.deepEqual(update.levels,summarizeTargets(rows))
  assert.equal(update.levels.reduce((n:number,s:any)=>n+s.active,0),rows.length)
  assert.equal(update.offsetFrames,Math.round((2+time)*48000)-96000)
 }
 const summary=t.summary()
 assert.equal(summary.updates.length,6);assert.equal(summary.created-summary.dropped,active.size)
 assert.equal(summary.initialTargets.length,summary.updates[0].active)
 assert.doesNotThrow(()=>JSON.stringify(summary))
})

test('telemetry refuses overflow, geometry drift, duplicate IDs and clock regression',()=>{
 const f=frame(initial(),0),pose=wallPose(0)
 const t=soundTelemetry('still',48000,{updates:1,changedTargets:100000,activePaths:4096})
 t.record(f,1,2,2,pose)
 assert.throws(()=>t.record(f,2,3,3,pose),/capacity/)
 assert.throws(()=>pathTargets([f.paths[0],f.paths[0]]),/identity/)
 const u=soundTelemetry('still',48000)
 u.record(f,1,2,2,pose)
 assert.throws(()=>u.record(f,2,1,2,pose),/clock/)
 const changed=structuredClone(f);changed.scene.sources[1].at[0]+=.5
 assert.throws(()=>u.record(changed,2,3,3,pose),/changed/)
})

test('ideal stationary coherent transfer identifies cancellation independently of source spectrum',()=>{
 const route=(id:string,kind:string,delay:number)=>({id,kind,source:0,delay,gain:1,pan:0,bands:[1,0,0],power:1})
 const rows=[route('a','direct',.01),route('b','reflection',.011)]
 for(const channel of ['left','right']){
  const notch=coherentTransfer(rows,0,500,channel),peak=coherentTransfer(rows,0,1000,channel)
  assert.ok(notch.ratio!<1e-12);assert.ok(Math.abs(peak.ratio!-2)<1e-12)
  assert.equal(coherentTransfer([rows[0]],0,500,channel).ratio,1)
  assert.equal(coherentTransfer([rows[1]],0,500,channel).ratio,null)
 }
})
