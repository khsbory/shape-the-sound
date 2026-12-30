import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {solve} from '../src/acoustic.ts'
import {initial,command,goal} from '../plaza/model.js'
import {street,compute} from '../plaza/engine.js'
import {home,tramY} from '../plaza/street.js'
import {edit,gameplayBlock,sweepBlock,walkBlock,clearance,segment} from '../plaza/collision.js'
import {walkingRoutes} from '../plaza/map-math.js'
import {bench,challenges,commands,startPose,step} from '../plaza/challenges.js'

const key=s=>s[1].join(','),xy=s=>s[1].slice(0,2).join(',')
const db=g=>solve(g).map(r=>10*Math.log10(r.power.reduce((a,b)=>a+b,0)))
const railGap=s=>Math.min(...segment(1,s[1]).map(p=>p[0]+8))-clearance.tram-clearance.panel
export function replay(path){
 let state=initial()
 assert.equal(gameplayBlock(state,true,home),null)
 for(const k of path){
  assert.ok(commands.includes(k))
  const target=command(state,k),degrees=k==='turn'?15:k==='back'?-15:0
  assert.equal(sweepBlock(state,1,target[1],degrees,home,true),null)
  const r=edit(state,k,undefined,home,true)
  assert.equal(r.reason,null);assert.deepEqual(r.state,target)
  assert.equal(gameplayBlock(target,true,home),null)
  state=target
 }
 return state
}
export function enumerate(){
 const first=startPose(),nodes=new Map(),queue=[]
 function add(state,parent=null,via=null){
  const id=key(state)
  if(!nodes.has(id)){
   const n={id,state,parent,via,edges:[],blocked:[]}
   nodes.set(id,n);queue.push(n)
  }
  return nodes.get(id)
 }
 add(first)
 for(let i=0;i<queue.length;i++){
  const n=queue[i]
  for(const k of commands){
   const r=step(n.state,k)
   if(r.reason){n.blocked.push([k,r.reason]);continue}
   assert.deepEqual(r.state,command(n.state,k))
   const next=add(r.state,n.id,k)
   n.edges.push([k,next.id])
  }
 }
 function path(n){
  const out=[]
  while(n.parent!==null){out.push(n.via);n=nodes.get(n.parent)}
  return out.reverse()
 }
 return {nodes,queue,path}
}
function receiver(time,listener){
 function geometry(state,present){
  const g=street(state,present)
  g.sources[0].at[1]=tramY(time);g.listener=listener
  return g
 }
 const reference=db(geometry(initial(),false))
 return {time,listener,reference,score(state){
  const levels=db(geometry(state,true))
  const delta=levels.map((v,i)=>v-reference[i])
  assert.ok(delta.every(Number.isFinite))
  return delta
 }}
}
function regions(graph,wins){
 const unseen=new Set(wins),out=[]
 while(unseen.size){
  const seed=unseen.values().next().value,group=[graph.nodes.get(seed)]
  unseen.delete(seed)
  for(let i=0;i<group.length;i++)for(const [,id] of group[i].edges){
   if(unseen.delete(id))group.push(graph.nodes.get(id))
  }
  const range=i=>{const values=group.map(n=>n.state[1][i]);return [Math.min(...values),Math.max(...values)]}
  const gaps=group.map(n=>railGap(n.state))
  const boundary=group.filter(n=>n.blocked.length||n.edges.some(([,id])=>!wins.has(id)))
  const dist=new Map(boundary.map(n=>[n.id,0])),q=boundary.slice()
  for(let i=0;i<q.length;i++)for(const [,id] of q[i].edges){
   if(wins.has(id)&&!dist.has(id)){dist.set(id,dist.get(q[i].id)+1);q.push(graph.nodes.get(id))}
  }
  out.push({poses:group.length,positions:new Set(group.map(n=>xy(n.state))).size,x:range(0),y:range(1),
   angles:[...new Set(group.map(n=>n.state[1][2]))].sort((a,b)=>a-b),railClearanceM:[Math.min(...gaps),Math.max(...gaps)],
   boundaryPoses:boundary.length,maxInteriorSteps:dist.size?Math.max(...dist.values()):null})
 }
 return out.sort((a,b)=>b.poses-a.poses)
}
export function overlapGate(positions){
 const overlaps=[[0,1],[0,2],[1,2]].map(([i,j])=>{
  const denominator=positions[i].size
  let intersection=0
  for(const centre of positions[i])if(positions[j].has(centre))intersection++
  return {levels:[i+1,j+1],intersection,denominator,bound:Math.floor(denominator/3),pass:3*intersection<=denominator}
 })
 const minimumPairPositions=15
 return {overlaps,minimumPairPositions,pass:positions[2].size>=minimumPairPositions&&overlaps.every(o=>o.pass)}
}
export function audit(raw=false){
 const graph=enumerate(),{queue,nodes,path}=graph
 const route=walkingRoutes(initial()).path(bench[0],bench[1])
 assert.ok(route)
 for(let i=1;i<route.length;i++)assert.equal(walkBlock(initial(),true,route[i-1],route[i]),null)
 const cafe=receiver(challenges[0].time,[0,0,1.3]),north=receiver(challenges[1].time,[0,0,1.3]),seat=receiver(challenges[2].time,bench)
 const pairCafe=receiver(challenges[2].time,[0,0,1.3])
 const wins=challenges.map(()=>new Set()),positions=challenges.map(()=>new Set())
 const blocked=new Map()
 for(const n of queue){
  const a=cafe.score(n.state),b=north.score(n.state),c=seat.score(n.state),d=pairCafe.score(n.state)
  const clear=!walkBlock(n.state,true,{x:bench[0],z:-bench[1]})
  n.deltas=[a,b,c,d];n.clear=clear
  const passed=[goal(a),goal(b),goal(d)&&goal(c)&&clear]
  passed.forEach((ok,i)=>{if(ok){wins[i].add(n.id);positions[i].add(xy(n.state))}})
  for(const [k,reason] of n.blocked){
   if(!blocked.has(reason)){
    const p=path(n),state=replay(p),r=edit(state,k,undefined,home,true)
    assert.equal(r.reason,reason);assert.deepEqual(r.state,state)
    blocked.set(reason,{path:p,pose:state[1],command:k,reason})
   }
  }
  if(raw)console.log(JSON.stringify({pose:n.state[1],parent:n.parent,via:n.via,edges:n.edges,blocked:n.blocked,deltas:n.deltas,clear,passed}))
 }
 function witness(n,i){
  if(!n)return null
  const p=path(n),state=replay(p)
  assert.deepEqual(state,n.state)
  const f=compute({state,walker:home,present:true,overview:true,time:123,revision:1,challengeId:challenges[i].id})
  assert.equal(f.objective.pass,wins[i].has(n.id))
  const cafeDelta=n.deltas[i===2?3:i]
  assert.deepEqual(f.delta,cafeDelta)
  assert.deepEqual(f.objective.rows[0].delta,cafeDelta)
  if(i===2)assert.deepEqual(f.objective.rows[1].delta,n.deltas[2])
  return {pose:state[1],path:p,deltas:n.deltas,pass:f.objective.pass,railClearanceM:railGap(state)}
 }
 const totalPositions=new Set(queue.map(n=>xy(n.state))).size
 const levels=challenges.map((c,i)=>{
  const won=queue.filter(n=>wins[i].has(n.id)),other=i===0?1:0
  const exclusive=i<2?won.filter(n=>!positions[other].has(xy(n.state))):[]
  const rejected=queue.find(n=>!wins[i].has(n.id)&&n.parent!==null)
  const second=won.find(n=>xy(n.state)!==xy(won[0].state))
  return {id:c.id,time:c.time,tramY:tramY(c.time),winningPoses:won.length,winningPositions:positions[i].size,
   poseFraction:won.length/nodes.size,positionFraction:positions[i].size/totalPositions,
   startPassed:wins[i].has(queue[0].id),exclusivePositions:new Set(exclusive.map(n=>xy(n.state))).size,
   exclusive:witness(exclusive[0],i),accepted:witness(won[0],i),another:witness(second,i),rejected:witness(rejected,i),regions:regions(graph,wins[i])}
 })
 const teaching=replay(Array(12).fill('north')),teachingId=key(teaching)
 const teachingPass=wins.map(w=>w.has(teachingId))
 const different=levels[0].exclusivePositions>0&&levels[1].exclusivePositions>0||teachingPass[0]&&!teachingPass[1]
 const gate=overlapGate(positions)
 const pass=levels.every(l=>!l.startPassed&&l.winningPositions>1&&l.winningPositions<totalPositions)&&different&&levels[2].positionFraction<.5&&gate.pass
 return {schema:1,coverage:'Exhaustive BFS from initial with fixed home, glass present, six public commands. No presets or drag.',
  lattice:{x:[-10,10],y:[-9,10],metres:.5,degrees:15,angle:'0..345 modulo 360. Opposite orientations counted separately.',extent:'Discrete centre span, not continuous area.'},
  clearance:{...clearance,rail:'Metres beyond protected strip and panel margin. Interior steps count graph distance to blocked or losing boundary.'},
  start:initial(),home,bench,benchRoute:route,receivers:[cafe,north,seat,pairCafe].map(({time,listener,reference})=>({time,listener,reference})),
  deltaOrder:['cafe','north','pairBench','pairCafe'],overlaps:gate.overlaps,minimumPairPositions:gate.minimumPairPositions,overlapPass:gate.pass,
  reachablePoses:nodes.size,reachablePositions:totalPositions,blocked:[...blocked.values()],teaching:{pose:teaching[1],pass:teachingPass},levels,different,pass,
  calibration:pass?null:'Inspect raw scores. Adjust north rail sample or bench location and joint tram target, then rerun. Keep guitar loss at most 2 dB.'}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const report=audit(process.argv.includes('--raw'))
 console.log(JSON.stringify(report))
 if(!report.pass)process.exitCode=1
}
