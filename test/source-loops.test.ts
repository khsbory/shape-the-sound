import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {parseWave,sourceCache,sourceManifest,sourceURL,sourcePhase,inspectPCM,recordedBuffer,bufferEvidence} from '../plaza/source-loops.js'
import {commonGain,defaultVolume,masterTarget,outputBound,outputCurve} from '../plaza/audio-level.js'
import {diagnosticContext} from '../plaza/sound-case.js'
import {audio} from '../plaza/audio.js'

function wave(values:number[],bits=16,code=1,rate=48000){
 const stride=bits/8,size=values.length*stride
 const bytes=new ArrayBuffer(54+size+(size&1)),v=new DataView(bytes)
 const tag=(offset:number,s:string)=>{for(let i=0;i<s.length;i++)v.setUint8(offset+i,s.charCodeAt(i))}
 const u16=(p:number,x:number)=>v.setUint16(p,x,true),u32=(p:number,x:number)=>v.setUint32(p,x,true)
 tag(0,'RIFF');u32(4,bytes.byteLength-8);tag(8,'WAVE');tag(12,'JUNK');u32(16,1);v.setUint8(20,9)
 tag(22,'fmt ');u32(26,16);u16(30,code);u16(32,1);u32(34,rate);u32(38,rate*stride);u16(42,stride);u16(44,bits)
 tag(46,'data');u32(50,size)
 values.forEach((x,i)=>{
  const p=54+i*stride
  if(code===3)v.setFloat32(p,x,true)
  else if(bits===16)v.setInt16(p,x,true)
  else if(bits===24){u16(p,x&65535);v.setInt8(p+2,x>>16)}
  else v.setInt32(p,x,true)
 })
 return bytes
}
const sha=(bytes:ArrayBuffer)=>createHash('sha256').update(new Uint8Array(bytes)).digest('hex')
const page='http://127.0.0.1:4173/demo/index.html?record=180'
const fixture=()=>{
 const amplitudes=[1541,1475,1179]
 const files=sourceManifest.map((_:unknown,i:number)=>wave(Array.from({length:5+i},(_,j)=>j%2?-amplitudes[i]:amplitudes[i])))
 const manifest=sourceManifest.map((x:any,i:number)=>({...x,frames:5+i,sha256:sha(files[i]),wavBytes:files[i].byteLength,
  loopDurationSec:(5+i)/48000,rms:amplitudes[i]/32768,peak:amplitudes[i]/32768}))
 return {files,manifest}
}
function fakeContext(){
 const starts:number[]=[],nodes:any[]=[],gains:any[]=[]
 const node=()=>({connect(x:any){return x},disconnect(){}})
 return {starts,nodes,gains,state:'suspended',sampleRate:44100,currentTime:256/44100,destination:{},
  createBuffer(channels:number,length:number,rate:number){
   const pcm=new Float32Array(length)
   return {numberOfChannels:channels,length,sampleRate:rate,getChannelData:()=>pcm}
  },
  createBufferSource(){
   const n={...node(),buffer:null as any,loop:false,start:(when:number)=>starts.push(when),stop(){}}
   nodes.push(n);return n
  },
  createGain(){const gain={value:0,cancelAndHoldAtTime(){},linearRampToValueAtTime(x:number){this.value=x}};gains.push(gain);return {...node(),gain}},
  createWaveShaper:node,async close(){this.state='closed'}}
}

test('mono RIFF decoding respects padding, signed widths, floating point and native rate',()=>{
 for(const bits of [16,24,32]){
  const x=2**(bits-1),r=parseWave(wave([-x,0,x/2],bits))
  assert.deepEqual([...r.samples],[-1,0,.5]);assert.equal(r.rate,48000);assert.equal(r.frames,3)
 }
 const f=parseWave(wave([-.25,.125],32,3,44100))
 assert.deepEqual([...f.samples],[-.25,.125]);assert.equal(f.rate,44100)
 assert.deepEqual(inspectPCM(f.samples).floatWordHash,f.floatWordHash)
 assert.throws(()=>parseWave(wave([NaN],32,3)),/sample/)
 assert.throws(()=>parseWave(wave([2],32,3)),/sample/)
 assert.throws(()=>parseWave(wave([])),/samples/)
 const bytes=wave([0,1]);new DataView(bytes).setUint16(32,2,true)
 assert.throws(()=>parseWave(bytes),/mono/)
 assert.throws(()=>parseWave(bytes.slice(0,-1)),/RIFF/)
 const truncated=wave([0,1]);new DataView(truncated).setUint32(50,100,true)
 assert.throws(()=>parseWave(truncated),/Truncated/)
})

test('public source paths resolve from the document base and reject cross-origin assets',()=>{
 assert.equal(sourceURL('tram.wav','./',page),'http://127.0.0.1:4173/demo/sfx/tram.wav')
 assert.equal(sourceURL('tram.wav','/',page),'http://127.0.0.1:4173/sfx/tram.wav')
 assert.equal(sourceURL('tram.wav','/game/',page),'http://127.0.0.1:4173/game/sfx/tram.wav')
 assert.throws(()=>sourceURL('tram.wav','https://example.invalid/',page),/Same-origin/)
})

test('concurrent preload shares work, rejects failed and altered bytes, retries atomically',async()=>{
 const {files,manifest}=fixture()
 let count=0,mode='http'
 const cache=sourceCache({manifest,page,base:'./',fetcher:async(url:string,options:any)=>{
  count++;assert.equal(options.mode,'same-origin');assert.equal(options.redirect,'error')
  const i=manifest.findIndex((e:any)=>url.endsWith('/'+e.file))
  assert.ok(i>=0)
  return {ok:mode!=='http'||i!==0,status:404,arrayBuffer:async()=>mode==='corrupt'&&i===1?files[0]:files[i]}
 }})
 assert.equal(cache.status,'idle')
 const p=cache.preload();assert.equal(p,cache.preload());assert.equal(cache.status,'loading')
 await assert.rejects(p,/tram.wav.*404/);assert.equal(cache.value,null);assert.equal(cache.status,'error')
 mode='corrupt';await assert.rejects(cache.preload(),/guitar.wav.*SHA-256/);assert.equal(cache.value,null)
 mode='ok';const loops=await cache.preload();assert.equal(cache.status,'ready');assert.equal(cache.error,null)
 assert.equal(await cache.preload(),loops);assert.equal(count,9)
 assert.deepEqual(loops.map((x:any)=>x.evidence.tag),['tram','guitar','fountain'])
 const ctx=fakeContext(),b=recordedBuffer(ctx,loops[0]);assert.equal(b.sampleRate,48000)
 assert.equal(bufferEvidence(b).floatWordHash,inspectPCM(b.getChannelData(0)).floatWordHash)
 b.getChannelData(0).fill(0)
 assert.ok(recordedBuffer(ctx,loops[0]).getChannelData(0)[0]>0)
})

test('preload rejects mismatched grid, size and per-source amplitude references even with a matching digest',async()=>{
 const {files,manifest}=fixture()
 const cases:[Record<string,number>,RegExp][]=[
  [{wavBytes:files[0].byteLength+2},/byte length/],
  [{frames:6},/sample grid/],
  [{rate:44100},/sample grid/],
  [{channels:2},/sample grid/],
  [{pcmBits:24},/sample grid/],
  [{loopDurationSec:6/48000},/sample grid/],
  [{rms:.045},/loop RMS/],
  [{peak:.5},/loop peak/],
  [{rms:NaN},/loop RMS/],
  [{peak:NaN},/loop peak/]
 ]
 for(const [override,reason] of cases){
  const cache=sourceCache({manifest:[{...manifest[0],...override}],page,base:'./',
   fetcher:async()=>({ok:true,arrayBuffer:async()=>files[0]})})
  await assert.rejects(cache.preload(),reason)
  assert.equal(cache.value,null);assert.equal(cache.status,'error')
 }
 const floatBytes=wave([.125,-.125],32,3)
 const cache=sourceCache({manifest:[{...manifest[0],frames:2,loopDurationSec:2/48000,pcmBits:32,rms:.125,peak:.125,
  wavBytes:floatBytes.byteLength,sha256:sha(floatBytes)}],page,base:'./',
  fetcher:async()=>({ok:true,arrayBuffer:async()=>floatBytes})})
 await assert.rejects(cache.preload(),/sample grid/)
})

test('native seek wraps exactly and preserves fractional phase across different sample grids',()=>{
 assert.deepEqual(sourcePhase(204480,48000,48000,204480),{nativeFrame:0,fractionNumerator:0,fractionDenominator:48000})
 assert.equal(sourcePhase(204481,48000,48000,204480).nativeFrame,1)
 const n=Math.ceil(88200/128)*128,p=sourcePhase(n,44100,48000,204480)
 assert.equal(p.nativeFrame*44100+p.fractionNumerator,n*48000)
 assert.throws(()=>sourcePhase(-1,44100,48000,10));assert.throws(()=>sourcePhase(0,0,48000,10))
})

test('three distinct native buffers start once at a suspended epoch and keep matched evidence',async()=>{
 const {files,manifest}=fixture()
 const cache=sourceCache({manifest,page,base:'./',fetcher:async(url:string)=>({ok:true,arrayBuffer:async()=>files[manifest.findIndex((e:any)=>url.endsWith(e.file))]})})
 const loops=await cache.preload(),results:any[]=[]
 for(const mode of ['still','wall','tram']){
  const ctx=fakeContext(),c=diagnosticContext(ctx,loops),bus=audio(ctx,{speakers:false,deferSources:true,loops})
  try{
   assert.equal(ctx.starts.length,0);const epoch=c.arm()
   c.initialize(()=>bus.initialize());bus.initialize()
   assert.deepEqual(ctx.starts,[epoch/44100,epoch/44100,epoch/44100],mode)
   assert.ok(ctx.nodes.every(n=>n.loop));assert.equal(ctx.nodes.length,3)
   assert.deepEqual(c.sources.map((s:any)=>s.loopFrames),[5,6,7])
   assert.ok(c.sources.every((s:any)=>s.rate===48000&&s.material==='recorded'))
   const warm=Math.ceil(88200/128)*128,phase=c.verify(epoch+warm,warm)
   assert.throws(()=>c.verify(epoch+warm+1,warm),/phase/)
   results.push({sources:c.sources,phases:phase.nativePhases,materials:bus.sourceMaterials})
   bus.volume(defaultVolume);assert.equal(ctx.gains[0].value,masterTarget(defaultVolume))
  }finally{await bus.close()}
  assert.equal(ctx.state,'closed')
 }
 assert.deepEqual(results[0],results[1]);assert.deepEqual(results[1],results[2])
})

test('one common pre-limiter scale preserves ratios and bounded sample output',()=>{
 assert.ok(commonGain>=35&&commonGain<=55);assert.equal(defaultVolume,.35)
 assert.equal(masterTarget(.35),.35*.55*commonGain)
 assert.equal(masterTarget(0),0);assert.equal(masterTarget(-1),0);assert.equal(masterTarget(NaN),0)
 assert.equal(masterTarget(2),masterTarget(1))
 for(const x of [.001,.1,1])assert.ok(Math.abs(masterTarget(x)/(.55*x)-commonGain)<1e-12)
 const curve=outputCurve()
 assert.equal(curve.length,4097);assert.equal(curve[2048],0)
 assert.ok(curve.every((v,i)=>Number.isFinite(v)&&Math.abs(v)<=outputBound&&(!i||v>=curve[i-1])))
 assert.ok(20*Math.log10(outputBound)<-1)
})

test('staged CC0 loop files match the supplied digests, grids and distinct full-loop RMS and peaks',async()=>{
 const cache=sourceCache({page,base:'./',fetcher:async(url:string)=>{
  const file=new URL(url).pathname.split('/').at(-1)!
  assert.ok(sourceManifest.some((e:any)=>e.file===file))
  const bytes=await readFile(new URL('../public/sfx/'+file,import.meta.url))
  return {ok:true,arrayBuffer:async()=>Uint8Array.from(bytes).buffer}
 }})
 const loops=await cache.preload()
 const rms=[0.045481257079774004,0.04499863755156179,0.035991442893249646]
 const peaks=[0.255706787109375,0.251068115234375,0.53982954051927]
 assert.deepEqual(loops.map((item:any)=>item.evidence.loopFrames),[1080000,1006541,811200])
 assert.deepEqual(loops.map((item:any)=>item.evidence.bytes),[2160044,2013126,1622444])
 assert.deepEqual(loops.map((item:any)=>item.evidence.freesoundId),['361055','615550','663691'])
 assert.deepEqual(sourceManifest.map((e:any)=>e.rms),rms)
 assert.deepEqual(sourceManifest.map((e:any)=>e.peak),peaks)
 for(const [i,item] of loops.entries()){
  const e=item.evidence
  assert.equal(e.source,i);assert.equal(e.tag,sourceManifest[i].tag);assert.equal(e.file,sourceManifest[i].file)
  assert.equal(e.license,'CC0-1.0');assert.equal(e.material,'recorded')
  assert.equal(e.wavSha256,sourceManifest[i].sha256);assert.equal(e.rate,48000);assert.equal(e.channels,1)
  assert.equal(e.encoding,'pcm');assert.equal(e.bits,16);assert.equal(e.frames,e.loopFrames)
  assert.match(e.floatWordHash,/^[0-9a-f]{8}$/)
  assert.ok(Math.abs(e.rms-rms[i])<.0001)
  assert.ok(Math.abs(e.peak-peaks[i])<.0001)
  assert.ok(e.rms>0&&e.rms<e.peak&&e.peak<1)
  assert.ok(Number.isFinite(e.first)&&Number.isFinite(e.last))
 }
 assert.ok(loops[0].evidence.rms>loops[1].evidence.rms)
 assert.ok(loops[1].evidence.rms>loops[2].evidence.rms)
 const tram=loops[0].evidence
 assert.ok(Math.abs(tram.rms-rms[0])<1e-12)
 assert.equal(tram.peak,peaks[0])
 assert.equal(Math.abs(tram.last-tram.first),0.00970458984375)
})

test('manifest records the supplied offline integrated loudness and static asset gains',()=>{
 // These assertions check supplied metadata. Independent FFmpeg measurement is external.
 assert.deepEqual(sourceManifest.map((e:any)=>e.targetLufs),[-27.94,-27.94,-27.94])
 assert.deepEqual(sourceManifest.map((e:any)=>e.measuredLufs),[-27.93,-27.94,-27.94])
 assert.deepEqual(sourceManifest.map((e:any)=>e.preNormalizationLufs),[-18.58,-27.94,-26.0])
 assert.deepEqual(sourceManifest.map((e:any)=>e.normalizationGainDb),[-9.360000000000003,0,-1.9400000000000013])
 assert.deepEqual(sourceManifest.map((e:any)=>e.measuredTruePeakDbtp),[-11.84,-12.0,-4.28])
 for(const e of sourceManifest){
  assert.ok(Math.abs(e.preNormalizationLufs+e.normalizationGainDb-e.targetLufs)<1e-12)
  if(e.tag==='tram')assert.ok(Math.abs(e.measuredLufs-e.targetLufs-.01)<1e-12)
  else assert.equal(e.measuredLufs,e.targetLufs)
 }
})

test('approved loops have distinct periods and exact source identities',async()=>{
 const expected=[
  ['tram','361055',1080000,'ec97931d6d68e37ddc9a227cd647a0c442b17a622a5802fbf0a26048f4cf1d9a'],
  ['guitar','615550',1006541,'2afbbe77db6ddd2d314936f98d902715c53c5d86293126db1ddf495db8b98229'],
  ['fountain','663691',811200,'c1619e1879fc0a04d9e531affedf515bed3a32a1a77f98fcc587e39b74f2f3fe']
 ]
 const durations=[22.5,20.969604166666667,16.9]
 const sizes=[2160044,2013126,1622444]
 assert.deepEqual(sourceManifest.map((e:any)=>[e.tag,e.id,e.frames,e.sha256]),expected)
 assert.deepEqual(sourceManifest.map((e:any)=>e.loopDurationSec),durations)
 assert.deepEqual(sourceManifest.map((e:any)=>e.wavBytes),sizes)
 assert.equal(new Set(sourceManifest.map((e:any)=>e.frames)).size,3)
 const ranges=[[2.2,15.0],[26.5,40.7]]
 const selectedFrames=ranges.reduce((n,[a,b])=>n+Math.round(b*48000)-Math.round(a*48000),0)
 assert.equal(sourceManifest[0].frames,selectedFrames-2*2.25*48000)
 assert.ok(sourceManifest[0].loopDurationSec>=20)
 for(const [i,e] of sourceManifest.entries()){
  assert.equal(e.source,i);assert.equal(e.file,expected[i][0]+'.wav')
  assert.equal(e.rate,48000);assert.equal(e.channels,1);assert.equal(e.pcmBits,16)
  const bytes=Uint8Array.from(await readFile(new URL('../public/sfx/'+e.file,import.meta.url))).buffer
  assert.equal(sha(bytes),expected[i][3]);assert.equal(bytes.byteLength,44+2*e.frames)
  assert.equal(bytes.byteLength,sizes[i])
  const decoded=parseWave(bytes)
  assert.equal(decoded.bits,16);assert.equal(decoded.encoding,'pcm');assert.equal(decoded.rate,48000)
  assert.equal(decoded.frames,e.frames)
  assert.ok(Math.abs(decoded.frames/decoded.rate-durations[i])<1e-12)
  assert.equal(sourcePhase(e.frames,48000,e.rate,e.frames).nativeFrame,0)
  assert.equal(sourcePhase(e.frames+1,48000,e.rate,e.frames).nativeFrame,1)
 }
})

test('tram native PCM preserves measured band RMS from the pinned PCM16 payload',async()=>{
 const bytes=await readFile(new URL('../public/sfx/tram.wav',import.meta.url))
 const raw=Uint8Array.from(bytes).buffer
 assert.equal(sha(raw),'ec97931d6d68e37ddc9a227cd647a0c442b17a622a5802fbf0a26048f4cf1d9a')
 assert.equal(bytes.toString('ascii',36,40),'data')
 assert.equal(bytes.readUInt32LE(40),1080000*2)
 const cache=sourceCache({manifest:[sourceManifest[0]],page,base:'./',fetcher:async()=>({ok:true,arrayBuffer:async()=>raw})})
 const [item]=await cache.preload()
 const pcm=recordedBuffer(fakeContext(),item).getChannelData(0)
 assert.equal(pcm.length,1080000)
 // Test-only one-octave band-pass probes. Independently read the pinned signed PCM16 payload.
 // These measurements compare native buffer fidelity and do not estimate the offline EQ delta.
 function bandRms(sample:(i:number)=>number,hz:number){
  const w=2*Math.PI*hz/48000,alpha=Math.sin(w)/(2*Math.SQRT2)
  const b=alpha/(1+alpha),a1=-2*Math.cos(w)/(1+alpha),a2=(1-alpha)/(1+alpha)
  let x1=0,x2=0,y1=0,y2=0,sum=0
  for(let i=0;i<1080000;i++){
   const x=sample(i),y=b*(x-x2)-a1*y1-a2*y2
   x2=x1;x1=x;y2=y1;y1=y;sum+=y*y
  }
  return Math.sqrt(sum/1080000)
 }
 for(const hz of [125,1000,4000]){
  const reference=bandRms(i=>bytes.readInt16LE(44+2*i)/32768,hz)
  const actual=bandRms(i=>pcm[i],hz)
  assert.ok(Number.isFinite(reference)&&reference>0)
  assert.equal(actual,reference,`${hz} Hz native PCM band RMS`)
 }
})
