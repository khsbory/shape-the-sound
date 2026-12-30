import {solve} from '../src/acoustic.ts'
import {street} from './engine.js'
import {home,tramY} from './street.js'
import {walkBlock} from './collision.js'
import {challenge} from './challenges.js'

export const mapTime=0
export const thresholds=[55,60,65,70,75,80]
export const palette=['#153859','#206786','#40988e','#a0c36a','#f1cf65','#ea853e','#a73629']
export const grids={coarse:{x0:-6,y0:-8,step:2,nx:9,ny:10},full:{x0:-6,y0:-8,step:1,nx:17,ny:19}}
export const radius=2
export function profileTime(profile=null){
 if(profile===null)return mapTime
 if(!Number.isSafeInteger(profile.epoch)||profile.epoch<0||!Number.isFinite(profile.time)||profile.time!==challenge(profile.id).time)throw Error('Invalid challenge map profile')
 return profile.time
}
export function mapLayoutKey(state,present,profile=null){
 if(!profile)return JSON.stringify([state.slice(1),present])
 return JSON.stringify([state.slice(1),present,profile.id,profileTime(profile),profile.epoch])
}
export function prepare(state,present,profile=null){
 const g=street(state,present)
 g.sources=g.sources.slice(0,1)
 g.sources[0].at[1]=tramY(profileTime(profile))
 return g
}
export function sample(g,x,y){
 const [result]=solve({...g,listener:[x,y,1.3]})
 const power=result.power.reduce((a,b)=>a+b,0)
 if(!Number.isFinite(power)||power<=0)throw Error('Invalid tram power at '+x+','+y)
 return 10*Math.log10(power)
}
export function point(grid,i){
 return [grid.x0+i%grid.nx*grid.step,grid.y0+Math.floor(i/grid.nx)*grid.step]
}

// The lattice extends beyond the acoustic map to the actual walking limits.
// Every edge, including the first edge from the exact home pose, is swept.
export function walkingRoutes(state,present=true){
 const parents=new Map(),queue=[]
 const key=(x,z)=>x+','+z
 const directions=[[1,0],[0,-1],[-1,0],[0,1],[1,-1],[-1,-1],[-1,1],[1,1]]
 const origin={...home}
 function add(p,parent){
  const id=key(p.x,p.z)
  if(parents.has(id)||p.x< -12||p.x>11||p.z< -18||p.z>18)return
  if(walkBlock(state,present,parent,p))return
  parents.set(id,parent);queue.push(p)
 }
 if(!walkBlock(state,present,origin)){
  // Try all surrounding connectors independently. A blocked nearest vertex
  // must never prevent a valid departure on another side of the home cell.
  for(let z=Math.floor(origin.z)-1;z<=Math.ceil(origin.z)+1;z++){
   for(let x=Math.floor(origin.x)-1;x<=Math.ceil(origin.x)+1;x++)add({x,z},origin)
  }
 }
 let head=0
 function path(x,y){
  if(!Number.isFinite(x)||!Number.isFinite(y)||x< -12||x>11||y< -18||y>18)return null
  const target={x,z:-y},id=key(x,-y)
  if(walkBlock(state,present,origin)||walkBlock(state,present,target))return null
  if(x===origin.x&&-y===origin.z)return [origin]
  if(!walkBlock(state,present,origin,target))return [origin,target]
  while(!parents.has(id)&&head<queue.length){
   const p=queue[head++]
   for(const [dx,dz] of directions)add({x:p.x+dx,z:p.z+dz},p)
  }
  if(!parents.has(id))return null
  const route=[target]
  let p=target
  while(p!==origin){
   p=parents.get(key(p.x,p.z))
   if(!p)throw Error('Broken walking route')
   route.push(p)
  }
  return route.reverse()
 }
 return {path}
}

// Only these authored, stationary landmarks are used in spoken directions.
export function landmarkDescription({x,y},ko=false){
 const landmarks=[[0,0,'Café','카페'],[0,7,'Musician','연주자'],[6,6,'Fountain','분수']]
 const nearest=landmarks.map(([a,b,en,kr])=>({dx:x-a,dy:y-b,d:Math.hypot(x-a,y-b),name:ko?kr:en})).sort((a,b)=>a.d-b.d)[0]
 const {dx,dy,d,name}=nearest
 if(d<1e-8)return name
 const index=(Math.round(Math.atan2(dy,dx)*4/Math.PI)+8)%8
 const direction=(ko?['동쪽','북동쪽','북쪽','북서쪽','서쪽','남서쪽','남쪽','남동쪽']:['east','northeast','north','northwest','west','southwest','south','southeast'])[index]
 const distance=d.toFixed(1)
 return ko?name+' 기준 '+direction+' 약 '+distance+' m':'About '+distance+' m '+direction+' of the '+name.toLowerCase()
}

// The two-argument form remains the unrestricted numerical grid statistic.
// Visible maps always supply the exact job layout and glass flag.
export function summarize(grid,values,state,present=true,profile=null){
 if(values.length!==grid.nx*grid.ny)throw Error('Incomplete map')
 let quiet=null,cafe=null,total=0,count=0
 const candidates=[]
 for(let i=0;i<values.length;i++){
  const [x,y]=point(grid,i),db=values[i]
  if(!Number.isFinite(db))throw Error('Invalid map cell')
  candidates.push({x,y,db,i})
  if(x===0&&y===0)cafe=db
  if(x*x+y*y<=radius*radius){total+=10**(db/10);count++}
 }
 if(cafe===null||!count)throw Error('Missing café anchor')
 const routes=state?walkingRoutes(state,present):null
 candidates.sort((a,b)=>a.db-b.db||a.i-b.i)
 for(const {x,y,db} of candidates){
  if(routes&&!routes.path(x,y))continue
  quiet={x,y,db};break
 }
 if(!quiet)throw Error('No reachable listener sample')
 const summary={quiet,cafe,mean:10*Math.log10(total/count),count,radius}
 if(profile)Object.assign(summary,{challengeId:profile.id,time:profileTime(profile),epoch:profile.epoch})
 return summary
}
export function band(db){return thresholds.filter(t=>db>=t).length}
export function contours(grid,values){
 const lines=thresholds.map(()=>[])
 const {nx,ny}=grid
 for(let y=0;y<ny-1;y++)for(let x=0;x<nx-1;x++){
  const a=y*nx+x,b=a+1,c=a+nx,d=c+1
  for(const triangle of [[a,b,d],[a,d,c]]){
   for(let k=0;k<thresholds.length;k++){
    const t=thresholds[k],hits=[]
    for(let j=0;j<3;j++){
     const i=triangle[j],n=triangle[(j+1)%3],u=values[i],v=values[n]
     if((u<t)===(v<t))continue
     const p=point(grid,i),q=point(grid,n),f=(t-u)/(v-u)
     hits.push([p[0]+f*(q[0]-p[0]),p[1]+f*(q[1]-p[1])])
    }
    if(hits.length===2)lines[k].push(hits)
   }
  }
 }
 return lines
}
export function mapBounds(grid){
 const width=(grid.nx-1)*grid.step,height=(grid.ny-1)*grid.step
 return {width,height,left:grid.x0,top:grid.y0+height,cx:grid.x0+width/2,cz:-(grid.y0+height/2)}
}
export function mapPixel(grid,x,y,scale){
 const {left,top}=mapBounds(grid)
 return [(x-left)*scale,(top-y)*scale]
}
export function labelFits([x,y],placed,width,height){
 return x>=.8&&y>=.75&&x<=width-.8&&y<=height-.75&&
  placed.every(([a,b])=>Math.abs(a-x)>=1.18||Math.abs(b-y)>=.87)
}
export function labelClear([x,y],occluders,halfWidth=.49,halfHeight=.35){
 return occluders.every(([left,top,right,bottom])=>x+halfWidth<left||x-halfWidth>right||y+halfHeight<top||y-halfHeight>bottom)
}
