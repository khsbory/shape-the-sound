import {scene,flatten,goal} from './model.js'
import {solve} from '../src/acoustic.ts'
import {tramY} from './street.js'
import {bench,challenge,outcome} from './challenges.js'

export const setback=k=>13.5+.17*(k%5)
const masonry=[.19,.28,.36]
function plane(origin,u,v,absorption=masonry){return {origin,u,v,absorption}}
const city=[
 plane([-21,-50,.12],[10,0,0],[0,100,0],[.08,.12,.18]),
 plane([-5,-50,.12],[25,0,0],[0,100,0],[.08,.12,.18]),
 ...[-11,-5].map(x=>plane([x,-50,0],[0,100,0],[0,0,.15])),
 ...Array.from({length:5},(_,i)=>i-2).flatMap(i=>[-1,1].map(side=>{
  const k=i+(side<0?8:15)
  return plane([side*setback(k),-9*i-4.5,0],[0,9,0],[0,0,4+(2+k%3)*3.22])
 })),
 ...[-1,0,1].map(i=>plane([.1+9*i,21,0],[9,0,0],[0,0,4+(2+(i+6)%3)*3.22]))
]
export function street(state,present=true){
 const g=scene(state)
 g.surfaces[0]=plane([-11,-50,0],[6,0,0],[0,100,0],[.08,.12,.18])
 for(const i of [1,3])if(state[i][0]>=-5||state[i][0]<=-11)g.surfaces[i].origin[2]=.12
 if(!present)g.surfaces.splice(1,1)
 g.surfaces.push(...city)
 return g
}
const levels=r=>r.map(s=>10*Math.log10(s.power.reduce((a,b)=>a+b)))
const power=p=>p.power.reduce((a,b)=>a+b,0)
export function strongestCafeRoutes(results){
 return results.map(({paths})=>paths.reduce((best,p)=>!best||power(p)>power(best)?p:best,null))
}
export function compute({state,present,walker,time,revision,overview,introCafe=false,challengeId=null,receiver='cafe'}){
 if(challengeId){
  if(introCafe)throw Error('Incompatible scene modes')
  time=challenge(challengeId).time
 }
 let allSolvesMs=0,lastSolveMs=0
 function measured(scene){
  const t=performance.now(),r=solve(scene)
  lastSolveMs=performance.now()-t
  allSolvesMs+=lastSolveMs
  return r
 }
 const g=street(state,present)
 g.sources[0].at[1]=tramY(time)
 const cafe=measured(g), db=levels(cafe),cafeMs=lastSolveMs
 // Keep the café routes independent of the playback receiver.
 const cafeRoutes=strongestCafeRoutes(cafe)
 const bare=present?{...g,surfaces:g.surfaces.filter((_,i)=>i!==1)}:g
 const referenceCafe=present?measured(bare):cafe
 const base=present?levels(referenceCafe):db
 const cafeScene=challengeId?{...g}:null
 const delta=db.map((v,i)=>v-base[i])
 if(introCafe===true){
  if(!present||overview)throw Error('Invalid intro scene')
  return {revision,state,present,walker,time,overview,introCafe:true,scene:g,paths:flatten(cafe),cafeRoutes,
   db,delta,win:goal(delta),solveMs:allSolvesMs,allSolvesMs}
 }
 let objective,results,solveMs
 if(challengeId){
  if(receiver!=='cafe'&&!(challengeId==='pair'&&receiver==='bench'))throw Error('Invalid challenge receiver')
  results=cafe;solveMs=cafeMs
  let second
  if(challengeId==='pair'){
   const station={...g,listener:bench}
   const seat=measured(station),current=levels(seat)
   if(receiver==='bench'){
    g.listener=bench;results=seat;solveMs=lastSolveMs
   }
   const reference=present?levels(measured({...station,surfaces:g.surfaces.filter((_,i)=>i!==1)})):current
   second=current.map((v,i)=>v-reference[i])
  }
  objective=outcome(challengeId,state,present,delta,second)
 }else{
  g.listener=[walker.x,-walker.z,1.68]
  results=measured(g);solveMs=lastSolveMs
 }
 const paths=physicalPaths(results,present)
 let comparison
 if(objective?.pass&&present){
  const route=(scene,results,present)=>({revision,state,walker,time,overview,present,receiver:'cafe',scene,
   paths:physicalPaths(results,present),cafeRoutes:strongestCafeRoutes(results),db:levels(results)})
  comparison={without:route(bare,referenceCafe,false),with:route(cafeScene,cafe,true)}
 }
 return {revision,state,present,walker,time,overview,scene:g,paths,cafeRoutes,...(objective?{objective,receiver}:{}),...(comparison?{comparison}:{}),
  db,delta,win:goal(delta),solveMs,allSolvesMs}
}
function physicalPaths(results,present){
 const paths=flatten(results)
 // Stable physical panel IDs across removal of the first editable wall.
 if(!present)for(const item of paths){
  const parts=item.id.split('/')
  for(let i=2;i<parts.length-1;i++)if(+parts[i]>0)parts[i]=String(+parts[i]+1)
  item.id=parts.join('/')
 }
 return paths
}
