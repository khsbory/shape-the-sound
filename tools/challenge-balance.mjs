import assert from 'node:assert/strict'
import {solve} from '../src/acoustic.ts'
import {initial,goal} from '../plaza/model.js'
import {street} from '../plaza/engine.js'
import {tramY} from '../plaza/street.js'
import {walkBlock} from '../plaza/collision.js'
import {walkingRoutes} from '../plaza/map-math.js'
import {bench,challenges} from '../plaza/challenges.js'
import {enumerate,replay} from './challenge-audit.mjs'

// Run with the same TypeScript loader as challenge-audit.mjs.
// stdout is one JSON report. Progress records go to stderr.
const graph=enumerate(),{queue}=graph
const cafe=[0,0,1.3],minimum=15
const xy=n=>n.state[1].slice(0,2).join(',')
const centres=new Set(queue.map(xy))
const progress=data=>console.error(JSON.stringify(data))
const counters={reference:0,cafe:0,bench:0}
const receivers=new Map(),routes=new Map()

function levels(state,present,time,listener){
 const g=street(state,present)
 g.sources[0].at[1]=tramY(time)
 g.listener=listener
 const result=solve(g).map(r=>10*Math.log10(r.power.reduce((a,b)=>a+b,0)))
 assert.ok(result.length>=2&&result.every(Number.isFinite))
 return result
}

// The graph edits only panel 1. Removing it leaves the same geometry
// at every node, so a reference belongs to a time and receiver pair.
function receiver(time,listener){
 const key=JSON.stringify([time,listener])
 if(receivers.has(key))return receivers.get(key)
 const reference=levels(initial(),false,time,listener),cache=new Map()
 counters.reference++
 const result={reference,score(n){
  if(!cache.has(n.id)){
   const delta=levels(n.state,true,time,listener).map((v,i)=>v-reference[i])
   assert.ok(delta.every(Number.isFinite))
   counters[listener===cafe?'cafe':'bench']++
   cache.set(n.id,goal(delta)?delta:null)
  }
  return cache.get(n.id)
 }}
 receivers.set(key,result)
 return result
}

function baseline(level){
 const r=receiver(level.time,cafe),positions=new Set()
 let poses=0
 for(const n of queue)if(r.score(n)){positions.add(xy(n));poses++}
 const summary={id:level.id,time:level.time,tramY:tramY(level.time),reference:r.reference,
  winningPoses:poses,winningPositions:positions.size,limit:Math.floor(positions.size/3)}
 progress({phase:'baseline',...summary})
 return {positions,summary}
}
const old=challenges.slice(0,2).map(baseline)
const limits=old.map(b=>b.summary.limit)

// Fixed-seed partial Fisher-Yates over individual BFS nodes. Sampling
// never folds opposite angles or changes the full verification queue.
const sample=queue.slice()
let seed=0x2a57a
const sampleSize=Math.min(900,queue.length)
for(let i=0;i<sampleSize;i++){
 seed=(Math.imul(seed,1664525)+1013904223)>>>0
 const j=i+Math.floor(seed/4294967296*(queue.length-i))
 ;[sample[i],sample[j]]=[sample[j],sample[i]]
}
sample.length=sampleSize
const rail=[-7,-4,-10,-2,-5.5,-8.5,-12,-14,-1,-3,-6,-9,-11,-13,
 1,2,3.5,5,6,8,9.5,11,12.5,14]
const times=rail.map(y=>{
 const angle=Math.asin(y/14)
 const time=(angle<0?Math.PI-angle:angle)/.19
 assert.ok(Math.abs(tramY(time)-y)<1e-10)
 return time
})
const seats=[bench,[2,-1,1.3],[3,1,1.3],[1,1,1.3],[2,3,1.3],[3,2,1.3]]
const attempts=[],skipped=[]

function validRoute(state,path){
 return !!path&&path.every((p,i)=>!walkBlock(state,true,i?path[i-1]:p,p))
}
function routeFor(n,seat,baseRoute){
 const key=seat.join(',')+'|'+n.id
 if(!routes.has(key)){
  const path=validRoute(n.state,baseRoute)?baseRoute:walkingRoutes(n.state,true).path(seat[0],seat[1])
  if(path)assert.ok(validRoute(n.state,path))
  routes.set(key,path)
 }
 return routes.get(key)
}

function measure(time,seat,baseRoute,full){
 const nodes=full?queue:sample,a=receiver(time,cafe),b=receiver(time,seat)
 const wins=new Set(),overlap=[0,0],target={x:seat[0],z:-seat[1]}
 let cafePoses=0,benchChecks=0,winningPoses=0,unreachablePoses=0,witness=null
 for(const n of nodes){
  const first=a.score(n)
  if(!first)continue
  cafePoses++
  if(walkBlock(n.state,true,target))continue
  benchChecks++
  const second=b.score(n)
  if(!second)continue
  // Count exactly the production outcome. Reject the entire candidate
  // if any scored pose has no certified walk to its visible marker.
  winningPoses++
  const id=xy(n)
  if(!wins.has(id)){
   wins.add(id)
   old.forEach((level,i)=>{if(level.positions.has(id))overlap[i]++})
  }
  const path=routeFor(n,seat,baseRoute)
  if(!path){unreachablePoses++;continue}
  if(full&&!witness){
   const commands=graph.path(n)
   assert.deepEqual(replay(commands),n.state)
   witness={pose:n.state[1],commands,cafe:first,bench:second,route:path}
  }
 }
 const pass=full?wins.size>=minimum&&overlap.every((v,i)=>v<=limits[i])&&unreachablePoses===0:null
 const result={phase:full?'full':'sample',time,tramY:tramY(time),bench:seat,
  testedPoses:nodes.length,cafePoses,benchChecks,winningPoses,winningPositions:wins.size,
  overlap,unreachablePoses,pass}
 if(full)Object.assign(result,{references:{cafe:a.reference,bench:b.reference},witness,
  positions:[...wins].map(id=>id.split(',').map(Number))})
 attempts.push(result)
 progress({...result,positions:undefined,witness:undefined})
 return result
}

// Rank only. Sample counts never establish feasibility or impossibility.
// Penalize overlap relative to the two different measured budgets.
function rank(r){
 const penalty=r.overlap.reduce((s,v,i)=>s+v*minimum/Math.max(1,limits[i]),0)
 return r.winningPositions-1.5*penalty-2*r.unreachablePoses
}
function search(){
 for(const seat of seats){
  const baseRoute=walkingRoutes(initial(),true).path(seat[0],seat[1])
  if(!validRoute(initial(),baseRoute)){
   skipped.push({bench:seat,reason:'No verified initial walking route'})
   continue
  }
  const shortlist=times.map((time,index)=>({index,result:measure(time,seat,baseRoute,false)}))
  shortlist.sort((a,b)=>rank(b.result)-rank(a.result)||a.index-b.index)
  // Spend the larger verification budget on the existing visible bench.
  // Include a negative and an intermediate rail position in the budget.
  const picks=new Set()
  for(const test of [y=>y<0,y=>Math.abs(y)>0&&Math.abs(y)<7]){
   const item=shortlist.find(s=>test(rail[s.index]))
   if(item)picks.add(item.index)
  }
  for(const item of shortlist){
   if(picks.size>=(seat===bench?8:4))break
   picks.add(item.index)
  }
  for(const {index} of shortlist){
   if(!picks.has(index))continue
   const result=measure(times[index],seat,baseRoute,true)
   if(result.pass)return result
  }
 }
 return null
}
const chosen=search()
const report={schema:1,base:'d1497de121810c9bbf3512df2eb60e6e8f382869',
 coverage:'Bounded placement search. Sample rows are estimates only. Full rows visit every reachable pose, including opposite orientations. Stops at first verified pass.',
 reachablePoses:queue.length,reachablePositions:centres.size,
 baseline:old.map(b=>b.summary),minimumPositions:minimum,maximumOverlap:limits,
 sample:{seed:0x2a57a,poses:sample.length,method:'Partial Fisher-Yates over BFS queue'},
 plannedRailY:rail,plannedBenches:seats,skipped,attempts,
 sampledCandidates:attempts.filter(r=>r.phase==='sample').length,
 fullyMeasuredCandidates:attempts.filter(r=>r.phase==='full').length,
 solves:counters,pass:!!chosen,chosen:chosen?{time:chosen.time,tramY:chosen.tramY,
  bench:chosen.bench,winningPositions:chosen.winningPositions,overlap:chosen.overlap,
  attemptIndex:attempts.indexOf(chosen)}:null}
console.log(JSON.stringify(report))
if(!chosen)process.exitCode=1
