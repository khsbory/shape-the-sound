// Main-thread observations use the document performance clock. Audio time is never inferred.
export function contextTrace(){
 const events=[]
 let first=null,advancing=null,previous=null
 function observe(ctx,kind,at=performance.now()){
  const value=ctx?.currentTime
  const contextSeconds=Number.isFinite(value)?value:null
  const event={kind,at,contextSeconds,state:ctx?.state??null}
  events.push(event)
  if(contextSeconds!==null){
   if(first===null)first=event
   if(previous!==null&&contextSeconds>previous&&advancing===null)advancing=event
   previous=contextSeconds
  }
  return event
 }
 function summary(){return {clockOrigin:'AudioContext.currentTime in seconds from context frame 0',pageClockOrigin:'performance.timeOrigin + performance.now() in milliseconds',firstEvent:events[0]??null,firstContextEvent:first,firstContextSeconds:first?.contextSeconds??null,firstAdvancingEvent:advancing,firstAdvancingContextSeconds:advancing?.contextSeconds??null,events}}
 return {observe,summary}
}
export function startupTrace(rate){
 const gaps=[],progress=[]
 let first=null,last=null,missingFrames=0
 function receive(m,at){
  if(m.type==='monitor'){
   if(first!==null||!Number.isSafeInteger(m.frame)||m.frame<0||m.rate!==rate)throw Error('Invalid startup monitor')
   first=m.frame
  }
  if(first===null)throw Error('Missing startup monitor')
  if(m.type==='preroll-gap'){
   if(!Number.isSafeInteger(m.expected)||!Number.isSafeInteger(m.contextFrame)||m.expected<first||m.contextFrame<=m.expected||m.missingFrames!==m.contextFrame-m.expected||m.offsetFrames!==m.expected-first||m.expected<(gaps.at(-1)?.contextFrame??first))throw Error('Invalid startup gap')
   gaps.push({...m,receivedAt:at,offsetMs:m.offsetFrames*1000/rate,durationMs:m.missingFrames*1000/rate,durationSeconds:m.missingFrames/rate})
   missingFrames+=m.missingFrames
   return
  }
  if(!['monitor','preroll-progress','preroll-end','probe-end'].includes(m.type)||m.firstFrame!==first||m.rate!==rate||m.gapCount!==gaps.length||m.missingFrames!==missingFrames||!Number.isSafeInteger(m.frame)||m.frame<(last?.frame??first)||!Number.isSafeInteger(m.observedFrames)||m.observedFrames<0||m.observedFrames+missingFrames!==m.frame-first||!Number.isSafeInteger(m.contiguousFrames)||m.contiguousFrames<0||m.contiguousFrames>m.frame-(gaps.at(-1)?.contextFrame??first))throw Error('Invalid startup counters')
  last={...m,receivedAt:at}
  progress.push(last)
 }
 function summary(){return {firstContextFrame:first,firstCallbackSeconds:first===null?null:first/rate,unobservedBeforeFirstCallbackFrames:first,observedFrames:last?.observedFrames??null,contiguousFrames:last?.contiguousFrames??null,contiguousSeconds:last?last.contiguousFrames/rate:null,gapCount:gaps.length,missingFrames,missingSeconds:missingFrames/rate,gaps,progress,last}}
 return {receive,summary}
}
export function probeEnabled(params){
 return params.getAll('audioStartProbe').length===1&&params.get('audioStartProbe')==='1'&&!['shot','benchmark','record','fps'].some(key=>params.has(key))
}
// Called synchronously from normal audio initialization. Never resumes or closes the game context.
export function normalStartProbe(ctx,cap,url){
 const trace=contextTrace(),startup=startupTrace(ctx.sampleRate)
 const report={mode:'normal-sound-start',status:'preparing',timeOriginEpochMs:performance.timeOrigin,sampleRateHz:ctx.sampleRate,requestedAt:performance.now(),physicalSpeakerDropouts:null,deviceXruns:null,pass:null}
 const output=document.createElement('script')
 output.type='application/json';output.id='audio-start-probe'
 document.getElementById(output.id)?.remove()
 document.body.append(output)
 let node=null,done=false,interval,timeout
 function publish(){
  const clock=trace.summary()
  Object.assign(report,{clock,firstContextSeconds:clock.firstContextSeconds,firstAdvancingContextSeconds:clock.firstAdvancingContextSeconds,startup:startup.summary()})
  output.dataset.status=report.status
  output.textContent=JSON.stringify(report)
 }
 function observe(kind){if(!done)trace.observe(ctx,kind)}
 function state(){observe('statechange');publish()}
 function finish(status,error=null){
  if(done)return
  observe('finish');done=true
  clearInterval(interval);clearTimeout(timeout)
  ctx.removeEventListener('statechange',state)
  if(node){
   node.port.onmessage=null;node.port.onmessageerror=null;node.onprocessorerror=null
   try{node.port.postMessage({type:'cancel'});node.port.close();cap.disconnect(node);node.disconnect()}catch(e){report.cleanupError=String(e)}
  }
  Object.assign(report,{status,error:error===null?null:String(error),endedAt:performance.now()})
  publish()
 }
 observe('context-created');publish()
 ctx.addEventListener('statechange',state)
 interval=setInterval(()=>{observe('poll');publish()},100)
 timeout=setTimeout(()=>finish('error','Startup monitor timeout'),12000)
 async function attach(){
  if(!ctx.audioWorklet||typeof AudioWorkletNode==='undefined')throw Error('AudioWorklet unavailable')
  await ctx.audioWorklet.addModule(url)
  if(done)return
  node=new AudioWorkletNode(ctx,'plaza-pcm',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{policy:'probe',frames:ctx.sampleRate*5,chunkFrames:0,buffers:[]}})
  node.onprocessorerror=()=>finish('error','Startup processor error')
  node.port.onmessageerror=()=>finish('error','Startup port error')
  node.port.onmessage=({data:m})=>{
   if(done)return
   try{
    observe(m.type)
    if(m.type==='fault'){report.fault=m;finish('error',m.kind);return}
    startup.receive(m,performance.now())
    if(m.type==='probe-end'){finish('complete');return}
    publish()
   }catch(error){finish('error',error)}
  }
  cap.connect(node).connect(ctx.destination)
  report.status='monitoring';observe('monitor-connected');publish()
 }
 void attach().catch(error=>finish('error',error))
 return {observe,stop:()=>finish('cancelled')}
}
