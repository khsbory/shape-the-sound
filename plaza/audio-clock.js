export const slowRate=.9,slowMs=5000

// Wall timestamps are milliseconds. Context timestamps are absolute seconds.
export function audioClock(){
 let previous=null,first=null,active=null,identity=null
 const ranges=[]
 function interrupt(reason){
  if(active)active.reason=reason
  previous=first=active=identity=null
 }
 function sample(context,at,seconds,excluded=null){
  if(excluded){interrupt(excluded);return false}
  if(!Number.isFinite(at)||!Number.isFinite(seconds)||seconds<0){interrupt('invalid-clock');return false}
  if(identity!==context)interrupt('context-change')
  identity=context
  const point={at,contextSeconds:seconds}
  if(!previous){previous=point;return false}
  if(at<previous.at||seconds<previous.contextSeconds){interrupt('clock-regression');identity=context;previous=point;return false}
  const delta=at-previous.at
  // Avoid classifying a partial timer interval using a single render quantum.
  if(delta<400)return Boolean(active)
  const rate=(seconds-previous.contextSeconds)*1000/delta
  if(rate+1e-9>=slowRate){
   if(active)active.reason='recovered'
   active=first=null
  }else{
   first??=previous
   if(at-first.at>=slowMs){
    if(!active){active={start:first,reason:null};ranges.push(active)}
    active.end=point
    active.rate=(seconds-first.contextSeconds)*1000/(at-first.at)
   }
  }
  previous=point
  return Boolean(active)
 }
 return {sample,interrupt,ranges}
}

export function playbackExclusion({playing,hidden,muted,volume,state}){
 if(!playing)return 'paused'
 if(hidden)return 'hidden'
 if(muted)return 'muted'
 if(!(volume>0))return 'zero-gain'
 return state==='running'?null:state||'unavailable'
}
