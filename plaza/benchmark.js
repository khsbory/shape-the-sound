import {initial} from './model.js'
import {home,tramY} from './street.js'
import {edit,gameplayBlock,navigate} from './collision.js'

const warmCount=60,sampleCount=200,thresholdMs=16
const metrics=['solveMs','allSolvesMs','serviceMs','roundTripMs']
function percentiles(samples,key){
  const values=samples.map(s=>s[key]).sort((a,b)=>a-b)
  const at=p=>values[Math.ceil(p*values.length)-1]
  return {p50:at(.5),p95:at(.95),p99:at(.99),max:at(1)}
}

function preflight(){
  let walker={...home}
  const preset=edit(initial(),'example',undefined,walker,true)
  if(preset.reason)throw Error('Illegal example preset '+preset.reason)
  let state=preset.state
  const requests=[]
  const inputs=new Set()
  for(let i=0;i<=warmCount+sampleCount;i++){
    const target=[-4,2.25*Math.sin(i*.052),0]
    const moved=edit(state,'pose',target,walker,true,0)
    if(moved.reason||moved.state[1].some((v,k)=>v!==target[k])){
      throw Error('Illegal panel request '+i+' '+(moved.reason||'pose mismatch'))
    }
    state=moved.state
    const before=gameplayBlock(state,true,walker)
    if(before)throw Error('Illegal pre-walk state '+i+' '+before)

    // Start at the westernmost point of a circle entirely east of the rail clearance.
    const phase=i*.04,radius=.35
    const next={x:home.x+radius*(1-Math.cos(phase)),
      z:home.z+radius*Math.sin(phase),yaw:home.yaw+.1*Math.sin(i*.05)}
    const walk=navigate(state,true,walker,next)
    if(walk.reason||walk.walker!==next){
      throw Error('Illegal listener transition '+i+' '+(walk.reason||'position mismatch'))
    }
    const after=gameplayBlock(state,true,next)
    if(after)throw Error('Illegal listener request '+i+' '+after)
    walker=walk.walker
    const time=1.25+i*.03125
    const input=JSON.stringify([state,walker.x,walker.z,tramY(time)])
    if(inputs.has(input))throw Error('Repeated acoustic input '+i)
    inputs.add(input)
    requests.push({state,walker,time,present:true,overview:false,revision:i+1})
  }
  return requests
}

export async function benchmark(){
  const node=document.createElement('pre')
  node.id='benchmark'
  node.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;padding:1rem;font:14px/1.5 monospace'
  document.body.replaceChildren(node)
  const report={status:'running',production:import.meta.env.PROD,sceneFaces:21,sources:3,
    units:'ms',clock:'performance.now',percentile:'nearest rank',thresholdMs,
    metric:'roundTripMs.p95',warmCount,sampleCount,cold:null,warm:[],samples:[],metrics:null,pass:null}
  const publish=status=>{
    report.status=status
    node.textContent=JSON.stringify(report)
    node.dataset.status=status
    document.documentElement.dataset.benchmarkStatus=status
  }
  publish('running')
  let worker
  try{
    if(!report.production)throw Error('Use the production build for the browser benchmark')
    const requests=preflight()
    const created=performance.now()
    worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'})
    const run=request=>new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('Worker timeout '+request.revision)),30000)
      const fail=event=>{clearTimeout(timeout);reject(Error(event.message||'Worker message failure'))}
      worker.onerror=fail
      worker.onmessageerror=fail
      worker.onmessage=event=>{
        const end=performance.now()
        clearTimeout(timeout)
        try{
          const f=event.data
          if(f.revision!==request.revision||f.time!==request.time||!f.present||
            f.scene.surfaces.length!==21||f.scene.sources.length!==3||
            f.scene.listener[0]!==request.walker.x||f.scene.listener[1]!==-request.walker.z||
            f.scene.sources[0].at[1]!==tramY(request.time)||f.scene.surfaces[1].origin[1]!==request.state[1][1]-2.5||
            !f.paths.length||[0,1,2].some(i=>!f.paths.some(p=>p.source===i)))throw Error('Invalid production worker reply '+request.revision)
          const sample={revision:f.revision,time:request.time,glassY:request.state[1][1],walker:request.walker,
            solveMs:f.solveMs,allSolvesMs:f.allSolvesMs,serviceMs:f.serviceMs,roundTripMs:end-sent,paths:f.paths.length}
          if(metrics.some(key=>!Number.isFinite(sample[key])||sample[key]<0))throw Error('Invalid clock sample '+request.revision)
          if(request.revision===1)sample.creationToReplyMs=end-created
          resolve(sample)
        }catch(error){reject(error)}
      }
      const sent=performance.now()
      worker.postMessage(request)
    })
    for(let i=0;i<requests.length;i++){
      const sample=await run(requests[i])
      if(i===0)report.cold=sample
      else if(i<=warmCount)report.warm.push(sample)
      else report.samples.push(sample)
    }
    if(!report.cold||report.warm.length!==warmCount||report.samples.length!==sampleCount)throw Error('Incomplete samples')
    report.metrics=Object.fromEntries(metrics.map(key=>[key,percentiles(report.samples,key)]))
    report.pass=report.metrics.roundTripMs.p95<=thresholdMs
    publish('complete')
  }catch(error){
    report.pass=false
    report.error=String(error?.message||error)
    publish('error')
  }finally{worker?.terminate()}
}
