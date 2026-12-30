// Phase 2J-A. Times and delay values are in AudioContext seconds.
// The slope limit applies to each scheduled linear segment in the standard
// variable-delay model. Native interpolation precision is implementation dependent.
export const trackingPolicy=Object.freeze({
 maxSlope:.005,scheduleSlope:.0049,jump:.004,returnBand:.002,
 fade:.012,rearm:.016,maxDelay:1
})

const bounded=x=>Number.isFinite(x)?Math.max(0,Math.min(trackingPolicy.maxDelay,x)):0
function set(param,value,t){
 param.cancelScheduledValues(t)
 param.setValueAtTime(value,t)
}

// Keep the segment ourselves. AudioParam.value is unsuitable as a future
// endpoint or as an estimate of the instantaneous value on a mock graph.
function trajectory(param,rate){
 let start=0,end=0,from=0,to=0
 function valueAt(t){
  if(t>=end)return to
  if(t<=start)return from
  return from+(to-from)*((t-start)/(end-start))
 }
 function reset(value,t){
  set(param,value,t)
  start=end=t;from=to=value
 }
 function move(value,t){
  if(value===to)return
  const held=valueAt(t)
  // A ramp is defined by its endpoint. Keep an endpoint exactly at t,
  // including a truncated ramp that ended in a zero-distance retarget.
  // At the same start time only the outgoing endpoint needs replacing.
  if(t===start&&t<end){
   param.cancelScheduledValues(end)
  }else if(t<end&&t>start){
   if(typeof param.cancelAndHoldAtTime==='function')param.cancelAndHoldAtTime(t)
   else{
    param.cancelScheduledValues(t)
    param.linearRampToValueAtTime(held,t)
   }
  }else if(t!==end)set(param,held,t)
  start=t;from=held;to=value
  const frames=Math.ceil(Math.abs(to-from)*rate/trackingPolicy.scheduleSlope)
  end=t+frames/rate
  if(frames)param.linearRampToValueAtTime(to,end)
 }
 return {reset,move,valueAt}
}

// Only a discontinuity between successive physical targets qualifies as a
// jump. Never classify accumulated tracking error as a new discontinuity.
// One pending slot belongs to the whole pair, including the initial fade.
export function trackingTaps(branches,rate){
 if(branches.length!==2)throw RangeError('Two delay branches required')
 if(!Number.isFinite(rate)||rate<=0)throw RangeError('Invalid context rate')
 const tracks=branches.map(b=>trajectory(b.delay,rate))
 let active=0,arrival=0,last=0,ready=0,fadeEnd=0,live=false
 let pending=null,jumpOrigin=null
 function reset(delay,t){
  arrival=last=bounded(delay)
  active=0;pending=null;jumpOrigin=null;live=true
  ready=fadeEnd=t+trackingPolicy.fade
  for(let i=0;i<2;i++){
   set(branches[i].weight,i===0?1:0,t)
   tracks[i].reset(arrival,t)
  }
 }
 function advance(t){
  if(!live||pending===null||t<ready)return
  const next=pending,origin=jumpOrigin
  pending=null;jumpOrigin=null
  if(next===arrival)return
  const jump=origin!==null&&Math.abs(next-origin)>=trackingPolicy.returnBand&&
   Math.abs(next-tracks[active].valueAt(t))>=trackingPolicy.returnBand
  if(jump){
   const other=1-active
   // Both weights have reached their endpoints before either is re-armed.
   // The outgoing delay may finish its bounded ramp during the fade.
   set(branches[other].weight,0,t)
   tracks[other].reset(next,t)
   set(branches[active].weight,1,t)
   fadeEnd=t+trackingPolicy.fade
   branches[active].weight.linearRampToValueAtTime(0,fadeEnd)
   branches[other].weight.linearRampToValueAtTime(1,fadeEnd)
   active=other;ready=t+trackingPolicy.rearm
  }else tracks[active].move(next,t)
  arrival=next
 }
 function request(delay,t){
  if(!live)return
  const next=bounded(delay)
  if(next===last){advance(t);return}
  if(Math.abs(next-last)>=trackingPolicy.jump&&jumpOrigin===null)jumpOrigin=last
  last=next
  if(next===arrival){pending=null;jumpOrigin=null;return}
  if(jumpOrigin!==null&&Math.abs(next-jumpOrigin)<trackingPolicy.returnBand)jumpOrigin=null
  pending=next
  advance(t)
 }
 function cancel(){live=false;pending=null;jumpOrigin=null}
 return {reset,request,advance,cancel,
  get active(){return active},get arrival(){return arrival},get pending(){return pending},
  get fadeEnd(){return fadeEnd},get wake(){return live&&pending!==null?ready:Infinity}}
}
