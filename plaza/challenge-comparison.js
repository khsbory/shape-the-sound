// Playback and rendering share a café solve. The accepted game frame remains authoritative.
export function challengeComparison({clock,enabled,apply,show,record=()=>{},schedule=setTimeout,unschedule=clearTimeout,prepare=null,cancelPreparation=()=>{},onError=()=>{}}){
 let winner=null,views=null,used=false,phase='',start=0,withStart=0,timer=null,token=0,preparing=false
 function publish(explicit=false){
  const label=phase||(preparing?'preparing':!winner?'':enabled()?'ready':'silent')
  show(label,phase?views[phase]:winner,explicit)
 }
 function event(kind,contextSeconds=clock()){record({phase:kind,revision:winner.revision,level:winner.objective.id,receiver:kind==='without'||kind==='with'?winner.comparison[kind].receiver:winner.receiver,sceneTime:winner.time,contextSeconds,startSeconds:start})}
 function present(kind,ticket){
  phase=kind
  apply(winner.comparison[kind]);publish()
  if(ticket!==token)return false
  const now=clock()
  if(!Number.isFinite(now)){stop('clock-error');return false}
  if(kind==='without')start=now
  else withStart=now
  event(kind,now)
  return ticket===token
 }
 function stop(reason='skip'){
  token++
  if(preparing||phase){preparing=false;cancelPreparation()}
  if(timer!==null)unschedule(timer)
  timer=null
  if(phase){
   phase=''
   try{apply(winner)}finally{publish();event(reason)}
  }else publish()
 }
 function clear(){
  try{stop('cancel')}finally{winner=views=null;publish()}
 }
 function reset(){used=false;clear()}
 function tick(ticket){
  if(ticket!==token||!phase)return
  timer=null
  if(!enabled()){stop('interrupted');return}
  const now=clock(),elapsed=now-(phase==='without'?start:withStart)
  if(!Number.isFinite(elapsed)||elapsed<0){stop('clock-error');return}
  if(phase==='with'&&elapsed>=3){stop('complete');return}
  if(phase==='without'&&elapsed>=2){
   if(!present('with',ticket))return
  }
  const remaining=phase==='without'?start+2-now:withStart+3-now
  timer=schedule(()=>tick(ticket),Math.max(1,Math.min(100,remaining*1000)))
 }
 function begin(ticket){
  if(ticket!==token)return false
  preparing=false
  if(!winner||!enabled()){publish();return false}
  if(!Number.isFinite(clock())){publish();return false}
  try{if(!present('without',ticket))return false;tick(ticket)}catch(error){stop('fault');throw error}
  return true
 }
 function play(explicit=true){
  if(!winner||phase||preparing||!enabled()){publish(explicit);return false}
  const ticket=++token
  if(!prepare)return begin(ticket)
  preparing=true;publish()
  Promise.resolve().then(()=>ticket===token?prepare(winner,views):null).then(()=>begin(ticket)).catch(error=>{
   if(ticket!==token)return
   stop('fault');onError(error)
  })
  return true
 }
 function receive(f){
  if(!f.present||!f.objective?.pass||!f.comparison){clear();return}
  if(phase||preparing)stop('changed')
  winner=f
  const view=kind=>Object.freeze({...f.comparison[kind],challengeEpoch:f.challengeEpoch,
   objective:Object.freeze({id:f.objective.id}),comparisonPhase:kind,
   outlineGlass:kind==='without'?f.scene.surfaces[1]:null})
  views=Object.freeze({without:view('without'),with:view('with')})
  if(!used){used=true;play(false)}else publish()
 }
 function refresh(){if((phase||preparing)&&!enabled())stop('interrupted');else publish()}
 return {receive,play,stop,clear,reset,refresh,get active(){return Boolean(phase||preparing)}}
}
