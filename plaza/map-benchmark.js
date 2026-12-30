import {benchmark} from './benchmark.js'
import {mapWorker} from './map.js'
import {command,initial} from './model.js'
import {compute} from './engine.js'
import {home} from './street.js'
import {grids,thresholds,mapTime} from './map-math.js'

export async function mapBenchmark(){
 const root=document.documentElement
 const report={status:'running',production:import.meta.env.PROD,units:'ms',warmCount:60,sampleCount:200,thresholdMs:16,
  grids,thresholds,mapTime,baseline:null,active:null,maps:[],activeJobs:[],pass:null,error:null}
 let worker,revision=0,active=false,failure=null
 const publish=status=>{
  report.status=status
  let node=document.getElementById('benchmark')
  if(!node){node=document.createElement('pre');node.id='benchmark';document.body.replaceChildren(node)}
  node.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;padding:1rem'
  node.textContent=JSON.stringify(report);node.dataset.status=status
  root.dataset.benchmarkStatus=status
  root.dataset.mapBenchmarkStatus=status
 }
 publish('running')
 const state=command(initial(),'example')
 async function runOriginal(){
  await benchmark()
  const data=JSON.parse(document.getElementById('benchmark').textContent)
  root.dataset.benchmarkStatus='running'
  if(data.status!=='complete'||data.warm.length!==60||data.samples.length!==200)throw Error(data.error||'Incomplete worker benchmark')
  return data
 }
 function runMap(present,save){
  return new Promise((resolve,reject)=>{
   const id=++revision,start=performance.now(),stages=[]
   const timeout=setTimeout(()=>reject(Error('Map timeout '+id)),30000)
   const fail=e=>{clearTimeout(timeout);reject(Error(e.message||'Map worker failed'))}
   worker.onerror=fail;worker.onmessageerror=fail
   worker.onmessage=({data})=>{
    if(data.revision!==id)return
    if(data.error){clearTimeout(timeout);reject(Error(data.error));return}
    const totalMs=performance.now()-start
    stages.push({stage:data.stage,totalMs,workerMs:data.workerMs,solves:data.solves})
    if(data.stage!=='full')return
    clearTimeout(timeout)
    try{
     if(stages.length!==2||stages[0].stage!=='coarse'||data.values.length!==grids.full.nx*grids.full.ny)throw Error('Incomplete map stages')
     const entry={revision:id,present,start,end:performance.now(),stages,totalMs,source:data.source,summary:data.summary}
     if(save){
      const reference=compute({state,present,walker:home,time:mapTime,overview:true,revision:id}).db[0]
      Object.assign(entry,{reference,errorDb:Math.abs(reference-data.summary.cafe),values:Array.from(data.values),grid:data.grid})
      report.maps.push(entry)
     }else report.activeJobs.push(entry)
     resolve(entry)
    }catch(error){reject(error)}
   }
   worker.postMessage({revision:id,state,present})
  })
 }
 try{
  if(!report.production)throw Error('Use a production build')
  report.baseline=await runOriginal()
  worker=mapWorker()
  await runMap(true,true);await runMap(false,true)
  active=true
  const load=(async()=>{
   let present=true
   try{while(active){await runMap(present,false);present=!present}}
   catch(error){failure=error;active=false}
  })()
  report.activeStart=performance.now()
  try{report.active=await runOriginal()}finally{active=false;report.activeEnd=performance.now();await load}
  if(failure)throw failure
  report.deltaMs=Object.fromEntries(['p50','p95'].map(k=>[k,report.active.metrics.roundTripMs[k]-report.baseline.metrics.roundTripMs[k]]))
  report.pass=report.baseline.pass&&report.active.pass&&report.maps.every(m=>m.errorDb<=.1&&m.totalMs<=1000)&&report.activeJobs.length>0
  publish('complete')
 }catch(error){report.error=String(error);report.pass=false;publish('error')}
 finally{active=false;worker?.terminate()}
}
