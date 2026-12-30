import {audio} from './audio.js'
import {sourceSeconds} from './street-life.js'
import {recordedLoops} from './source-loops.js'
import {capture,submit,cameraPose} from './street.js'
import {storyPose,checkStoryFrame,caption,introDuration,introMode,legacyStillDuration} from './intro-story.js'
import {createIntroRecordPanel,introRecorder} from './intro-record.js'
import {introLights,introVisualEvidence,updateIntroMeter} from './intro-visual.js'

// The existing early Skip handler runs before the renderer has loaded.
// Observe its restoration without taking ownership of that handler.
let earlyPanel=null,earlyObserver=null,earlyRequestedAt=null,earlyCancelled=false
if(typeof document!=='undefined'&&typeof location!=='undefined'&&introMode(new URLSearchParams(location.search))?.kind==='record'){
 earlyRequestedAt=performance.now()
 earlyPanel=createIntroRecordPanel()
 const overlay=document.getElementById('intro')
 const markSkip=e=>{if(e.type==='click'||e.key==='Escape')earlyCancelled=true}
 const skip=document.getElementById('intro-skip')
 skip.addEventListener('click',markSkip,true)
 window.addEventListener('keydown',markSkip,true)
 const disconnect=()=>{
  earlyObserver?.disconnect();earlyObserver=null
  skip.removeEventListener('click',markSkip,true)
  window.removeEventListener('keydown',markSkip,true)
 }
 earlyObserver=new MutationObserver(()=>{
  if(!overlay.hidden||document.documentElement.hasAttribute('data-intro'))return
  disconnect()
  if(earlyPanel.terminal)return
  earlyPanel.finish({schemaVersion:1,mode:'introRecord',status:earlyCancelled?'cancelled':'error',pass:false,reason:earlyCancelled?'Skipped before renderer initialization':'Intro renderer unavailable',requestedAt:earlyRequestedAt,endedAt:performance.now(),speakerOutput:false,pcm:null,restored:!document.querySelector('main').inert,focusId:document.activeElement?.id??null},null)
 })
 earlyObserver.observe(overlay,{attributes:true,attributeFilter:['hidden']})
 earlyPanel.detachEarly=disconnect
}

export function introControls({start,skip,escape,ready,launch,finish}){
 let active=true,started=false
 const click=e=>{
  if(!active||started||!e.isTrusted||!ready())return
  started=true
  launch()
 }
 const leave=()=>{if(active)finish()}
 const key=e=>{
  if(!active||e.key!=='Escape')return
  e.preventDefault();e.stopImmediatePropagation();leave()
 }
 start.addEventListener('click',click)
 skip.addEventListener('click',leave)
 escape.addEventListener('keydown',key,true)
 return ()=>{
  active=false
  start.removeEventListener('click',click)
  skip.removeEventListener('click',leave)
  escape.removeEventListener('keydown',key,true)
 }
}

export function mountIntro({mode,view,ko,onExit,onFailure}){
 const still=mode.kind==='still',record=mode.kind==='record',root=document.documentElement
 const get=id=>document.getElementById(id)
 const overlay=get('intro'),card=get('intro-card'),start=get('intro-start'),skip=get('intro-skip')
 const status=get('intro-status'),title=get('intro-title'),line=get('intro-caption'),announce=get('announce')
 const main=document.querySelector('main'),language=get('language'),canvas=document.querySelector('canvas')
 const meter=get('intro-meter'),prompt=get('intro-prompt')
 const motion=matchMedia('(prefers-reduced-motion: reduce)')
 const panel=record?(earlyPanel??createIntroRecordPanel()):null
 panel?.detachEarly?.()
 let worker,graph,context,disposed=false,running=false,starting=false,skipPending=false,ready=false,epoch=null
 let revision=0,inflight=null,queued=null,committed=null,lastPhase='',removeControls=()=>{},watchdog
 let reduced=!still&&motion.matches,version=0,recorder=null,recordFinished=false,windowEnded=false
 const text=(en,kr)=>ko()?kr:en
 const visible=()=>!disposed
 const camera=()=>cameraPose({introCamera:true},false,canvas.clientWidth/canvas.clientHeight)
 const stopLoop=()=>{if(running){running=false;view.loop(null)}}
 function closeSound(){
  const old=graph??context
  graph=null;context=null
  if(old)try{Promise.resolve(old.close()).catch(console.error)}catch(error){console.error(error)}
 }
 function dispose(){
  if(disposed)return false
  disposed=true;version++;clearTimeout(watchdog);stopLoop()
  removeControls();motion.removeEventListener('change',preference)
  window.removeEventListener('resize',resize)
  worker?.terminate();worker=null;queued=inflight=null
  if(!recorder)closeSound()
  return true
 }
 function restore(error,playback){
  overlay.hidden=true;meter.hidden=true;delete root.dataset.intro;main.inert=false;language.disabled=false
  delete root.dataset.introFrame
  announce.textContent=error?text('Intro unavailable. Game controls ready.','소개를 재생할 수 없습니다. 게임을 시작하세요.') : ''
  if(error)console.error(error)
  onExit(error,playback)
 }
 function leave(error){
  if(disposed)return
  // Keep the accepted gesture's startup and watchdog alive until the graph can transfer.
  if(!error&&mode.kind==='prompt'&&starting&&!running){skipPending=true;return}
  // Transfer the running graph intact, including its loop positions and DSP tails.
  const playback=!error&&mode.kind==='prompt'&&running&&context.state==='running'?graph:null
  if(playback){graph=null;context=null}
  if(!dispose())return
  if(still){root.dataset.fallback='true';delete root.dataset.stillReady;onFailure(error);return}
  if(record){
   const outcome=error?'error':recordFinished?'complete':'cancelled'
   if(recorder){
    void recorder.finish(outcome,error??(recordFinished?null:'User skipped intro'),()=>restore(error)).catch(failure=>{
     console.error(failure)
     try{restore(failure)}catch(cleanup){console.error(cleanup)}
     panel.finish({schemaVersion:1,mode:'introRecord',status:'error',pass:false,reason:String(failure),requestedAt:earlyRequestedAt??performance.now(),speakerOutput:false,pcm:null,focusId:document.activeElement?.id??null},null)
    })
    return
   }
   restore(error)
   panel.finish({schemaVersion:1,mode:'introRecord',status:outcome,pass:false,reason:String(error??'User skipped intro'),requestedAt:earlyRequestedAt??performance.now(),endedAt:performance.now(),speakerOutput:false,pcm:null,restored:!main.inert&&overlay.hidden,focusId:document.activeElement?.id??null},null)
   return
  }
  restore(error,playback)
 }
 function labels(){
  if(disposed)return
  title.textContent=text('Shape the Sound','소리를 짓는 광장')
  prompt.textContent=text('Move glass, wood and canvas to decide what the café hears.','벽을 옮겨 카페에 들리는 소리를 바꿔 보세요.')
  start.textContent=text('Start with sound','소리와 함께 시작')
  skip.textContent=text('Skip intro','소개 건너뛰기')
  status.textContent=starting?text('Starting sound…','소리 시작 중…'):ready?text(introDuration+' seconds · Sound ready',introDuration+'초 · 소리 준비 완료'):text('Preparing the café and sound…','카페와 소리를 준비하고 있습니다…')
  if(record)status.textContent=starting?text('Preparing muted recording…','무음 녹음을 준비하고 있습니다…'):ready?text(introDuration+' s recording. Speaker output is disabled.',introDuration+'초 녹음 · 스피커 출력은 꺼져 있습니다.'):text('Preparing the café and muted recording…','카페와 무음 녹음을 준비하고 있습니다…')
  start.setAttribute('aria-disabled',String(!ready||starting))
  start.setAttribute('aria-busy',String(!ready||starting))
  if(committed&&!line.hidden)line.textContent=caption(committed.pose.phase,ko())
 }
 function showCaption(pose){
  const value=caption(pose.phase,ko())
  if(line.textContent!==value)line.textContent=value
  line.hidden=false
  if(!still&&lastPhase!==pose.phase){lastPhase=pose.phase;announce.textContent=value}
 }
 function paint(frame,pose){
  checkStoryFrame(frame,pose)
  const music=running&&graph?sourceSeconds(context.currentTime,graph.sourceEpoch):null
  const draw=view.render(frame,1,introLights,{introCamera:true},false,pose.sample,reduced,ko(),false,null,music,still||reduced||!running)
  if(draw?.revision!==frame.revision)throw Error('Missing café render receipt')
  if(still||running){
   updateIntroMeter(meter,frame,ko())
   showCaption(pose)
   const envelope=graph?.fountainEnvelope??null
   if(running&&(!envelope||envelope.mode!=='intro'||envelope.gain!==0))throw Error('Fountain admitted during intro')
   const receipt={timeline:still?'legacy-still':'live',durationSeconds:still?legacyStillDuration:introDuration,
    second:pose.second,sample:pose.sample,phase:pose.phase,step:pose.step,time:frame.time,draw,
    meterRevision:Number(meter.dataset.revision),fountainEnvelope:envelope,visual:introVisualEvidence(frame)}
   root.dataset.introFrame=JSON.stringify(receipt)
   return receipt
  }
  return null
 }
 function promptReady(){
  if(disposed||still||starting||!committed||!recordedLoops.value)return
  ready=true;root.dataset.intro='ready';panel?.set('ready','');labels()
 }
 function pump(){
  if(disposed||windowEnded||inflight||!queued)return
  inflight=queued;queued=null
  worker.postMessage({...inflight.pose,revision:inflight.revision})
 }
 function request(second,force=false){
  if(disposed||windowEnded)return
  const pose=storyPose(second,reduced,still)
  const prior=queued??inflight??committed
  if(!force&&prior?.version===version&&prior.pose.sample===pose.sample&&prior.pose.phase===pose.phase)return
  queued={pose,revision:++revision,version};pump()
 }
 function receive({data:frame}){
  if(disposed||windowEnded||frame.revision!==inflight?.revision)return
  const item=inflight;inflight=null
  try{
   if(item.version!==version){pump();return}
   checkStoryFrame(frame,item.pose)
   if(still){
    worker.terminate();worker=null
    const shot='intro-'+mode.second
    capture(shot,root.dataset,queueMicrotask,()=>{
     if(disposed)throw Error('Capture cancelled')
     const receipt=paint(frame,item.pose)
     root.dataset.revision=String(frame.revision)
     root.dataset.stillScene=JSON.stringify({second:mode.second,time:frame.time,step:item.pose.step,state:frame.state,walker:frame.walker,
      overview:false,present:true,listener:frame.scene.listener,sources:frame.scene.sources,faces:frame.scene.surfaces.length,
      db:frame.db,delta:frame.delta,win:frame.win,camera:camera(),caption:line.textContent,phase:item.pose.phase,receipt})
     root.dataset.fallback='false'
    },leave)
    return
   }
   if(record&&running){
    if(!recorder.inside()){windowEnded=true;queued=null;return}
    let updated=false,receipt=null
    submit(frame,f=>{receipt=paint(f,item.pose)},f=>{
     if(!recorder.inside())throw Error('Late audio submission')
     const before=recorder.frameNow()
     graph.update(f)
     const after=recorder.frameNow()
     recorder.observe(f,item.pose,before,after,camera(),receipt)
     updated=true
    })
    if(!updated)throw Error('Missing audio update')
   }else submit(frame,f=>paint(f,item.pose),running?f=>graph.update(f):null)
   committed={...item,frame};promptReady();pump()
  }catch(error){leave(error)}
 }
 function tick(){
  if(disposed||!running||windowEnded)return
  try{
   if(context.state!=='running')throw Error('Audio interrupted')
   if(record){
    const clock=recorder.tick()
    if(clock.ended){windowEnded=true;queued=null;return}
    if(clock.second>=0)request(clock.second)
    return
   }
   const second=context.currentTime-epoch
   if(second>=introDuration){leave();return}
   request(Math.max(0,second))
  }catch(error){leave(error)}
 }
 function preference(){
  if(disposed||still||reduced===motion.matches)return
  if(record&&starting){leave(Error('Motion preference changed during recording'));return}
  reduced=motion.matches;version++;queued=null
  try{request(running?Math.min(introDuration,Math.max(0,context.currentTime-epoch)):0,true)}catch(error){leave(error)}
 }
 function resize(){
  if(disposed||still||!committed||committed.version!==version)return
  try{paint(committed.frame,committed.pose)}catch(error){leave(error)}
 }
 function playing(){
  overlay.dataset.playing='';title.hidden=prompt.hidden=status.hidden=start.hidden=true
  root.dataset.intro='playing';language.disabled=true
  running=true
 }
 async function launch(){
  if(disposed||starting||!ready)return
  starting=true;labels();skip.focus({preventScroll:true})
  try{
   context=new AudioContext()
   if(record){
    if(!committed||committed.version!==version||committed.pose.second!==0||!recordedLoops.value)throw Error('Initial scene or sources unavailable')
    graph=audio(context,{speakers:false,deferSources:true,loops:recordedLoops.value,fountain:'intro'})
    recorder=introRecorder({panel,context,graph,processorURL:new URL('./pcm-worklet.js',import.meta.url).href,reduced,volume:Number(get('volume').value)/100,
     onBegin:origin=>{
      if(disposed)return
      epoch=origin;playing()
      paint(committed.frame,committed.pose)
      view.loop(tick)
     },
     onEnd:()=>{if(!disposed){recordFinished=true;leave()}},onError:leave})
    await recorder.start(()=>{
     if(disposed||!committed||committed.version!==version)throw Error('Scene changed during startup')
     let updated=false
     submit(committed.frame,f=>paint(f,committed.pose),f=>{
      const before=recorder.frameNow()
      graph.update(f)
      recorder.prepare(f,committed.pose,before,recorder.frameNow(),camera())
      updated=true
     })
     if(!updated)throw Error('Initial mix submission missing')
    })
    return
   }
   graph=audio(context,{loops:recordedLoops.value,fountain:'intro'})
   watchdog=setTimeout(()=>leave(Error('Audio startup timeout')),15000)
   await graph.start()
   if(disposed)return
   clearTimeout(watchdog)
   if(context.state!=='running')throw Error('Audio unavailable')
   if(!committed||committed.version!==version)throw Error('Scene changed during startup')
   playing()
   submit(committed.frame,f=>paint(f,committed.pose),f=>graph.update(f))
   if(skipPending){leave();return}
   epoch=context.currentTime
   graph.volume(Number(get('volume').value)/100)
   view.loop(tick)
   watchdog=setTimeout(()=>{if(visible())leave(Error('Intro clock timeout'))},15000)
  }catch(error){if(visible())leave(error)}
 }
 try{
  main.inert=true;overlay.hidden=false
  if(still){
   root.dataset.frameCount='0';root.dataset.fallback='false';root.dataset.intro='still'
   overlay.dataset.playing='';card.hidden=true;language.hidden=true
  }else{
   root.dataset.intro='loading';labels()
   removeControls=introControls({start,skip,escape:window,ready:()=>ready,launch,finish:()=>leave()})
   motion.addEventListener('change',preference);window.addEventListener('resize',resize)
   if(document.activeElement===document.body&&document.hasFocus())start.focus({preventScroll:true})
  }
  worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'})
  worker.onerror=e=>leave(e.error??Error(e.message))
  worker.onmessageerror=()=>leave(Error('Invalid intro worker response'))
  worker.onmessage=receive
  if(still){
   document.fonts.ready.then(()=>{if(visible())request(mode.second)},leave)
  }else{
   request(0)
   Promise.resolve(recordedLoops.preload()).then(()=>{if(visible()){root.dataset.audioSources=recordedLoops.status;promptReady()}},leave)
  }
 }catch(error){leave(error)}
 return {labels,resize,leave,get active(){return !disposed}}
}
