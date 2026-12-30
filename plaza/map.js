import {palette,landmarkDescription,mapLayoutKey,profileTime} from './map-math.js'
import {tramY} from './street.js'
import {releaseLedger,presentationFence} from './acceptance.js'
import {mapCadence,mapForFrame,currentFull} from './map-cadence.js'

export function matchesMapProfile(data,profile=null){
 const time=profileTime(profile)
 if(data.time!==time||(data.challengeId??null)!==(profile?.id??null)||(data.epoch??null)!==(profile?.epoch??null))return false
 if(!profile)return true
 return data.summary?.challengeId===profile.id&&data.summary.time===time&&data.summary.epoch===profile.epoch&&Math.abs(data.source?.[1]-tramY(time))<1e-8
}
export function mapWorker(){return new Worker(new URL('./map-worker.js',import.meta.url),{type:'module'})}
export function noiseMap({canvas,still,onReady,onError}){
 const root=document.documentElement,host=document.getElementById('map')
 const diagnostics=!still&&new URLSearchParams(location.search).get('release')==='1'
 const now=()=>performance.now()
 const card=document.createElement('div')
 card.id='noise-key';card.setAttribute('role','group');card.setAttribute('aria-labelledby','noise-title')
 card.style.cssText='position:absolute;left:12px;bottom:12px;z-index:3;background:#102c30f5;color:white;padding:10px 14px;border-radius:12px;width:min(470px,calc(100% - 24px));font:14px/1.38 system-ui,sans-serif;font-variant-numeric:tabular-nums;pointer-events:none'
 card.hidden=true
 const title=document.createElement('strong'),scale=document.createElement('div'),status=document.createElement('div')
 title.id='noise-title';title.style.fontSize='16px'
 scale.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(53px,1fr));gap:5px;margin:7px 0;align-items:stretch'
 scale.setAttribute('role','list')
 const labels=['<55','55–60','60–65','65–70','70–75','75–80','≥80']
 labels.forEach((label,i)=>{
  const item=document.createElement('span'),swatch=document.createElement('span')
  item.setAttribute('role','listitem');item.setAttribute('aria-label',label+' dB')
  item.style.cssText='text-align:center;font-size:14px;font-weight:650;white-space:nowrap'
  swatch.setAttribute('aria-hidden','true')
  swatch.style.cssText='display:block;height:13px;border:1px solid #ffffff80;border-radius:3px;background:'+palette[i]
  item.append(swatch,document.createTextNode(label));scale.append(item)
 })
 card.append(title,scale,status)
 const speech=document.createElement('div')
 speech.className='sr';speech.setAttribute('role','status');speech.setAttribute('aria-live','polite');speech.setAttribute('aria-atomic','true')
 host.append(card,speech)
 const detail=document.createElement('p')
 detail.id='map-evidence';detail.hidden=true
 document.getElementById('stats').after(detail)
 const control=document.createElement('label'),check=document.createElement('input'),caption=document.createElement('span')
 check.type='checkbox';check.checked=true;check.id='noise-toggle'
 control.style.cssText='display:block;padding:8px 0;font-weight:600'
 control.append(check,caption)
 document.getElementById('legend').after(control)
 if(still){control.hidden=true;control.style.display='none'}
 const history=[]
 const counts={layouts:0,coarseSent:0,bothSent:0,promoted:0,coarseApplied:0,fullApplied:0,coarseRendered:0,fullRendered:0,staleReplies:0,staleTransitions:0}
 window.plazaMapMeasurements=history
 window.plazaMapStageCounts=counts
 let worker,revision=0,key='',job,result,previous=null,ko=false,enabled=false,speechTimer,lastSpeech=-Infinity,lastText='',refresh
 let renderedRevision=null,visiblePaint=null,fenceRevision=null,firstJob=true,initial=null,targets=null,failed=false
 const cadence=mapCadence({now,send})
 const report=diagnostics?document.createElement('pre'):null
 if(report){report.id='map-release';report.hidden=true;document.body.append(report)}
 let ledger,staging=null,pair=null,shown=null,paintTicket=0
 function cancelComparison(){
  if(!staging)return
  const task=staging;staging=null
  clearTimeout(task.timeout);task.worker?.terminate()
  task.reject(Error('Comparison map preparation cancelled'))
 }
 function discardComparison(){
  cancelComparison();pair=null;shown=null;paintTicket++
  delete root.dataset.challengeMapRendered;delete root.dataset.challengeMapPhase
 }
 function owns(record,f,profile){
  return Boolean(record&&record.stage==='full'&&record.present===f.present&&f.overview&&
   f.objective?.id===profile.id&&f.challengeEpoch===profile.epoch&&f.time===profile.time&&
   matchesMapProfile(record,profile)&&mapLayoutKey(record.state,record.present,profile)===mapLayoutKey(f.state,f.present,profile)&&
   Number.isFinite(record.summary.cafe)&&Math.abs(record.summary.cafe-f.db[0])<=.1)
 }
 function finishPair(){
  const task=staging
  if(!task||!task.open||!currentFull(result,revision))return
  if(task.job!==job||task.revision!==revision||!owns(result,task.views.with,job.profile)||!owns(task.open,task.views.without,job.profile)){
   task.fail(Error('Comparison map ownership mismatch'));return
  }
  task.open.anchorErrorDb=Math.abs(task.open.summary.cafe-task.views.without.db[0])
  result.anchorErrorDb=Math.abs(result.summary.cafe-task.views.with.db[0])
  pair={sceneRevision:task.sceneRevision,revision,without:task.open,with:result}
  staging=null;clearTimeout(task.timeout);task.worker?.terminate();task.resolve()
 }
 function prepareComparison(winner,views){
  if(!enabled||!winner.overview)return Promise.resolve()
  if(failed||!job?.profile||job.profile.id!==winner.objective.id||job.profile.epoch!==winner.challengeEpoch||
   job.profile.time!==winner.time||mapLayoutKey(winner.state,true,job.profile)!==key)throw Error('Winning map unavailable')
  if(pair?.revision===revision&&pair.sceneRevision===winner.revision&&pair.with===result)return Promise.resolve()
  cancelComparison();pair=null
  return new Promise((resolve,reject)=>{
   const task=staging={job,revision,sceneRevision:winner.revision,views,resolve,reject,open:null,worker:null}
   task.fail=error=>{
    if(staging!==task)return
    staging=null;clearTimeout(task.timeout);task.worker?.terminate();reject(error)
   }
   task.timeout=setTimeout(()=>task.fail(Error('Comparison map timeout')),15000)
   try{
    cadence.finish(revision)
    if(staging!==task)return
    const instance=task.worker=mapWorker(),profile=job.profile,state=structuredClone(winner.state)
    // The next ordinary layout invalidates this reserved map number before issuing its own job.
    const openRevision=revision+1
    instance.onerror=e=>task.fail(Error(e.message||'Open map worker failed'))
    instance.onmessageerror=()=>task.fail(Error('Open map message failed'))
    instance.onmessage=({data})=>{
     if(staging!==task||task.job!==job||task.revision!==revision)return
     try{
      if(data.error||data.revision!==openRevision||data.present!==false||!matchesMapProfile(data,profile))throw Error(data.error||'Open map profile mismatch')
      if(data.stage==='coarse')return
      if(data.stage!=='full'||data.values.length!==data.grid.nx*data.grid.ny||!data.values.every(Number.isFinite))throw Error('Incomplete open map')
      task.open={...data,state,values:Array.from(data.values),appliedAt:now(),sceneRevision:winner.revision}
      instance.terminate();task.worker=null;finishPair()
     }catch(error){task.fail(error)}
    }
    instance.postMessage({revision:openRevision,state,present:false,mode:'both',profile})
   }catch(error){task.fail(error)}
  })
 }
 function publish(){
  if(!report||!ledger)return
  const stats=ledger.stats()
  report.dataset.valid=String(stats.valid);report.dataset.pending=String(stats.pending)
  report.dataset.revision=String(revision);report.dataset.status=stats.valid>=20?'complete':stats.pending?'waiting':'ready'
  report.textContent=JSON.stringify({version:1,timeOrigin:performance.timeOrigin,clock:'performance.now(), ms',
   approximation:'matching WebGL render followed by two visible document animation callbacks',
   revision,active:enabled,stage:result?.stage??null,appliedRevision:result?.revision??null,renderedRevision,
   visibleRevision:visiblePaint?.revision??null,initial,targets,stats,samples:ledger.samples,counts,
   retainedRevision:previous?.revision??null,retainedStage:previous?.stage??null,stale:Boolean(enabled&&!result&&previous)})
 }
 ledger=releaseLedger(publish)
 function translate(result=shown??currentResult()){
  caption.textContent=ko?' 트램 소음 지도 · 조감도':' Tram noise map · overview'
  const seconds=String(Number(profileTime(job?.profile).toFixed(3)))
  title.textContent=ko?'트램 소음 · '+seconds+'초 기준':'Tram noise · at '+seconds+' s'
  scale.setAttribute('aria-label',ko?'소음 구간, 데시벨':'Noise bands in decibels')
  detail.hidden=true;detail.textContent=''
  status.removeAttribute('aria-label')
  if(!enabled)return
  if(failed){status.textContent=ko?'소음 지도 계산 실패':'Noise map unavailable';return}
  if(!result){
   status.textContent=previous?(previous.stage==='full'?(ko?'이전 배치 지도 · 갱신 중…':'Previous layout · updating…'):(ko?'이전 배치 미리보기 · 갱신 중…':'Previous preview · updating…')):(ko?'계산 중…':'Computing…')
   return
  }
  const {quiet,cafe,mean,count,radius}=result.summary
  const preview=result.stage!=='full'?(ko?'미리보기 · ':'Preview · '):''
  status.textContent=preview+(ko?'가장 조용한 곳 ':'Quietest ')+Math.round(quiet.db)+' dB · '+(ko?'카페 ':'Café ')+Math.round(cafe)+' dB'
  status.setAttribute('aria-label',status.textContent+' · '+landmarkDescription(quiet,ko))
  if(result.stage==='full'){
   detail.hidden=false
   detail.textContent=(ko?'트램 지도 · '+seconds+'초 · 음원 ':'Tram map · '+seconds+' s · source ')+'('+result.source.join(', ')+') m · '+(ko?'도달 가능한 최저 표본 ':'Quietest reachable sample ')+'('+quiet.x+', '+quiet.y+') m '+quiet.db.toFixed(2)+' dB · '+(ko?'카페 ':'Café ')+cafe.toFixed(2)+' dB · '+(ko?'카페 반경 '+radius+' m 에너지 평균 ':radius+' m café energy mean ')+mean.toFixed(2)+' dB (n='+count+')'
  }
 }
 function currentResult(){return result}
 function announce(){
  clearTimeout(speechTimer)
  if(still||job?.profile||!enabled||!currentFull(result,revision))return
  const id=revision
  speechTimer=setTimeout(()=>{
   if(id!==revision||!enabled||!currentFull(result,id))return
   const text=title.textContent+' · '+status.textContent+' · '+landmarkDescription(result.summary.quiet,ko)
   if(text===lastText)return
   speech.textContent=text;lastText=text;lastSpeech=now()
  },Math.max(550,2000-(now()-lastSpeech)))
 }
 function fail(error){
  if(!enabled||failed)return
  failed=true;discardComparison();cadence.cancel();clearTimeout(speechTimer)
  ledger.interrupt(revision,now(),'missing',String(error))
  result=null;previous=null;visiblePaint=null;renderedRevision=null;fenceRevision=null
  delete root.dataset.mapRenderedRevision;delete root.dataset.mapVisibleRevision;delete root.dataset.mapRevision;delete root.dataset.mapTiming;delete root.dataset.mapRetainedRevision
  root.dataset.mapStatus='error'
  translate()
  delete root.dataset.challengeMap
  if(!still&&!job?.profile)speech.textContent=status.textContent
  worker?.terminate();worker=null
  publish();onError(error)
 }
 function timings(record){
  const {started,sent,receivedAt,appliedAt,workerMs,renderedAt,workerActiveMs,stageWorkerMs,fullRequestedAt}=record
  return {started,sent,receivedAt,appliedAt,workerMs,renderedAt,workerActiveMs,stageWorkerMs,fullRequestedAt,
   uiQueueMs:sent-started,sendToReplyMs:receivedAt-sent,replyToApplyMs:appliedAt-receivedAt,
   jobToApplyMs:appliedAt-started,jobToRenderMs:renderedAt==null?null:renderedAt-started}
 }
 function receive({data}){
  const receivedAt=now()
  if(!enabled||failed||data.revision!==revision||job?.revision!==revision){counts.staleReplies++;return}
  if(data.error){fail(Error(data.error));return}
  if(data.present!==job.present||!matchesMapProfile(data,job.profile)){counts.staleReplies++;fail(Error('Map profile mismatch'));return}
  try{
   if(currentFull(result,revision)||data.stage==='coarse'&&result)return
   if(data.stage!=='coarse'&&data.stage!=='full')throw Error('Unknown map stage')
   result={...data,values:Array.from(data.values),state:job.state,started:job.started,sent:job.sent,fullRequestedAt:job.fullRequestedAt??null,receivedAt}
   counts[data.stage+'Applied']++
   root.dataset.mapStatus=data.stage;root.dataset.mapRevision=String(revision)
   delete root.dataset.mapRetainedRevision
   if(!shown||shown.present===result.present)translate(result)
   result.appliedAt=now();result.totalMs=result.appliedAt-job.started
   Object.assign(result,timings(result))
   history.push(result);if(history.length>24)history.shift()
   root.dataset.mapTiming=JSON.stringify(timings(result))
   if(data.stage==='full'){
    if(job.initial)initial={revision,...timings(result)}
    finishPair();announce();onReady(result)
    if(still){worker.terminate();worker=null}
   }
   publish()
  }catch(error){fail(error)}
 }
 function send(id,mode){
  if(!enabled||failed||!job||id!==revision||job.revision!==id)return
  try{
   if(!worker){
    const instance=worker=mapWorker()
    instance.onmessage=e=>{if(worker===instance)receive(e)}
    instance.onerror=e=>{if(worker===instance)fail(Error(e.message||'Map worker failed'))}
    instance.onmessageerror=()=>{if(worker===instance)fail(Error('Map message failed'))}
   }
   const at=now()
   if(mode==='promote'){
    if(job.sent==null||job.fullRequestedAt!=null)return
    job.fullRequestedAt=at
    worker.postMessage({revision:id,mode})
    counts.promoted++
   }else{
    if(job.sent!=null)return
    job.sent=at
    if(mode==='both')job.fullRequestedAt=at
    worker.postMessage({revision:id,state:job.state,present:job.present,mode,...(job.profile?{profile:job.profile}:{})})
    counts[mode+'Sent']++
   }
  }catch(error){fail(error)}
 }
 function update(state,present,isOverview,korean,profile=null){
  const languageChanged=ko!==korean
  ko=korean
  const active=isOverview&&check.checked
  const next=active?mapLayoutKey(state,present,profile):''
  if(next!==key||active!==enabled){
   const at=now(),entering=active&&!enabled
   if(job?.profile||profile)discardComparison()
   if(enabled)ledger.interrupt(revision,at,active&&job?.sent==null?'coalesced':'interrupted',active?'new layout':'map disabled')
   cadence.cancel();clearTimeout(speechTimer)
   enabled=active;key=next;revision++;result=null;job=null;visiblePaint=null;fenceRevision=null;renderedRevision=null;targets=null;failed=false
   if(!enabled||entering||profile||previous?.challengeId||previous?.present!==present)previous=null
   delete root.dataset.challengeMap
   speech.textContent='';lastText=''
   card.hidden=!enabled
   delete root.dataset.mapRenderedRevision;delete root.dataset.mapVisibleRevision;delete root.dataset.mapRevision;delete root.dataset.mapTiming;delete root.dataset.mapRetainedRevision
   if(worker){
    try{worker.postMessage({revision,cancel:true})}
    catch(error){worker.terminate();worker=null;if(enabled){fail(error);return}}
   }
   if(enabled){
    job={revision:++revision,state:structuredClone(state),present,started:at,initial:firstJob,profile:profile?{...profile}:null}
    firstJob=false;counts.layouts++
    root.dataset.mapStatus=previous?'stale':'pending'
    if(previous){root.dataset.mapRetainedRevision=String(previous.revision);counts.staleTransitions++}
    cadence.change(revision,still||entering)
   }else root.dataset.mapStatus='off'
   translate();publish()
  }else if(languageChanged){translate();announce()}
 }
 check.onchange=()=>refresh?.()
 function bind(fn){refresh=fn;translate();publish()}
 function forFrame(f){
  if(!enabled||failed||!job||!f.overview)return null
  const p=job.profile
  if(f.comparisonPhase){
   const record=pair?.[f.comparisonPhase]
   if(!p||pair?.revision!==revision||pair.sceneRevision!==f.revision||!record||record.present!==f.present||
    f.challengeEpoch!==p.epoch||f.time!==p.time||f.objective?.id!==p.id)return null
   return record
  }
  if(f.present!==job.present)return null
  if((f.objective?.id??null)!==(p?.id??null)||p&&(f.time!==p.time||f.challengeEpoch!==p.epoch))return null
  const matching=mapLayoutKey(f.state,f.present,p)===key
  const record=mapForFrame(result,still||p?null:previous,revision,matching)
  if(p&&record&&record.anchorErrorDb==null){
   const error=Math.abs(record.summary.cafe-f.db[0])
   if(!Number.isFinite(error)||error>.1){fail(Error('Challenge map anchor mismatch'));return null}
   record.anchorErrorDb=error
  }
  return record
 }
 function rendered(record,sceneRevision,phase='game'){
  if(job?.profile){
   if(record!==shown||root.dataset.challengeMapPhase!==phase||record&&record.lastSceneRevision!==sceneRevision){
    shown=record;const ticket=++paintTicket
    root.dataset.challengeMapPhase=phase
    delete root.dataset.challengeMapRendered;delete root.dataset.challengeMap
    delete root.dataset.mapVisibleRevision;delete root.dataset.mapRenderedRevision
    translate(record)
    if(record){
     record.lastSceneRevision=sceneRevision
     const id=record.revision,at=now()
     const receipt={...job.profile,phase,present:record.present,revision:id,sceneRevision,stage:record.stage,
      cafe:record.summary.cafe,anchorErrorDb:record.anchorErrorDb,source:record.source,renderedAt:at}
     root.dataset.challengeMapRendered=JSON.stringify(receipt)
     if(record.stage==='full'){
      root.dataset.challengeMap=JSON.stringify(receipt)
      root.dataset.mapRenderedRevision=String(id)
      presentationFence({revision:ticket,current:()=>paintTicket,rendered:()=>shown===record?paintTicket:null,
       frame:fn=>requestAnimationFrame(fn),now,visible:()=>!document.hidden&&canvas.isConnected&&canvas.clientWidth>0&&canvas.clientHeight>0,
       abort:()=>{if(ticket===paintTicket){shown=null;delete root.dataset.challengeMapRendered;delete root.dataset.mapRenderedRevision}},
       done:times=>{if(ticket===paintTicket&&shown===record){
        root.dataset.mapVisibleRevision=String(id)
        root.dataset.challengeMapRendered=JSON.stringify({...receipt,...times})
       }}})
     }
    }
   }
   if(record&&record===result&&record.renderedAt==null){
    record.renderedAt=now();record.sceneRevision=sceneRevision;Object.assign(record,timings(record))
    counts[record.stage+'Rendered']++;root.dataset.mapTiming=JSON.stringify(timings(record))
   }
   return
  }
  if(!record||record!==result||record.revision!==revision)return
  previous=record
  if(record.renderedAt==null){
   record.renderedAt=now();record.sceneRevision=sceneRevision
   Object.assign(record,timings(record))
   counts[record.stage+'Rendered']++
   root.dataset.mapTiming=JSON.stringify(timings(record))
  }
  if(!currentFull(record,revision)||renderedRevision===revision)return
  const id=revision
  renderedRevision=id
  root.dataset.mapRenderedRevision=String(id)
  if(job.profile)root.dataset.challengeMap=JSON.stringify({...job.profile,revision:id,sceneRevision,stage:record.stage,cafe:record.summary.cafe,anchorErrorDb:record.anchorErrorDb,source:record.source})
  if(job.initial)initial={revision:id,...timings(record)}
  if(still){publish();return}
  if(fenceRevision===id)return
  fenceRevision=id
  const info={revision:id,appliedRevision:record.revision,renderedRevision:id,sceneRevision,stage:'full',...timings(record)}
  presentationFence({revision:id,current:()=>revision,rendered:()=>renderedRevision,
   frame:fn=>requestAnimationFrame(fn),now,visible:()=>!document.hidden&&canvas.isConnected&&canvas.clientWidth>0&&canvas.clientHeight>0,
   abort:()=>{
    if(revision!==id)return
    ledger.interrupt(id,now(),'interrupted','visibility or rendering changed')
    renderedRevision=null;fenceRevision=null;delete root.dataset.mapRenderedRevision;publish()
   },done:times=>{
    if(record!==result||revision!==id)return
    visiblePaint={...info,...times}
    record.visibleAt=times.visibleAt;record.jobToVisibleMs=times.visibleAt-record.started
    root.dataset.mapVisibleRevision=String(id)
    root.dataset.mapTiming=JSON.stringify({...timings(record),...times,jobToVisibleMs:record.jobToVisibleMs})
    if(job.initial)initial={revision:id,...timings(record),...times,jobToVisibleMs:record.jobToVisibleMs}
    ledger.painted(visiblePaint)
   }})
  publish()
 }
 function released(info){
  if(still)return
  const active=enabled&&!document.hidden&&info.revision===revision&&!failed
  const s=ledger.release({...info,active},visiblePaint)
  if(s.status==='pending'){
   cadence.finish(info.revision)
   setTimeout(()=>ledger.expire(s.id,now()),30000)
  }
 }
 function setTargets(value){
  if(!diagnostics)return
  if(JSON.stringify(value)===JSON.stringify(targets))return
  targets=value;publish()
 }
 function interrupted(reason){
  if(still)return
  ledger.interrupt(revision,now(),'interrupted',reason)
  if(job?.profile){shown=null;paintTicket++;delete root.dataset.challengeMapRendered;delete root.dataset.challengeMapPhase;delete root.dataset.challengeMap}
  visiblePaint=null;renderedRevision=null;fenceRevision=null
  delete root.dataset.mapVisibleRevision;delete root.dataset.mapRenderedRevision;publish()
 }
 if(!still)document.addEventListener('visibilitychange',()=>{if(document.hidden)interrupted('document hidden')})
 return {update,bind,released,forFrame,rendered,setTargets,interrupted,prepareComparison,cancelComparison,diagnostics,get revision(){return revision},get active(){return enabled}}
}
