import {Worker} from 'node:worker_threads'
import {once} from 'node:events'
import {writeFileSync} from 'node:fs'
import {audit} from './continuity.js'
import {street} from '../plaza/engine.js'
import {command,initial} from '../plaza/model.js'
import {home} from '../plaza/street.js'
const worker=new Worker(new URL('../plaza/worker.js',import.meta.url))
const samples=[],warm=60
let start,panels
try{
 for(let i=-warm;i<180;i++){
  if(i===0)start=performance.now()
  const state=command(initial(),'pose',[-4,6*Math.sin(i*.079),0])
  const walker={...home,x:-2+2*Math.sin(i*.05),z:5*Math.cos(i*.08)}
  const request={revision:i,state,walker,present:true,time:i*.12}
  const t=performance.now()
  worker.postMessage(request)
  const [r]=await once(worker,'message')
  const roundTrip=performance.now()-t
  if(r.scene.surfaces.length!==21||r.scene.surfaces[1].origin[1]!==state[1][1]-2.5||
   r.paths.some(({source,path})=>path.points[0].join()!==r.scene.sources[source].at.join()||
    path.points.at(-1).join()!==r.scene.listener.join())||
   r.revision!==i||r.scene.listener[0]!==walker.x||!r.paths.length)throw Error('Invalid reply')
  panels=r.scene.surfaces.length
  if(i>=0)samples.push({roundTrip,listener:r.solveMs,allSolves:r.allSolvesMs,service:r.serviceMs})
 }
 const durationMs=performance.now()-start
 const summary={node:process.version,platform:process.platform,panels,warm,count:samples.length,durationMs}
 for(const key of Object.keys(samples[0])){
  const a=samples.map(s=>s[key]).sort((x,y)=>x-y)
  summary[key]=[.5,.95,.99,1].map(p=>a[Math.ceil(a.length*p)-1])
 }
 console.log(summary)
 writeFileSync('benchmark.json',JSON.stringify({summary,percentiles:[50,95,99,100],samples},null,2))
 if(summary.roundTrip[1]>16)process.exitCode=1
}finally{await worker.terminate()}
const report={fixture:audit(),street:audit(y=>street(command(initial(),'pose',[-4,y,0])))}
writeFileSync('continuity.json',JSON.stringify(report,null,2))
for(const group of Object.values(report))for(const a of group){
 console.log(a.axis,a.peaks.sort((x,y)=>y.delta-x.delta)[0],a.failures.length)
 if(a.failures.length)process.exitCode=1
}
