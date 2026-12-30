import test from 'node:test'
import assert from 'node:assert/strict'
import {set,ramp,smoothParam} from '../plaza/param-smoothing.js'

// Historical anchored-linear reference only. Production uses setTargetAtTime.
const duration=.08

type Point={kind:'set'|'ramp',value:number,time:number}
function parameter(native:boolean,initial=.2){
 let points:Point[]=[],reads=0
 const calls:any[]=[]
 function at(t:number){
  let prev:Point={kind:'set',value:initial,time:0}
  for(const point of points){
   if(point.time>t)return point.kind==='ramp'?
    prev.value+(point.value-prev.value)*(t-prev.time)/(point.time-prev.time):prev.value
   prev=point
  }
  return prev.value
 }
 const p:any={calls,at,get points(){return points},get reads(){return reads},
  get value(){reads++;return points.at(-1)?.value??initial},
  cancelScheduledValues(time:number){calls.push(['cancel',time]);points=points.filter(e=>e.time<time)},
  setValueAtTime(value:number,time:number){calls.push(['set',value,time]);points.push({kind:'set',value,time})},
  linearRampToValueAtTime(value:number,time:number){calls.push(['ramp',value,time]);points.push({kind:'ramp',value,time})}}
 if(native)p.cancelAndHoldAtTime=(time:number)=>{
  calls.push(['hold',time])
  const next=points.find(e=>e.time>time)
  // A completed ramp does not synthesize a new reference point.
  if(!next)return
  const value=at(time)
  points=points.filter(e=>e.time<=time)
  if(points.at(-1)?.time!==time)points.push({kind:'ramp',value,time})
 }
 return p
}
function near(a:number,b:number){assert.ok(Math.abs(a-b)<1e-11,`${a} vs ${b}`)}

for(const native of [true,false]){
 test(`historical anchored linear: completed ramps gain an explicit reference point, native=${native}`,()=>{
  for(const gap of [.3,1]){
   const p=parameter(native)
   set(p,.2,0);smoothParam(p,.4,.1,duration)
   const t=.1+gap,before=p.calls.length
   smoothParam(p,.8,t,duration)
   assert.deepEqual(p.calls.slice(before),[['set',.4,t],['ramp',.8,t+duration]])
   near(p.at(.14),.3);near(p.at(t-.01),.4);near(p.at(t),.4)
   near(p.at(t+1/48000),.4+.4/3840)
   near(p.at(t+.04),.6);near(p.at(t+.1),.8)
   assert.equal(p.reads,0)
  }
 })

 test(`historical anchored linear: in-flight reversal preserves every incoming sample, native=${native}`,()=>{
  for(const gap of [.016,.04]){
   const p=parameter(native),t=.1+gap
   set(p,.2,0);smoothParam(p,.4,.1,duration)
   const first=Array.from({length:Math.round(t*48000)+1},(_,i)=>p.at(i/48000))
   const held=p.at(t),before=p.calls.length
   smoothParam(p,.8,t,duration)
   assert.deepEqual(p.calls.slice(before).map((c:any)=>c[0]),native?['hold','ramp']:['cancel','ramp','ramp'])
   first.forEach((v,i)=>near(p.at(i/48000),v))
   near(p.at(t),held);near(p.at(t+.04),(held+.8)/2)
   const second=p.at(t+.02)
   smoothParam(p,-.3,t+.02,duration)
   near(p.at(t+.01),(held+second)/2);near(p.at(t+.02),second)
   near(p.at(t+.06),(second-.3)/2)
   assert.equal(p.reads,0)
  }
 })

 test(`historical anchored linear: exact endpoint and repeated replacement retain the prefix, native=${native}`,()=>{
  const p=parameter(native),end=.125+duration
  set(p,-.4,0);smoothParam(p,.4,.125,duration)
  const prior=p.at(end-1/48000)
  smoothParam(p,.8,end,duration);smoothParam(p,-.8,end,duration);smoothParam(p,.6,end,duration)
  near(p.at(.165),0);near(p.at(end-1/48000),prior)
  near(p.at(end),.4);near(p.at(end+.04),.5)
  const cut=end+.02,held=p.at(cut),mid=p.at(end+.01)
  smoothParam(p,0,cut,duration);smoothParam(p,1,cut,duration);smoothParam(p,-1,cut,duration)
  near(p.at(end+.01),mid);near(p.at(cut),held)
  near(p.at(cut+.04),(held-1)/2)
  assert.equal(p.reads,0)
 })

 test(`historical anchored linear: admission ramp, release and silent reset stay synchronized, native=${native}`,()=>{
  const p=parameter(native,0)
  set(p,0,0);ramp(p,0,1,0,.08);smoothParam(p,0,.04,duration)
  near(p.at(.02),.25);near(p.at(.04),.5);near(p.at(.08),.25)
  set(p,0,.2);ramp(p,0,1,.2,.28);smoothParam(p,0,.5,duration)
  near(p.at(.4),1);near(p.at(.54),.5)
  set(p,-.3,.7);smoothParam(p,.5,.8,duration)
  near(p.at(.8),-.3);near(p.at(.84),.1)
  assert.equal(p.reads,0)
 })

 test(`historical anchored linear: first use reads only the unautomated initial value and isolates parameters, native=${native}`,()=>{
  const a=parameter(native,.1),b=parameter(native,-.6)
  smoothParam(a,.5,.25,.1);smoothParam(b,.2,.25,.2)
  smoothParam(a,-.5,.3,.1);smoothParam(b,.6,.6,.2)
  near(a.at(.3),.3);near(a.at(.35),-.1)
  near(b.at(.35),-.2);near(b.at(.6),.2);near(b.at(.7),.4)
  assert.equal(a.reads,1);assert.equal(b.reads,1)
 })
}
