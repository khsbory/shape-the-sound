import test from 'node:test'
import assert from 'node:assert/strict'
import {fixedTaps,dspPolicy,bandControl,calibration} from '../plaza/audio-dsp.js'
import {sourceEnergy} from '../plaza/source-energy.js'
import {sourceController} from '../plaza/source-bus.js'
import {compute} from '../plaza/engine.js'
import {initial} from '../plaza/model.js'
import {home} from '../plaza/street.js'

// Historical positive witness. No native graph is created by this comparator.
function parameter(){
 const calls:any[]=[]
 return {value:0,calls,cancelScheduledValues(t:number){calls.push(['cancel',t])},cancelAndHoldAtTime(t:number){calls.push(['hold',t])},
  setValueAtTime(v:number,t:number){this.value=v;calls.push(['set',v,t])},
  linearRampToValueAtTime(v:number,t:number){this.value=v;calls.push(['ramp',v,t])}}
}
function path(delay:number,kind='direct'){
 return {delay,kind,power:[1e6,4e5,1e5],points:[[1,0,0],[0,0,0]]}
}
test('historical repeated fades have no counterpart for varying direct arrival time',()=>{
 const old=[0,1].map(()=>({delay:parameter(),weight:parameter()})),legacy=fixedTaps(old)
 const start=.01,n=1000
 legacy.reset(start,0)
 const first=sourceEnergy([{source:0,path:path(start)}])
 for(let i=1;i<=n;i++){
  const t=i/50,d=start+Math.min(i,n-i)*.0002
  legacy.request(d,t)
  assert.deepEqual(sourceEnergy([{source:0,path:path(d)}]),first)
 }
 assert.ok(old[0].weight.calls.filter(c=>c[0]==='ramp').length>900)
})
test('actual solver tram motion retains every row while arrival identities change',()=>{
 const state=initial(),traces=new Map<string,{t:number,d:number,kind:string}[]>()
 let moving=0,previous:any=null
 for(let i=0;i<=100;i++){
  const t=i/50,f=compute({state,walker:home,present:true,overview:true,time:t,revision:i+1})
  const g=sourceEnergy(f.paths)[0]
  const total=[0,0,0]
  for(const {source,id,path:p} of f.paths){
   if(source!==0)continue
   if(!traces.has(id))traces.set(id,[])
   traces.get(id)!.push({t,d:p.delay,kind:p.kind})
   for(let b=0;b<3;b++)total[b]+=p.power[b]
  }
  for(let b=0;b<3;b++)assert.ok(Math.abs(total[b]-g.dry[b]-g.late[b])<=1e-10*Math.max(1,total[b]))
  if(previous&&previous.power!==g.power)moving++
  previous=g
 }
 assert.ok(moving>0)
 let witnessed=0
 for(const rows of traces.values()){
  if(rows.length!==101)continue
  const old=[0,1].map(()=>({delay:parameter(),weight:parameter()})),legacy=fixedTaps(old)
  legacy.reset(rows[0].d,0)
  for(const r of rows.slice(1))legacy.request(r.d,r.t)
  if(old[0].weight.calls.filter(c=>c[0]==='ramp').length>=2)witnessed++
 }
 assert.ok(witnessed>0)
})
for(const rate of [44100,48000,96000])for(const direction of [1,-1]){
 test(`aggregate reversals at ${rate} Hz retain continuous exponential controls, direction=${direction}`,()=>{
  const ctx={currentTime:0,state:'running'},params=Array.from({length:3},()=>{
   const events:any[]=[]
   return {events,setTargetAtTime(value:number,time:number,tau:number){events.push({value,time,tau})}}
  })
  const control=bandControl(params,calibration(rate))
  const buses=[0,1,2].map(source=>({update(g:any,t:number){return source===0?control.update(g.dry,t):0},snapshot(){return {source}}}))
  let callback:(()=>void)|null=null
  const c=sourceController(ctx,buses,'production',{schedule(fn:()=>void){callback=fn;return 1},unschedule(){callback=null}})
  const send=(frame:number,power:number)=>{
   ctx.currentTime=frame/rate
   c.update({paths:[{source:0,path:{...path(frame/rate),power:[power,power,power]}}]})
  }
  for(let i=0;i<=200;i++){
   const a=Math.round(i*rate/50)
   send(a,1e6+direction*(i%2?2e5:-2e5))
   send(a,1e6+direction*(i%2?1e5:-1e5))
  }
  send(Math.round(4.001*rate),0)
  ctx.currentTime=4.2
  const wake=callback as (()=>void)|null
  if(wake)wake()
  for(const p of params){
   assert.ok(p.events.length>2&&p.events.length<=82)
   assert.equal(p.events.at(-1).value,0)
   let prior=0,target=0,at=0
   for(const e of p.events){
    assert.equal(e.tau,.05);assert.equal(e.tau,dspPolicy.smooth)
    assert.ok(e.time>=at);assert.ok(Number.isFinite(e.value))
    const held=target+(prior-target)*Math.exp(-(e.time-at)/e.tau)
    const next=e.value+(held-e.value)*Math.exp(0)
    assert.ok(Math.abs(held-next)<1e-12)
    prior=held;target=e.value;at=e.time
   }
  }
  assert.equal(c.snapshot().pending,0);c.close()
 })
}
