import {normalStartProbe,probeEnabled} from './audio-start-probe.js'
import {calibration,smooth} from './audio-dsp.js'
import {recordedLoops,recordedBuffer,bufferEvidence} from './source-loops.js'
import {masterTarget,outputCurve,levelEvidence} from './audio-level.js'
import {arrivalPan} from './source-energy.js'
import {sourceBus,sourceController,routing,stages} from './source-bus.js'

// Scalar solver evidence used by the historical analytical comparators.
export function mix(path){return {gain:Math.sqrt(path.power.reduce((a,b)=>a+b,0)/1e9),delay:path.delay,pan:arrivalPan(path)}}
function fixtureBuffer(ctx,i){
 const rate=ctx.sampleRate,b=ctx.createBuffer(1,rate*8,rate),data=b.getChannelData(0)
 let seed=389+i
 for(let j=0;j<data.length;j++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0
  data[j]=.05*(seed/2147483648-1)
 }
 return b
}
// Admission precedes both branches of the existing fountain bus. The
// AudioContext clock also stops the ramp while the context is suspended.
export function fountainAdmission(ctx,input,mode){
 if(mode==='normal')return {input,start(){},disconnect(){},evidence:()=>({mode,initial:1,target:1,startSeconds:null,endSeconds:null})}
 if(mode!=='intro'&&mode!=='return')throw Error('Invalid fountain admission')
 const gate=ctx.createGain()
 gate.gain.value=0
 input.connect(gate)
 let startSeconds=null,endSeconds=null
 return {input:gate,
  enterGame(){
   if(mode!=='intro')return
   mode='return'
   this.start()
  },
  start(){
   if(mode!=='return'||startSeconds!==null)return
   const now=ctx.currentTime
   if(!Number.isFinite(now)||now<0)throw Error('Invalid fountain clock')
   gate.gain.setValueAtTime(0,now)
   gate.gain.linearRampToValueAtTime(1,now+1)
   startSeconds=now;endSeconds=now+1
  },
  evidence:()=>({mode,initial:0,target:mode==='return'?1:0,startSeconds,endSeconds,gain:gate.gain.value}),
  disconnect(){gate.disconnect()}
 }
}
export function audio(ctx=new AudioContext(),{speakers=true,deferSources=false,loops=recordedLoops.value,diagnosticMode=null,fountain='normal'}={}){
 const mock=arguments[0]===ctx&&ctx!=null&&typeof globalThis.process?.versions?.node==='string'&&
  typeof window==='undefined'&&typeof document==='undefined'&&typeof location==='undefined'&&
  (typeof BaseAudioContext==='undefined'||!(ctx instanceof BaseAudioContext))&&
  (typeof AudioContext==='undefined'||!(ctx instanceof AudioContext))
 if(!['normal','intro','return'].includes(fountain)||diagnosticMode!==null&&fountain!=='normal')throw Error('Invalid fountain mode')
 if(!loops&&!mock)throw Error('Verified CC0 sources unavailable')
 if(loops&&(loops.length!==3||loops.some((item,i)=>item.evidence.source!==i)))throw Error('Invalid source order')
 if(diagnosticMode!==null&&(![...stages,'still','wall','tram','cafe-off','cafe-on'].includes(diagnosticMode)||speakers||!deferSources))throw Error('Invalid isolated diagnostic')
 // The provenance-only Node doubles supply no DSP factories or AudioParams.
 // They can exercise buffer scheduling, but cannot submit an audio frame.
 const provenanceOnly=mock&&!ctx.createConvolver&&!ctx.createBiquadFilter&&!ctx.createStereoPanner
 if(!provenanceOnly&&typeof ctx.createConvolver!=='function')throw Error('Stereo convolution unavailable')
 const master=ctx.createGain(),cap=ctx.createWaveShaper(),monitor=ctx.createGain()
 master.gain.value=0;cap.curve=outputCurve();monitor.gain.value=speakers?1:0
 master.connect(cap).connect(monitor).connect(ctx.destination)
 let probe=null
 if(!deferSources&&typeof location!=='undefined'&&typeof document!=='undefined'&&probeEnabled(new URLSearchParams(location.search))){
  try{probe=normalStartProbe(ctx,cap,new URL('./pcm-worklet.js',import.meta.url).href)}catch(error){console.warn('Audio start probe unavailable',error)}
 }
 const sources=[],materials=[],buses=[],mode=diagnosticMode??'production',route=routing(mode)
 let controller=null,timer,tap,closed=false,masterValue=0,fountainGate=null,sourceEpoch=null
 function initialize(){
  if(closed||sources.length)return
  const buffers=Array.from({length:3},(_,i)=>loops?recordedBuffer(ctx,loops[i]):fixtureBuffer(ctx,i))
  for(const [i,b] of buffers.entries()){
   const src=ctx.createBufferSource()
   src.buffer=b;src.loop=true
   materials.push(bufferEvidence(b)??{source:i,material:'synthetic-test-fixture'})
   sources.push(src)
  }
  if(!provenanceOnly){
   const matrix=calibration(ctx.sampleRate)
   if(fountain!=='normal')fountainGate=fountainAdmission(ctx,sources[2],fountain)
   for(let i=0;i<3;i++){
    const input=i===2&&fountainGate?fountainGate.input:sources[i]
    buses.push(sourceBus(ctx,input,master,i,matrix,{active:route.activeSources.includes(i),reverb:route.reverb}))
   }
   controller=sourceController(ctx,buses,mode,{trace:diagnosticMode!==null})
  }
  sourceEpoch=ctx.currentTime
  for(const src of sources)src.start()
  probe?.observe('sources-created')
 }
 if(!deferSources)initialize()
 return {
  initialize,
  get context(){return ctx},
  get sourceEpoch(){return sourceEpoch},
  get sourceMaterials(){return materials.slice()},
  get levels(){return levelEvidence()},
  get pathState(){return controller?.snapshot()??null},
  get fountainEnvelope(){return fountainGate?.evidence()??null},
  enterGame(){if(!closed)fountainGate?.enterGame()},
  update(frame){
   if(closed||sources.length!==3)return
   if(!controller)throw Error('Audio graph unavailable')
   controller.update(frame)
  },
  volume(value){
   if(closed)return
   const target=masterTarget(value)
   if(target===masterValue)return
   if(provenanceOnly)master.gain.value=target
   else smooth(master.gain,target,ctx.currentTime)
   masterValue=target
  },
  start(){
   clearTimeout(timer);probe?.observe('resume-request')
   return Promise.resolve(ctx.resume()).then(value=>{
    if(closed)return value
    if(ctx.state==='running')fountainGate?.start()
    controller?.resume();return value
   })
  },
  pause(){
   clearTimeout(timer);probe?.observe('pause-request');this.volume(0)
   timer=setTimeout(()=>{if(!closed)void ctx.suspend()},120)
  },
  async tap(url,frames,onmessage,onerror,{policy='strict',warmFrames=0}={}){
   if(!ctx.audioWorklet||typeof AudioWorkletNode==='undefined')throw Error('AudioWorklet unavailable')
   if(tap||closed)throw Error('Capture unavailable')
   await ctx.audioWorklet.addModule(url)
   if(closed)throw Error('Capture cancelled')
   const chunkFrames=4096,buffers=Array.from({length:32},()=>new ArrayBuffer(chunkFrames*4))
   tap=new AudioWorkletNode(ctx,'plaza-pcm',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],
    channelCount:2,channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{frames,chunkFrames,buffers,policy,warmFrames}})
   tap.onprocessorerror=()=>onerror(Error('PCM processor error'))
   tap.port.onmessageerror=()=>onerror(Error('PCM port error'))
   tap.port.onmessage=({data})=>{
    if(closed)return
    try{
     onmessage(data)
     if(!closed&&data.type==='chunk')tap.port.postMessage({type:'recycle',buffer:data.buffer},[data.buffer])
    }catch(error){onerror(error)}
   }
   cap.connect(tap).connect(ctx.destination)
   return ()=>{if(!closed)tap.port.postMessage({type:'start'})}
  },
  async close(){
   if(closed)return
   closed=true;clearTimeout(timer);controller?.close();probe?.stop()
   try{
    if(tap){
     tap.port.onmessage=null;tap.port.onmessageerror=null;tap.onprocessorerror=null
     tap.port.postMessage({type:'cancel'});tap.port.close();tap.disconnect()
    }
    for(const bus of buses)bus.disconnect()
    fountainGate?.disconnect()
    monitor.disconnect();cap.disconnect();master.disconnect()
    for(const source of sources){
     try{source.stop()}catch(error){if(error.name!=='InvalidStateError')throw error}
     source.disconnect()
    }
   }finally{if(ctx.state!=='closed')await ctx.close()}
  }
 }
}
