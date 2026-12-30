// Shared by pointer edits, keyboard edits and automatic layout changes.
// Timers belong to a revision. A release promotes an existing preview job.
export const previewIntervalMs=100
export const quietMs=350

export function mapCadence({now,send,schedule=setTimeout,unschedule=clearTimeout}){
 let current=null,previewTimer=null,quietTimer=null,lastPreview=-Infinity
 function clear(){
  if(previewTimer!==null)unschedule(previewTimer)
  if(quietTimer!==null)unschedule(quietTimer)
  previewTimer=quietTimer=null
 }
 function cancel(){clear();current=null}
 function dispatch(entry,full){
  if(entry!==current||entry.full||(!full&&entry.sent))return false
  const promote=entry.sent
  entry.sent=true
  entry.full=full
  if(!promote)lastPreview=now()
  send(entry.revision,promote?'promote':full?'both':'coarse')
  return true
 }
 function finish(revision){
  const entry=current
  if(!entry||entry.revision!==revision||entry.full)return false
  clear()
  return dispatch(entry,true)
 }
 function change(revision,immediate=false){
  cancel()
  const entry=current={revision,sent:false,full:false}
  if(immediate){finish(revision);return}
  const delay=Math.max(0,lastPreview+previewIntervalMs-now())
  quietTimer=schedule(()=>{
   if(current===entry)finish(revision)
  },quietMs)
  if(delay===0)dispatch(entry,false)
  else previewTimer=schedule(()=>{
   if(current!==entry)return
   previewTimer=null
   dispatch(entry,false)
  },delay)
 }
 return {change,finish,cancel}
}

// Only a previously submitted record can bridge a layout transition.
// Its original revision and stage are never rewritten.
export function mapForFrame(current,previous,revision,matching){
 if(!matching)return null
 if(current?.revision===revision)return current
 return previous??null
}

export function currentFull(record,revision){
 return Boolean(record&&record.revision===revision&&record.stage==='full')
}

// One cache per immutable layout. Transfer of the preview buffer must not
// detach the numerical samples used by the subsequent full solve.
export function gridSampler(point,solve){
 const cache=new Map()
 function read(grid,index){
  const [x,y]=point(grid,index),key=x+','+y
  if(!cache.has(key))cache.set(key,solve(x,y))
  return cache.get(key)
 }
 return {read,get solves(){return cache.size}}
}

// A promotion can arrive during a slice or after the coarse reply.
// A newer revision invalidates both the running task and the parked cache.
export function mapWorkQueue({create,compute,emit,fail}){
 let revision=0,current=null,running=false
 async function drain(){
  if(running)return
  running=true
  try{
   while(current){
    const entry=current
    const stage=!entry.coarse?'coarse':entry.full&&!entry.done?'full':null
    if(!stage)break
    try{
     entry.work??=create(entry.job)
     const result=await compute(entry.work,stage,()=>current===entry)
     if(current!==entry)continue
     if(!result)throw Error('Incomplete current map stage')
     if(stage==='coarse')entry.coarse=true
     else entry.done=true
     emit(result)
     if(entry.done)entry.work=null
    }catch(error){
     if(current!==entry)continue
     current=null
     fail(entry.job.revision,error)
    }
   }
  }finally{running=false}
 }
 function accept(data){
  if(!Number.isSafeInteger(data.revision)||data.revision<revision)return false
  if(data.mode==='promote'){
   if(data.revision!==revision||!current||current.full||data.cancel)return false
   current.full=true
  }else{
   if(data.revision===revision)return false
   revision=data.revision
   current=data.cancel?null:{job:data,work:null,coarse:false,full:data.mode!=='coarse',done:false}
  }
  if(current)void drain()
  return true
 }
 return {accept}
}
