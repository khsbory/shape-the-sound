import {command} from './model.js'
import {walk} from './street.js'

// Gameplay coordinates are metres in the acoustic XY plane. World Z is -Y.
// The panels are zero-thickness acoustic planes. Reserve 8 cm around their
// centre segments, and a 25 cm walking radius around the listener.
export const clearance=Object.freeze({panel:.08,walker:.25,tram:1.7,musician:1,fountain:1.7})
const {panel,walker,tram,musician,fountain}=clearance
const half=[0,2.5,0,5]
const epsilon=1e-8
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const point=p=>[p.x,-p.z]
const finite=p=>p.every(Number.isFinite)
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])

// Both rails run the full street length. The protected strip covers the
// rolling envelope, not just the tram's instantaneous sound-source point.
// The two source discs are conservative gameplay reservations around their
// authored centres. The café box includes the 28 cm projecting frontage.
// Upper signs and fabric awnings are not ground obstacles. In particular the
// stock timber panel is only 12 cm east of the projecting café frontage.
const discs=[['musician',[0,7],musician],['fountain',[6,6],fountain]]
const boxes=[['cafe',2.82,7.88,-4.88,-.32]]
// Table tops have radius .49. Include the seats and their backs at ±.98.
for(const [x,z] of [[0,0],[.3,3.6],[2.9,6.3],[5.6,6.5],[.75,-2.4]]){
 const y=-z
 discs.push(['cafe',[x,y],.49])
 for(const sign of [-1,1]){
  discs.push(['cafe',[x+sign*.76,y],.245])
  const back=x+sign*.98
  boxes.push(['cafe',back-.029,back+.029,y-.23,y+.23])
 }
}

export function segment(i,[x,y,a]){
 const t=a*Math.PI/180,dx=-half[i]*Math.sin(t),dy=half[i]*Math.cos(t)
 return [[x-dx,y-dy],[x+dx,y+dy]]
}
function pointDistance(p,a,b){
 const x=b[0]-a[0],y=b[1]-a[1],n=x*x+y*y
 const t=n?clamp(((p[0]-a[0])*x+(p[1]-a[1])*y)/n,0,1):0
 return Math.hypot(p[0]-a[0]-t*x,p[1]-a[1]-t*y)
}
function cross(a,b,p){
 return (b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])
}
function segmentDistance(a,b,c,d){
 const u=cross(a,b,c),v=cross(a,b,d),w=cross(c,d,a),q=cross(c,d,b)
 if(((u<0&&v>0)||(u>0&&v<0))&&((w<0&&q>0)||(w>0&&q<0)))return 0
 return Math.min(pointDistance(a,c,d),pointDistance(b,c,d),pointDistance(c,a,b),pointDistance(d,a,b))
}
function boxDistance(a,b,x0,x1,y0,y1){
 const inside=([x,y])=>x>=x0&&x<=x1&&y>=y0&&y<=y1
 if(inside(a)||inside(b))return 0
 const p=[[x0,y0],[x1,y0],[x1,y1],[x0,y1]]
 return Math.min(...p.map((v,i)=>segmentDistance(a,b,v,p[(i+1)%4])))
}
function fixedGap(a,b,r){
 const lo=Math.min(a[0],b[0]),hi=Math.max(a[0],b[0])
 let gap=Math.max(lo+8,-8-hi)-tram-r,reason='tram'
 function consider(d,key){if(d<gap){gap=d;reason=key}}
 for(const [key,p,size] of discs)consider(pointDistance(p,a,b)-size-r,key)
 for(const [key,x0,x1,y0,y1] of boxes)consider(boxDistance(a,b,x0,x1,y0,y1)-r,key)
 return {gap,reason}
}
function panelGap(state,i,pose,p,present){
 const [a,b]=segment(i,pose)
 const result=fixedGap(a,b,panel)
 const consider=(gap,reason)=>{if(gap<result.gap){result.gap=gap;result.reason=reason}}
 // An absent glass panel can be edited, but cannot displace the walker.
 // Keep a valid authored layout ready for restoration in either A/B mode.
 const other=i===1?3:1
 consider(segmentDistance(a,b,...segment(other,state[other]))-2*panel,other===1?'glass':'timber')
 if(p&&(i!==1||present))consider(pointDistance(point(p),a,b)-walker-panel,'listener')
 return result
}
export function placementBlock(state,i,pose,p=null,present=true){
 if(![1,2,3].includes(i)||!Array.isArray(pose)||pose.length!==3||!finite(pose))return 'bounds'
 if(i===2)return null // Horizontal canopy at 4 m, outside ground movement.
 const hit=panelGap(state,i,pose,p,present)
 return hit.gap<=epsilon?hit.reason:null
}

// A point of the moving segment travels at most centre travel plus half
// width times angular travel in radians. Distance to every fixed obstacle
// is 1-Lipschitz under this motion. Certify each entire interval from its
// midpoint or subdivide. Unresolved near-contact intervals fail closed.
// Signed degrees are deliberately unwrapped, including complete revolutions.
export function sweepBlock(state,i,to,degrees=to[2]-state[i][2],p=null,present=true){
 const from=state[i]
 if(!finite(to)||!Number.isFinite(degrees))return 'bounds'
 if(i===2)return null
 if(i!==1&&i!==3)return 'bounds'
 const mismatch=(from[2]+degrees-to[2])%360
 if(Math.abs(mismatch)>epsilon&&Math.abs(Math.abs(mismatch)-360)>epsilon)return 'bounds'
 const dx=to[0]-from[0],dy=to[1]-from[1]
 // Repeated full circles at a fixed centre have the same swept footprint.
 if(!dx&&!dy&&Math.abs(degrees)>360)degrees=Math.sign(degrees)*360
 const travel=Math.hypot(dx,dy)+half[i]*Math.abs(degrees)*Math.PI/180
 if(!Number.isFinite(travel)||travel>1000)return 'bounds'
 const start=placementBlock(state,i,from,p,present)
 if(start)return start
 const end=placementBlock(state,i,to,p,present)
 if(end)return end
 function interval(lo,hi,depth){
  const mid=(lo+hi)/2
  const pose=[from[0]+dx*mid,from[1]+dy*mid,from[2]+degrees*mid]
  const {gap,reason}=panelGap(state,i,pose,p,present)
  if(gap<=epsilon)return reason
  const reach=travel*(hi-lo)/2
  if(gap>reach+epsilon)return null
  if(depth>=24||reach<1e-6)return reason
  return interval(lo,mid,depth+1)||interval(mid,hi,depth+1)
 }
 return interval(0,1,0)
}

// Exact segment against expanded obstacles. The listener is a disc, so
// rotations of the camera in place never require a positional correction.
export function walkBlock(state,present,from,to=from){
 const a=point(from),b=point(to)
 if(!finite(a)||!finite(b))return 'bounds'
 const hit=fixedGap(a,b,walker)
 if(hit.gap<=epsilon)return hit.reason
 for(const i of present?[1,3]:[3]){
  if(segmentDistance(a,b,...segment(i,state[i]))<=walker+panel+epsilon)return i===1?'glass':'timber'
 }
 return null
}
export function gameplayBlock(state,present,p){
 return placementBlock(state,1,state[1],p,present)||placementBlock(state,3,state[3],p,present)||walkBlock(state,present,p)
}

// Reset and example are atomic preset loads, not interpolated edits. Refuse
// a load if it would put a physical panel through the current listener.
export function edit(state,key,value,p,present=true,degrees){
 const next=command(state,key,value),i=state[0]
 const preset=key==='reset'||key==='example'
 let reason=null
 if(preset)reason=gameplayBlock(next,true,p)
 else if(key!=='select'){
  const target=next[i]
  const angle=degrees??(key==='turn'?15:key==='back'?-15:key==='pose'?value[2]-state[i][2]:0)
  if(!finite(target)||!Number.isFinite(angle))reason='bounds'
  else if(key==='pose'&&(value[0]!==target[0]||value[1]!==target[1]))reason='bounds'
  else if(key!=='pose'&&key!=='turn'&&key!=='back'&&target.every((n,j)=>n===state[i][j]))reason='bounds'
  else reason=sweepBlock(state,i,target,angle,p,present)
 }
 return reason?{state,present,reason}:{state:next,present:preset?true:present,reason:null}
}

// Stop at the last certified point on the requested line. Subsequent
// outward movement is allowed immediately. Preserve yaw even on contact.
export function navigate(state,present,p,target){
 if(!Number.isFinite(target.yaw))return {walker:p,reason:'bounds'}
 const reason=walkBlock(state,present,p,target)
 if(!reason)return {walker:target,reason:null}
 const stopped={...p,yaw:target.yaw}
 if(!finite(point(target))||walkBlock(state,present,p))return {walker:stopped,reason}
 let lo=0,hi=1,best=stopped
 for(let j=0;j<24;j++){
  const t=(lo+hi)/2
  const q={x:p.x+(target.x-p.x)*t,z:p.z+(target.z-p.z)*t,yaw:target.yaw}
  if(walkBlock(state,present,p,q))hi=t
  else{lo=t;best=q}
 }
 return {walker:best,reason}
}
export function controlledWalk(state,present,p,forward,right,turn,dt){
 const target=walk(p,forward,right,turn,dt)
 const result=navigate(state,present,p,target)
 if(!result.reason&&(forward||right)){
  const requested=3*dt*Math.min(1,Math.hypot(forward,right))
  if(distance(point(p),point(target))+epsilon<requested)result.reason='bounds'
 }
 return result
}
