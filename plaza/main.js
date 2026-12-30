import {initial,command,scene} from './model.js'
import {challenge,startPose,step,commands} from './challenges.js'
import {challengeUI} from './challenge-ui.js'
import {challengeComparison} from './challenge-comparison.js'
import {audio} from './audio.js'
import {audioClock,playbackExclusion} from './audio-clock.js'
import {recordedLoops} from './source-loops.js'
import {home,submit,capture} from './street.js'
import {edit,controlledWalk,navigate,gameplayBlock} from './collision.js'
import {noiseMap} from './map.js'
import {landmarkDescription} from './map-math.js'
import {acceptanceMode,acceptancePanel} from './acceptance.js'
import {recordingLedger} from './wav.js'
import {introMode} from './intro-story.js'
import {mountIntro} from './intro.js'
import {streetSettings,effectKeys,setEffect,resetEffects,sourceSeconds} from './street-life.js'
import processorURL from './pcm-worklet.js?url&no-inline'

const params=new URLSearchParams(location.search)
const measure=params.get('benchmark')
if(measure==='worker'||measure==='map'){
 const run=measure==='map'?import('./map-benchmark.js').then(({mapBenchmark})=>mapBenchmark()):import('./benchmark.js').then(({benchmark})=>benchmark())
 run.catch(error=>{
  const node=document.createElement('pre')
  node.id='benchmark';node.dataset.status='error'
  node.textContent=JSON.stringify({status:'error',pass:false,error:String(error)})
  document.body.replaceChildren(node)
  document.documentElement.dataset.benchmarkStatus='error'
  if(measure==='map')document.documentElement.dataset.mapBenchmarkStatus='error'
 })
}else start()

function start(){
const el=id=>document.getElementById(id)
const pieces=[...el('pieces').children]
const checks=[...document.querySelectorAll('#legend input')]
const shot=params.get('shot')
const introRoute=introMode(params)
const introStill=introRoute?.kind==='still'
let intro=null,introActive=Boolean(introRoute),gameStarted=false
const evidenceShot=shot==='evidence'
const mapShot=shot==='map-on-wall'||shot==='map-off-wall'
const comparison=shot==='wall-on'||shot==='wall-off'||mapShot
const still=shot==='eye'||shot==='overview'||evidenceShot||comparison||introStill
const acceptance=acceptanceMode(params)
const root=document.documentElement
const motion=matchMedia('(prefers-reduced-motion: reduce)')
const effects=streetSettings(params),portrait=shot==='eye'&&params.get('portrait')==='1'
let measurementSound=null
const effectInputs=effectKeys.map(key=>el('life-'+key))
function reflectEffects(){
 effectInputs.forEach((input,i)=>{input.checked=effects[effectKeys[i]]})
 el('life-motion').disabled=motion.matches
 el('life-reduced').hidden=!motion.matches
 root.dataset.streetEffects=JSON.stringify({...effects,motion:effects.motion&&!motion.matches})
}
effectInputs.forEach((input,i)=>input.onchange=()=>{
 if(!still&&!introActive&&!session?.active)setEffect(effects,effectKeys[i],input.checked)
 reflectEffects()
})
el('life-reset').onclick=()=>{
 if(still||introActive||session?.active)return
 resetEffects(effects);reflectEffects()
}
motion.addEventListener('change',reflectEffects)
reflectEffects()
let overview=shot==='overview'||comparison,walker=home,ko=false,time=comparison?0:overview?1.1:still?1.25:0,live,failed=false
let pending=false
let state=still&&!introStill?command(initial(),'example'):initial(),frame,view,sound,playing=false,muted=false,timer
let present=shot!=='wall-off'&&shot!=='map-off-wall',drag,notice=null,noticeTimer,lastSpeech='',lastSpoken=0
let session=null,prepared=null,saved=null
let puzzles=null,level=null,challengeEpoch=0,challengeKey='',freeState=null,receiver='cafe'
const canvas=document.querySelector('canvas')
let mapResult=null,stillDrawn=false
const field=(!still||mapShot)?noiseMap({canvas,still,onReady:record=>{
 mapResult=record
 if(mapShot)finishStill()
},onError:error=>{if(mapShot)fallback(error);else{session?.error(error);console.error(error)}}}):null
function refreshMap(){
 if(introActive)return
 const profile=level?{id:level,time:challenge(level).time,epoch:challengeEpoch}:null
 field?.update(state,present,overview,ko,profile)
}
field?.bind(()=>{
 if(level&&reward.active)reward.stop('map-change')
 refreshMap()
})
const obstacles={tram:['tram corridor','트램 통행로'],musician:['musician','연주자'],fountain:['fountain','분수'],cafe:['café','카페'],glass:['glass','유리벽'],timber:['timber','나무벽'],listener:['listener','청취자'],bounds:['movement limit','이동 한계']}
function noticeText(){
 if(!notice)return ''
 const name=(obstacles[notice.reason]??['obstacle','장애물'])[ko?1:0]
 if(notice.kind==='walk')return ko?name+' 앞에서 정지':'Stopped at '+name
 if(notice.kind==='restore')return ko?name+' 때문에 복원 불가':'Cannot restore · '+name
 return ko?name+' 때문에 변경 불가':'Change blocked · '+name
}
function showNotice(){
 const n=el('collision')
 n.textContent=noticeText()
 n.hidden=!notice||still
}
function clearNotice(){
 if(!notice)return
 clearTimeout(noticeTimer)
 notice=null
 showNotice()
}
function blocked(reason,kind='edit'){
 const changed=notice?.reason!==reason||notice?.kind!==kind
 if(changed){notice={reason,kind};showNotice();announce()}
 if(level)puzzles.reject(noticeText(),revision)
 clearTimeout(noticeTimer)
 noticeTimer=setTimeout(clearNotice,2200)
}
function display(){
 const glass=live?.present??present
 el('barrier').textContent=glass?(ko?'유리벽 있음 · B로 제거':'Glass present · B to remove'):(ko?'유리벽 없음 · B로 복원':'Glass absent · B to restore')
 el('barrier').setAttribute('aria-pressed',String(glass))
 if(!frame)return
 root.dataset.revision=String(frame.revision)
 const [i]=frame.state,[x,y,a]=frame.state[i]
 pieces.forEach((b,k)=>b.setAttribute('aria-pressed',String(k+1===i)))
 el('pose').textContent=pieces[i-1].textContent+' · X '+x+' m · Y '+y+' m · '+a+'°'
 el('levels').replaceChildren(...frame.db.map((v,i)=>{
  const div=document.createElement('div')
  div.textContent=names()[i]+' '+v.toFixed(2)+' dB ('+frame.delta[i].toFixed(2)+' dB)'
  return div
 }))
 el('goal').textContent=ko?(frame.win?'목표 달성':'목표 미달'):frame.win?'Goal met':'In progress'
 el('toggle').textContent=frame.overview?(ko?'거리':'Street'):(ko?'Street':'Overview')
 if(!frame.overview)el('toggle').textContent=ko?'조감도':'Overview'
 el('guide').textContent=still?(ko?'소리를 짓는 광장':'Shape the Sound')+'   /   '+shot:(ko?'WASD 이동 · ← → 회전 · V 시점 · B 유리벽 · H 원위치 · 구조물 드래그':'WASD walk   ·   ← → turn   ·   V view   ·   B glass · H home   ·   Drag a structure')+(glass?(ko?' · 유리벽 있음':' · Glass on'):(ko?' · 유리벽 없음':' · Glass off'))
 if(level)el('guide').textContent=ko?'유리벽 · 방향 버튼 0.5 m · 회전 15° · V 시점 · B 비교 · 단계 선택 또는 자유 탐색':'Glass · direction buttons 0.5 m · rotate 15° · V view · B compare · Levels or Free explore'
 evidence()
}
function announce(){
 if(level||still||session?.active||introActive)return
 clearTimeout(timer)
 timer=setTimeout(()=>{
  const i=state[0],[x,y,a]=state[i]
  const heading=((walker.yaw*180/Math.PI%360)+360)%360
  const text=[noticeText(),overview?(ko?'조감도':'Overview'):(ko?'거리':'Street'),
   (ko?'청취자 ':'Listener ')+landmarkDescription({x:walker.x,y:-walker.z},ko),
   (ko?'방향':'Heading')+' '+(Math.round(heading)%360)+'°',
   present?(ko?'유리벽 있음':'Glass present'):(ko?'유리벽 없음':'Glass absent'),
   pieces[i-1].textContent+' · '+landmarkDescription({x,y},ko)+' · '+a+'°'].filter(Boolean).join(' · ')
  const now=performance.now()
  if(text===lastSpeech&&now-lastSpoken<2000)return
  lastSpeech=text;lastSpoken=now
  el('announce').textContent=text
 },350)
}
function finishDrag(e,reason=null){
 if(!drag||e&&e.pointerId!==drag.id)return
 const d=drag,handlerAt=performance.now()
 drag=null
 const stamp=e?.timeStamp
 const eventAt=Number.isFinite(stamp)&&stamp>0&&stamp<=handlerAt?stamp:handlerAt
 const end=state[d.piece].slice()
 const accepted=d.moves>0&&end.some((v,i)=>v!==d.pose[i])&&d.piece===state[0]&&d.revision===field.revision
 field.released({pointerId:d.id,pointerType:d.type,trusted:Boolean(d.trusted&&e?.isTrusted),piece:d.piece,
  downAt:d.downAt,releaseAt:eventAt,handlerAt,eventTimeStamp:stamp??null,clockFallback:eventAt!==stamp,
  startClient:d.client,endClient:e?[e.clientX,e.clientY]:null,from:d.pose,to:end,acceptedMoves:d.moves,
  blockedMoves:d.blocked,accepted:accepted&&Boolean(d.trusted&&e?.isTrusted),cancelled:Boolean(reason),
  reason:reason||(!d.trusted||!e?.isTrusted?'untrusted pointer':!accepted?'no accepted final displacement':null),revision:d.revision})
}
function cancelDrag(reason){if(drag)finishDrag(null,reason)}
function act(key,value,degrees){
 if(still||session?.active||introActive)return false
 if(key!=='pose')cancelDrag('other edit')
 if(level&&key==='reset'){chooseLevel(level);return true}
 if(level&&(!present||!commands.includes(key)))return false
 const result=level?step(state,key):edit(state,key,value,walker,present,degrees)
 if(result.reason){blocked(result.reason);return false}
 const changed=present!==result.present||JSON.stringify(state)!==JSON.stringify(result.state)
 if(!changed)return true
 state=result.state;present=result.present
 if(level){reward.clear();puzzles.waiting(revision+1,true);request()}
 refreshMap();clearNotice();announce()
 return true
}
pieces.forEach((b,i)=>b.onclick=()=>act('select',i+1))
document.querySelectorAll('#moves button,#turns button,#reset,#example').forEach(b=>b.onclick=()=>act(b.id))
checks.forEach(c=>c.onchange=display)
const retry=el('audio-retry'),clockStatus=el('audio-clock-status')
const ordinary=!still&&!acceptance&&!params.has('introRecord')&&!params.has('benchmark')&&!params.has('shot')&&!params.has('record')&&!params.has('fps')&&!params.has('soundCase')
const allowChallenges=ordinary&&Boolean(introRoute)&&params.size===0
const playbackClock=audioClock()
let comparisonView=null,preparationTimer=null,releaseDelay=null,solvedUntil=0
function cancelPreparation(){
 clearTimeout(preparationTimer);preparationTimer=null
 releaseDelay?.();releaseDelay=null
 field?.cancelComparison()
}
const reward=challengeComparison({
 clock:()=>sound?.context.currentTime??0,
 enabled:()=>Boolean(level&&el('inspect').open&&!failed&&!replacement&&!exclusion()&&sound?.context.state==='running'),
 apply:f=>sound?.update(f),
 prepare:async(winner,views)=>{
  const remaining=Math.max(0,solvedUntil-performance.now())
  const delay=remaining?new Promise(resolve=>{
   releaseDelay=resolve
   preparationTimer=setTimeout(()=>{releaseDelay=null;preparationTimer=null;resolve()},remaining)
  }):Promise.resolve()
  await Promise.all([delay,field?.prepareComparison(winner,views)])
  if(playbackFrame()!==winner)throw Error('Comparison scene changed')
 },
 cancelPreparation,
 onError:error=>{console.error(error);puzzles?.comparison('unavailable')},
 show:(phase,f,explicit)=>{
  const previous=comparisonView
  comparisonView=f?.comparisonPhase&&level&&f.challengeEpoch===challengeEpoch&&f.revision===revision?f:null
  puzzles?.comparison(phase,explicit)
  if(previous!==comparisonView&&level&&view&&!failed&&live?.challengeEpoch===challengeEpoch&&live.revision===revision)paint(comparisonView??live)
 },
 record:detail=>{
  detail.at=performance.now();detail.epoch=challengeEpoch
  root.dataset.challengeComparison=JSON.stringify(detail)
  window.dispatchEvent(new CustomEvent('challenge-comparison',{detail}))
 }
})
let warning='',watchTimer=null,watched=null,replacement=null
function showRecovery(next){
 warning=next
 const text=next==='slow'?(ko?'소리 재생이 느립니다.':'Audio is running slowly.'):
  next==='retrying'?(ko?'소리 다시 켜는 중…':'Retrying audio…'):
  next==='failed'?(ko?'다시 켜지 못했습니다. 다시 시도하세요.':'Audio retry failed. Try again.') :''
 if(clockStatus.textContent!==text)clockStatus.textContent=text
 retry.hidden=!next
 retry.setAttribute('aria-disabled',String(next==='retrying'))
}
function exclusion(){
 return introActive?'intro':playbackExclusion({playing,hidden:document.hidden,muted,volume:Number(el('volume').value),state:sound?.context.state})
}
function playbackFrame(){
 if(!level)return live
 return live?.challengeEpoch===challengeEpoch&&live.revision===revision&&live.receiver===receiver?live:null
}
function updateSound(graph){
 const accepted=playbackFrame()
 if(accepted)graph.update(accepted)
}
function dispose(graph){void graph.close().catch(error=>console.error(error))}
function resetWatch(reason){
 playbackClock.interrupt(reason);playbackClock.ranges.length=0
 clearInterval(watchTimer);watchTimer=null
 watched?.removeEventListener('statechange',watchState);watched=null
 if(replacement){const job=replacement;replacement=null;clearTimeout(job.timer);dispose(job.graph)}
 showRecovery('')
}
function pollClock(){
 const reason=exclusion()
 if(reason){resetWatch(reason);return}
 const ctx=sound.context
 const slow=playbackClock.sample(ctx,performance.now(),ctx.currentTime)
 if(!replacement&&warning!=='failed')showRecovery(slow?'slow':'')
 if(!slow)playbackClock.ranges.length=0
}
function watchState(){
 if(!ordinary)return
 if(level)reward.refresh()
 const ctx=sound?.context
 if(watched!==ctx||exclusion())resetWatch(exclusion()||'context-change')
 if(!playing||!ctx||document.hidden||muted||!(Number(el('volume').value)>0)||introActive)return
 if(!watched){watched=ctx;ctx.addEventListener('statechange',watchState)}
 if(ctx.state==='running'&&watchTimer===null){pollClock();watchTimer=setInterval(pollClock,500)}
}
if(ordinary){
 document.addEventListener('visibilitychange',()=>{reward.stop('visibility');resetWatch('visibility');watchState()})
 window.addEventListener('pagehide',()=>{reward.stop('pagehide');resetWatch('pagehide')})
 window.addEventListener('pageshow',watchState)
}
retry.addEventListener('click',async event=>{
 if(!event.isTrusted||!ordinary||pending||replacement||!warning||exclusion()||!recordedLoops.value)return
 reward.stop('retry')
 const old=sound,job={graph:null,timer:null}
 let ctx
 showRecovery('retrying')
 try{
  ctx=new AudioContext()
  job.graph=audio(ctx,{loops:recordedLoops.value,fountain:introRoute?'return':'normal'})
  replacement=job
  await Promise.race([job.graph.start(),new Promise((_,reject)=>{job.timer=setTimeout(()=>reject(Error('Audio retry timeout')),10000)})])
  if(replacement!==job)return
  if(sound!==old||exclusion()){resetWatch('interrupted');return}
  if(ctx.state!=='running')throw Error('Audio unavailable')
  updateSound(job.graph)
  job.graph.volume(Number(el('volume').value)/100)
  replacement=null
  resetWatch('manual-retry')
  sound=job.graph
  dispose(old)
  root.dataset.audioMaterials=JSON.stringify(sound.sourceMaterials)
  if(introRoute)root.dataset.fountainEnvelope=JSON.stringify(sound.fountainEnvelope)
  watchState()
 }catch(error){
  if(job.graph&&replacement!==job)return
  replacement=null
  if(job.graph)dispose(job.graph)
  else if(ctx&&ctx.state!=='closed')void ctx.close().catch(console.error)
  if(sound===old&&!exclusion())showRecovery('failed')
  console.error(error)
 }finally{clearTimeout(job.timer);if(level)reward.refresh()}
})
function volume(){
 if(playing)sound.volume(muted?0:Number(el('volume').value)/100)
 watchState()
}
el('volume').oninput=volume
function playbackLabels(){
 const play=el('play'),top=el('mute')
 play.textContent=playing?(ko?'일시 정지':'Pause'):(ko?'소리 시작':'Play')
 play.setAttribute('aria-pressed',String(playing))
 if(!allowChallenges)return
 top.firstElementChild.textContent=playing?(ko?'음소거':'Mute'):(ko?'소리 시작':'Start sound')
 if(playing)top.setAttribute('aria-pressed',String(muted))
 else top.removeAttribute('aria-pressed')
}
el('mute').onclick=event=>{
 if(introActive)return
 if(allowChallenges&&!playing)return togglePlayback(event)
 muted=!muted
 el('mute').setAttribute('aria-pressed',String(muted))
 volume()
}
function sourceStatus(){
 root.dataset.audioSources=recordedLoops.status
 if(acceptance){session?.sourcesChanged();return}
 const b=el('play')
 b.disabled=recordedLoops.status==='loading'
 b.setAttribute('aria-busy',String(b.disabled))
 el('audioError').textContent=recordedLoops.error?(ko?'음원 오류 · 소리 시작으로 다시 시도 · ':'Source error · Play to retry · ')+recordedLoops.error.message:
  b.disabled?(ko?'CC0 녹음 준비 중…':'Loading CC0 recordings…'):''
}
function preload(){
 const loading=recordedLoops.preload()
 sourceStatus()
 void loading.then(sourceStatus,sourceStatus)
 return loading
}
function activatePlayback(graph){
 sound=graph
 playing=true
 volume()
 root.dataset.audioMaterials=JSON.stringify(sound.sourceMaterials)
 if(introRoute)root.dataset.fountainEnvelope=JSON.stringify(sound.fountainEnvelope)
}
el('play').onclick=togglePlayback
async function togglePlayback(event){
 if(!event.isTrusted||pending||still||acceptance||introActive)return
 if(!recordedLoops.value&&!allowChallenges){preload();return}
 pending=true
 el('audioError').textContent=''
 let created=null
 try{
  if(playing){reward.stop('pause');sound.pause();playing=false;watchState()}
  else{
   if(!sound){
    created=new AudioContext()
    // Early Skip can expose the header before the verified loops are ready.
    if(!recordedLoops.value)await Promise.all([created.resume(),preload()])
    sound=audio(created,{loops:recordedLoops.value,fountain: introRoute?'return':'normal'})
   }
   await sound.start()
   updateSound(sound)
   activatePlayback(sound)
  }
  display()
 }catch(error){
  playing=false
  const old=sound;sound=null;watchState()
  try{if(old)await old.close();else if(created&&created.state!=='closed')await created.close()}catch(cleanup){console.error(cleanup)}
  el('audioError').textContent=(ko?'소리 재생 실패 · ':'Audio unavailable · ')+String(error)
 }finally{pending=false;playbackLabels()}
}
const keys=new Set(),blockedKeys=new Set()
const translations=[...document.querySelectorAll('[data-ko]')].map(n=>[n,n.textContent])
el('language').onclick=()=>{
 if(session?.active)return
 ko=!ko
 try{localStorage.setItem('soleil-lang',ko?'ko':'en')}catch{}
 document.querySelector('canvas').ariaLabel=ko?'거리 보기':'Street view'
 document.querySelector('section').ariaLabel=ko?'탐색':'Explore'
 el('meter').ariaLabel=ko?'카페 비교':'Café A/B'
 document.title=ko?'소리를 짓는 광장':'Shape the Sound'
 root.lang=ko?'ko':'en'
 for(const [n,en] of translations)n.textContent=ko?n.dataset.ko:en
 el('language').textContent=ko?'English':'한국어'
 playbackLabels()
 if(warning)showRecovery(warning)
 el('fallback').textContent=ko?'거리를 표시할 수 없습니다.':'Unable to display the street.'
 session?.labels();puzzles?.labels()
 if(introActive){intro?.labels();intro?.resize();return}
 if(!still&&!acceptance&&recordedLoops.status!=='ready')sourceStatus()
 refreshMap();showNotice();display();announce()
}
el('toggle').onclick=()=>{if(still||session?.active||introActive)return;if(level)reward.clear();cancelDrag('view changed');overview=!overview;refreshMap();clearNotice();announce()}
el('home').onclick=()=>{
 if(still||session?.active||introActive)return
 if(level)return
 cancelDrag('home');keys.clear()
 const result=navigate(state,present,walker,home)
 walker=result.walker;overview=false;refreshMap()
 if(result.reason)blocked(result.reason,'walk')
 else clearNotice()
 announce()
}
try{if((!still||introStill)&&localStorage.getItem('soleil-lang')==='ko')el('language').click()}catch{}
el('barrier').onclick=()=>{
 if(still||session?.active||introActive)return
 const reason=gameplayBlock(state,!present,walker)
 if(reason){blocked(reason,'restore');return}
 cancelDrag('glass changed');present=!present
 if(live&&!level)time=live.time
 if(level){reward.clear();puzzles.waiting(revision+1)}
 refreshMap();request()
 clearNotice();announce()
}
const inspectPanel=el('inspect')
new MutationObserver(records=>{
 if(!level)return
 if(records.some(record=>record.oldValue!==null)&&reward.active)reward.stop('inspect-closed')
 if(inspectPanel.open)reward.refresh()
}).observe(inspectPanel,{attributes:true,attributeFilter:['open'],attributeOldValue:true})
inspectPanel.ontoggle=()=>{if(live&&!still)evidence()}
el('evidence').ontoggle=()=>{if(live&&!still)evidence()}
const originalTable=el('arrivals').closest('table')
const topTable=originalTable.cloneNode(true)
topTable.querySelector('tbody').id='strongest'
const topCaption=topTable.createCaption()
const disclosure=document.createElement('details'),fullSummary=document.createElement('summary')
disclosure.id='all-routes'
originalTable.before(topTable,disclosure)
disclosure.append(fullSummary,originalTable)
if(still){
 root.dataset.frameCount='0'
 for(const id of ['toggle','home','language','guide'])el(id).hidden=true
 el('play').disabled=true
 el('inspect').hidden=!evidenceShot
 if(evidenceShot){
  const inspect=el('inspect'),details=el('evidence')
  inspect.open=true
  details.open=true
  inspect.insertBefore(details,el('legend'))
  for(const child of inspect.children){
   if(child!==details&&child.tagName!=='SUMMARY')child.hidden=true
  }
  const style=document.createElement('style')
  style.textContent=`
   main{display:grid!important;grid-template-columns:minmax(0,1fr) clamp(320px,31vw,480px)!important;align-items:stretch!important;min-height:0}
   main>section{min-width:0!important;min-height:0!important}
   #inspect[open]{display:block!important;position:relative!important;inset:auto!important;width:auto!important;max-width:none!important;min-width:0!important;max-height:calc(100dvh - 64px);overflow:auto;box-sizing:border-box;padding:1rem;background:#fffaf0;color:#183a38}
   #inspect>[hidden]{display:none!important}
   #evidence[open]{display:block!important;margin-top:.65rem;overflow:visible;max-width:none}
   #evidence summary{font-weight:700;padding:.55rem .2rem}
   #evidence p{font-size:.83rem;line-height:1.35;margin:.65rem 0}
   #evidence svg{display:block;width:100%;height:auto;max-height:27vh;background:#fffcf6}
   #evidence table{width:100%;font-size:.8rem;font-variant-numeric:tabular-nums;border-collapse:collapse}
   #evidence caption{text-align:left;font-weight:700;margin:.65rem 0}
   #evidence th,#evidence td{padding:.3rem .2rem;border-bottom:1px solid #d9ded4;text-align:right}
   #evidence th:first-child,#evidence td:first-child{text-align:left}
   @media(max-width:680px){main{grid-template-columns:minmax(0,1fr)!important;grid-template-rows:45dvh minmax(0,1fr)!important}#map,html[data-frame-count] canvas{height:45dvh!important}#inspect[open]{max-height:45dvh}}
  `
  document.head.append(style)
 }
}else{
 window.addEventListener('keydown',e=>{
  if(level&&e.repeat&&e.code==='Enter'&&e.target.closest('#challenge-moves button')){e.preventDefault();return}
  if(introActive||session?.active||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.target.closest('input,select,textarea,button,summary,[contenteditable]'))return
  if(!e.repeat&&e.code==='KeyB')el('barrier').click()
  if(!e.repeat&&e.code==='KeyV')el('toggle').click()
  if(!e.repeat&&e.code==='KeyH')el('home').click()
  if(level){
   const k={KeyW:'north',KeyS:'south',KeyD:'east',KeyA:'west',ArrowLeft:'turn',ArrowRight:'back'}[e.code]
   if(k){
    e.preventDefault()
    if(!e.repeat)blockedKeys.delete(e.code)
    if(!blockedKeys.has(e.code)&&!act(k))blockedKeys.add(e.code)
   }
   return
  }
  if(['KeyW','KeyS','KeyD','KeyA','ArrowLeft','ArrowRight'].includes(e.code)){
   e.preventDefault();keys.add(e.code)
  }
 })
 window.addEventListener('keyup',e=>{blockedKeys.delete(e.code);if(keys.delete(e.code))announce()})
 window.addEventListener('focusin',()=>keys.clear())
 window.addEventListener('blur',()=>{keys.clear();blockedKeys.clear();cancelDrag('window blur')})
}
display()
function fallback(error){
 if(introActive&&intro?.active){intro.leave(error);if(introStill)return}
 failed=true
 try{reward.reset()}catch(restoreError){console.error(restoreError)}
 console.error(error)
 session?.error(error)
 delete root.dataset.stillReady
 field?.interrupted('renderer unavailable')
 view?.loopOff?.()
 view?.disposeAmbience?.()
 view=null
 el('fallback').hidden=false
 el('labels').hidden=true
 el('inspect').hidden=false
 el('inspect').open=true
}
canvas.addEventListener('webglcontextlost',fallback)
const worker=introStill?null:new Worker(new URL('./worker.js',import.meta.url),{type:'module'})
let previous,revision=0,busy,queued
function request(){
 if(introActive)return
 const reason=gameplayBlock(state,present,walker)
 if(reason){
  if(still)fallback(Error('Illegal still pose '+reason))
  else if(session?.active)session.error(Error('Illegal measurement pose '+reason))
  else blocked(reason)
  return
 }
 if(level){
  const key=JSON.stringify([challengeEpoch,level,state,present,overview,receiver])
  if(key===challengeKey)return
  challengeKey=key
 }
 queued={revision:++revision,state,walker,time:level?challenge(level).time:time,overview,present,created:performance.now(),
  ...(level?{challengeId:level,receiver}:{}),epoch:challengeEpoch}
 pump()
}
function pump(){
 if(busy||!queued)return
 busy=queued
 queued=null
 busy.sent=performance.now()
 worker.postMessage(busy)
}
if(worker)worker.onerror=fallback
if(worker)worker.onmessage=({data:f})=>{
 if(f.revision!==busy?.revision||failed||introActive)return
 f.queue=busy.sent-busy.created
 f.roundTrip=performance.now()-busy.sent
 const epoch=busy.epoch
 busy=null
 pump()
 if(epoch!==challengeEpoch||(f.objective?.id??null)!==level||level&&(f.revision!==revision||f.time!==challenge(level).time||f.receiver!==receiver))return
 if(level)f.challengeEpoch=epoch
 if(f.state.some((v,i)=>String(v)!==String(state[i]))||present!==f.present||overview!==f.overview)return
 if(prepared&&f.revision<prepared.revision)return
 live=frame=f
 if(still){
  worker.terminate()
  finishStill()
 }else{
  try{
   submit(f,paint,playing?r=>sound.update(r):null)
   if(level){
    const solved=puzzles.receive(f)
    if(solved)solvedUntil=performance.now()+1500
    reward.receive(f)
   }
   session?.rendered(f)
   if(prepared){const p=prepared;prepared=null;p.resolve()}
   display()
  }catch(error){fallback(error)}
 }
}
function finishStill(){
 if(!still||failed||stillDrawn||!frame||!view||mapShot&&!mapResult)return
 const f=frame
 if(mapShot){
  const errorDb=Math.abs(mapResult.summary.cafe-f.db[0])
  if(mapResult.stage!=='full'||mapResult.present!==f.present||mapResult.time!==f.time||!Number.isFinite(errorDb)||errorDb>.1){fallback(Error('Map anchor mismatch'));return}
  root.dataset.mapAnchorErrorDb=String(errorDb)
  root.dataset.mapSummary=JSON.stringify(mapResult.summary)
 }
 stillDrawn=true
 root.dataset.revision=String(f.revision)
 root.dataset.stillScene=JSON.stringify({time:f.time,walker:f.walker,overview:f.overview,present:f.present,state:f.state,
  sources:f.scene.sources,listener:f.scene.listener,faces:f.scene.surfaces.length,db:f.db,delta:f.delta,win:f.win,
  transfer:'smoothstep(35,85,10log10(power))',clock:.81})
 capture(shot,root.dataset,queueMicrotask,()=>{
  if(evidenceShot){
   display()
   const plot=el('plot'),rows=el('arrivals'),top=el('strongest')
   if(!el('inspect').open||!el('evidence').open||!f.paths.length||
    plot.dataset.revision!==String(f.revision)||rows.dataset.revision!==String(f.revision)||
    top.dataset.revision!==String(f.revision)||top.rows.length!==Math.min(5,f.paths.length)||
    rows.rows.length!==f.paths.length||plot.querySelectorAll('path[stroke-width]').length!==f.paths.length||
    !plot.getBoundingClientRect().width||!plot.getBoundingClientRect().height||!top.getBoundingClientRect().height){
    throw Error('Impulse arrivals unavailable for this frame')
   }
  }
  paint(f)
  if(failed)throw Error('Context lost')
 },fallback)
}
function draw(now){
 if(failed||introActive)return
 try{
  session?.tick()
  const dt=Math.min(.08,(now-(previous??now))/1000)
  previous=now
  const axis=(a,b)=>Number(keys.has(a))-Number(keys.has(b))
  if(level){
   if(!motion.matches)time+=dt
   request()
   if(live?.objective?.id===level&&live.revision===revision)paint(comparisonView??live)
   return
  }
  if(!overview&&present===live?.present&&keys.size&&dt>0){
   const forward=axis('KeyW','KeyS'),right=axis('KeyD','KeyA'),turn=axis('ArrowRight','ArrowLeft')
   const result=controlledWalk(state,present,walker,forward,right,turn,dt)
   walker=result.walker
   if(result.reason)blocked(result.reason,'walk')
   else if(forward||right||turn)clearNotice()
  }
  const frozen=still||motion.matches
  const diagnosticTime=session?.sceneTime()
  if(diagnosticTime!=null)time=diagnosticTime
  else if(!frozen&&present===live?.present)time+=dt
  request()
 }catch(error){fallback(error)}
}
let targetSignature=''
function diagnosticTargets(f){
 if(!field?.diagnostics||!f.overview||!field.active)return
 const r=canvas.getBoundingClientRect()
 const signature=JSON.stringify([field.revision,state[0],present,walker,r.left,r.top,r.width,r.height,el('mode').selectedIndex,el('inspect').open])
 if(signature===targetSignature)return
 targetSignature=signature
 const i=state[0],[x,y,a]=state[i],moves=[]
 if(i===1&&present&&el('mode').selectedIndex===0){
  for(const [dx,dy] of [[.5,0],[-.5,0],[0,.5],[0,-.5]]){
   const to=[x+dx,y+dy,a],candidate=edit(state,'pose',to,walker,present,0)
   if(candidate.reason||candidate.state[i].some((v,j)=>v!==to[j]))continue
   if(edit(candidate.state,'pose',[x,y,a],walker,present,0).reason)continue
   for(const [u,v] of [[x,y],[-2,1],[0,1],[-2,-2],[1,3]]){
    const start=view.projectGround(u,v),end=view.projectGround(u+dx,v+dy)
    if(!start||!end||[start,end].some(([px,py])=>document.elementFromPoint(px,py)!==canvas))continue
    moves.push({from:[x,y,a],to,start,end});break
   }
  }
 }
 field.setTargets({revision:field.revision,piece:i,present,moveMode:el('mode').selectedIndex===0,units:'client CSS pixels',moves})
}
function paint(f){
 const record=field?.forFrame(f)??null
 if(mapShot&&record!==mapResult)throw Error('Map revision unavailable for still')
 const graph=session?.active?measurementSound:sound
 const music=graph?sourceSeconds(graph.context.currentTime,graph.sourceEpoch):null
 view.render(f,f.state[0],checks.map(c=>c.checked),f.walker,f.overview,level?time:f.time,still||motion.matches,ko,el('inspect').open,record,music)
 field?.rendered(record,f.revision,f.comparisonPhase??'game')
 if(!still&&!level){refreshMap();diagnosticTargets(f)}
}
if(acceptance){
 el('play').disabled=true
 const header=document.querySelector('header'),main=document.querySelector('main')
 session=acceptancePanel({mode:acceptance,processorURL,createAudio:(...args)=>(measurementSound=audio(...args)),createLedger:recordingLedger,sources:recordedLoops,retrySources:preload,
  language:()=>ko,ready:()=>Boolean(view&&live&&!failed&&!drag),
  prepare(fixture){
   cancelDrag('measurement');keys.clear();clearTimeout(timer);clearNotice()
   const boxes=[...el('legend').querySelectorAll('input[type=checkbox]')]
   saved={state,walker,present,overview,time,inspect:el('inspect').open,boxes:boxes.map(b=>[b,b.checked]),headerInert:header.inert,mainInert:main.inert}
   header.inert=true;main.inert=true
   state=fixture?structuredClone(fixture.state):initial()
   walker=fixture?{...fixture.walker}:home
   present=fixture?.present??true;overview=true;time=0
   el('inspect').open=false
   for(const box of boxes)if(box.checked){box.checked=false;box.dispatchEvent(new Event('change',{bubbles:true}))}
   const reason=gameplayBlock(state,present,walker)
   if(reason)throw Error('Initial pose blocked: '+reason)
   refreshMap()
   return new Promise(resolve=>{prepared={revision:revision+1,resolve};request()})
  },
  apply(pose){
   const result=edit(state,'pose',pose,walker,present,0)
   const reason=result.reason||gameplayBlock(result.state,result.present,walker)
   if(reason||state[0]!==1||!present||result.state[1].some((v,i)=>v!==pose[i]))return {accepted:false,reason:reason||'pose mismatch'}
   state=result.state
   refreshMap()
   return {accepted:true,revision:field.revision,appliedAt:performance.now()}
  },
  restore(){
   measurementSound=null
   if(prepared){prepared.resolve();prepared=null}
   if(!saved)return
   const old=saved;saved=null
   state=old.state;walker=old.walker;present=old.present;overview=old.overview;time=old.time
   header.inert=old.headerInert;main.inert=old.mainInert
   el('inspect').open=old.inspect
   for(const [box,checked] of old.boxes)if(box.checked!==checked){box.checked=checked;box.dispatchEvent(new Event('change',{bubbles:true}))}
   keys.clear();previous=undefined
   if(!failed){refreshMap();request()}
  }
 })
}
const secondary=[]
function compactSettings(active){
 const details=el('challenge-settings')
 if(!details)return
 if(active&&!secondary.length){
  const relocate=(node,parent)=>{
   const marker=document.createComment('setting')
   node.before(marker);secondary.push([node,marker]);parent.append(node)
  }
  const soundControls=el('play').closest('fieldset')
  for(const node of [el('challenge-details'),el('challenge-free'),el('barrier'),soundControls,
   el('legend'),el('noise-toggle').closest('label'),document.querySelector('#inspect>p'),
   el('reset').parentElement,el('evidence'),el('pieces').closest('fieldset'),el('street-effects')])relocate(node,details)
 }
 if(!active)for(const [node,marker] of secondary.splice(0).reverse())marker.replaceWith(node)
 details.hidden=!active;details.open=false
}
function setChallengeControls(active,panel=true){
 compactSettings(active)
 root.toggleAttribute('data-challenge-panel',panel)
 for(const b of [...pieces,el('example'),el('mode'),el('home')])b.disabled=active
 el('example').closest('details').hidden=active
 document.querySelector('aside>h1').hidden=active
 document.querySelector('aside>h1+p').hidden=active
 el('mode').closest('label').hidden=active
 el('meter').setAttribute('aria-live','off')
 root.toggleAttribute('data-challenge',active)
}
function leaveChallenge(){
 if(!freeState)return
 ;({state,walker,present,overview,time}=freeState)
 freeState=null
}
function chooseLevel(id,explore=false){
 reward.reset();solvedUntil=0;blockedKeys.clear()
 cancelDrag('challenge');keys.clear();clearTimeout(timer);clearNotice()
 challengeEpoch++;challengeKey='';queued=null;previous=undefined;receiver='cafe'
 if(id){
  if(!freeState)freeState={state,walker,present,overview,time}
  state=startPose();walker=home;present=true;overview=true;time=0
 }else leaveChallenge()
 level=id;live=frame=undefined
 el('inspect').open=true
 el('inspect').scrollTop=0
 setChallengeControls(Boolean(id),!explore)
 if(explore){puzzles.hide();el('west').focus()}
 else puzzles.enter(id,revision+1)
 refreshMap();if(view&&!failed)request()
}
function offerChallenges(){
 document.querySelector('header').append(el('mute'))
 puzzles=challengeUI({ko:()=>ko,choose:chooseLevel,move:k=>act(k),free:()=>chooseLevel(null,true),compare:event=>{
  if(!event.isTrusted||!level)return
  if(reward.active)reward.stop()
  else if(playbackFrame())reward.play()
 },listen:value=>{
  if(level!=='pair'||value===receiver||!['cafe','bench'].includes(value))return
  reward.clear();receiver=value
  puzzles.waiting(revision+1,false,true)
  request()
 }})
 const reopen=document.createElement('button')
 reopen.id='challenge-reopen';reopen.type='button'
 reopen.textContent=ko?'도전 단계':'Challenges'
 reopen.onclick=()=>chooseLevel(null)
 el('legend').before(reopen)
 const labels=puzzles.labels
 puzzles.labels=()=>{labels();reopen.textContent=ko?'도전 단계':'Challenges'}
 setChallengeControls(false)
 puzzles.enter(null,revision+1)
}
function beginGame(){
 if(gameStarted||!view||failed||introActive||still)return
 gameStarted=true
 view.loopOff=()=>view?.loop(null)
 view.loop(draw)
}
function restoreGame(error,playback){
 if(!introActive||introStill)return
 introActive=false
 document.querySelector('main').inert=false
 delete root.dataset.intro
 el('intro').hidden=true;el('intro-meter').hidden=true;el('language').disabled=false
 keys.clear();clearTimeout(timer);clearNotice();previous=undefined
 state=initial();walker=home;time=0;present=true;overview=false;live=frame=undefined
 if(playback){
  playback.enterGame()
  activatePlayback(playback)
 }
 playbackLabels()
 if(allowChallenges){
  el('inspect').open=true
  offerChallenges()
 }else{
  el('inspect').open=true
  el('west').focus()
 }
 refreshMap()
 if(recordedLoops.error)sourceStatus();else preload()
 if(view&&!failed){request();beginGame()}
}
let earlySkip
if(introActive&&!introStill){
 root.dataset.intro='loading'
 document.querySelector('main').inert=true
 el('intro').hidden=false
 el('intro-start').textContent=ko?'소리와 함께 시작':'Start with sound'
 el('intro-skip').textContent=ko?'소개 건너뛰기':'Skip intro'
 el('intro-title').textContent=ko?'소리를 짓는 광장':'Shape the Sound'
 el('intro-prompt').textContent=ko?'벽을 옮겨 카페에 들리는 소리를 바꿔 보세요.':'Move glass, wood and canvas to decide what the café hears.'
 el('intro-status').textContent=ko?'카페와 소리를 준비하고 있습니다…':'Preparing the café and sound…'
 earlySkip=e=>{
  if(e.type==='keydown'&&e.key!=='Escape')return
  e.preventDefault();e.stopImmediatePropagation();removeEarly();restoreGame()
 }
 el('intro-skip').addEventListener('click',earlySkip)
 window.addEventListener('keydown',earlySkip,true)
 if(document.activeElement===document.body&&document.hasFocus())el('intro-start').focus({preventScroll:true})
}
function removeEarly(){
 if(!earlySkip)return
 el('intro-skip').removeEventListener('click',earlySkip)
 window.removeEventListener('keydown',earlySkip,true)
 earlySkip=null
}
if(!still&&!introActive)preload()
import('./view.js').then(async({create})=>{
 view=create(canvas,el('labels'),scene(state),effects,portrait)
 if(portrait){el('labels').hidden=true;root.dataset.streetView='guitarist'}
 if(introActive){
  removeEarly()
  intro=mountIntro({mode:introRoute,view,ko:()=>ko,onExit:restoreGame,onFailure:fallback})
  if(introStill)return
 }else if(still){
  await document.fonts.ready
  if(mapShot)refreshMap()
  request()
  return
 }
 if(!introActive)beginGame()
 canvas.onpointerdown=e=>{
  if(still||session?.active||introActive||level||!view||drag||e.button!==0)return
  const start=view.ground(e)
  if(!start)return
  canvas.setPointerCapture(e.pointerId)
  drag={id:e.pointerId,x:e.clientX,start,pose:state[state[0]].slice(),piece:state[0],rotate:el('mode').selectedIndex,accepted:0,last:'',
   client:[e.clientX,e.clientY],type:e.pointerType,trusted:e.isTrusted,downAt:performance.now(),moves:0,blocked:0,revision:field.revision}
 }
 canvas.onpointerup=e=>finishDrag(e)
 canvas.onpointercancel=e=>finishDrag(e,'pointercancel')
 canvas.onlostpointercapture=e=>finishDrag(e,'lost capture before pointerup')
 canvas.onpointermove=e=>{
  if(!view||drag?.id!==e.pointerId||drag.piece!==state[0])return
  const [x,y,a]=drag.pose
  const snap=v=>Math.round(v*2)/2
  let pose,offset=0
  if(drag.rotate){
   offset=-15*Math.round((e.clientX-drag.x)/22)
   pose=[x,y,a+offset]
  }else{
   const p=view.ground(e)
   if(!p)return
   pose=[snap(x+p.x-drag.start.x),snap(y-p.z+drag.start.z),a]
  }
  const signature=pose.join('/')
  if(signature===drag.last)return
  drag.last=signature
  const before=state[drag.piece].slice()
  if(act('pose',pose,drag.rotate?offset-drag.accepted:0)){
   drag.accepted=offset
   if(state[drag.piece].some((v,j)=>v!==before[j])){
    drag.moves++;drag.revision=field.revision
   }
  }else drag.blocked++
 }
}).catch(error=>{
 removeEarly()
 if(introActive&&!introStill&&!intro?.active)restoreGame()
 if(introStill)root.dataset.fallback='true'
 fallback(error)
})
function names(){return ko?['트램','연주자','분수']:['Tram','Musician','Fountain']}
function evidence(){
 if(!live||!el('inspect').open||!el('evidence').open)return
 const f=live
 const labels=ko?['청취자 계산','전체 음향 계산','워커 처리','전송 전 대기','왕복']:['Listener solve','All solves','Worker service','Pre-send queue','Round trip']
 el('stats').textContent='#'+f.revision+' · X '+f.scene.listener[0].toFixed(2)+' m · Y '+f.scene.listener[1].toFixed(2)+' m · '+[f.solveMs,f.allSolvesMs,f.serviceMs,f.queue,f.roundTrip].map((t,i)=>labels[i]+' '+t.toFixed(2)+' ms').join(' · ')
 el('stats').dataset.timings=JSON.stringify({solveMs:f.solveMs,allSolvesMs:f.allSolvesMs,serviceMs:f.serviceMs,queueMs:f.queue,roundTripMs:f.roundTrip})
 const rows=f.paths.map(({id,source,path})=>{
  const power=path.power.reduce((a,b)=>a+b,0)
  return {id,source,ms:path.delay*1000,kind:path.kind,power,db:10*Math.log10(power)}
 })
 const tie=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0
 const ranked=[...rows].sort((a,b)=>b.power-a.power||tie(a,b))
 rows.sort((a,b)=>a.ms-b.ms||tie(a,b))
 const max=ranked[0]?.db??0,span=Math.max(10,...rows.map(r=>r.ms))
 const range=Math.max(10,...rows.map(r=>max-r.db))
 const colors=['#a43419','#72258b','#005794']
 let plot='<g font-size="10" fill="#183a38"><text x="0" y="10">0 dB</text><text x="0" y="107">−'+range.toFixed(0)+'</text><text x="38" y="125">0 ms</text></g><path d="M38 8V110H316" fill="none" stroke="#789"/>'
 function makeRow({id,source,ms,kind,db,power}){
  const row=document.createElement('tr')
  row.dataset.route=id;row.dataset.power=String(power);row.dataset.relativeDb=String(db-max)
  row.style.color=colors[source]
  for(const value of [names()[source],ko?{reflection:'반사',direct:'직접',diffraction:'회절'}[kind]:kind,ms.toFixed(2)+'',db.toFixed(2),(db-max).toFixed(2)])row.insertCell().textContent=value
  return row
 }
 topCaption.textContent=ko?'상위 5개 경로 · 세 주파수 대역의 선형 에너지 합계순':'Top 5 · sum of linear power across three bands'
 fullSummary.textContent=ko?'전체 도착 경로 · 시간순 '+rows.length:'All arrivals · by time '+rows.length
 const headers=topTable.querySelectorAll('th')
 headers[0].textContent=ko?'음원':'Source';headers[1].textContent=ko?'경로':'Path'
 el('strongest').replaceChildren(...ranked.slice(0,5).map(makeRow))
 el('arrivals').replaceChildren(...rows.map(makeRow))
 for(const {source,ms,db} of rows){
  const x=38+276*ms/span,y=8+98*(max-db)/range
  plot+='<path d="M'+x+' 110V'+y+'" stroke="'+colors[source]+'" stroke-width="1.5"/>'
 }
 el('plot').innerHTML=plot
 for(const id of ['plot','arrivals','strongest'])el(id).dataset.revision=String(f.revision)
 el('plot').dataset.reference=ranked[0]?.id??''
}
}
