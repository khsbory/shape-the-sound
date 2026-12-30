import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {solve,Hz} from '../src/acoustic.ts'
import {layout} from './fixture.ts'
import {street,compute} from '../plaza/engine.js'
import {initial,command,flatten} from '../plaza/model.js'
import {home} from '../plaza/street.js'

// Offline only. Frozen sweeps contain axis-aligned rectangles exclusively.
function geometry(g,s,faces,hz=1000){
 const planes=g.surfaces.map(({origin,u,v},id)=>{
  const axes=[u,v].map(a=>{
   assert.equal(a.filter(Boolean).length,1)
   return a.findIndex(Boolean)
  })
  const k=3-axes[0]-axes[1],h=p=>p[k]-origin[k]
  function cross(a,b){
   if(Math.abs(h(a)-h(b))<1e-8)return null
   const t=h(a)/(h(a)-h(b)),point=a.map((x,i)=>x+t*(b[i]-x))
   const margins=axes.map(i=>Math.abs((u[i]+v[i])/2)-Math.abs(point[i]-origin[i]-(u[i]+v[i])/2))
   return {id,t,point,margins,inside:margins.every((m,j)=>m>=-1e-8*Math.abs(u[axes[j]]+v[axes[j]]))}
  }
  return {cross,mirror:p=>p.map((x,i)=>i===k?x-2*h(p):x)}
 })
 const a=g.sources[s].at,images=[a],hits=[]
 for(const id of faces)images.push(planes[id].mirror(images.at(-1)))
 let end=g.listener
 for(let i=faces.length-1;i>=0;i--){
  const hit=planes[faces[i]].cross(images.pop(),end)
  if(!hit||hit.t<=1e-8||hit.t>=1-1e-8)return null
  hits.unshift(hit);end=hit.point
 }
 const pts=[a,...hits.map(h=>h.point),g.listener],legs=[]
 for(let i=0;i<pts.length-1;i++)planes.forEach(({cross},id)=>{
  if(id===faces[i]||id===faces[i-1])return
  const c=cross(pts[i],pts[i+1])
  if(c&&c.t>1e-8&&c.t<1-1e-8&&Math.min(...c.margins)>=-1.1){
   const d=Math.hypot(...pts[i].map((x,k)=>x-pts[i+1][k]))
   const gap=Math.hypot(...c.margins.map(m=>Math.max(0,-m)))
   const width=Math.min(1,2*Math.sqrt(343/hz*d*c.t*(1-c.t)))
   const x=Math.max(0,1-gap/width)
   legs.push(faces.length?{leg:i,...c,gap,width,transmission:1-x*x*(3-2*x)}:{leg:i,...c,gap})
  }
 })
 return {hits,legs}
}
function diagnose(make,axis,{source,hz,from,to,delta}){
 const band=Hz.indexOf(hz)
 const pair=[from,to].map(y=>{
  const g=make(axis==='glassY'?y:0)
  if(axis==='trainY')g.sources[0].at[1]=y
  if(axis==='listenerY')g.listener[1]=y
  const r=solve(g),paths=flatten(r).filter(x=>x.source===source)
  return {g,db:r[source].levels[band],paths:new Map(paths.map(x=>[x.id,x.path]))}
 })
 const signed=pair[1].db-pair[0].db
 if(delta!==undefined)assert.ok(Math.abs(Math.abs(signed)-delta)<1e-10)
 const changes=[...new Set(pair.flatMap(x=>[...x.paths.keys()]))].map(id=>{
  const paths=pair.map(x=>x.paths.get(id)),{kind,faces}=paths[0]??paths[1]
  const power=paths.map(p=>p?.power[band]??0)
  const geo=pair.map(({g},i)=>{
   if(kind==='diffraction')return paths[i]?.points
   const v=geometry(g,source,faces,hz)
   if(paths[i])v.hits.forEach((h,j)=>assert.ok(h.point.every((n,k)=>Math.abs(n-paths[i].points[j+1][k])<1e-7)))
   return v
  })
  let cause='other/unknown'
  if(kind==='reflection'&&geo.every(Boolean)){
   const edge=geo[0].hits.some((h,i)=>h.inside!==geo[1].hits[i].inside)
   const shadows=geo.map(v=>v.legs.reduce((a,c)=>a*c.transmission,1))
   if(shadows[0]!==shadows[1])cause='fringe contribution'
   const blocked=geo.map(v=>v.legs.some(l=>l.inside))
   const occlusion=blocked[0]!==blocked[1]
   if(edge||occlusion)cause=edge&&(occlusion||shadows[0]!==shadows[1])?'mixed':edge?'edge':'occlusion'
  }
  return {id,power,dPower:power[1]-power[0],cause,geo}
 }).filter(x=>x.dPower!==0).sort((a,b)=>Math.abs(b.dPower)-Math.abs(a.dPower))
 return {axis,source,hz,from,to,signed,changes}
}
const state=command(initial(),'example')
const cafe=[false,true].map(present=>{
 const g=street(state,present),r=compute({state,present,walker:home,time:0})
 const db=solve(g).map(x=>10*Math.log10(x.power.reduce((a,b)=>a+b)))
 assert.deepEqual(db,r.db)
 return {present,count:g.surfaces.length,listener:g.listener,sources:g.sources,db}
})
const delta=cafe[1].db.map((v,i)=>v-cafe[0].db[i])
assert.ok(delta[0]<=-6&&delta[1]>=-2)
console.log(cafe.map(c=>c.db),delta)
const report={state,cafe,delta}
for(const [name,runs] of Object.entries(JSON.parse(readFileSync('continuity.json')))){
 const make=name==='fixture'?layout:y=>street(command(initial(),'pose',[-4,y,0]))
 report[name]=runs.flatMap(({axis,peaks,failures})=>{
  assert.deepEqual(failures,[])
  return peaks.map(p=>diagnose(make,axis,p))
 })
}
report.replay=[['glassY',0,1000,-2.52],['trainY',0,4000,-2.86],['listenerY',0,1000,-5.02],['listenerY',2,4000,-5.92]]
 .map(([axis,source,hz,from])=>diagnose(layout,axis,{source,hz,from,to:Math.round(from*50+1)/50}))
// Explicit counterexamples: the exact edge can already have zero weight.
report.probes=[.98,1,1.02].map(y=>{
 const g=layout(y),v=geometry(g,1,[1])
 const path=flatten(solve(g)).find(x=>x.id==='1/reflection/1/0')
 return {y,v,power:path?.path.power??[0,0,0]}
})
assert.ok(report.probes[0].v.hits[0].margins[0]<0&&report.probes[2].power[1]>0)
assert.equal(report.replay[0].changes[0].cause,'occlusion')
assert.equal(report.replay[1].changes.find(x=>x.id==='0/reflection/3/1/0').cause,'occlusion')
writeFileSync('diagnosis.json',JSON.stringify(report))
