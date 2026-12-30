import {bandControl,crossover,smooth,dspPolicy} from './audio-dsp.js'
import {diffuseReturn} from './diffuse-return.js'
import {sourceEnergy,energyPolicy} from './source-energy.js'

export const batchSeconds=.05
export const stages=Object.freeze(['stage1','stage2','stage3'])
export function routing(mode='production'){
 const isolated=mode==='stage1'||mode==='stage2'
 return {mode,activeSources:isolated?[0]:[0,1,2],reverb:mode!=='stage1'}
}
// The branch mask is fixed at construction. Diagnostic isolation leaves
// every loop running on its original clock and never changes the dry sum.
export function sourceBus(ctx,input,output,source,matrix,{active=true,reverb=true}={}){
 const p=ctx.createStereoPanner()
 p.pan.value=0
 const dry=bandControl(crossover(ctx,input,p),matrix)
 p.connect(output)
 const field=diffuseReturn(ctx,input,output,source,matrix)
 let pan=0,batches=0,writes=0,lastTime=null
 function update(group,t){
  if(!active)return 0
  let n=dry.update(group.dry,t)
  if(reverb)n+=field.update(group.late,t)
  if(group.pan!==pan){smooth(p.pan,group.pan,t);pan=group.pan;n++}
  if(n){batches++;writes+=n;lastTime=t}
  return n
 }
 function snapshot(){return {source,active,reverb:active&&reverb,pan,dry:dry.power,late:field.power,dryGains:dry.gains,lateGains:field.gains,batches,writes,lastTime}}
 return {update,snapshot,disconnect(){p.disconnect();field.disconnect()}}
}

// One outstanding wake-up for all sources. The timer only asks whether
// the context clock has advanced far enough. It never supplies audio time.
export function sourceController(ctx,buses,mode='production',{
 trace=false,schedule=(fn,ms)=>setTimeout(fn,ms),unschedule=id=>clearTimeout(id)
}={}){
 if(buses.length!==3)throw Error('Expected three persistent source buses')
 const route=routing(mode),history=[]
 let last=null,pending=null,timer=null,closed=false,submitted=0,coalesced=0,applied=0,latest=null
 function clear(){if(timer!==null){unschedule(timer);timer=null}}
 function pump(){
  if(closed||!pending||ctx.state==='closed'){clear();return}
  const now=ctx.currentTime
  if(!Number.isFinite(now)||now<0||last!==null&&now<last)throw Error('Invalid audio clock')
  if(last!==null&&ctx.state!=='running'){clear();return}
  const due=last===null?now:last+batchSeconds
  if(now<due){
   if(timer===null)timer=schedule(()=>{timer=null;pump()},Math.max(1,Math.ceil((due-now)*1000)))
   return
  }
  clear()
  const next=pending
  pending=null;last=now;applied++
  const writes=buses.map((bus,i)=>bus.update(next.groups[i],now))
  latest={submission:next.submission,revision:next.revision,sceneTime:next.sceneTime,contextSeconds:now,writes,groups:next.groups}
  if(trace){
   if(history.length>=16000)throw Error('Audio batch evidence capacity exceeded')
   history.push(latest)
  }
 }
 function update(frame){
  if(closed||ctx.state==='closed')return
  const groups=sourceEnergy(frame.paths)
  if(pending)coalesced++
  pending={groups,submission:++submitted,revision:frame.revision??null,sceneTime:frame.time??null}
  pump()
 }
 function stateChange(){if(ctx.state==='running')pump();else clear()}
 ctx.addEventListener?.('statechange',stateChange)
 function snapshot(){return {...route,revision:'2L',policy:energyPolicy,minimumIntervalSeconds:batchSeconds,timeConstantSeconds:dspPolicy.smooth,
  automation:'setTargetAtTime',submitted,coalesced,applied,pending:pending?1:0,pendingSubmission:pending?.submission??null,
  latest,buses:buses.map(b=>b.snapshot()),history:trace?history.slice():null,
  semantics:'Groups are raw solver sums. Bus snapshots are requested calibrated controls after diagnostic masking. Writes count changed parameters. Context timestamps include pre-roll.'}}
 function close(){closed=true;clear();pending=null;ctx.removeEventListener?.('statechange',stateChange)}
 return {update,resume:pump,snapshot,close}
}
