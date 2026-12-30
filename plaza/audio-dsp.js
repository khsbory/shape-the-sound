import {set,ramp} from './param-smoothing.js'

// The timing fields other than smooth belong to the historical fixedTaps comparator.
export const dspPolicy=Object.freeze({
 fade:.012,rearm:.016,deadband:.000025,smooth:.05,reuse:.085,maxDelay:1,
 centres:Object.freeze([125,1000,4000]),crossovers:Object.freeze([350,2000])
})
const clamp=(x,a,b)=>Number.isFinite(x)?Math.max(a,Math.min(b,x)):a
const pi=Math.PI,butter=Math.SQRT1_2,qDb=20*Math.log10(butter)
export function splitWeights(hz,rate){
 if(!Number.isFinite(rate)||rate<=8000||!Number.isFinite(hz)||hz<0||hz>=rate/2)throw RangeError('Invalid crossover frequency')
 const x=Math.tan(pi*hz/rate)
 const low=dspPolicy.crossovers.map(f=>1/(1+(x/Math.tan(pi*f/rate))**4))
 return [low[0],(1-low[0])*low[1],(1-low[0])*(1-low[1])]
}
function inverse3(rows){
 const a=rows.map((r,i)=>[...r,...[0,1,2].map(j=>Number(i===j))])
 for(let i=0;i<3;i++){
  let pivot=i
  for(let j=i+1;j<3;j++)if(Math.abs(a[j][i])>Math.abs(a[pivot][i]))pivot=j
  ;[a[pivot],a[i]]=[a[i],a[pivot]]
  const d=a[i][i]
  if(Math.abs(d)<1e-9)throw RangeError('Singular crossover calibration')
  a[i]=a[i].map(v=>v/d)
  for(let j=0;j<3;j++)if(j!==i){
   const k=a[j][i]
   a[j]=a[j].map((v,n)=>v-k*a[i][n])
  }
 }
 return a.map(r=>r.slice(3))
}
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
export function calibration(rate){return inverse3(dspPolicy.centres.map(f=>splitWeights(f,rate)))}
export function bandTarget(power,matrix){
 const amplitudes=[0,1,2].map(i=>Math.sqrt(3*clamp(power?.[i],0,1e12)/1e9))
 const gains=matrix.map(row=>clamp(dot(row,amplitudes),-128,128))
 return {amplitudes,gains}
}
export function bandResponse(gains,hz,rate){return Math.abs(dot(splitWeights(hz,rate),gains))}
export function smooth(param,value,t){param.setTargetAtTime(value,t,dspPolicy.smooth)}
function filter(ctx,input,type,frequency,q){
 const f=ctx.createBiquadFilter()
 f.type=type;f.frequency.value=frequency;f.Q.value=q
 input.connect(f)
 return f
}
function lr(ctx,input,type,frequency){return filter(ctx,filter(ctx,input,type,frequency,qDb),type,frequency,qDb)}
export function crossover(ctx,input,output){
 const [lo,hi]=dspPolicy.crossovers
 const low=filter(ctx,lr(ctx,input,'lowpass',lo),'allpass',hi,butter)
 const upper=lr(ctx,input,'highpass',lo)
 const bands=[low,lr(ctx,upper,'lowpass',hi),lr(ctx,upper,'highpass',hi)]
 return bands.map(b=>{
  const g=ctx.createGain();g.gain.value=0
  b.connect(g).connect(output)
  return g.gain
 })
}
export function bandControl(params,matrix){
 let last=[0,0,0],targets=[0,0,0]
 function update(power,t){
  if(power.every((x,i)=>x===last[i]))return 0
  const next=bandTarget(power,matrix).gains
  let writes=0
  for(let i=0;i<3;i++)if(next[i]!==targets[i]){smooth(params[i],next[i],t);writes++}
  last=Array.from(power);targets=next
  return writes
 }
 return {update,get power(){return last.slice()},get gains(){return targets.slice()}}
}

// Historical analytical comparators only. No graph constructor uses these.
export function diffusion(id,kind){
 if(kind==='direct')return []
 let seed=2166136261
 for(let i=0;i<id.length;i++)seed=Math.imul(seed^id.charCodeAt(i),16777619)>>>0
 function unit(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 return [[180*5**unit(),.48+.5*unit()],[1050*3.5**unit(),.48+.5*unit()]]
}
export function allpassResponse(hz,rate,frequency,q){
 const w=2*pi*hz/rate,w0=2*pi*frequency/rate
 const a=Math.sin(w0)/(2*q),c=-2*Math.cos(w0)
 const x=(1+a)+c*Math.cos(w)+(1-a)*Math.cos(2*w)
 const y=-c*Math.sin(w)-(1-a)*Math.sin(2*w)
 const u=(1-a)+c*Math.cos(w)+(1+a)*Math.cos(2*w)
 const v=-c*Math.sin(w)-(1+a)*Math.sin(2*w)
 const d=x*x+y*y
 return [(u*x+v*y)/d,(v*x-u*y)/d]
}
export function diffusionResponse(id,kind,hz,rate){
 let x=1,y=0
 for(const [f,q] of diffusion(id,kind)){
  const [a,b]=allpassResponse(hz,rate,f,q)
  ;[x,y]=[x*a-y*b,x*b+y*a]
 }
 return [x,y]
}
export function fixedTaps(branches){
 if(branches.length!==2)throw RangeError('Two delay branches required')
 let active=0,arrival=null,pending=null,ready=0,live=false
 function reset(delay,t){
  arrival=clamp(delay,0,dspPolicy.maxDelay)
  active=0;pending=null;ready=t;live=true
  for(let i=0;i<2;i++){
   set(branches[i].weight,i===0?1:0,t)
   set(branches[i].delay,arrival,t)
  }
 }
 function advance(t){
  if(!live||pending===null||t<ready)return
  const next=pending
  pending=null
  if(Math.abs(next-arrival)<dspPolicy.deadband)return
  const from=branches[active],to=branches[1-active]
  set(to.weight,0,t);set(to.delay,next,t);set(from.weight,1,t)
  ramp(from.weight,1,0,t,t+dspPolicy.fade)
  ramp(to.weight,0,1,t,t+dspPolicy.fade)
  active=1-active;arrival=next;ready=t+dspPolicy.rearm
 }
 function request(delay,t){
  if(!live)return
  const next=clamp(delay,0,dspPolicy.maxDelay)
  pending=Math.abs(next-arrival)<dspPolicy.deadband?null:next
  advance(t)
 }
 function cancel(){live=false;pending=null}
 return {reset,request,advance,cancel,get arrival(){return arrival},get active(){return active},get pending(){return pending},get wake(){return live&&pending!==null?ready:Infinity}}
}
