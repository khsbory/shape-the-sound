import {contextTrace,startupTrace} from './audio-start-probe.js'
import {audioClock,slowRate,slowMs} from './audio-clock.js'
import {diagnosticKeepalive,keepaliveRms} from './diagnostic-keepalive.js'
import {soundMode,soundCases,soundDurationMs,soundFrames,soundTime,fixedWall,diagnosticContext,soundTelemetry,isCafeCase,cafeFixture,cafeReport,cafePhaseEvidence,movingTram} from './sound-case.js'
import {defaultVolume,levelEvidence} from './audio-level.js'
import {routing,stages} from './source-bus.js'

export function releaseStats(samples){
 const valid=samples.filter(s=>s.status==='complete')
 const values=valid.map(s=>s.releaseMs).sort((a,b)=>a-b)
 const rank=p=>values.length?values[Math.ceil(values.length*p)-1]:null
 const count=status=>samples.filter(s=>s.status===status).length
 return {attempts:samples.length,valid:valid.length,zero:valid.filter(s=>s.preRelease).length,
  pending:count('pending'),interrupted:count('interrupted'),coalesced:count('coalesced'),missing:count('missing'),
  rejected:count('rejected'),cancelled:count('cancelled'),p50:rank(.5),p95:rank(.95),max:rank(1),
  dropped:count('interrupted')+count('coalesced')+count('missing')+count('cancelled')}
}
export function releaseLedger(changed=()=>{}){
 const samples=[]
 let id=0
 function close(s,status,at,reason){
  if(s.status!=='pending')return
  s.status=status;s.closedAt=at;s.reason=reason
 }
 function complete(s,paint){
  if(s.status!=='pending'||s.revision!==paint.revision||paint.stage!=='full'||paint.appliedRevision!==s.revision||paint.renderedRevision!==s.revision)return
  if(!Number.isFinite(paint.visibleAt)||paint.visibleAt<paint.renderedAt||paint.renderedAt<paint.appliedAt)return
  Object.assign(s,paint)
  s.preRelease=paint.visibleAt<=s.releaseAt
  s.releaseMs=s.preRelease?0:paint.visibleAt-s.releaseAt
  close(s,'complete',Math.max(s.releaseAt,paint.visibleAt),null)
 }
 function release(info,paint){
  const s={...info,id:++id,status:'pending',releaseMs:null,preRelease:false}
  samples.push(s)
  if(info.cancelled)close(s,'cancelled',info.handlerAt,info.reason||'pointercancel')
  else if(!info.accepted)close(s,'rejected',info.handlerAt,info.reason||'no accepted displacement')
  else if(!info.active||!Number.isFinite(info.releaseAt))close(s,'missing',info.handlerAt,'map inactive or release clock unavailable')
  else if(paint)complete(s,paint)
  changed();return s
 }
 function painted(paint){for(const s of samples)complete(s,paint);changed()}
 function interrupt(revision,at,status='interrupted',reason='revision replaced'){
  for(const s of samples)if(s.revision===revision)close(s,status,at,reason)
  changed()
 }
 function expire(id,at){
  const s=samples.find(s=>s.id===id)
  if(s?.status==='pending')close(s,'missing',at,'full presentation timeout')
  changed()
 }
 return {samples,release,painted,interrupt,expire,stats:()=>releaseStats(samples)}
}
export function presentationFence({revision,current,rendered,frame,now,visible,done,abort}){
 const valid=()=>current()===revision&&rendered()===revision&&visible()
 frame(()=>{
  if(!valid()){abort();return}
  const firstRafAt=now()
  frame(()=>{
   if(!valid()){abort();return}
   done({firstRafAt,visibleAt:now()})
  })
 })
}
export function acceptanceMode(params){
 if(params.has('shot')||params.has('benchmark'))return null
 if(params.has('soundCase'))return soundMode(params)
 const record=params.getAll('record'),fps=params.getAll('fps')
 if(record.length===1&&record[0]==='180'&&!fps.length)return 'record'
 if(fps.length===1&&fps[0]==='30'&&!record.length)return 'fps'
 return null
}
export const wallStepMs=250
export function wallPose(step){
 if(!Number.isSafeInteger(step)||step<0)throw RangeError('Invalid wall step')
 const phase=step%24
 return [-4,-6+Math.min(phase,24-phase)*.5,0]
}
export function wallSchedule(durationMs,apply){
 if(!Number.isFinite(durationMs)||durationMs<=0)throw RangeError('Invalid duration')
 let step=0,last=-1
 const events=[]
 function advance(elapsedMs,at,contextSeconds){
  if(!Number.isFinite(elapsedMs)||elapsedMs<last||elapsedMs<0||!Number.isFinite(at))throw RangeError('Invalid measurement clock')
  last=elapsedMs
  const due=Math.min(Math.floor(elapsedMs/wallStepMs),Math.ceil(durationMs/wallStepMs)-1)
  while(step<due){
   step++
   const scheduledMs=step*wallStepMs,pose=wallPose(step)
   const result=apply(pose,step)
   const event={step,scheduledMs,elapsedMs,at,contextSeconds,lateMs:elapsedMs-scheduledMs,pose,
    accepted:result.accepted===true,reason:result.reason??null,revision:result.revision??null,
    appliedAt:result.appliedAt??at,renderedAt:null,audioUpdatedAt:null}
   events.push(event)
   if(!event.accepted)throw Error('Wall path blocked: '+(event.reason||'unexpected pose'))
  }
 }
 return {advance,events,get step(){return step},expected:Math.ceil(durationMs/wallStepMs)-1}
}
export function frameStats(times){
 const intervals=[]
 for(let i=0;i<times.length;i++){
  if(!Number.isFinite(times[i])||i&&times[i]<=times[i-1])throw RangeError('Invalid frame clock')
  if(i)intervals.push(times[i]-times[i-1])
 }
 const elapsedMs=intervals.length?times.at(-1)-times[0]:0
 const sorted=[...intervals].sort((a,b)=>a-b)
 const rank=p=>valuesAtRank(sorted,p)
 return {callbacks:times.length,intervals:intervals.length,elapsedMs,pageFps:elapsedMs?intervals.length*1000/elapsedMs:null,
  p50Ms:rank(.5),p95Ms:rank(.95),maxMs:rank(1),over33Ms:intervals.filter(n=>n>1000/30).length,
  over50Ms:intervals.filter(n=>n>50).length,times,intervalsMs:intervals,presentedFrames:null,presentedFps:null,physicalDisplayPass:null}
}
function valuesAtRank(sorted,p){return sorted.length?sorted[Math.ceil(sorted.length*p)-1]:null}
export function diagnosticReport(mode,r){
 const playback=r.sound?.pathState??null
 return {base:'9506adcacd94385fa02fdc0ebbf21f993a1bc650',axis:mode,...routing(mode),
  phase:r.phase??null,sourceEpochFrame:r.control?.epoch??null,sources:r.control?.sources??[],
  telemetry:r.telemetry?.summary(playback)??null,physicalOutputRequested:false,normalization:false,
  ...(isCafeCase(mode)?{cafe:cafeReport(r.cafe,r.phase,r.ctx?.sampleRate)}:{}),
  interpretation:'Diagnostic targets and internal PCM only. No causal or perceptual verdict.'}
}
export function acceptancePanel({mode,processorURL,createAudio,createLedger,prepare,apply,restore,ready,language,sources,retrySources}){
 const diagnostic=soundCases.includes(mode),recording=mode==='record'||diagnostic,durationMs=diagnostic?soundDurationMs:recording?180000:30000
 const movingWall=!diagnostic||mode==='wall'
 const panel=document.createElement('section')
 panel.id='acceptance'
 panel.style.cssText='position:fixed;bottom:12px;left:12px;z-index:1000;max-width:min(420px,calc(100vw - 24px));max-height:48dvh;overflow:auto;display:block;padding:12px;box-sizing:border-box;background:#fffaf0;color:#183a38;border:2px solid #183a38;border-radius:10px;font:14px/1.45 system-ui;box-shadow:0 4px 16px #0003'
 panel.innerHTML='<strong id="acceptance-title"></strong><p id="acceptance-help"></p><label><input id="acceptance-speakers" type="checkbox"> <span id="acceptance-output"></span></label><div><button id="acceptance-start" type="button"></button> <button id="acceptance-cancel" type="button" disabled></button></div><progress id="acceptance-progress" value="0"></progress><p id="acceptance-status" role="status" aria-live="polite" aria-atomic="true"></p><div id="acceptance-files"></div>'
 panel.setAttribute('aria-labelledby','acceptance-title')
 document.body.append(panel)
 const get=id=>panel.querySelector('#acceptance-'+id)
 const start=get('start'),cancel=get('cancel'),speakers=get('speakers'),progress=get('progress'),status=get('status'),files=get('files')
 speakers.checked=false
 if(diagnostic){speakers.disabled=true;panel.dataset.soundCase=mode;panel.dataset.status='idle'}
 progress.max=durationMs;progress.style.width='100%'
 const urls=[]
 let run=null,disposing=false
 const t=(en,ko)=>language()?ko:en
 function sourcesChanged(){
  if(!sources||run||disposing)return
  panel.dataset.sources=sources.status
  start.disabled=sources.status==='loading'||sources.status==='idle'
  start.textContent=sources.error?t('Retry recordings','음원 다시 준비'):t('Start measurement','측정 시작')
  if(files.children.length)return
  status.textContent=sources.error?t('Recording unavailable · ','녹음 음원 오류 · ')+sources.error.message:
   sources.value?t('Three CC0 recordings ready. Waiting for your start.','CC0 녹음 3개 준비 완료 · 시작 대기 중'):t('Loading CC0 recordings…','CC0 녹음 준비 중…')
 }
 function labels(){
  get('title').textContent=diagnostic?t('20 s sound diagnostic · ','20초 소리 진단 · ')+mode:recording?t('180 s game mix','게임 믹스 180초'):t('Mac · 30 s page FPS','Mac · 페이지 FPS 30초')
  get('help').textContent=diagnostic?t('Internal game mix only. Speaker output locked off. One case per page.','내부 게임 믹스 전용 · 스피커 출력 잠금 · 페이지당 한 조건'):recording?t('Authorized recording only. Automatic glass movement. Game audio only. No microphone. Mac on hold.','승인된 녹음 전용 · 유리벽 자동 이동 · 게임 소리만 사용 · 마이크 미사용 · Mac 보류'):t('Authorized Mac only. Automatic glass movement. Game audio only. No microphone.','승인된 Mac 전용 · 유리벽 자동 이동 · 게임 소리만 사용 · 마이크 미사용')
  get('output').textContent=diagnostic?t('Speaker output disabled','스피커 출력 비활성화'):mode==='record'?t('Enable game audio on speakers (off sends only −100 dBFS diagnostic noise)','게임 소리 출력 허용 (꺼짐 시 −100 dBFS 진단 잡음만 출력)'):t('Enable speaker output (off by default)','스피커 출력 허용 (기본 꺼짐)')
  start.textContent=t('Start measurement','측정 시작');cancel.textContent=t('Cancel','취소')
  progress.setAttribute('aria-label',t('Measurement progress','측정 진행률'))
  if(!run&&!files.children.length)status.textContent=t('Waiting for your start.','시작 대기 중')
  sourcesChanged()
 }
 labels()
 function revoke(){for(const url of urls)URL.revokeObjectURL(url);urls.length=0;files.replaceChildren()}
 function download(blob,name,label){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);urls.push(a.href)
  a.download=name;a.textContent=label;a.style.cssText='display:inline-block;margin:6px 12px 0 0;color:#005794;text-decoration:underline'
  files.append(a)
 }
 function observeRate(r,at=performance.now()){
  if(r.startedAt===null||!r.ctx)return
  const contextSeconds=r.ctx.currentTime,state=r.ctx.state,hidden=document.hidden
  const excluded=hidden?'hidden':state!=='running'?state:null
  r.rateSamples.push({at,contextSeconds,state,hidden})
  r.rateClock.sample(r.ctx,at,contextSeconds,excluded)
 }
 function report(r,outcome,reason){
  const endedAt=performance.now(),events=r.path?.events??[]
  const elapsedMs=r.startedAt===null?null:endedAt-r.startedAt
  r.trace.observe(r.ctx,'finish',endedAt)
  const clock=r.trace.summary(),pcm=r.ledger?.summary()??null
  return {schemaVersion:diagnostic?5:3,title:'소리를 짓는 광장',mode,status:outcome,reason,requestedMs:durationMs,
   sourceMaterials:r.sound?.sourceMaterials??[],mixLevels:r.sound?.levels??levelEvidence(),
   ...(diagnostic?{soundCase:mode,diagnostic:diagnosticReport(mode,r)}:{}),
   timeOriginEpochMs:performance.timeOrigin,clock:'performance.now milliseconds, AudioContext seconds and absolute context sample frames',
   contextTrace:clock,firstContextSeconds:clock.firstContextSeconds,firstAdvancingContextSeconds:clock.firstAdvancingContextSeconds,
   measurementClockOrigin:recording?(r.begin?{frame:r.begin.frame,contextSeconds:r.begin.frame/r.ctx.sampleRate}:null):{performanceMs:r.startedAt},
   requestedAt:r.requestedAt,startedAt:r.startedAt,endedAt,elapsedMs,startedISO:r.startedAt===null?null:new Date(performance.timeOrigin+r.startedAt).toISOString(),
   endedISO:new Date(performance.timeOrigin+endedAt).toISOString(),speakerOutput:r.speakers,gameVolume:defaultVolume,
   sampleRateHz:r.ctx?.sampleRate??null,baseLatencySeconds:r.ctx?.baseLatency??null,outputLatencySeconds:r.ctx?.outputLatency??null,
   visibility:r.visibility,contextStates:r.states,clockSamples:r.clocks,hidden:r.visibility.some(v=>v.hidden),
   slowClockRanges:r.rateClock.ranges,slowClockSamples:r.rateSamples,slowClockThreshold:{rateBelow:slowRate,minimumMs:slowMs},
   diagnosticKeepalive:Boolean(r.keepalive),diagnosticKeepaliveNominalRms:r.keepalive?keepaliveRms:null,
   diagnosticKeepaliveNominalDbfs:r.keepalive?20*Math.log10(keepaliveRms):null,
   preRoll:r.startup?{...r.startup.summary(),requiredFrames:r.warmFrames,armedAt:r.armedAt??null,stable:r.warmEnd!==undefined,faults:r.startupFaults}:null,
   path:{piece:1,initial:r.cafe?.evidence.wallPose??wallPose(0),stepMs:movingWall?wallStepMs:null,expectedEvents:r.path?.expected??(movingWall?Math.ceil(durationMs/wallStepMs)-1:0),events,
    accepted:events.filter(e=>e.accepted).length,lateByOneStep:events.filter(e=>e.lateMs>=wallStepMs).length,
    neverRendered:events.filter(e=>e.renderedAt===null).length,neverSentToMix:events.filter(e=>e.audioUpdatedAt===null).length},
   page:frameStats(r.times),renderedFrames:r.rendered,renderedAt:r.renderTimes,
   pcm,workletBegin:r.begin??null,workletEnd:r.end??null,continuityPass:recording?Boolean(pcm?.complete):null,
   deviceXruns:null,physicalSpeakerDropouts:null,physicalDisplayFrames:null,pass:recording&&outcome==='error'?false:null,
   limitations:['Digital game mix only','Page callbacks and render submissions do not establish physical presentation','Context frame continuity cannot establish hardware output continuity','Before the first worklet callback, frame continuity is unknown','WAV contains only received samples. Gaps are positioned on the context timeline in JSON.']}
 }
 async function finish(r,outcome,reason=null){
  if(run!==r||r.finishing)return
  r.finishing=true;disposing=true
  clearTimeout(r.watchdog);clearInterval(r.health);clearInterval(r.clockPoll)
  if(r.ctx)r.ctx.onstatechange=null
  observeRate(r)
  r.rateClock.interrupt(reason||outcome)
  try{r.keepalive?.stop()}catch(error){outcome='error';reason=String(error)}
  const data=report(r,outcome,reason)
  let wav=null
  if(outcome!=='cancelled'&&data.pcm?.frames){
   try{wav=data.pcm.complete?r.ledger.blob():r.ledger.capturedBlob()}
   catch(error){data.exportError=String(error);data.status=outcome='error';data.reason=reason=String(error)}
  }
  data.wavExported=Boolean(wav)
  run=null;cancel.disabled=true
  let closeTimer
  try{
   const closing=r.sound?r.sound.close():r.ctx&&r.ctx.state!=='closed'?r.ctx.close():Promise.resolve()
   await Promise.race([closing,new Promise((_,reject)=>{closeTimer=setTimeout(()=>reject(Error('Audio cleanup timeout')),5000)})])
  }catch(error){data.cleanupError=String(error);data.status=outcome='error'}
  finally{clearTimeout(closeTimer)}
  r.ledger?.discard()
  try{restore()}catch(error){data.restoreError=String(error);data.status=outcome='error'}
  if(recording&&outcome==='error')data.pass=false
  disposing=false;start.disabled=false;speakers.disabled=diagnostic;speakers.checked=false
  panel.dataset.status=outcome
  if(outcome==='complete'||data.pcm?.windowComplete)progress.value=durationMs
  if(outcome!=='cancelled'&&!r.unloading){
   const prefix='plaza-'+(diagnostic?'soundCase-':'')+mode+'-'+Math.round(performance.timeOrigin+r.requestedAt)
   if(wav)download(wav,prefix+'.wav',data.pcm.complete?t('Save WAV','WAV 저장'):t('Save captured WAV (incomplete)','수집한 WAV 저장 (불완전)'))
   download(new Blob([JSON.stringify(data,null,diagnostic?0:2)],{type:'application/json'}),prefix+'.json',t('Save JSON','JSON 저장'))
  }
  status.textContent=outcome==='complete'?t('Finished. Save the local files.','완료 · 로컬 파일을 저장하세요.'):outcome==='cancelled'?t('Cancelled. Capture discarded.','취소됨 · 녹음 폐기됨'):t('Measurement failed. ','측정 실패 · ')+(reason||data.cleanupError||data.restoreError||'')
  if(!r.unloading)start.focus()
 }
 function fail(r,error){
  if(run!==r||r.finishing)return
  const detail={at:performance.now(),message:String(error)}
  if(recording&&!r.begin)r.startupFaults.push(detail)
  else if(r.ledger&&!r.ledger.summary().errors.length&&!r.end)r.ledger.fault('capture-error',detail)
  void finish(r,'error',String(error))
 }
 function begin(r,at){
  r.startedAt=at;r.path=movingWall?wallSchedule(durationMs,pose=>apply(pose)):fixedWall();r.lastProgress=-1
  panel.dataset.status='running'
  clearTimeout(r.watchdog);clearInterval(r.clockPoll)
  observeRate(r,at)
  r.clockPoll=setInterval(()=>{if(run===r&&!r.finishing)observeRate(r)},500)
  r.watchdog=setTimeout(()=>fail(r,Error('Measurement timeout')),durationMs+15000)
 }
 function message(r,m){
  if(run!==r||r.finishing)return
  const at=performance.now()
  if(['monitor','preroll-gap','preroll-progress','preroll-end'].includes(m.type)){
   if(r.begin||r.warmEnd)throw Error('Unexpected startup message')
   r.startup.receive(m,at);r.trace.observe(r.ctx,m.type,at)
   if(m.type==='preroll-end'){
    if(!r.armed||m.contiguousFrames<r.warmFrames)throw Error('Insufficient contiguous startup samples')
    r.warmEnd=m
   }
   return
  }
  if(m.type==='begin'){
   if(!r.warmEnd||m.frame!==r.warmEnd.frame||m.contiguousFrames!==r.warmEnd.contiguousFrames||m.rate!==r.ctx.sampleRate||m.channels!==2||!r.ledger.begin(m.frame))throw Error('Invalid PCM start')
   if(diagnostic){
    const phase=r.control.verify(m.frame,r.warmFrames)
    if(r.cafe||stages.includes(mode))cafePhaseEvidence(phase,r.ctx.sampleRate)
    r.phase=phase
   }
   r.begin={...m,receivedAt:at,contextSeconds:r.ctx.currentTime}
   r.trace.observe(r.ctx,'begin',at);begin(r,at)
  }else if(m.type==='chunk'){
   if(!r.ledger.append(m,at))throw Error('PCM chunk integrity failure')
  }else if(m.type==='gap'){
   if(!r.ledger.gap(m,at))throw Error('Invalid PCM gap')
  }else if(m.type==='fault'){
   if(r.begin)r.ledger.fault(m.kind,{...m,receivedAt:at})
   else r.startupFaults.push({...m,receivedAt:at})
   throw Error(m.kind)
  }else if(m.type==='end'){
   r.end={...m,receivedAt:at,contextSeconds:r.ctx.currentTime}
   const continuous=r.ledger.finish(m),pcm=r.ledger.summary(),reasons=[]
   if(!continuous)reasons.push(pcm.windowComplete?'Missing PCM frames: '+pcm.missingFrames:'Incomplete or malformed PCM stream')
   if(!r.path||r.path.step!==r.path.expected)reasons.push('Incomplete wall schedule')
   if(diagnostic){
    if(!r.phase||pcm.frames!==soundFrames(r.ctx.sampleRate)||!r.telemetry.count||!r.rendered)reasons.push('Incomplete diagnostic evidence')
    if(r.path?.events.some(e=>!e.accepted||e.audioUpdatedAt===null||e.renderedAt===null||e.audioContextSeconds>=m.endFrame/r.ctx.sampleRate))reasons.push('Missing in-window wall submission')
    if(movingTram(mode)&&!(r.lastTrackTime>19))reasons.push('Incomplete tram motion')
    const playback=r.sound.pathState,expected=routing(mode)
    if(!playback?.history?.length||playback.mode!==mode||playback.reverb!==expected.reverb||JSON.stringify(playback.activeSources)!==JSON.stringify(expected.activeSources)||playback.submitted!==r.telemetry.count)reasons.push('Missing aggregate playback evidence')
    if(movingTram(mode)&&!playback?.history?.some(h=>h.sceneTime>19&&h.contextSeconds<m.endFrame/r.ctx.sampleRate))reasons.push('Missing in-window tram control')
   }
   void finish(r,reasons.length?'error':'complete',reasons.join(' / ')||null)
  }else throw Error('Unknown PCM message')
 }
 async function launch(event){
  if(!event.isTrusted||run||disposing)return
  if(sources&&!sources.value){retrySources();return}
  if(document.hidden||!ready()){status.textContent=t('Wait for the visible scene to load.','장면이 표시될 때까지 기다리세요.');return}
  revoke()
  const r={requestedAt:performance.now(),startedAt:null,speakers:diagnostic?false:speakers.checked,states:[],visibility:[{at:performance.now(),hidden:document.hidden}],
   times:[],clocks:[],renderTimes:[],rendered:0,finishing:false,armed:false,lastClock:-1,trace:contextTrace(),startupFaults:[],rateClock:audioClock(),rateSamples:[]}
  run=r;r.trace.observe(null,'request',r.requestedAt)
  start.disabled=true;speakers.disabled=true;cancel.disabled=false;cancel.focus()
  progress.value=0;panel.dataset.status='preparing'
  status.textContent=t('Preparing the game mix…','게임 믹스 준비 중…')
  r.watchdog=setTimeout(()=>fail(r,Error('Preparation timeout')),20000)
  try{
   r.ctx=new AudioContext();r.trace.observe(r.ctx,'context-created')
   r.ctx.onstatechange=()=>{
    if(run!==r)return
    r.trace.observe(r.ctx,'statechange')
    if(r.startedAt!==null){r.rateClock.interrupt('statechange');observeRate(r)}
    r.states.push({at:performance.now(),state:r.ctx.state,contextSeconds:r.ctx.currentTime})
    if(r.armed&&r.ctx.state!=='running'&&!r.resuming)fail(r,Error('AudioContext '+r.ctx.state))
   }
   if(diagnostic){r.control=diagnosticContext(r.ctx,sources?.value);r.telemetry=soundTelemetry(mode,r.ctx.sampleRate)}
   r.sound=createAudio(r.ctx,{speakers:r.speakers,deferSources:recording,loops:sources?.value,diagnosticMode:diagnostic?mode:null})
   r.keepalive=diagnosticKeepalive(r.ctx,mode,r.speakers)
   const resumed=r.sound.start()
   let startTap
   if(recording){
    const target=diagnostic?soundFrames(r.ctx.sampleRate):r.ctx.sampleRate*180
    r.warmFrames=diagnostic?Math.ceil(r.ctx.sampleRate*2/128)*128:r.ctx.sampleRate*2
    r.startup=startupTrace(r.ctx.sampleRate)
    r.ledger=createLedger(r.ctx.sampleRate,2,target,{policy:'window'})
    r.clockPoll=setInterval(()=>{if(run===r)r.trace.observe(r.ctx,'startup-poll')},100)
    const tapReady=r.sound.tap(processorURL,target,m=>message(r,m),error=>fail(r,error),{policy:'window',warmFrames:r.warmFrames})
    ;[,startTap]=await Promise.all([resumed,tapReady])
    if(run!==r)return
    r.trace.observe(r.ctx,'monitor-connected')
    if(diagnostic){
     await r.ctx.suspend()
     if(run!==r)return
     r.trace.observe(r.ctx,'diagnostic-suspended')
     r.control.arm();r.control.initialize(()=>r.sound.initialize())
    }else r.sound.initialize()
    r.trace.observe(r.ctx,'sources-created')
    if(isCafeCase(mode))r.cafe=cafeFixture(mode)
    if(diagnostic)r.sceneRequested=true
    await prepare(r.cafe?.setup)
   }else{
    const sceneReady=prepare()
    await resumed
    if(run!==r)return
    await sceneReady
   }
   if(run!==r)return
   if(r.ctx.state!==(diagnostic?'suspended':'running')||document.hidden)throw Error('Measurement environment unavailable')
   if(diagnostic&&!r.telemetry.count)throw Error('Missing initial mix submission')
   r.sound.volume(defaultVolume);r.armed=true;r.resuming=diagnostic;r.armedAt=performance.now()
   r.trace.observe(r.ctx,'scene-ready',r.armedAt)
   r.states.push({at:r.armedAt,state:r.ctx.state,contextSeconds:r.ctx.currentTime})
   r.health=setInterval(()=>{
    if(run!==r)return
    if(document.hidden||r.ctx.state!=='running'&&!r.resuming)fail(r,Error('Measurement interrupted'))
   },500)
   if(startTap){
    clearTimeout(r.watchdog)
    r.watchdog=setTimeout(()=>fail(r,Error('Startup never reached two contiguous seconds of audio callbacks')),20000)
    panel.dataset.status='warming'
    status.textContent=t('Waiting for 2 continuous seconds of game audio…','게임 오디오 콜백이 2초 동안 연속될 때까지 기다리는 중…')
    startTap()
    if(diagnostic){
     await r.ctx.resume()
     if(run!==r)return
     r.resuming=false
     if(r.ctx.state!=='running')throw Error('Diagnostic context failed to resume')
     r.trace.observe(r.ctx,'diagnostic-resumed')
    }
   }else r.waitingFrame=true
  }catch(error){fail(r,error)}
 }
 start.addEventListener('click',launch)
 cancel.onclick=()=>{if(run)void finish(run,'cancelled','user')}
 document.addEventListener('visibilitychange',()=>{
  if(!run)return
  run.visibility.push({at:performance.now(),hidden:document.hidden})
  if(document.hidden)fail(run,Error('Page hidden'))
 })
 window.addEventListener('pagehide',()=>{
  if(run){run.unloading=true;void finish(run,'cancelled','pagehide')}
  revoke()
 })
 function tick(){
  const r=run
  if(!r||r.finishing)return
  const at=performance.now()
  try{
   if(r.waitingFrame){r.waitingFrame=false;begin(r,at)}
   if(r.startedAt===null)return
   const contextSeconds=r.ctx.currentTime
   const elapsed=recording?(contextSeconds-r.begin.frame/r.ctx.sampleRate)*1000:at-r.startedAt
   if(!Number.isFinite(elapsed))throw Error('Measurement clock unavailable')
   if(elapsed<0)return
   if(diagnostic&&r.times.length>=16000)throw Error('Diagnostic page clock capacity exceeded')
   if(!r.times.length||at>r.times.at(-1))r.times.push(at)
   const second=Math.floor(elapsed/1000)
   if(second!==r.lastClock){
    r.lastClock=second;r.trace.observe(r.ctx,'measurement',at)
    r.clocks.push({at,elapsedMs:elapsed,contextSeconds,state:r.ctx.state})
   }
   if(elapsed<durationMs)r.path.advance(elapsed,at,contextSeconds)
   if(second!==r.lastProgress){
    r.lastProgress=second;progress.value=Math.min(durationMs,elapsed)
    status.textContent=t('Running ','측정 중 ')+Math.min(second,durationMs/1000)+' / '+durationMs/1000+' s'
   }
   if(mode==='fps'&&elapsed>=durationMs){
    if(r.path.step!==r.path.expected)throw Error('Incomplete wall schedule')
    void finish(r,'complete')
   }
  }catch(error){fail(r,error)}
 }
 function rendered(frame){
  const r=run
  if(!r||r.finishing||!r.sound||diagnostic&&!r.sceneRequested)return
  const at=performance.now()
  if(diagnostic){
   try{
    const before=r.ctx.currentTime
    if(r.begin&&before>=r.begin.frame/r.ctx.sampleRate+20)return
    const acoustic=r.cafe?r.cafe.frame(frame):frame
    r.sound.update(acoustic)
    const after=r.ctx.currentTime
    const pose=r.cafe?.evidence.wallPose??wallPose(r.path?.step??0)
    const entry=r.telemetry.record(acoustic,at,before,after,pose,r.begin?.frame??null)
    r.lastTrackTime=frame.time;r.lastEntry=entry.index
   }catch(error){fail(r,error);return}
  }else r.sound.update(frame)
  if(r.startedAt===null)return
  r.rendered++;r.renderTimes.push(at)
  const event=r.path.events.at(-1)
  if(event&&event.renderedAt===null&&event.pose.every((v,i)=>v===frame.state[1][i])){
   event.renderedAt=at;event.audioUpdatedAt=performance.now();event.workerRevision=frame.revision
   event.audioContextSeconds=r.ctx.currentTime
   if(diagnostic)event.telemetryIndex=r.lastEntry
  }
 }
 function sceneTime(){
  if(!diagnostic||!run||run.finishing)return null
  const r=run
  if(!r.begin)return 0
  return soundTime(mode,Math.max(0,r.ctx.currentTime-r.begin.frame/r.ctx.sampleRate))
 }
 return {tick,rendered,labels,sourcesChanged,sceneTime,get active(){return Boolean(run)||disposing},error(error){if(run)fail(run,error)}}
}
