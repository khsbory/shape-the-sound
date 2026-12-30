import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {sourceEnergy,lateFraction,arrivalPan} from '../plaza/source-energy.js'
import {sourceController,routing,stages} from '../plaza/source-bus.js'
import {acceptanceMode,diagnosticReport,wallPose} from '../plaza/acceptance.js'
import {soundTelemetry,soundTime,checkGeometry,cafePhaseEvidence,cafeFixture} from '../plaza/sound-case.js'
import {sourceManifest,sourcePhase} from '../plaza/source-loops.js'
import {compute} from '../plaza/engine.js'
import {initial} from '../plaza/model.js'
import {home,tramY} from '../plaza/street.js'
import {audio} from '../plaza/audio.js'
import {masterTarget} from '../plaza/audio-level.js'

function row(source:number,kind:string,delay:number,power:number[],x=1){
 return {source,path:{kind,delay,power,points:[[x,0,0],[0,0,0]]}}
}
function near(a:number,b:number,tol=1e-10){assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(a),Math.abs(b)),`${a} vs ${b}`)}
test('every positive row contributes regardless of ID, order, kind or broadband rank',()=>{
 const paths=[row(0,'direct',.9,[1,2,3]),row(0,'diffraction',.8,[2,3,4]),row(0,'reflection',.02,[4,5,6]),row(0,'reflection',.04,[2,4,6],-1),row(0,'reflection',.07,[10,20,30],-1),row(0,'unknown',.3,[1,1,1]),row(2,'reflection',.1,[0,0,0])]
 const before=structuredClone(paths),g=sourceEnergy(paths)
 assert.deepEqual(paths,before)
 for(let i=0;i<3;i++){
  near(g[0].dry[i],[20,13,17][i]);near(g[0].late[i],[0,22,33][i])
  near(g[0].dry[i]+g[0].late[i],g[0].total[i])
 }
 near(g[0].pan,(6+9+15-12-60+3)/105)
 assert.equal(g[0].count,6)
 for(const s of [1,2]){assert.equal(g[s].pan,0);assert.equal(g[s].power,0);assert.deepEqual(g[s].dry,[0,0,0]);assert.deepEqual(g[s].late,[0,0,0])}
 const reverse=sourceEnergy(paths.slice().reverse())[0]
 near(reverse.pan,g[0].pan)
 assert.equal(arrivalPan({points:[[1,1],[1,1]]}),0)
 assert.equal(lateFraction({kind:'unknown',delay:1}),0)
 assert.equal(lateFraction({kind:'reflection',delay:NaN}),0)
 for(const kind of ['direct','diffraction'])for(const delay of [0,.03,.05,1])assert.equal(lateFraction({kind,delay}),0)
 for(const [delay,value] of [[.03,0],[.04,.5],[.05,1]])near(lateFraction({kind:'reflection',delay}),value)
 for(const p of [[-1,0,0],[1,NaN,0],[1,2,Infinity],[1]])assert.throws(()=>sourceEnergy([row(0,'direct',0,p)]))
 assert.throws(()=>sourceEnergy([row(3,'direct',0,[1,1,1])]))
 assert.throws(()=>sourceEnergy([row(0,'direct',0,[Number.MAX_VALUE,Number.MAX_VALUE,0])]))
})

test('the production graph imports no path allocator and has no per-arrival delay factory',()=>{
 for(const file of ['audio','source-bus','source-energy','diffuse-return','audio-dsp']){
  const code=readFileSync(new URL(`../plaza/${file}.js`,import.meta.url),'utf8')
  assert.doesNotMatch(code,/createDelay\s*\(|pathSlots|pathBudget|voicePool|dspVoice|trackingTaps|\.sort\s*\(/)
 }
})
function clock(){
 const callbacks=new Map<number,()=>void>(),listeners=new Set<()=>void>()
 let serial=0
 const ctx={currentTime:0,state:'running',addEventListener(_name:string,f:()=>void){listeners.add(f)},removeEventListener(_name:string,f:()=>void){listeners.delete(f)}}
 const calls:any[][]=[[],[],[]]
 const buses=calls.map(log=>({update(g:any,t:number){log.push({g,t});return 1},snapshot(){return {count:log.length}}}))
 const controller=sourceController(ctx,buses,'stage3',{trace:true,schedule(fn:()=>void){callbacks.set(++serial,fn);return serial},unschedule(id:number){callbacks.delete(id)}})
 function wake(){const entries=[...callbacks];callbacks.clear();for(const [,fn] of entries)fn()}
 function state(s:string){ctx.state=s;for(const f of listeners)f()}
 function send(i:number){controller.update({time:i/1000,revision:i,paths:[row(0,'direct',.01,[i,2,3])]})}
 return {ctx,controller,calls,callbacks,wake,state,send,listeners}
}
test('context clock bounds batches, coalesces trailing controls and never replays suspended intervals',()=>{
 const g=clock()
 g.send(0)
 for(let i=1;i<=49;i++){g.ctx.currentTime=i/1000;g.send(i)}
 assert.equal(g.calls[0].length,1);assert.equal(g.callbacks.size,1)
 g.wake();assert.equal(g.calls[0].length,1);assert.equal(g.callbacks.size,1)
 g.ctx.currentTime=.05;g.wake()
 assert.equal(g.calls[0].at(-1).g.dry[0],49);assert.equal(g.callbacks.size,0)
 g.ctx.currentTime=.051;g.send(50);g.state('suspended')
 for(let i=51;i<500;i++)g.send(i)
 assert.equal(g.callbacks.size,0);assert.equal(g.calls[0].length,2)
 g.ctx.currentTime=9;g.state('running');g.controller.resume();g.wake()
 assert.equal(g.calls[0].length,3);assert.equal(g.calls[0].at(-1).g.dry[0],499)
 for(let i=0;i<2000;i++){
  g.ctx.currentTime=9+i/1000;g.send(500+i)
  if(i%3===0)g.wake()
  assert.ok(g.callbacks.size<=1)
 }
 g.ctx.currentTime=12;g.wake()
 for(const log of g.calls){
  for(let i=1;i<log.length;i++)assert.ok(log[i].t-log[i-1].t>=.05-1e-12)
  assert.ok(log.filter(x=>x.t>=9&&x.t<10).length<=20)
 }
 const s=g.controller.snapshot()
 assert.equal(s.pending,0);assert.equal(s.submitted,s.applied+s.coalesced)
 assert.equal(s.latest.revision,2499);assert.equal(s.history.length,s.applied)
 g.send(3000);g.controller.close();g.ctx.currentTime=13;g.wake()
 assert.equal(g.listeners.size,0);assert.equal(g.callbacks.size,0);assert.equal(g.controller.snapshot().latest.revision,2499)
})

test('stages share the exact scene clock, model geometry, material fingerprints and native phase',()=>{
 const rate=44100,warm=Math.ceil(rate*2/128)*128,epoch=256
 const phase={sourceEpochFrame:epoch,beginFrame:epoch+warm,sourcePhaseFrames:warm,sourcePhaseSeconds:warm/rate,
  sources:sourceManifest.map((e:any,i:number)=>({source:i,startFrame:epoch,loopFrames:e.frames,rate:e.rate,wavSha256:e.sha256,freesoundId:e.id,tag:e.tag,channels:1})),
  nativePhases:sourceManifest.map((e:any,source:number)=>({source,...sourcePhase(warm,rate,e.rate,e.frames)}))}
 const reports=[]
 for(const mode of stages){
  assert.equal(acceptanceMode(new URLSearchParams('soundCase='+mode)),mode)
  for(const extra of ['fps=30','record=180','shot=eye','benchmark=map','soundCase='+mode,'x=1'])assert.equal(acceptanceMode(new URLSearchParams('soundCase='+mode+'&'+extra)),null)
  const t=soundTelemetry(mode,rate)
  for(const [i,time] of [0,.25,1,5,10,19.99,20].entries()){
   const f=compute({state:initial(),walker:home,present:true,overview:true,time:soundTime(mode,time),revision:i+1})
   checkGeometry(mode,f,wallPose(0));assert.equal(f.scene.sources[0].at[1],tramY(time))
   t.record(f,time*1000,time+2,time+2,wallPose(0),epoch+warm)
  }
  const d=diagnosticReport(mode,{telemetry:t,phase,control:{epoch,sources:phase.sources}})
  assert.deepEqual(d.activeSources,mode==='stage3'?[0,1,2]:[0]);assert.equal(d.reverb,mode!=='stage1')
  assert.equal(d.telemetry.dsp.revision,'2L');assert.equal(d.telemetry.playback,null)
  reports.push({phase:cafePhaseEvidence(phase,rate),updates:d.telemetry.updates})
 }
 assert.deepEqual(reports[0],reports[1]);assert.deepEqual(reports[1],reports[2])
 const changed=structuredClone(phase);changed.sources[0].wavSha256='changed'
 assert.throws(()=>cafePhaseEvidence(changed,rate),/material/)
 for(const mode of ['cafe-off','cafe-on']){
  assert.deepEqual(routing(mode),{mode,activeSources:[0,1,2],reverb:true})
  assert.equal(cafeFixture(mode).evidence.time,0)
 }
})

function graph(){
 const nodes:any[]=[],sources:any[]=[],events:any[]=[],panners:any[]=[],fields:any[]=[]
 const param=()=>({value:0,setTargetAtTime(value:number,t:number,tau:number){events.push({value,t,tau});this.value=value}})
 function node(kind:string){const n:any={kind,next:[],connect(to:any){this.next.push(to);return to},disconnect(){this.next=[]}};nodes.push(n);return n}
 const ctx:any={sampleRate:48000,currentTime:0,state:'running',destination:node('destination'),
  createGain(){return Object.assign(node('gain'),{gain:param()})},createWaveShaper(){return node('shaper')},
  createBiquadFilter(){return Object.assign(node('filter'),{frequency:param(),Q:param()})},
  createStereoPanner(){const n=Object.assign(node('panner'),{pan:param()});panners.push(n);return n},
  createConvolver(){const n=node('convolver');fields.push(n);return n},
  createDelay(){throw Error('Individual arrival delay')},
  createBuffer(c:number,n:number,r:number){const data=Array.from({length:c},()=>new Float32Array(n));return {sampleRate:r,length:n,numberOfChannels:c,getChannelData:(i:number)=>data[i]}},
  createBufferSource(){const n=Object.assign(node('source'),{starts:0,stops:0,start(){this.starts++},stop(){this.stops++}});sources.push(n);return n},
  async close(){this.state='closed'},async resume(){this.state='running'}}
 return {ctx,nodes,sources,events,panners,fields}
}
for(const mode of ['production',...stages,'cafe-off','cafe-on'])test(`persistent graph and diagnostic masks ${mode}`,async()=>{
 const g=graph(),bus=audio(g.ctx,{speakers:false,deferSources:true,diagnosticMode:mode==='production'?null:mode})
 try{
  bus.initialize();bus.initialize()
  assert.equal(g.sources.length,3);assert.equal(g.panners.length,3);assert.equal(g.fields.length,3)
  assert.ok(g.fields.every(n=>n.normalize===false));assert.ok(g.sources.every(n=>n.starts===1&&n.loop))
  for(const field of g.fields){
   let n=field
   for(let k=0;k<4;k++){
    assert.equal(n.next.length,1);n=n.next[0]
    assert.equal(n.type,'highpass');assert.equal(n.frequency.value,250)
    near(10**(n.Q.value/20),1/(2*Math.cos((2*k+1)*Math.PI/16)))
   }
  }
  const count=g.nodes.length
  const paths=[0,1,2].flatMap(s=>[row(s,'direct',.8,[1e6,2e6,3e6]),row(s,'reflection',.09,[3e5,2e5,1e5],-1)])
  bus.volume(.35);bus.volume(.35);assert.equal(g.events.length,1);assert.equal(g.events[0].value,masterTarget(.35))
  bus.update({paths,time:0,revision:1})
  const first=bus.pathState,route=routing(mode)
  assert.deepEqual(first.activeSources,route.activeSources);assert.equal(first.reverb,route.reverb)
  for(const [i,b] of first.buses.entries()){
   const active=route.activeSources.includes(i)
   assert.deepEqual(b.dry,active?[1.3e6,2e6,3e6]:[0,0,0])
   assert.deepEqual(b.late,active&&route.reverb?[0,2e5,1e5]:[0,0,0])
   near(b.pan,active?5.4/6.6:0);assert.equal(b.batches,active?1:0)
   if(active){assert.deepEqual(b.dryGains,first.buses[0].dryGains);assert.deepEqual(b.lateGains,first.buses[0].lateGains)}
  }
  const writes=g.events.length
  for(let i=1;i<=100;i++){g.ctx.currentTime=i*.1;bus.update({paths:paths.map((p,j)=>({...p,id:`${i}/${j}`})),time:i/10,revision:i+1})}
  assert.equal(g.events.length,writes);assert.equal(g.nodes.length,count)
  g.ctx.currentTime=11;bus.update({paths:[],revision:102})
  const result=JSON.parse(JSON.stringify(bus.pathState))
  assert.ok(result.buses.every((b:any)=>b.pan===0&&[...b.dry,...b.late,...b.dryGains,...b.lateGains].every((v:number)=>v===0)))
  assert.ok(g.events.every(e=>e.tau===.05&&Number.isFinite(e.value)))
  if(mode!=='production'){
   assert.equal(result.history.length,result.applied)
   assert.deepEqual(result.history[0].writes,result.buses.map((b:any)=>b.writes/2))
  }else assert.equal(result.history,null)
 }finally{await bus.close()}
 assert.ok(g.sources.every(n=>n.stops===1));assert.equal(g.ctx.state,'closed')
})
