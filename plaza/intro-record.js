import {recordingLedger} from './wav.js'
import {introDuration,introCut,checkStoryFrame,storyPose,stepSecond} from './intro-story.js'

export const evidenceSeconds=Object.freeze([1,introCut,introDuration-1])
export const evidenceToleranceSeconds=.1

export function introClock(rate,beginFrame){
 if(!Number.isSafeInteger(rate)||rate<=0||!Number.isSafeInteger(beginFrame)||beginFrame<0||!Number.isSafeInteger(beginFrame+rate*introDuration))throw Error('Invalid intro clock origin')
 let previous=-1
 const endFrame=beginFrame+rate*introDuration
 function read(contextSeconds){
  if(!Number.isFinite(contextSeconds)||contextSeconds<0)throw Error('Invalid context clock')
  const frame=Math.round(contextSeconds*rate)
  if(!Number.isSafeInteger(frame))throw Error('Invalid context frame')
  return {frame,second:(frame-beginFrame)/rate,ended:frame>=endFrame}
 }
 function tick(contextSeconds){
  const value=read(contextSeconds)
  if(value.frame<=previous)throw Error('Repeated or regressing intro clock')
  previous=value.frame
  return value
 }
 return {read,tick,beginFrame,endFrame,rate}
}

export function introPCM(rate){
 const target=rate*introDuration,warmFrames=rate*2
 const ledger=recordingLedger(rate,2,target,{policy:'window'})
 const startup=[],peak=[0,0],nonzero=[0,0],railSamples=[0,0]
 let monitor=null,warmEnd=null,begin=null,end=null,armed=false,failed=false
 let lastStartupFrame=-1
 function reject(reason){
  failed=true
  throw Error(reason)
 }
 function arm(){
  if(armed||failed||begin||end)reject('Repeated PCM arm')
  armed=true
 }
 function receive(m,receivedAt,contextSeconds){
  if(failed||end)reject('PCM message after termination')
  if(!m||!Number.isFinite(receivedAt)||!Number.isFinite(contextSeconds))reject('Invalid PCM message clock')
  const stamp={receivedAt,contextSeconds}
  if(m.type==='fault'){
   ledger.fault(m.kind,{...m,...stamp})
   reject('PCM fault: '+m.kind)
  }
  if(['monitor','preroll-progress','preroll-gap','preroll-end'].includes(m.type)){
   if(begin||warmEnd)reject('Unexpected startup message')
   startup.push({...m,...stamp})
   if(m.type==='preroll-gap'){
    if(!monitor||!Number.isSafeInteger(m.expected)||!Number.isSafeInteger(m.contextFrame)||m.expected<lastStartupFrame||m.contextFrame<=m.expected||m.missingFrames!==m.contextFrame-m.expected)reject('Invalid startup gap')
    lastStartupFrame=m.contextFrame
    return
   }
   if(!Number.isSafeInteger(m.frame)||m.frame<0||m.rate!==rate||!Number.isSafeInteger(m.contiguousFrames)||m.contiguousFrames<0)reject('Invalid startup clock')
   if(m.type==='monitor'){
    if(monitor||m.firstFrame!==m.frame||m.observedFrames!==0||m.contiguousFrames!==0)reject('Invalid monitor origin')
    monitor=m
   }else{
    if(!monitor||m.firstFrame!==monitor.frame||m.frame<lastStartupFrame||m.type==='preroll-progress'&&m.frame===lastStartupFrame)reject('Repeated or regressing startup clock')
    if(!Number.isSafeInteger(m.observedFrames)||!Number.isSafeInteger(m.missingFrames)||m.observedFrames<0||m.missingFrames<0||m.frame-monitor.frame!==m.observedFrames+m.missingFrames||m.contiguousFrames>m.observedFrames)reject('Inconsistent startup window')
   }
   lastStartupFrame=m.frame
   if(m.type==='preroll-end'){
    if(!armed||m.contiguousFrames<warmFrames)reject('Insufficient contiguous startup')
    warmEnd=m
   }
   return
  }
  if(m.type==='begin'){
   if(begin||!armed||!warmEnd||m.frame!==warmEnd.frame||m.rate!==rate||m.channels!==2||m.contiguousFrames!==warmEnd.contiguousFrames||!Number.isSafeInteger(m.quantumFrames)||m.quantumFrames<1||!ledger.begin(m.frame))reject('Invalid PCM begin')
   begin={...m,...stamp}
   return
  }
  if(!begin)reject('PCM before begin')
  if(m.type==='chunk'){
   if(!ledger.append(m,receivedAt))reject('PCM chunk integrity failure')
   const samples=new DataView(m.buffer,0,m.count*4)
   for(let i=0;i<m.count;i++)for(let c=0;c<2;c++){
    const x=samples.getInt16(i*4+c*2,true)
    if(x!==0)nonzero[c]++
    if(x===-32768||x===32767)railSamples[c]++
    peak[c]=Math.max(peak[c],Math.abs(x))
   }
   return
  }
  if(m.type==='gap'){
   if(!ledger.gap(m,receivedAt))reject('Invalid PCM gap')
   reject('Missing PCM frames: '+m.missingFrames)
  }
  if(m.type==='end'){
   end={...m,...stamp}
   const complete=ledger.finish(m),s=ledger.summary()
   if(!complete||!s.complete||s.frames!==target||s.coveredFrames!==target||s.endContextFrameExclusive!==begin.frame+target||s.missingFrames||s.gapCount||s.errors.length)reject('Incomplete PCM window')
   if(nonzero.some(n=>n===0))reject('Empty PCM channel')
   if(railSamples.some(n=>n!==0))reject('PCM full-scale sample')
   return
  }
  reject('Unknown PCM message')
 }
 function summary(){
  return {pcm:ledger.summary(),workletBegin:begin,workletEnd:end,preRoll:{policy:'window',requiredFrames:warmFrames,monitor,warmEnd,messages:startup},signal:{peakAbsolutePCM16:[...peak],nonzeroSamples:[...nonzero],fullScaleSamples:[...railSamples]},failed}
 }
 return {target,warmFrames,arm,receive,summary,blob:()=>{if(failed||!end)throw Error('Incomplete evidence');return ledger.blob()},partial:()=>ledger.capturedBlob(),discard:()=>ledger.discard()}
}

export function introTelemetry(rate,reduced){
 const events=[],submissions=[],nearest=evidenceSeconds.map(()=>null)
 let initial=null,last=null,clock=null,previousTickAt=-1
 function prepare(frame,pose,before,after,camera){
  if(initial||pose.second!==0||!Number.isSafeInteger(before)||before<0||after!==before)throw Error('Invalid suspended initial submission')
  initial=entry(frame,pose,before,after,camera)
 }
 function entry(frame,pose,before,after,camera,receipt=null){
  const expected=storyPose(pose.second,reduced)
  if(pose.phase!==expected.phase||pose.step!==expected.step||pose.sample!==expected.sample||pose.time!==expected.time)throw Error('Incorrect story phase or step')
  checkStoryFrame(frame,expected)
  if(receipt&&(receipt.draw?.revision!==frame.revision||receipt.meterRevision!==frame.revision||receipt.phase!==pose.phase||receipt.step!==pose.step||receipt.second!==pose.second||receipt.sample!==pose.sample||receipt.draw.frozen!==reduced||receipt.fountainEnvelope?.mode!=='intro'||receipt.fountainEnvelope.gain!==0||receipt.visual?.rawDb?.length!==3||receipt.visual.rawDb.some((v,i)=>v!==frame.db[i])))throw Error('Mismatched intro receipt')
  if(!Array.isArray(frame.delta)||frame.delta.length!==3||!frame.delta.every(Number.isFinite))throw Error('Invalid computed sound state')
  return {revision:frame.revision,second:pose.second,sample:pose.sample,time:frame.time,step:pose.step,phase:pose.phase,receipt,wall:[...frame.state[1]],state:structuredClone(frame.state),walker:{...frame.walker},present:frame.present,overview:frame.overview,listener:[...frame.scene.listener],sources:structuredClone(frame.scene.sources),faces:frame.scene.surfaces.length,db:[...frame.db],delta:[...frame.delta],win:frame.win,pathCount:frame.paths.length,tramMinusMusicDb:frame.db[0]-frame.db[1],camera,contextFrameBefore:before,contextFrameAfter:after}
 }
 function begin(frame){
  if(clock||!initial)throw Error('Invalid story origin')
  clock=introClock(rate,frame)
  if(initial.contextFrameAfter>frame)throw Error('Initial submission after origin')
  last=initial
 }
 function tick(seconds,at){
  if(!clock||!Number.isFinite(at)||at<=previousTickAt)throw Error('Invalid page clock')
  previousTickAt=at
  return clock.tick(seconds)
 }
 function observe(frame,pose,before,after,camera,receipt=null){
  if(!clock||!Number.isSafeInteger(before)||!Number.isSafeInteger(after)||before<clock.beginFrame||after<before||after>=clock.endFrame||pose.second<0||pose.second>=introDuration)throw Error('Submission outside intro window')
  if(pose.second<=last.second||frame.revision<=last.revision||before<last.contextFrameAfter)throw Error('Repeated or regressing story submission')
  const item=entry(frame,pose,before,after,camera,receipt)
  item.appliedSecond=(after-clock.beginFrame)/rate
  item.lateSeconds=item.appliedSecond-pose.second
  if(item.lateSeconds< -1/rate)throw Error('Story ahead of context')
  if(item.step!==last.step){
   if(reduced?last.step!==0||item.step!==12:item.step!==last.step+1)throw Error('Skipped glass movement')
   const scheduledSecond=reduced?introCut:stepSecond(item.step)
   events.push({...item,scheduledSecond,appliedLateSeconds:item.appliedSecond-scheduledSecond,previousWall:last.wall})
  }
  submissions.push({revision:item.revision,second:item.second,sample:item.sample,time:item.time,step:item.step,phase:item.phase,contextFrameBefore:before,contextFrameAfter:after,appliedSecond:item.appliedSecond})
  last=item
 }
 function sample(contextSeconds){
  if(!clock||!last)return
  const now=clock.read(contextSeconds)
  if(now.second<0||now.ended)return
  for(const [i,target] of evidenceSeconds.entries()){
   const distance=Math.abs(now.second-target)
   if(distance>evidenceToleranceSeconds||nearest[i]&&distance>=nearest[i].distanceSeconds)continue
   const expected=storyPose(target,reduced)
   if(last.step!==expected.step||last.phase!==expected.phase||reduced&&last.sample!==expected.sample)continue
   if(!reduced&&Math.abs(last.second-target)>evidenceToleranceSeconds)continue
   nearest[i]={targetSecond:target,observedSecond:now.second,observedContextFrame:now.frame,distanceSeconds:distance,submission:last}
  }
 }
 function verify(){
  if(!clock||!last||events.length!==(reduced?1:12)||last.step!==12||nearest.some(n=>!n))throw Error('Incomplete story evidence')
  if(!reduced&&last.second<introDuration-.1)throw Error('Incomplete story tail')
  if(events.some(e=>e.appliedLateSeconds< -1/rate||e.appliedLateSeconds>=(reduced?.5:1/6)))throw Error('Glass movement outside its story interval')
  return true
 }
 function summary(){return {durationSeconds:introDuration,reducedMotion:reduced,originFrame:clock?.beginFrame??null,endFrameExclusive:clock?.endFrame??null,initial,submissions,wallEvents:events,expectedWallEvents:reduced?1:12,nearest,toleranceSeconds:evidenceToleranceSeconds,last}}
 return {prepare,begin,tick,observe,sample,verify,summary}
}

export function createIntroRecordPanel(){
 const panel=document.createElement('section')
 panel.id='intro-record-evidence'
 panel.setAttribute('aria-label','Intro recording evidence')
 panel.style.cssText='position:fixed;z-index:1000;left:12px;bottom:12px;max-width:calc(100vw - 24px);max-height:40dvh;overflow:auto;box-sizing:border-box;padding:12px;background:#fffaf0;color:#183a38;border:2px solid #183a38;border-radius:10px;font:14px/1.4 system-ui'
 const status=document.createElement('span'),files=document.createElement('div'),metadata=document.createElement('script')
 status.setAttribute('role','status');files.id='intro-record-files'
 metadata.id='intro-record-json';metadata.type='application/json'
 panel.append(status,files,metadata);document.body.append(panel)
 const urls=[]
 let terminal=false
 function set(state,message){
  if(terminal)return
  panel.dataset.status=state
  panel.hidden=!['complete','error','cancelled'].includes(state)
  status.textContent=message
 }
 function link(blob,name,label){
  const node=document.createElement('a'),url=URL.createObjectURL(blob)
  urls.push(url);node.href=url;node.download=name;node.textContent=label
  node.style.cssText='display:inline-block;margin:6px 14px 0 0;color:#005794;text-decoration:underline'
  files.append(node)
 }
 function finish(data,wav){
  if(terminal)return
  const prefix='plaza-intro-'+Math.round(performance.timeOrigin+data.requestedAt)
  const partial=data.status!=='complete'
  data.wavExported=false
  data.wavFile=null
  if(wav){
   try{
    const name=prefix+(partial?'.partial':'')+'.wav'
    link(wav,name,partial?'Save partial WAV · 불완전 WAV 저장':'Save WAV · WAV 저장')
    data.wavExported=true;data.wavFile=name
   }catch(error){data.status='error';data.pass=false;data.exportError=String(error)}
  }
  const json=JSON.stringify(data,null,2)
  metadata.textContent=json
  try{link(new Blob([json],{type:'application/json'}),prefix+(data.status==='complete'?'':'.partial')+'.json','Save JSON · JSON 저장')}
  catch(error){
   data.status='error';data.pass=false;data.exportError=String(error)
   metadata.textContent=JSON.stringify(data,null,2)
   for(const node of files.querySelectorAll('a')){
    if(node.download.endsWith('.wav')&&!node.download.endsWith('.partial.wav'))node.download=prefix+'.partial.wav'
   }
  }
  set(data.status,data.status==='complete'?introDuration+' s captured · '+introDuration+'초 녹음 완료':data.status==='cancelled'?'Cancelled · 녹음 취소':'Capture failed · 녹음 실패 · '+(data.reason||data.exportError||''))
  panel.dataset.pass=String(data.pass===true)
  terminal=true
 }
 window.addEventListener('pagehide',()=>{for(const url of urls)URL.revokeObjectURL(url);urls.length=0},{once:true})
 set('loading','')
 return {set,finish,get terminal(){return terminal}}
}

export function introPaintPoll(rate,story){
 let last=null
 return (seconds,at)=>{
  if(last&&Number.isFinite(seconds)&&seconds>=0&&Math.round(seconds*rate)===last.frame)return {frame:last.frame,second:-1,ended:last.ended}
  const value=story.tick(seconds,at)
  story.sample(seconds)
  last=value
  return value
 }
}

export function introRecorder({panel,context,graph,processorURL,reduced,volume,onBegin,onEnd,onError}){
 const rate=context.sampleRate,pcm=introPCM(rate),story=introTelemetry(rate,reduced)
 const poll=introPaintPoll(rate,story)
 const requestedAt=performance.now(),states=[],visibility=[],clocks=[]
 let sourceEpochFrame=null,armedAt=null,begin=null,ending=false,disposed=false,watchdog,health,lastHealthFrame=-1
 const frameNow=()=>Math.round(context.currentTime*rate)
 const stamp=()=>({at:performance.now(),contextSeconds:context.currentTime,state:context.state})
 const fail=error=>{if(!disposed&&!ending)onError(error instanceof Error?error:Error(String(error)))}
 const stateChange=()=>{
  states.push(stamp())
  if(begin&&context.state!=='running')fail(Error('Audio context interrupted'))
 }
 const visibilityChange=()=>{
  visibility.push({...stamp(),hidden:document.hidden})
  if(document.hidden)fail(Error('Recording page hidden'))
 }
 const pagehide=()=>fail(Error('Recording page closed'))
 function watch(ms,reason){clearTimeout(watchdog);watchdog=setTimeout(()=>fail(Error(reason)),ms)}
 function message(m){
  if(disposed||ending)return
  const at=performance.now(),seconds=context.currentTime
  pcm.receive(m,at,seconds)
  if(m.type==='begin'){
   if(begin||sourceEpochFrame===null||m.frame-sourceEpochFrame<pcm.warmFrames||context.state!=='running'||document.hidden)throw Error('Invalid recording origin')
   begin={frame:m.frame,receivedAt:at,receivedContextFrame:frameNow()}
   story.begin(m.frame)
   panel.set('running','')
   watch(25000,'Intro recording timeout')
   onBegin(m.frame/rate)
  }else if(m.type==='end'){
   if(!begin||context.state!=='running'||document.hidden)throw Error('Recording interrupted at end')
   story.verify()
   if(m.endFrame!==begin.frame+pcm.target)throw Error('Unexpected exclusive PCM end')
   ending=true
   onEnd()
  }
 }
 async function start(prepare){
  if(disposed||armedAt!==null)throw Error('Repeated recording start')
  if(document.hidden)throw Error('Recording page hidden')
  panel.set('preparing','')
  states.push(stamp());visibility.push({...stamp(),hidden:document.hidden})
  context.addEventListener('statechange',stateChange)
  document.addEventListener('visibilitychange',visibilityChange)
  window.addEventListener('pagehide',pagehide)
  watch(20000,'Recording preparation timeout')
  const resumed=graph.start()
  const tapped=graph.tap(processorURL,pcm.target,message,fail,{policy:'window',warmFrames:pcm.warmFrames})
  const [,armTap]=await Promise.all([resumed,tapped])
  if(disposed)return
  if(context.state!=='running')throw Error('Audio unavailable')
  await context.suspend()
  if(disposed)return
  if(context.state!=='suspended'||document.hidden)throw Error('Cannot prepare suspended game mix')
  sourceEpochFrame=frameNow()
  graph.initialize()
  if(graph.sourceMaterials.length!==3)throw Error('Missing game sources')
  if(graph.fountainEnvelope?.mode!=='intro'||graph.fountainEnvelope.gain!==0)throw Error('Fountain gate unavailable')
  prepare()
  graph.volume(volume)
  if(frameNow()!==sourceEpochFrame)throw Error('Source clock advanced during preparation')
  armedAt=stamp();pcm.arm();armTap()
  panel.set('warming','')
  watch(20000,'Contiguous startup timeout')
  await context.resume()
  if(disposed)return
  if(context.state!=='running'||document.hidden)throw Error('Recording resume failed')
  health=setInterval(()=>{
   if(disposed||ending)return
   const current=frameNow()
   if(document.hidden||context.state!=='running'||!Number.isSafeInteger(current)||current<=lastHealthFrame){fail(Error('Recording clock stalled or interrupted'));return}
   lastHealthFrame=current;clocks.push(stamp())
  },500)
 }
 function prepare(frame,pose,before,after,camera){story.prepare(frame,pose,before,after,camera)}
 function tick(){
  if(!begin||disposed||ending)throw Error('Recording clock unavailable')
  return poll(context.currentTime,performance.now())
 }
 function observe(frame,pose,before,after,camera,receipt){
  if(!receipt)throw Error('Missing rendered intro evidence')
  story.observe(frame,pose,before,after,camera,receipt)
  story.sample(after/rate)
 }
 function inside(){return Boolean(begin&&!disposed&&!ending&&frameNow()>=begin.frame&&frameNow()<begin.frame+pcm.target)}
 function stop(){
  if(disposed)return
  disposed=true;clearTimeout(watchdog);clearInterval(health)
  context.removeEventListener('statechange',stateChange)
  document.removeEventListener('visibilitychange',visibilityChange)
  window.removeEventListener('pagehide',pagehide)
 }
 async function finish(outcome,reason,restore){
  if(disposed)return
  stop()
  const snapshot=pcm.summary(),endedAt=performance.now()
  const data={schemaVersion:1,mode:'introRecord',status:outcome,pass:false,reason:reason?String(reason):null,requestedAt,endedAt,timeOriginEpochMs:performance.timeOrigin,requestedSeconds:introDuration,sampleRateHz:rate,channels:2,bitsPerSample:16,speakerOutput:false,physicalOutputRequested:false,monitorGain:0,gameVolume:volume,route:'production',tap:'after-master-and-output-shaper-before-speaker-monitor',sourceMaterials:graph.sourceMaterials,mixLevels:graph.levels,fountainEnvelope:graph.fountainEnvelope,sourceEpochFrame,armedAt,measurementClockOrigin:begin?{frame:begin.frame,contextSeconds:begin.frame/rate}:null,beginCallback:begin,sourceOffsetFrames:begin&&sourceEpochFrame!==null?begin.frame-sourceEpochFrame:null,sourceOffsetSeconds:begin&&sourceEpochFrame!==null?(begin.frame-sourceEpochFrame)/rate:null,normalStartSourceOffsetFrames:null,identicalWaveformClaim:false,contextStates:states,visibility,clockSamples:clocks,story:story.summary(),...snapshot,continuityPass:snapshot.pcm.complete,restored:false,focusId:null,limitations:['Internal digital mix only.','The existing production sources advance during the diagnostic pre-roll. Normal Start source phase was not measured.','The worklet begin frame defines story zero independently of message delivery.','Submission clocks identify game updates, not hardware presentation.','PCM full-scale checks cannot measure pre-shaper peaks.']}
  let wav=null
  try{
   if(outcome==='complete'){
    if(!ending||!snapshot.pcm.complete||snapshot.failed||!story.verify())throw Error('Incomplete recording')
    if(data.fountainEnvelope?.mode!=='intro'||data.fountainEnvelope.gain!==0||data.story.nearest.some(n=>!n?.submission.receipt))throw Error('Incomplete intro presentation evidence')
    wav=pcm.blob()
    if(wav.size!==44+rate*introDuration*4)throw Error('Unexpected WAV size')
   }else if(outcome==='error'&&snapshot.pcm.frames)wav=pcm.partial()
  }catch(error){data.status='error';data.reason=String(error);wav=null}
  let closeTimer
  try{
   await Promise.race([graph.close(),new Promise((_,reject)=>{closeTimer=setTimeout(()=>reject(Error('Audio cleanup timeout')),5000)})])
  }catch(error){data.status='error';data.cleanupError=String(error);data.reason??=String(error)}
  finally{clearTimeout(closeTimer);pcm.discard()}
  try{
   restore()
   data.focusId=document.activeElement?.id??null
   data.restored=!document.querySelector('main').inert&&document.getElementById('intro').hidden&&!document.documentElement.hasAttribute('data-intro')&&document.getElementById('inspect').open&&data.focusId==='west'
   if(!data.restored)throw Error('Game restoration or focus transfer failed')
  }catch(error){data.status='error';data.restoreError=String(error);data.reason??=String(error)}
  data.pass=data.status==='complete'&&data.restored&&data.continuityPass&&Boolean(wav)
  panel.finish(data,wav)
 }
 return {start,prepare,tick,observe,inside,frameNow,finish,get begun(){return Boolean(begin)}}
}
