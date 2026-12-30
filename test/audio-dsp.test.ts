import test from 'node:test'
import assert from 'node:assert/strict'
import {mix} from '../plaza/audio.js'
import {dspPolicy,fixedTaps,calibration,bandTarget,bandResponse,splitWeights,diffusion,diffusionResponse,crossover,bandControl} from '../plaza/audio-dsp.js'
import {initial,command,evaluate} from '../plaza/model.js'
import {compute} from '../plaza/engine.js'
import {home} from '../plaza/street.js'
import {pathTargets,dspTransfer,coherentTransfer,soundTelemetry} from '../plaza/sound-case.js'

function near(a:number,b:number,epsilon=1e-9){assert.ok(Math.abs(a-b)<=epsilon,`${a} vs ${b}`)}
function param(){
 const events:any[]=[]
 return {value:0,events,
  cancelScheduledValues(t:number){events.push(['cancel',t])},
  cancelAndHoldAtTime(t:number){events.push(['hold',t])},
  setValueAtTime(v:number,t:number){events.push(['set',v,t]);this.value=v},
  linearRampToValueAtTime(v:number,t:number){events.push(['ramp',v,t]);this.value=v},
  setTargetAtTime(v:number,t:number,tau:number){events.push(['target',v,t,tau]);this.value=v}}
}
function pair(){
 const branches=[0,1].map(()=>({delay:param(),weight:param()}))
 return {branches,taps:fixedTaps(branches)}
}
function sets(p:any){return p.events.filter((e:any)=>e[0]==='set')}

test('stationary taps and sub-deadband motion do not write phase or gain automation',()=>{
 const {branches,taps}=pair()
 taps.reset(.02,0)
 const before=JSON.stringify(branches)
 for(let i=0;i<500;i++)taps.request(.02+(i%2)*dspPolicy.deadband*.9,i/100)
 assert.equal(JSON.stringify(branches),before)
 assert.equal(taps.wake,Infinity)
 taps.request(.02003,6)
 assert.equal(taps.active,1)
 assert.equal(sets(branches[0].delay).length,1)
 assert.deepEqual(sets(branches[1].delay).at(-1),['set',.02003,6])
 for(const b of branches)assert.ok(b.delay.events.every(e=>e[0]!=='ramp'))
 const ends=branches.map(b=>b.weight.events.at(-1))
 assert.deepEqual(ends,[['ramp',0,6.012],['ramp',1,6.012]])
 for(let i=0;i<=12;i++)near((1-i/12)+i/12,1)
})
test('rapid target reversal coalesces and re-arms only after silence',()=>{
 const {branches,taps}=pair()
 taps.reset(.01,0);taps.request(.014238,1)
 for(let i=0;i<1000;i++)taps.request(.02+i/1e6,1+i/100000)
 taps.request(.01,1.011)
 assert.equal(taps.pending,.01);assert.equal(taps.wake,1.016)
 taps.advance(1.0159)
 assert.equal(sets(branches[0].delay).length,1)
 taps.advance(1.016)
 assert.equal(taps.active,0);assert.equal(taps.arrival,.01)
 assert.deepEqual(sets(branches[0].delay).at(-1),['set',.01,1.016])
 assert.equal(sets(branches[1].delay).length,2)
 taps.request(.03,1.017);taps.request(.01,1.018)
 assert.equal(taps.pending,null);assert.equal(taps.wake,Infinity)
 taps.request(.04,1.019);taps.cancel();taps.advance(2)
 assert.equal(taps.arrival,.01);assert.equal(taps.wake,Infinity)
 taps.reset(.05,3);taps.advance(4)
 assert.equal(taps.arrival,.05);assert.equal(taps.active,0)
 assert.deepEqual(branches.map(b=>b.weight.value),[1,0])
 for(const b of branches)assert.ok(b.delay.events.every(e=>e[0]!=='ramp'))
})
test('calibrated centre ratios and mean power preserve scalar reference across context rates',()=>{
 for(const rate of [44100,48000,96000]){
  const matrix=calibration(rate)
  for(const power of [[1,1,1],[1e6,2e5,1e4],[4e5,0,9e5],[0,0,0],[1e-30,1e-35,0]]){
   const target=bandTarget(power,matrix)
   const measured=dspPolicy.centres.map(f=>bandResponse(target.gains,f,rate))
   for(let i=0;i<3;i++)near(measured[i],Math.sqrt(3*power[i]/1e9),1e-12)
   near(measured.reduce((s,x)=>s+x*x,0)/3,power.reduce((s,x)=>s+x,0)/1e9,1e-12)
   if(power[0]&&power[2])near(measured[2]**2/measured[0]**2,power[2]/power[0],1e-9)
  }
  const flat=bandTarget([1e6,1e6,1e6],matrix)
  for(let f=80;f<=4000;f+=4){
   near(splitWeights(f,rate).reduce((a,b)=>a+b),1)
   near(bandResponse(flat.gains,f,rate),Math.sqrt(.003))
  }
  for(const powers of [[NaN,Infinity,-1],[Number.MAX_VALUE,0,1e-300],[]]){
   const t=bandTarget(powers,matrix)
   assert.ok([...t.gains,...t.amplitudes].every(x=>Number.isFinite(x)&&Math.abs(x)<=128))
  }
 }
})
type Complex=[number,number]
function multiply([a,b]:Complex,[c,d]:Complex):Complex{return [a*c-b*d,a*d+b*c]}
function response(node:any,f:number,rate:number):Complex{
 const w=2*Math.PI*f/rate,w0=2*Math.PI*node.frequency.value/rate
 const c=Math.cos(w0),q=node.type==='allpass'?node.Q.value:10**(node.Q.value/20)
 const alpha=Math.sin(w0)/(2*q),den=[1+alpha,-2*c,1-alpha]
 const num=node.type==='lowpass'?[(1-c)/2,1-c,(1-c)/2]:node.type==='highpass'?[(1+c)/2,-1-c,(1+c)/2]:[1-alpha,-2*c,1+alpha]
 const poly=(v:number[]):Complex=>[v[0]+v[1]*Math.cos(w)+v[2]*Math.cos(2*w),-v[1]*Math.sin(w)-v[2]*Math.sin(2*w)]
 const [a,b]=poly(num),[x,y]=poly(den),d=x*x+y*y
 return [(a*x+b*y)/d,(b*x-a*y)/d]
}
function graph(rate=48000){
 const node=()=>({next:[] as any[],connect(target:any){this.next.push(target);return target},disconnect(){}})
 const ctx={sampleRate:rate,currentTime:0,state:'running',destination:node(),
  createGain(){return {...node(),gain:param()}},
  createBiquadFilter(){return {...node(),type:'',frequency:param(),Q:param()}}}
 return {ctx,node}
}
test('native crossover topology measures the calibrated centre amplitudes independently',()=>{
 for(const rate of [44100,48000,96000]){
  const {ctx,node}=graph(rate),input=node(),output=node()
  const gains=crossover(ctx,input,output)
  for(const power of [[9e6,4e6,1e6],[1e6,1e6,1e6],[1e6,0,0]]){
   const target=bandTarget(power,calibration(rate))
   gains.forEach((g:any,i:number)=>g.value=target.gains[i])
   for(const [i,f] of dspPolicy.centres.entries()){
    let real=0,imag=0
    function visit(n:any,h:Complex){
     if(n===output){real+=h[0];imag+=h[1];return}
     if(n.frequency)h=multiply(h,response(n,f,rate))
     if(n.gain)h=multiply(h,[n.gain.value,0])
     for(const next of n.next)visit(next,h)
    }
    visit(input,[1,0])
    near(Math.hypot(real,imag),Math.sqrt(3*power[i]/1e9),1e-8)
   }
  }
 }
})
test('solver occlusion preserves high versus low attenuation and all path budgets',()=>{
 const frame=evaluate(command(initial(),'example'))
 const matrix=calibration(48000)
 let occluded=0
 for(const {source,path} of frame.paths){
  const {gains}=bandTarget(path.power,matrix)
  const a=dspPolicy.centres.map(f=>bandResponse(gains,f,48000))
  near(a.reduce((s,x)=>s+x*x,0)/3,mix(path).gain**2,1e-10)
  if(source===0&&path.kind!=='direct'&&path.power[0]>0&&path.power[2]<path.power[0]){
   occluded++
   assert.ok(a[2]<a[0]);near((a[2]/a[0])**2,path.power[2]/path.power[0],1e-8)
  }
 }
 assert.ok(occluded>0)
})
test('indirect phase is deterministic and unit magnitude, direct is unchanged',()=>{
 const ids=['0/reflection/1/0','0/reflection/2/0','1/diffraction/1/0']
 assert.deepEqual(diffusion(ids[0],'direct'),[])
 assert.notDeepEqual(diffusion(ids[0],'reflection'),diffusion(ids[1],'reflection'))
 for(const id of ids){
  const settings=diffusion(id,'reflection')
  assert.deepEqual(settings,diffusion(id,'reflection'))
  for(let f=80;f<=4000;f+=8){
   const [a,b]=diffusionResponse(id,'reflection',f,48000)
   near(Math.hypot(a,b),1,1e-9)
   assert.deepEqual(diffusionResponse(id,'direct',f,48000),[1,0])
   let h:Complex=[1,0]
   for(const [frequency,q] of settings)h=multiply(h,response({type:'allpass',frequency:{value:frequency},Q:{value:q}},f,48000))
   near(a,h[0],1e-9);near(b,h[1],1e-9)
  }
 }
})
test('independent coherent doubling fixture changes phase while retaining incoherent power',()=>{
 const row=(id:string,kind:string)=>({id,source:0,kind,pan:0,delay:.01,gain:Math.sqrt(.003),bands:[1e6,1e6,1e6]})
 const rows=[row('a','direct'),row('b','reflection')]
 let original=0,changed=0
 for(let f=80;f<=4000;f+=4){
  const a=dspTransfer(rows,0,f,'left',48000,{diffuse:false}),b=dspTransfer(rows,0,f,'left')
  near(a.magnitude,coherentTransfer(rows,0,f,'left').magnitude)
  near(a.incoherentMagnitude,b.incoherentMagnitude)
  near(a.directMagnitude,b.directMagnitude)
  original+=a.magnitude**2;changed+=b.magnitude**2
 }
 assert.ok(changed<original*.98)
})
test('still scene retains historical scalar and DSP grid statistics separately from playback',t=>{
 const f=compute({state:initial(),walker:home,present:true,overview:true,time:0,revision:1})
 const rows=pathTargets(f.paths),telemetry=soundTelemetry('still',48000)
 telemetry.record(f,0,0,0,[-4,-6,0])
 const summary=telemetry.summary()
 assert.equal(summary.dsp.revision,'2L')
 assert.equal(summary.initialTargets.length,rows.length)
 for(const source of [0,1,2])for(const channel of ['left','right']){
  const scalar:number[]=[],calibrated:number[]=[],diffused:number[]=[]
  for(let hz=80;hz<=4000;hz++){
   const a=coherentTransfer(rows,source,hz,channel)
   const b=dspTransfer(rows,source,hz,channel,48000,{diffuse:false})
   const c=dspTransfer(rows,source,hz,channel,48000)
   near(b.incoherentMagnitude,c.incoherentMagnitude)
   if(a.incoherentMagnitude>0)scalar.push(20*Math.log10(Math.max(1e-15,a.magnitude/a.incoherentMagnitude)))
   if(b.relativeDb!==null)calibrated.push(b.relativeDb)
   if(c.relativeDb!==null)diffused.push(c.relativeDb)
  }
  const stats=(v:number[])=>{
   assert.ok(v.length>0&&v.every(Number.isFinite));v.sort((a,b)=>a-b)
   return {min:v[0],p05:v[Math.ceil(v.length*.05)-1],p95:v[Math.ceil(v.length*.95)-1]}
  }
  t.diagnostic(JSON.stringify({source,channel,scalar:stats(scalar),calibrated:stats(calibrated),diffused:stats(diffused)}))
  assert.notDeepEqual(calibrated,diffused)
 }
})
test('aggregate band controls issue exponential targets only and converge to silence',()=>{
 const params=[param(),param(),param()],matrix=calibration(48000),control=bandControl(params,matrix)
 const power=[1e6,4e5,1e5]
 assert.equal(control.update(power,0),3)
 assert.deepEqual(params.map(p=>p.value),bandTarget(power,matrix).gains)
 for(let i=1;i<=20;i++)assert.equal(control.update([...power],i/10),0)
 assert.equal(control.update([0,0,0],3),3)
 for(const p of params){
  assert.equal(p.events.length,2);assert.ok(p.events.every(e=>e[0]==='target'&&e[3]===.05))
  assert.deepEqual(p.events.at(-1),['target',0,3,.05])
 }
})
