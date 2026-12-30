import test from 'node:test'
import assert from 'node:assert/strict'
import {cues,loopSeconds,guitarPose,guitarPlaybackPose,sourceSeconds,wheelAngle,streetSettings,setEffect,resetEffects,effectKeys} from '../plaza/street-life.js'
import {sourceManifest} from '../plaza/source-loops.js'

test('guitar cues follow the verified native loop and wrap continuously',()=>{
 const guitar=sourceManifest[1]
 assert.equal(guitar.sha256,'2afbbe77db6ddd2d314936f98d902715c53c5d86293126db1ddf495db8b98229')
 assert.equal(loopSeconds,guitar.frames/guitar.rate)
 assert.equal(cues[0],34);assert.equal(cues.at(-1),2059)
 assert.ok(cues.every((v,i)=>Number.isInteger(v)&&v/100<loopSeconds&&(!i||v-cues[i-1]>=8)))
 const out={stroke:0,fret:0,nod:0,turn:0}
 assert.equal(guitarPose(out,.38),out)
 assert.ok(out.stroke<-.02)
 assert.ok(guitarPose(out,.30).stroke>0)
 const a=guitarPose({},loopSeconds-1e-7),b=guitarPose({},1e-7)
 for(const key of ['stroke','fret','nod','turn'])assert.ok(Math.abs(a[key]-b[key])<1e-5)
 const frozen={stroke:0,fret:0,nod:0,turn:0}
 assert.deepEqual(guitarPose(out,9,true),frozen)
 assert.deepEqual(guitarPose(out,null),frozen)
})

test('expressive guitarist preserves cue timing and bounds the complete local arm sweep',()=>{
 const pose=guitarPlaybackPose({},0,true),raw=guitarPose({},0)
 const close=(a:number,b:number,epsilon=1e-12)=>assert.ok(Math.abs(a-b)<epsilon,`${a} versus ${b}`)
 const c=Math.cos(.32),s=Math.sin(.32)
 // Transform the actual picking shoulder into guitar-local coordinates.
 const shoulderX=-.181*c+.327*s,shoulderY=.181*s+.327*c,shoulderZ=-.231
 let low=Infinity,high=-Infinity,minArm=Infinity,maxArm=0,minForearm=Infinity,maxForearm=0
 let nodPeak=0,turnPeak=0,weightLow=0,weightHigh=0
 function check(t:number){
  guitarPose(raw,t)
  assert.equal(guitarPlaybackPose(pose,t,true),pose)
  const stroke=pose.pickY-.014
  close(stroke,2.5*1.75*raw.stroke)
  close(pose.pickX,-.035-.12*stroke)
  close(pose.pickTilt,2.1*stroke)
  close(pose.shift,1.35*raw.fret)
  close(pose.headX-.11,2*raw.nod)
  close(pose.headY-.12,2*raw.turn)
  close(pose.headZ+.085,-.6*raw.nod)
  close(pose.torsoX,2*.8*raw.nod)
  close(pose.torsoY,2*1.2*raw.turn)
  close(pose.torsoZ-pose.weight,2*(.65*raw.turn-.4*1.75*raw.stroke))
  close(pose.weight,.025*Math.sin(2*Math.PI*(t%loopSeconds)/loopSeconds))
  assert.ok(stroke>=-.174&&stroke<=.081&&Math.abs(pose.pickTilt)<.366)
  assert.ok(pose.pickX>-.046&&pose.pickX<-.013)
  assert.ok(Math.abs(pose.headX-.11)<.085&&Math.abs(pose.headY-.12)<.119)
  assert.ok(Math.abs(pose.torsoX)<.069&&Math.abs(pose.torsoY)<.143&&Math.abs(pose.torsoZ)<.16)
  // Rotation about local Z cannot change the palm's depth radius.
  const stringFront=.096+.003/2
  close(pose.pickZ-.047,stringFront)
  assert.ok(pose.pickZ-.046>=stringFront)
  assert.ok(.28*pose.elbowZ+.72*pose.pickZ-.074>=stringFront)
  assert.ok(pose.elbowZ-.088>stringFront)
  assert.ok(pose.elbowY>.35&&pose.elbowY<.52)
  const arm=Math.hypot(pose.elbowX-shoulderX,pose.elbowY-shoulderY,pose.elbowZ-shoulderZ)
  const forearm=Math.hypot(pose.pickX-pose.elbowX,pose.pickY-pose.elbowY,pose.pickZ-pose.elbowZ)
  assert.ok(arm>.49&&arm<.59&&forearm>.52&&forearm<.57)
  minArm=Math.min(minArm,arm);maxArm=Math.max(maxArm,arm)
  minForearm=Math.min(minForearm,forearm);maxForearm=Math.max(maxForearm,forearm)
  low=Math.min(low,stroke);high=Math.max(high,stroke)
  nodPeak=Math.max(nodPeak,Math.abs(pose.headX-.11))
  turnPeak=Math.max(turnPeak,Math.abs(pose.headY-.12))
  weightLow=Math.min(weightLow,pose.weight);weightHigh=Math.max(weightHigh,pose.weight)
 }
 // Cover the entire native loop, every cue and the analytic attack/lift peaks.
 for(let sample=0;sample<sourceManifest[1].frames;sample+=24)check(sample/48000)
 const attack=.09/Math.PI*Math.atan(Math.PI*.074/.09)
 const lift=.11/Math.PI*Math.atan(Math.PI*.045/.11)
 for(const cue of cues){check(cue/100);check(cue/100+attack);check(cue/100-lift)}
 check(loopSeconds)
 assert.ok(low<-.169&&high>.078&&high-low>.247)
 assert.ok(nodPeak>.075&&turnPeak>.09)
 assert.ok(weightLow<-.02499&&weightHigh>.02499)
 assert.ok(maxArm/minArm<1.18&&maxForearm/minForearm<1.08)
})

test('guitar playback resets every transform and crosses the native seam continuously',()=>{
 const rest=guitarPlaybackPose({},null,true)
 const out=guitarPlaybackPose({},4.28,true)
 assert.notDeepEqual(out,rest)
 for(const t of [0,4.2,4.28,4.4,4.48,4.6,4.68,4.8,4.88,5,5.08,5.2,5.28,loopSeconds]){
  guitarPlaybackPose(out,t,true)
  assert.deepEqual(guitarPlaybackPose(out,t,true,true),rest)
  const ordinary=guitarPlaybackPose({},t,false),raw=guitarPose({},t)
  assert.equal(ordinary.pickY,.014+raw.stroke)
  assert.equal(ordinary.shift,raw.fret)
  assert.equal(ordinary.headX,.11+raw.nod)
  assert.equal(ordinary.torsoX,0);assert.equal(ordinary.torsoY,0);assert.equal(ordinary.torsoZ,0)
  assert.equal(ordinary.weight,0)
 }
 for(const t of [null,-1,NaN,Infinity])assert.deepEqual(guitarPlaybackPose(out,t,true),rest)
 assert.equal(rest.pickY,.014);assert.equal(rest.pickZ,.1445)
 assert.equal(rest.headX,.11);assert.equal(rest.headY,.12);assert.equal(rest.headZ,-.085)
 assert.equal(rest.weight,0);assert.equal(rest.pickTilt,0)
 const start=guitarPlaybackPose({},0,true),end=guitarPlaybackPose({},loopSeconds,true)
 assert.deepEqual(start,end)
 const epsilon=1e-7
 const left=guitarPlaybackPose({},loopSeconds-epsilon,true),right=guitarPlaybackPose({},epsilon,true)
 for(const key of Object.keys(start))assert.ok(Math.abs(left[key]-right[key])<1e-5,key)
 assert.ok(Math.abs((start.weight-left.weight)/epsilon-(right.weight-start.weight)/epsilon)<1e-7)
})

test('source clock includes measured pre-roll and remains stable during suspension',()=>{
 assert.equal(sourceSeconds(.3,null),null)
 assert.equal(sourceSeconds(.2,.3),null)
 assert.equal(sourceSeconds(NaN,0),null)
 assert.equal(sourceSeconds(7.5,7.5),0)
 const rate=48000,epoch=12032,begin=epoch+rate*2+384
 const now=(begin+rate)/rate
 assert.ok(Math.abs(sourceSeconds(now,epoch/rate)-(begin-epoch+rate)/rate)<1e-12)
 assert.equal(sourceSeconds(now,epoch/rate),sourceSeconds(now,epoch/rate))
 assert.ok(Math.abs(wheelAngle(3.9)-10)<1e-12)
 assert.equal(wheelAngle(-2),-wheelAngle(2))
})

test('street settings are independent, strict, local and resettable',()=>{
 const defaults=streetSettings(new URLSearchParams())
 assert.deepEqual(defaults,{motion:true,contact:true,bloom:true,clouds:true,haze:true})
 assert.deepEqual(streetSettings(new URLSearchParams('fps=30')),defaults)
 for(const key of effectKeys){
  const state=streetSettings(new URLSearchParams('life-'+key+'=0&fps=30'))
  assert.deepEqual(state,{...defaults,[key]:false})
  setEffect(state,key,true);assert.deepEqual(state,defaults)
  setEffect(state,key,false);resetEffects(state);assert.deepEqual(state,defaults)
  for(const bad of ['','false','00','0&life-'+key+'=1'])assert.deepEqual(streetSettings(new URLSearchParams('life-'+key+'='+bad)),defaults)
 }
 assert.throws(()=>setEffect(defaults,'unknown',false),RangeError)
 assert.throws(()=>setEffect(defaults,'motion',0),RangeError)
})
