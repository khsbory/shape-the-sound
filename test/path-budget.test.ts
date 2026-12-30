import test from 'node:test'
import assert from 'node:assert/strict'
import {sourceEnergy} from '../plaza/source-energy.js'
import {diffuseKernel,fieldPolicy,fieldMagnitude,fieldCalibration} from '../plaza/diffuse-return.js'
import {compute} from '../plaza/engine.js'
import {initial,command,evaluate} from '../plaza/model.js'
import {home} from '../plaza/street.js'
import {calibration,bandTarget,bandResponse,dspPolicy} from '../plaza/audio-dsp.js'

function near(a:number,b:number,tol=1e-10){assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(a),Math.abs(b)),`${a} vs ${b}`)}
test('all fixture poses preserve each of nine linear budgets and the full evidence rows',()=>{
 const poses=[evaluate(initial()),evaluate(command(initial(),'example'))]
 for(const present of [true,false])for(const time of [0,1,5,10,15,20]){
  for(const state of [initial(),command(initial(),'example')])poses.push(compute({state,walker:home,present,overview:true,time,revision:1}))
 }
 let nonempty=0
 for(const frame of poses){
  const paths=frame.paths,original=JSON.stringify(paths),groups=sourceEnergy(paths)
  assert.equal(JSON.stringify(paths),original)
  for(let s=0;s<3;s++){
   const all=paths.filter((x:any)=>x.source===s),group=groups[s]
   if(group.late.some((x:number)=>x>0))nonempty++
   assert.equal(group.late[0],0)
   assert.equal(group.dry[0],group.total[0])
   for(let b=0;b<3;b++){
    let total=0,late=0,dry=0
    for(const item of all){
     const p=item.path.power[b];total+=p
     const d=item.path.delay*1000
     const u=item.path.kind==='reflection'?Math.min(1,Math.max(0,(d-30)/20)):0
     const w=b===0?0:3*u*u-2*u*u*u
     late+=p*w;dry+=p*(1-w)
    }
    near(group.total[b],total);near(group.late[b],late);near(group.dry[b],dry)
    near(group.dry[b]+group.late[b],total)
    for(const rate of [44100,48000,96000]){
     const matrix=calibration(rate),hz=dspPolicy.centres[b]
     const a=bandResponse(bandTarget(group.dry,matrix).gains,hz,rate)**2
     const z=(bandResponse(bandTarget(group.late,fieldCalibration(matrix,rate)).gains,hz,rate)*fieldMagnitude(hz,rate))**2
     near(a,3*dry/1e9);near(z,3*late/1e9);near(a+z,3*total/1e9)
    }
   }
  }
 }
 assert.ok(nonempty>0)
})

test('stereo field has a bounded dense impulse, no dominant tap and unit summed spectral energy',()=>{
 for(const rate of [44100,48000,96000])for(let source=0;source<3;source++){
  const [a,b]=diffuseKernel(rate,source)
  assert.deepEqual(diffuseKernel(rate,source),[a,b])
  assert.notDeepEqual(a,diffuseKernel(rate,(source+1)%3)[0])
  assert.equal(a.length,b.length)
  assert.ok(a.length<=1+Math.round(rate*fieldPolicy.preDelay)+fieldPolicy.stages*Math.ceil(rate*fieldPolicy.maxStep))
  assert.ok(a.length/rate<=.055)
  let energy=0,cross=0,peak=0,occupied=0
  for(let i=0;i<a.length;i++){
   const p=a[i]**2+b[i]**2
   if(i<Math.round(rate*.018))assert.equal(p,0)
   energy+=p;cross+=a[i]*b[i];peak=Math.max(peak,p)
   if(p>1e-8)occupied++
  }
  near(energy,1,1e-6);assert.ok(peak<.04);assert.ok(occupied>300);assert.ok(Math.abs(cross)<.2)
  for(const hz of [0,80,125,217,350,711,1000,1507,2000,3019,4000,7211,11003,17000]){
   let power=0
   for(const channel of [a,b]){
    let re=0,im=0
    for(let i=0;i<channel.length;i++){
     const phase=2*Math.PI*hz*i/rate
     re+=channel[i]*Math.cos(phase);im-=channel[i]*Math.sin(phase)
    }
    power+=re*re+im*im
   }
   near(power,1,2e-6)
  }
 }
})

test('48 kHz storage and cumulative stereo kernel energy percentiles',t=>{
 for(let source=0;source<3;source++){
  const [a,b]=diffuseKernel(48000,source)
  assert.equal(a.length,1888)
  const cumulative=[]
  let sum=0
  for(let i=0;i<a.length;i++){
   sum+=a[i]**2+b[i]**2;cumulative.push(sum)
  }
  // First zero-based frame whose inclusive stereo energy reaches p times
  // the accumulated Float32 kernel energy. Do not round or add one frame.
  const frames=[.5,.9,.95,.99].map(p=>cumulative.findIndex(x=>x>=p*sum))
  assert.deepEqual(frames,[1376,1785,1836,1877])
  t.diagnostic(JSON.stringify({source,rate:48000,frames:a.length,storageMs:a.length/48,percentileFrames:frames,percentileMs:frames.map(i=>i/48)}))
 }
})

test('independent Butterworth transfer retains high centres and suppresses low return',()=>{
 for(const rate of [44100,48000,96000]){
  near(fieldMagnitude(250,rate),Math.SQRT1_2)
  assert.ok(fieldMagnitude(125,rate)<.004)
  assert.ok(fieldMagnitude(200,rate)<.17)
  const matrix=fieldCalibration(calibration(rate),rate)
  for(const power of [[0,1e6,1e6],[0,2e5,8e6],[0,0,1e6],[0,1e6,0]]){
   const gains=bandTarget(power,matrix).gains
   for(const [b,hz] of [125,1000,4000].entries()){
    const r=Math.tan(Math.PI*250/rate)/Math.tan(Math.PI*hz/rate)
    const measured=bandResponse(gains,hz,rate)/Math.sqrt(1+r**16)
    near(measured,Math.sqrt(3*power[b]/1e9),1e-12)
   }
  }
 }
})
