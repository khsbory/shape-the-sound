// AudioContext seconds. Each parameter has one owner and receives updates
// in nondecreasing time order. Only the latest linear segment is needed.
const timelines=new WeakMap()

export function set(param,value,t){
 param.cancelScheduledValues(t)
 param.setValueAtTime(value,t)
 timelines.set(param,{start:t,from:value,end:t,target:value})
}

// Append a ramp to an explicit, already scheduled starting point.
export function ramp(param,from,value,t,end){
 param.linearRampToValueAtTime(value,end)
 timelines.set(param,{start:t,from,end,target:value})
}

export function smoothParam(param,value,t,duration){
 // Incomplete AudioParam doubles expose only hold and ramp automation.
 if(typeof param.cancelScheduledValues!=='function'&&
    typeof param.cancelAndHoldAtTime==='function'&&
    typeof param.linearRampToValueAtTime==='function'){
  param.cancelAndHoldAtTime(t)
  param.linearRampToValueAtTime(value,t+duration)
  return
 }
 const last=timelines.get(param)
 let held
 if(!last){
  // First use only. The parameter has no prior automation owned here.
  held=param.value
  set(param,held,t)
 }else if(t>=last.end){
  // Holding a completed ramp need not insert an event at t. Keep the
  // previous endpoint, including when t is exactly its timestamp.
  held=last.target
  param.setValueAtTime(held,t)
 }else{
  held=last.from+(last.target-last.from)*(t-last.start)/(last.end-last.start)
  if(typeof param.cancelAndHoldAtTime==='function'){
   // Native automation owns the instantaneous value and incoming prefix.
   param.cancelAndHoldAtTime(t)
  }else{
   // Remove only the outgoing endpoint. Preserve the event at start,
   // which can itself be the endpoint of an earlier interrupted ramp.
   param.cancelScheduledValues(last.end)
   if(t>last.start)param.linearRampToValueAtTime(held,t)
  }
 }
 ramp(param,held,value,t,t+duration)
}
