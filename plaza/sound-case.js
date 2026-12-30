import {mix} from './audio.js'
import {tramY,home} from './street.js'
import {initial,command,flatten} from './model.js'
import {street} from './engine.js'
import {gameplayBlock} from './collision.js'
import {solve} from '../src/acoustic.ts'
import {dspPolicy,calibration,bandTarget,splitWeights,diffusionResponse} from './audio-dsp.js'
import {stages,routing,batchSeconds} from './source-bus.js'
import {energyPolicy} from './source-energy.js'
import {inspectPCM,bufferEvidence,sourcePhase,sourceManifest} from './source-loops.js'
import {defaultVolume,masterTarget,levelEvidence} from './audio-level.js'

export const soundDurationMs=20000
export const soundCases=['still','wall','tram','cafe-off','cafe-on',...stages]
export const isCafeCase=mode=>mode==='cafe-off'||mode==='cafe-on'
export const movingTram=mode=>mode==='tram'||stages.includes(mode)
export function soundMode(params){
 if([...params.keys()].length!==1)return null
 const value=params.get('soundCase')
 return soundCases.includes(value)?value:null
}
export function soundTime(mode,elapsedSeconds){
 if(!soundCases.includes(mode)||!Number.isFinite(elapsedSeconds)||elapsedSeconds<0)throw RangeError('Invalid diagnostic clock')
 return movingTram(mode)?Math.min(elapsedSeconds,20):0
}
export function soundFrames(rate){
 if(!Number.isSafeInteger(rate)||rate<1||!Number.isSafeInteger(rate*20))throw RangeError('Invalid diagnostic rate')
 return rate*20
}
export function fixedWall(){return {events:[],step:0,expected:0,advance(){}}}
const sum=a=>a.reduce((x,y)=>x+y,0)
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i])
const order=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0
const db=power=>power>0?10*Math.log10(power):null
const equalJSON=(a,b)=>JSON.stringify(a)===JSON.stringify(b)

export function cafeSetup(mode){
 if(!isCafeCase(mode))throw Error('Unknown café case')
 const state=command(initial(),'example'),present=mode==='cafe-on'
 const reason=gameplayBlock(state,present,home)
 if(reason)throw Error('Illegal café example: '+reason)
 return {state,present,walker:{...home},time:0,overview:true}
}
function cafeScene(setup){
 const g=street(setup.state,setup.present)
 g.sources[0].at[1]=tramY(setup.time)
 return g
}
function cafeModel(mode){
 const setup=cafeSetup(mode),scene=cafeScene(setup),results=solve(scene)
 const levels=results.map(({power},source)=>{
  const bands=Array.from(power)
  if(bands.length!==3||!bands.every(p=>Number.isFinite(p)&&p>=0))throw Error('Invalid café model power')
  return {source,tag:sourceManifest[source].tag,bands,bandDb:bands.map(db),db:db(sum(bands))}
 })
 if(levels.length!==3||levels.some(s=>s.db===null))throw Error('Missing café source power')
 const paths=flatten(results)
 if(!setup.present)for(const item of paths){
  const parts=item.id.split('/')
  for(let i=2;i<parts.length-1;i++)if(+parts[i]>0)parts[i]=String(+parts[i]+1)
  item.id=parts.join('/')
 }
 return {mode,setup,scene,levels,paths}
}
export function cafeFixture(mode){
 if(!isCafeCase(mode))throw Error('Unknown café case')
 const off=cafeModel('cafe-off'),on=cafeModel('cafe-on')
 const withoutGlass=on.scene.surfaces.filter((_,i)=>i!==1)
 if(!equalJSON(withoutGlass,off.scene.surfaces)||!equalJSON(on.scene.sources,off.scene.sources)||
  !equalJSON(on.scene.listener,off.scene.listener)||!equalJSON(on.setup.state,off.setup.state))throw Error('Unmatched café scenes')
 const deltaDb=on.levels.map((s,i)=>s.db-off.levels[i].db)
 if(!(deltaDb[0]<0))throw Error('Example glass does not attenuate modeled tram')
 const selected=mode==='cafe-on'?on:off
 const {setup,scene,paths}=selected
 const evidence={scenario:'fixed-cafe-example',mode,present:setup.present,time:setup.time,
  listener:scene.listener.slice(),walker:{...setup.walker},walkerHeight:1.68,
  receiverOrigin:'street(state,present).listener',wallPose:setup.state[1].slice(),
  otherPanels:setup.state.slice(2).map(p=>p.slice()),glassSurface:structuredClone(on.scene.surfaces[1]),
  sources:structuredClone(scene.sources),bandsHz:[125,1000,4000],
  modeled:{off:off.levels,on:on.levels,deltaDb,bandDeltaDb:on.levels.map((s,i)=>s.bandDb.map((v,j)=>v===null||off.levels[i].bandDb[j]===null?null:v-off.levels[i].bandDb[j]))},
  mix:'all three recorded sources',normalization:false}
 function frame(f){
  if(!equalJSON(f.state,setup.state)||f.present!==setup.present||f.time!==0||!f.overview||
   !equalJSON(f.walker,setup.walker)||!equalJSON(f.scene.sources,scene.sources)||!equalJSON(f.scene.surfaces,scene.surfaces))throw Error('Unexpected café worker scene')
  if(!same(f.scene.listener,[setup.walker.x,-setup.walker.z,1.68]))throw Error('Unexpected worker listener')
  if(f.db.length!==3||f.db.some((v,i)=>!Number.isFinite(v)||Math.abs(v-selected.levels[i].db)>1e-8))throw Error('Café meter and fixture disagree')
  return {...f,scene,paths}
 }
 return {setup,evidence,frame}
}
export function cafePhaseEvidence(phase,rate){
 const warm=Math.ceil(rate*2/128)*128
 if(!phase||!Number.isSafeInteger(rate)||rate<1||!Number.isSafeInteger(phase.sourceEpochFrame)||phase.sourceEpochFrame<0||
  phase.sourcePhaseFrames!==warm||phase.beginFrame-phase.sourceEpochFrame!==warm||phase.sourcePhaseSeconds!==warm/rate||
  phase.sources?.length!==3||phase.nativePhases?.length!==3)throw Error('Unmatched café pre-roll')
 const offsets=sourceManifest.map((entry,i)=>{
  const s=phase.sources[i],native=phase.nativePhases[i]
  const expected={source:i,...sourcePhase(warm,rate,entry.rate,entry.frames)}
  if(s.source!==i||s.startFrame!==phase.sourceEpochFrame||s.loopFrames!==entry.frames||s.rate!==entry.rate||
   s.wavSha256!==entry.sha256||s.freesoundId!==entry.id||s.tag!==entry.tag||s.channels!==1||
   !native||Object.keys(expected).some(k=>native[k]!==expected[k]))throw Error('Unmatched café source phase or material')
  return {...expected,tag:s.tag,wavSha256:s.wavSha256,loopFrames:s.loopFrames,rate:s.rate}
 })
 return {contextRate:rate,warmFrames:warm,offsets}
}
export function cafeReport(fixture,phase,rate){
 if(!fixture)return null
 return {...fixture.evidence,startingPhase:phase?cafePhaseEvidence(phase,rate):null}
}
export function validateCafePair(off,on){
 const reports=[off,on]
 for(const [i,r] of reports.entries()){
  const mode=i?'cafe-on':'cafe-off',c=r?.diagnostic?.cafe
  if(r?.mode!==mode||r.soundCase!==mode||r.status!=='complete'||r.speakerOutput!==false||r.hidden!==false||
   r.gameVolume!==defaultVolume||r.requestedMs!==soundDurationMs||r.diagnostic.normalization!==false||
   r.diagnostic.physicalOutputRequested!==false||!r.wavExported||!r.continuityPass||!r.pcm?.complete||
   r.pcm.frames!==soundFrames(r.sampleRateHz)||r.pcm.missingFrames!==0||!c||c.mode!==mode||c.present!==Boolean(i))throw Error('Incomplete café capture')
  const expected=cafeFixture(mode)
  if(!equalJSON(c,cafeReport(expected,r.diagnostic.phase,r.sampleRateHz))||!c.startingPhase)throw Error('Invalid café report evidence')
  if(r.workletBegin?.frame!==r.diagnostic.phase.beginFrame||r.workletEnd?.endFrame!==r.workletBegin.frame+r.pcm.frames)throw Error('Unmatched café PCM window')
  const telemetry=r.diagnostic.telemetry,updates=telemetry?.updates
  if(!updates?.length||telemetry.mode!==mode||telemetry.rate!==r.sampleRateHz||!same(r.path.initial,c.wallPose)||r.path.events.length)throw Error('Missing café telemetry')
  for(const u of updates){
   const g=u.geometry
   if(u.sceneTime!==0||g.present!==c.present||!same(g.listener,c.listener)||!same(g.wall,c.wallPose)||!equalJSON(g.other,c.otherPanels)||
    u.levels.length!==3||u.levels.some((s,j)=>s.source!==j||s.db===null||Math.abs(s.db-c.modeled[i?'on':'off'][j].db)>1e-8))throw Error('Café telemetry mismatch')
  }
 }
 const a=off.diagnostic.cafe,b=on.diagnostic.cafe
 if(!equalJSON(a.startingPhase,b.startingPhase)||!equalJSON(a.modeled,b.modeled)||!equalJSON(a.sources,b.sources)||
  !equalJSON(a.listener,b.listener)||!equalJSON(a.wallPose,b.wallPose)||!equalJSON(a.otherPanels,b.otherPanels))throw Error('Unmatched café pair')
 return {startingPhase:a.startingPhase,modeled:a.modeled,listener:a.listener,wallPose:a.wallPose}
}
export function checkGeometry(mode,f,pose){
 const cafe=isCafeCase(mode)
 if(!soundCases.includes(mode)||f.present!==(mode!=='cafe-off')||!f.overview||f.state[0]!==1)throw Error('Invalid diagnostic scene')
 if(!same(pose,f.state[1]))throw Error('Unexpected glass geometry')
 if(f.walker.x!==home.x||f.walker.z!==home.z||f.walker.yaw!==home.yaw)throw Error('Listener moved')
 const listener=f.scene.listener
 if(cafe){
  const setup=cafeSetup(mode),g=cafeScene(setup)
  if(!equalJSON(f.state,setup.state)||!same(listener,g.listener)||!equalJSON(f.scene.sources,g.sources)||!equalJSON(f.scene.surfaces,g.surfaces))throw Error('Unexpected café acoustic geometry')
 }else if(listener[0]!==home.x||listener[1]!==-home.z||listener[2]!==1.68)throw Error('Acoustic listener moved')
 if(!Number.isFinite(f.time)||f.time<0||f.time>20||!movingTram(mode)&&f.time!==0)throw Error('Unexpected track clock')
 if(f.scene.sources[0].at[1]!==tramY(f.time))throw Error('Unexpected tram geometry')
 if(stages.includes(mode)){
  const state=initial(),g=street(state,true)
  g.sources[0].at[1]=tramY(f.time)
  if(!equalJSON(f.state,state)||!equalJSON(f.scene.sources,g.sources)||!equalJSON(f.scene.surfaces,g.surfaces))throw Error('Unexpected stage geometry')
 }
}
export function diagnosticContext(ctx,expected=null){
 const sources=[]
 let epoch=null,initialized=false,complete=false
 function arm(){
  if(epoch!==null||ctx.state!=='suspended')throw Error('Diagnostic context must be suspended')
  const frame=Math.round(ctx.currentTime*ctx.sampleRate)
  if(!Number.isSafeInteger(frame)||Math.abs(ctx.currentTime*ctx.sampleRate-frame)>.001)throw Error('Invalid source epoch')
  epoch=frame;return epoch
 }
 function initialize(initializeSources){
  if(initialized||epoch===null||ctx.state!=='suspended'||Math.abs(ctx.currentTime*ctx.sampleRate-epoch)>.001)throw Error('Uncontrolled diagnostic source initialization')
  initialized=true
  const key='createBufferSource',original=Object.getOwnPropertyDescriptor(ctx,key),create=ctx.createBufferSource
  let active=true
  function createBufferSource(){
   if(!active||this!==ctx||ctx.state!=='suspended')throw Error('Uncontrolled diagnostic source creation')
   const node=Reflect.apply(create,ctx,[]),start=node.start.bind(node)
   let started=false
   node.start=(...args)=>{
    if(!active||started||args.length||epoch===null||ctx.state!=='suspended'||Math.abs(ctx.currentTime*ctx.sampleRate-epoch)>.001)throw Error('Uncontrolled diagnostic source start')
    const b=node.buffer
    if(!b||!Number.isSafeInteger(b.sampleRate)||b.sampleRate<1||!Number.isSafeInteger(b.length)||b.length<1||b.numberOfChannels!==1||!node.loop||
     (node.loopStart??0)!==0||(node.loopEnd??0)!==0||(node.playbackRate?.value??1)!==1||(node.detune?.value??0)!==0)throw Error('Unexpected source buffer')
    const samples=b.getChannelData(0)
    if(samples.length!==b.length)throw Error('Unexpected source buffer length')
    const stats=inspectPCM(samples),source=sources.length,info=bufferEvidence(b),wanted=expected?.[source]?.evidence
    if(expected&&(!wanted||!info||info.source!==source||info.tag!==wanted.tag||info.wavSha256!==wanted.wavSha256||
     wanted.loopFrames!==b.length||wanted.rate!==b.sampleRate||wanted.floatWordHash!==stats.floatWordHash))throw Error('Unexpected source buffer provenance')
    if(info&&info.floatWordHash!==stats.floatWordHash)throw Error('Unexpected source buffer PCM')
    started=true
    sources.push({...info,source,startFrame:epoch,loopFrames:b.length,rate:b.sampleRate,channels:b.numberOfChannels,...stats})
    return start(epoch/ctx.sampleRate)
   }
   return node
  }
  Object.defineProperty(ctx,key,{configurable:true,enumerable:original?.enumerable??false,writable:true,value:createBufferSource})
  try{
   initializeSources()
   if(sources.length!==3)throw Error('Unexpected diagnostic source count')
   complete=true
  }finally{
   active=false
   if(original)Object.defineProperty(ctx,key,original)
   else delete ctx[key]
  }
 }
 function verify(begin,warmFrames){
  if(!complete||sources.length!==3||epoch===null||!Number.isSafeInteger(begin)||!Number.isSafeInteger(warmFrames)||warmFrames<0||begin-epoch!==warmFrames)throw Error('Unmatched source phase or pre-roll')
  return {sourceEpochFrame:epoch,beginFrame:begin,sourcePhaseFrames:begin-epoch,sourcePhaseSeconds:(begin-epoch)/ctx.sampleRate,sources,
   nativePhases:sources.map(s=>({source:s.source,...sourcePhase(warmFrames,ctx.sampleRate,s.rate,s.loopFrames)}))}
 }
 return {context:ctx,arm,initialize,verify,sources,get epoch(){return epoch}}
}
export function pathTargets(paths){
 const ids=new Set()
 return paths.map(({id,source,path})=>{
  if(typeof id!=='string'||!id||ids.has(id)||!Number.isInteger(source)||source<0||source>2)throw Error('Invalid diagnostic path identity')
  ids.add(id)
  const {delay,gain,pan}=mix(path),bands=Array.from(path.power)
  if(bands.length!==3||!bands.every(v=>Number.isFinite(v)&&v>=0)||![delay,gain,pan].every(Number.isFinite)||delay<0)throw Error('Invalid diagnostic path target')
  return {id,source,kind:path.kind,delay,gain,pan,bands,power:sum(bands)}
 }).sort(order)
}
export function summarizeTargets(rows){
 return [0,1,2].map(source=>{
  const selected=rows.filter(r=>r.source===source)
  const bands=[0,1,2].map(i=>sum(selected.map(r=>r.bands[i])))
  const power=sum(bands)
  const ranked=[...selected].sort((a,b)=>b.power-a.power||order(a,b))
  return {source,active:selected.length,indirect:selected.filter(r=>r.kind!=='direct').length,bands,power,
   db:power>0?10*Math.log10(power):null,strongest:ranked[0]??null,direct:ranked.filter(r=>r.kind==='direct')}
 })
}
// Historical analytical references. Neither function controls playback.
export function coherentTransfer(rows,source,hz,channel){
 if(!Number.isFinite(hz)||hz<0||!['left','right'].includes(channel))throw RangeError('Invalid transfer query')
 let real=0,imag=0,dryReal=0,dryImag=0,incoherent=0
 for(const r of rows){
  if(r.source!==source)continue
  const angle=(r.pan+1)*Math.PI/4
  const amplitude=r.gain*(channel==='left'?Math.cos(angle):Math.sin(angle))
  const phase=-2*Math.PI*hz*r.delay,x=amplitude*Math.cos(phase),y=amplitude*Math.sin(phase)
  real+=x;imag+=y;incoherent+=amplitude*amplitude
  if(r.kind==='direct'){dryReal+=x;dryImag+=y}
 }
 const magnitude=Math.hypot(real,imag),directMagnitude=Math.hypot(dryReal,dryImag)
 return {hz,channel,source,real,imag,magnitude,directMagnitude,incoherentMagnitude:Math.sqrt(incoherent),
  ratio:directMagnitude>0?magnitude/directMagnitude:null,
  ratioDb:directMagnitude>0&&magnitude>0?20*Math.log10(magnitude/directMagnitude):null}
}
export function dspTransfer(rows,source,hz,channel,rate=48000,{diffuse=true}={}){
 if(!['left','right'].includes(channel))throw RangeError('Invalid transfer query')
 const matrix=calibration(rate),weights=splitWeights(hz,rate)
 let real=0,imag=0,directPower=0,incoherent=0
 for(const r of rows){
  if(r.source!==source)continue
  const gains=bandTarget(r.bands,matrix).gains
  const response=sum(gains.map((g,i)=>g*weights[i]))
  const angle=(r.pan+1)*Math.PI/4
  const amplitude=response*(channel==='left'?Math.cos(angle):Math.sin(angle))
  const [x,y]=diffuse?diffusionResponse(r.id,r.kind,hz,rate):[1,0]
  const phase=-2*Math.PI*hz*Math.min(dspPolicy.maxDelay,Math.max(0,r.delay))
  const c=Math.cos(phase),s=Math.sin(phase)
  real+=amplitude*(x*c-y*s);imag+=amplitude*(x*s+y*c)
  incoherent+=amplitude*amplitude
  if(r.kind==='direct')directPower+=amplitude*amplitude
 }
 const magnitude=Math.hypot(real,imag),reference=Math.sqrt(incoherent)
 return {hz,channel,source,magnitude,directMagnitude:Math.sqrt(directPower),incoherentMagnitude:reference,
  relativeDb:reference>0&&magnitude>0?20*Math.log10(magnitude/reference):null}
}
export const telemetryLimits={updates:16000,changedTargets:2000000,activePaths:4096}
export function soundTelemetry(mode,rate,limits=telemetryLimits){
 if(!soundCases.includes(mode))throw Error('Unknown diagnostic mode')
 soundFrames(rate)
 const updates=[],catalog=[],index=new Map()
 let previous=new Map(),changedTargets=0,initialGeometry=null,initialTargets=null,lastTime=-1
 let created=0,dropped=0,createdIndirect=0,droppedIndirect=0
 function record(f,at,before,after,pose,beginFrame=null){
  checkGeometry(mode,f,pose)
  if(![at,before,after].every(Number.isFinite)||after<before||before<lastTime)throw Error('Invalid diagnostic update clock')
  if(updates.length>=limits.updates||f.paths.length>limits.activePaths)throw Error('Diagnostic telemetry capacity exceeded')
  const geometry={wall:f.state[1].slice(),other:f.state.slice(2).map(p=>p.slice()),walker:{...f.walker},listener:f.scene.listener.slice(),
   sources:f.scene.sources.map(s=>({at:s.at.slice(),power:s.power?Array.from(s.power):null})),present:f.present,overview:f.overview}
  const invariant=JSON.stringify([geometry.other,geometry.walker,geometry.listener,geometry.sources.map((s,i)=>[i===0?[s.at[0],s.at[2]]:s.at,s.power])])
  if(initialGeometry===null)initialGeometry=invariant
  else if(initialGeometry!==invariant)throw Error('Non-experimental geometry or source changed')
  if(mode!=='wall'&&!isCafeCase(mode)&&!same(geometry.wall,[-4,-6,0]))throw Error('Fixed wall moved')
  const rows=pathTargets(f.paths),levels=summarizeTargets(rows)
  if(isCafeCase(mode)){
   if(levels.some((s,i)=>s.db===null||!Number.isFinite(f.db[i])||Math.abs(s.db-f.db[i])>1e-8))throw Error('Café paths and modeled levels disagree')
   if(initialTargets!==null&&!equalJSON(rows,initialTargets))throw Error('Fixed café paths changed')
  }
  const current=new Map(),changes=[],added=[],removed=[]
  for(const row of rows){
   let key=index.get(row.id)
   if(key===undefined){key=catalog.length;index.set(row.id,key);catalog.push({id:row.id,source:row.source,kind:row.kind})}
   const entry=catalog[key]
   if(entry.source!==row.source||entry.kind!==row.kind)throw Error('Path identity changed')
   const values=[row.delay,row.gain,row.pan,...row.bands]
   current.set(key,values)
   const old=previous.get(key)
   if(!old){added.push(key);created++;if(row.kind!=='direct')createdIndirect++}
   if(!old||!same(old,values))changes.push([key,...values])
  }
  for(const key of previous.keys())if(!current.has(key)){
   removed.push(key);dropped++;if(catalog[key].kind!=='direct')droppedIndirect++
  }
  changedTargets+=changes.length
  if(changedTargets>limits.changedTargets)throw Error('Diagnostic path history capacity exceeded')
  const event={index:updates.length,revision:f.revision,at,contextBefore:before,contextAfter:after,
   offsetFrames:beginFrame===null?null:Math.round(before*rate)-beginFrame,sceneTime:f.time,geometry,
   active:rows.length,levels,cafeDb:f.db.slice(),added,removed,changes}
  if(initialTargets===null)initialTargets=rows
  updates.push(event);previous=current;lastTime=before
  return event
 }
 function summary(playback=null){
  return {version:3,...routing(mode),rate,limits,updates,catalog,changedTargets,created,dropped,createdIndirect,droppedIndirect,
   initialTargets,playback,masterTarget:masterTarget(defaultVolume),mixLevels:levelEvidence(),
   dsp:{revision:'2L',policy:energyPolicy,calibration:rate>8000?calibration(rate):null,
    centreAmplitude:'sqrt(3 * clamp(power,0,1e12) / 1e9)',crossover:'LR4, common-phase compensation, signed inverse centre matrix',
    automation:'setTargetAtTime',timeConstantSeconds:dspPolicy.smooth,minimumIntervalSeconds:batchSeconds,
    delay:'No individual arrivals',indirect:'Fixed stereo FIR for late reflection power only'},
   columns:['catalogIndex','delaySeconds','gain','pan','band0Power','band1Power','band2Power'],
   semantics:{changes:'Apply removals then changed model rows to the previous set. The first update contains every row.',
    clocks:'Performance milliseconds and context seconds bracket submissions. Playback history uses the actual control clock and one-based submission numbers.',
    levels:'Solver band powers and modeled dB for all sources, including diagnostically muted sources. Cafe levels are separate.',
    churn:'Logical solver IDs only. Playback has three persistent source buses.',
    targets:'Physical delay and scalar gain are historical model evidence. The renderer aggregates linear powers. No AudioParam samples are inferred.',
    transfer:'Historical coherentTransfer and dspTransfer estimates do not describe the aggregate renderer.'}}
 }
 return {record,summary,get count(){return updates.length}}
}
