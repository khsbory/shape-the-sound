import {solve} from '../src/acoustic.ts'

export const names=['트램','연주자','분수']
export const initial=()=>[1,[-4,-6,0],[1,6,0],[8,3,0]]
const moves={east:[.5,0],west:[-.5,0],north:[0,.5],south:[0,-.5],turn:[0,0,15],back:[0,0,-15]}
export function command(state,key,value){
 const s=state.slice()
 if(key==='reset') return initial()
 if(key==='example') return [1,[-4,0,0],...initial().slice(2)]
 if(key==='select') s[0]=value
 else {
  const pose=s[s[0]]
  const [x,y,a]=key==='pose'?value:pose.map((n,i)=>n+(moves[key][i]||0))
  s[s[0]]=[Math.min(10,Math.max(-10,x)),Math.min(10,Math.max(-9,y)),(a%360+360)%360]
 }
 return s
}
export const world=([x,y,z])=>[x,z,-y]
export function corners({origin:o,u,v}){
 return [[0,0],[1,0],[1,1],[0,1]].map(([a,b])=>world(o.map((n,i)=>n+a*u[i]+b*v[i])))
}
function panel([x,y,a],width,height,absorption,roof=false){
 const t=a*Math.PI/180,c=Math.cos(t),s=Math.sin(t)
 const u=roof?[width*c,width*s,0]:[-width*s||0,width*c,0]
 const v=roof?[-height*s||0,height*c,0]:[0,0,height]
 const origin=[x-(u[0]+v[0])/2,y-(u[1]+v[1])/2,roof?4:0]
 return {origin,u,v,absorption}
}
export function scene(s){
 // Fountain power levels are 4 dB below Phase 2M and 10 dB below the historical fixture.
 return {listener:[0,0,1.3],sources:[
  {at:[-8,0,1.1],levels:[88,84,78]},{at:[0,7,1.3],levels:[78,82,79]},
  {at:[6,6,.6],levels:[58,64,66]}],surfaces:[
  {origin:[-12,-10,0],u:[24,0,0],v:[0,22,0],absorption:[.08,.12,.18]},
  panel(s[1],5,3.4,[.18,.08,.04]),panel(s[2],6,6,[.25,.35,.45],true),
  panel(s[3],10,4,[.15,.25,.35])]}
}
const levels=r=>r.map(({power})=>10*Math.log10(Math.max(1e-30,power.reduce((a,b)=>a+b))))
const base=scene(initial())
export const goal=d=>d[0]<=-6&&d[1]>=-2
import {tramY} from './street.js'
export function evaluate(s){
 const geometry=scene(s)
 const results=solve(geometry),zero=levels(solve(base))
 const db=levels(results),delta=db.map((v,i)=>v-zero[i]),win=goal(delta)
 const paths=flatten(results)
 const lines=db.map((v,i)=>names[i]+' '+v.toFixed(2)+' dB ('+(delta[i]>0?'+':'')+delta[i].toFixed(2)+' dB)')
 const status=win?'목표 달성':'목표 미달'
 return {scene:geometry,results,paths,db,delta,win,lines,status,text:[status,...lines].join(' · ')}
}
export function flatten(results){
 const counts=new Map()
 const paths=results.flatMap(({paths},source)=>paths.map(path=>{
  const key=[source,path.kind,...path.faces].join('/')
  const index=counts.get(key)||0
  counts.set(key,index+1)
  return {id:key+'/'+index,source,path}
 }))
 return paths
}
export function liveFrame(score,time){
 const scene=structuredClone(score.scene)
 scene.sources[0].at[1]=tramY(time)
 const results=[solve({...scene,sources:scene.sources.slice(0,1)})[0],...score.results.slice(1)]
 return {scene,results,paths:flatten(results)}
}
