import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {acceptanceMode,diagnosticReport,wallPose} from '../plaza/acceptance.js'
import {cafeSetup,cafeFixture,cafePhaseEvidence,validateCafePair,checkGeometry,diagnosticContext,soundTelemetry,soundTime,soundFrames,pathTargets,summarizeTargets} from '../plaza/sound-case.js'
import {sourceCache,sourceManifest,recordedBuffer} from '../plaza/source-loops.js'
import {compute,street} from '../plaza/engine.js'
import {initial,command,flatten} from '../plaza/model.js'
import {home,tramY} from '../plaza/street.js'
import {gameplayBlock} from '../plaza/collision.js'
import {solve} from '../src/acoustic.ts'
import {defaultVolume,masterTarget} from '../plaza/audio-level.js'

const modes=['cafe-off','cafe-on']
const select=(q:string)=>acceptanceMode(new URLSearchParams(q))

test('café routes require one isolated exact query and freeze the existing trajectory',()=>{
 for(const mode of modes){
  assert.equal(select('soundCase='+mode),mode)
  for(const extra of ['record=180','fps=30','shot=eye','benchmark=map','release=1','audioStartProbe=1','soundCase='+mode,'other=1'])assert.equal(select('soundCase='+mode+'&'+extra),null)
  for(const t of [0,1,10,19.999,20,30])assert.equal(soundTime(mode,t),0)
  assert.throws(()=>soundTime(mode,-1))
 }
 for(const q of ['cafe','Cafe-off','cafe-On','cafe-off ','cafe-still','cafe-off&soundCase=cafe-on'])assert.equal(select('soundCase='+q),null)
 for(const mode of ['still','wall','tram'])assert.equal(select('soundCase='+mode),mode)
 assert.equal(select('record=180'),'record');assert.equal(select('fps=30'),'fps')
 assert.throws(()=>cafeSetup('wall'))
})

test('example geometry changes exactly the editable glass and uses the true café height',()=>{
 const pair=modes.map(mode=>cafeFixture(mode))
 const frames=pair.map((fixture,i)=>{
  const setup=fixture.setup
  assert.deepEqual(setup.state,command(initial(),'example'))
  assert.deepEqual(setup.state[1],[-4,0,0]);assert.deepEqual(setup.walker,home)
  assert.equal(setup.present,Boolean(i));assert.equal(setup.time,0)
  assert.equal(gameplayBlock(setup.state,setup.present,setup.walker),null)
  const worker=compute({...setup,revision:1}),before=structuredClone(worker)
  const f=fixture.frame(worker)
  assert.deepEqual(worker,before)
  assert.deepEqual(worker.scene.listener,[home.x,-home.z,1.68])
  const exact=street(setup.state,setup.present)
  exact.sources[0].at[1]=tramY(0)
  assert.deepEqual(f.scene,exact);assert.deepEqual(f.scene.listener,[0,0,1.3])
  assert.equal(f.scene.sources[0].at[1],0)
  checkGeometry(modes[i],f,setup.state[1])
  assert.throws(()=>checkGeometry(modes[i],worker,setup.state[1]),/geometry/)
  assert.throws(()=>checkGeometry(modes[i],f,wallPose(0)),/glass/)
  assert.throws(()=>checkGeometry(modes[1-i],f,setup.state[1]))
  const expected=solve(exact),actual=summarizeTargets(pathTargets(f.paths))
  const flattened=flatten(expected)
  assert.equal(f.paths.length,flattened.length)
  for(const [j,p] of flattened.entries()){
   const parts=p.id.split('/')
   if(!setup.present)for(let k=2;k<parts.length-1;k++)if(+parts[k]>0)parts[k]=String(+parts[k]+1)
   assert.equal(f.paths[j].id,parts.join('/'))
   assert.deepEqual(f.paths[j].path,p.path)
  }
  for(const [j,result] of expected.entries()){
   const bands=Array.from(result.power) as number[]
   const report=fixture.evidence.modeled[i?'on':'off'][j]
   assert.deepEqual(report.bands,bands)
   assert.deepEqual(report.bandDb,bands.map(p=>p>0?10*Math.log10(p):null))
   assert.equal(report.db,10*Math.log10(bands.reduce((a,b)=>a+b,0)))
   assert.ok(Math.abs(actual[j].db!-worker.db[j])<1e-8)
   for(let k=0;k<3;k++)assert.ok(Math.abs(actual[j].bands[k]-bands[k])<=1e-9*Math.max(1,bands[k]))
  }
  return f
 })
 assert.deepEqual(frames[0].scene.sources,frames[1].scene.sources)
 assert.deepEqual(frames[0].scene.surfaces,frames[1].scene.surfaces.filter((_:unknown,i:number)=>i!==1))
 assert.deepEqual(frames[0].state,frames[1].state)
 assert.deepEqual(pair[0].evidence.modeled,pair[1].evidence.modeled)
 assert.ok(frames[1].db[0]<frames[0].db[0])
 assert.equal(pair[0].evidence.modeled.deltaDb[0],frames[1].db[0]-frames[0].db[0])
 assert.deepEqual(pair[0].evidence.bandsHz,[125,1000,4000])
})

test('café fixture rejects alternate worker scenes and acoustic drift',()=>{
 for(const mode of modes){
  const fixture=cafeFixture(mode),setup=fixture.setup
  const worker=compute({...setup,revision:2})
  const alternatives=[
   compute({...setup,state:initial(),revision:3}),
   compute({...setup,present:!setup.present,revision:4}),
   compute({...setup,time:1,revision:5}),
   compute({...setup,walker:{...home,x:home.x+.5},revision:6}),
   compute({...setup,state:command(setup.state,'pose',[-4,.5,0]),revision:7})
  ]
  for(const other of alternatives)assert.throws(()=>fixture.frame(other))
  for(const mutate of [
   (f:any)=>{f.scene.listener[2]=1.3},
   (f:any)=>{f.scene.sources[1].levels[0]++},
   (f:any)=>{f.scene.surfaces[0].origin[0]++},
   (f:any)=>{f.db[1]+=.1}
  ]){
   const changed=structuredClone(worker);mutate(changed)
   assert.throws(()=>fixture.frame(changed))
  }
  const t=soundTelemetry(mode,48000),pose=setup.state[1]
  const first=fixture.frame(worker)
  const a=t.record(first,1,0,0,pose)
  const b=t.record(fixture.frame(compute({...setup,revision:8})),2,2,2,pose,96000)
  assert.equal(a.geometry.present,setup.present);assert.equal(b.changes.length,0)
  assert.equal(b.offsetFrames,0);assert.deepEqual(a.geometry.listener,[0,0,1.3])
  const changed=structuredClone(first);changed.paths[0].path.delay+=.001
  assert.throws(()=>t.record(changed,3,3,3,pose),/paths changed/)
  const moved=structuredClone(first);moved.scene.listener[2]=1.68
  assert.throws(()=>t.record(moved,3,3,3,pose),/geometry/)
 }
})

async function stagedLoops(){
 const cache=sourceCache({page:'http://127.0.0.1:4173/',base:'./',fetcher:async(url:string)=>{
  const file=new URL(url).pathname.split('/').at(-1)!
  const bytes=Uint8Array.from(await readFile(new URL('../public/sfx/'+file,import.meta.url))).buffer
  return {ok:true,arrayBuffer:async()=>bytes}
 }})
 return cache.preload()
}
function phaseFromBuffers(loops:any[],rate:number,epoch:number){
 const ctx={sampleRate:rate,currentTime:epoch/rate,state:'suspended',
  createBuffer(numberOfChannels:number,length:number,sampleRate:number){
   const data=new Float32Array(length)
   return {numberOfChannels,length,sampleRate,getChannelData:()=>data}
  },
  createBufferSource(){return {buffer:null as any,loop:false,start(_when?:number){}}}}
 const control=diagnosticContext(ctx,loops)
 assert.equal(control.arm(),epoch)
 control.initialize(()=>{
  for(const loop of loops){
   const node=ctx.createBufferSource();node.buffer=recordedBuffer(ctx,loop);node.loop=true;node.start()
  }
 })
 const warm=Math.ceil(rate*2/128)*128
 return {ctx,control,phase:control.verify(epoch+warm,warm)}
}

test('production diagnostic report carries actual staged buffer provenance and both solver models',async()=>{
 const loops=await stagedLoops()
 for(const rate of [44100,48000,96000]){
  const reports=modes.map((mode,i)=>{
   const capture=phaseFromBuffers(loops,rate,256+i*128)
   const cafe=cafeFixture(mode),telemetry=soundTelemetry(mode,rate)
   const f=cafe.frame(compute({...cafe.setup,revision:i+1}))
   telemetry.record(f,1,capture.ctx.currentTime,capture.ctx.currentTime,cafe.setup.state[1])
   const r=JSON.parse(JSON.stringify(diagnosticReport(mode,{...capture,cafe,telemetry})))
   assert.equal(r.axis,mode);assert.equal(r.normalization,false);assert.equal(r.physicalOutputRequested,false)
   assert.equal(r.cafe.mode,mode);assert.equal(r.cafe.present,Boolean(i))
   assert.deepEqual(r.cafe.wallPose,[-4,0,0]);assert.deepEqual(r.cafe.listener,[0,0,1.3])
   assert.equal(r.cafe.time,0);assert.equal(r.cafe.walkerHeight,1.68)
   assert.equal(r.telemetry.masterTarget,masterTarget(defaultVolume));assert.equal(defaultVolume,.35)
   assert.equal(r.telemetry.updates.length,1)
   assert.equal(r.cafe.startingPhase.warmFrames,Math.ceil(rate*2/128)*128)
   for(const [j,e] of sourceManifest.entries()){
    const p=r.cafe.startingPhase.offsets[j]
    assert.equal(p.wavSha256,e.sha256);assert.equal(p.loopFrames,e.frames)
    assert.equal(p.nativeFrame*rate+p.fractionNumerator,r.cafe.startingPhase.warmFrames*e.rate)
    assert.equal(r.sources[j].freesoundId,e.id)
    assert.equal(r.sources[j].startFrame,r.sourceEpochFrame)
    assert.equal(r.cafe.modeled.off[j].bandDb.length,3);assert.equal(r.cafe.modeled.on[j].bandDb.length,3)
   }
   for(const mutate of [
    (p:any)=>{p.nativePhases[0].nativeFrame++},
    (p:any)=>{p.sources[1].startFrame++},
    (p:any)=>{p.sources[2].wavSha256='wrong'},
    (p:any)=>{p.beginFrame++},
    (p:any)=>{p.sourcePhaseFrames++}
   ]){
    const phase=structuredClone(capture.phase);mutate(phase)
    assert.throws(()=>cafePhaseEvidence(phase,rate))
   }
   return r
  })
  assert.notEqual(reports[0].sourceEpochFrame,reports[1].sourceEpochFrame)
  assert.deepEqual(reports[0].cafe.startingPhase,reports[1].cafe.startingPhase)
  assert.deepEqual(reports[0].cafe.modeled,reports[1].cafe.modeled)
  assert.equal(soundFrames(rate),20*rate)
 }
 assert.throws(()=>validateCafePair(null,null),/Incomplete/)
})

// Optional independent rollout evidence. Never synthesize a successful PCM report.
const offPath=process.env.ASTRA_CAFE_OFF_REPORT,onPath=process.env.ASTRA_CAFE_ON_REPORT
test('paired production café JSON reports have continuous matched muted captures',{
 skip:!offPath&&!onPath?'Supply both operator capture reports to check the production pair':false
},async()=>{
 assert.ok(offPath&&onPath,'Both production report paths are required')
 const off=JSON.parse(await readFile(offPath,'utf8')),on=JSON.parse(await readFile(onPath,'utf8'))
 const result=validateCafePair(off,on)
 assert.ok(result.modeled.deltaDb[0]<0)
 assert.deepEqual(result.listener,[0,0,1.3]);assert.deepEqual(result.wallPose,[-4,0,0])
 const altered=structuredClone(on);altered.diagnostic.phase.nativePhases[1].nativeFrame++
 assert.throws(()=>validateCafePair(off,altered))
 assert.throws(()=>validateCafePair(on,off))
})
