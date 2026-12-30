import {prepare,sample,point,summarize,grids,profileTime} from './map-math.js'
import {gridSampler,mapWorkQueue} from './map-cadence.js'

const now=()=>performance.now()
const yieldTask=()=>new Promise(resolve=>setTimeout(resolve,0))
const queue=mapWorkQueue({
 create(job){
  const started=now(),g=prepare(job.state,job.present,job.profile)
  return {job,g,started,sampler:gridSampler(point,(x,y)=>sample(g,x,y)),activeMs:now()-started}
 },
 async compute(work,stage,current){
  const {job,g,sampler}=work,grid=grids[stage]
  const stageStarted=now(),values=new Float64Array(grid.nx*grid.ny)
  let slice=stageStarted
  for(let i=0;i<values.length;i++){
   if(!current())return null
   values[i]=sampler.read(grid,i)
   const at=now()
   if(at-slice>=5){
    work.activeMs+=at-slice
    await yieldTask()
    if(!current())return null
    slice=now()
   }
  }
  if(!current())return null
  const summary=summarize(grid,values,job.state,job.present,job.profile)
  const ended=now()
  work.activeMs+=ended-slice
  return {revision:job.revision,stage,grid,values,summary,time:profileTime(job.profile),
   ...(job.profile?{challengeId:job.profile.id,epoch:job.profile.epoch}:{}),
   source:g.sources[0].at,present:job.present,workerMs:ended-work.started,
   workerActiveMs:work.activeMs,stageWorkerMs:ended-stageStarted,solves:sampler.solves}
 },
 emit(result){self.postMessage(result,[result.values.buffer])},
 fail(revision,error){self.postMessage({revision,error:String(error)})}
})
self.onmessage=({data})=>queue.accept(data)
