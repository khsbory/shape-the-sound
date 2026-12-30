import * as T from 'three'
import {world} from './model.js'

function crest(inner,angle){
 const g=new T.RingGeometry(inner,1,64,8,-angle,2*angle)
 const pos=g.getAttribute('position'),rgba=[]
 const alpha=[0,.12,.29,.48,.68,.87,1,.96,0]
 for(let i=0;i<pos.count;i++){
  const row=Math.floor(i/65),column=i%65
  const tip=Math.min(1,column/6,(64-column)/6)
  const light=row===6||row===7?1:.77
  rgba.push(light,light,light,alpha[row]*tip)
 }
 g.setAttribute('color',new T.Float32BufferAttribute(rgba,4))
 return g
}
const wrap=x=>x-Math.floor(x)
const power=p=>p.power.reduce((a,b)=>a+b,0)
const vec=p=>new T.Vector3(...world(p))
const up=new T.Vector3(0,1,0)
const colors=[0xff7618,0x7660ff,0x00bdd7]
const edges=[0xffdf65,0x9ffaff,0x9ffff0].map(value=>new T.Color(value))
// Shared absolute power scale. 35–85 dB maps to 0–1 with a smooth
// logarithmic transfer, independent of filters, camera and wall state.
export function lightGain(p){
 if(!(p>0))return 0
 const x=Math.max(0,Math.min(1,(10*Math.log10(p)-35)/50))
 return x*x*(3-2*x)
}
export function ripples(scene){
 const wall=crest(.63,1.04),ground=crest(.76,.82)
 const pool=[],trails=[]
 const ribbonGeometry=new T.PlaneGeometry(1,1,1,4),rgba=[]
 for(let i=0;i<ribbonGeometry.attributes.position.count;i++){
  const y=Math.abs(ribbonGeometry.attributes.position.getY(i))*2
  rgba.push(1,1,1,(1-y)**2)
 }
 ribbonGeometry.setAttribute('color',new T.Float32BufferAttribute(rgba,4))
 let count=0,trailCount=0
 function band(geometry,source,position,basis,sx,sy,opacity,highlight){
  let m=pool[count++]
  if(!m){
   const material=new T.MeshBasicMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,vertexColors:true,toneMapped:false})
   material.forceSinglePass=true
   m=new T.Mesh(geometry,material)
   scene.add(m);pool.push(m)
  }
  m.visible=true;m.geometry=geometry
  m.position.copy(position);m.quaternion.setFromRotationMatrix(basis)
  m.scale.set(sx,sy,1)
  m.material.color.setHex(colors[source]).lerp(edges[source],highlight)
  m.material.opacity=opacity
  m.renderOrder=geometry===wall?4:3
 }
 // The ribbon follows the projected solved leg. Its transverse alpha falls
 // to zero at both edges. No line is continued past a route endpoint.
 function ribbon(source,start,end,width,opacity){
  const delta=end.clone().sub(start)
  delta.y=0
  const length=delta.length()
  if(length<1e-6||opacity<=0)return
  let m=trails[trailCount++]
  if(!m){
   const mat=new T.MeshBasicMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,vertexColors:true,toneMapped:false})
   mat.forceSinglePass=true
   m=new T.Mesh(ribbonGeometry,mat);m.renderOrder=2
   scene.add(m);trails.push(m)
  }
  const forward=delta.normalize()
  m.position.copy(start).lerp(end,.5)
  m.position.y=.155+source*.003
  m.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(forward,up.clone().cross(forward),up))
  m.scale.set(length,width,1)
  m.material.color.setHex(colors[source]);m.material.opacity=opacity
  m.visible=true
 }
 function route(source,path,layout,clock,weight){
  const points=path.points.map(vec),legs=[]
  let total=0
  for(let i=1;i<points.length;i++){
   const start=points[i-1],delta=points[i].clone().sub(start),length=delta.length()
   if(length<1e-6)continue
   const forward=delta.clone();forward.y=0
   let basis=null
   if(forward.lengthSq()>=1e-8){
    forward.normalize()
    basis=new T.Matrix4().makeBasis(forward,up.clone().cross(forward),up)
   }
   legs.push({start,delta,length,begin:total,index:i-1,forward,basis})
   total+=length
  }
  if(total<.1)return
  const emitted=layout.sources[source].levels.reduce((sum,v)=>sum+10**(v/10),0)
  // For a single physical bend, the incident leg uses free-field spreading.
  // The outgoing leg uses the solved net path gain including diffraction,
  // aperture, material and fringe losses. Multi-bend routes use their final
  // measured gain throughout, avoiding invented intermediate coefficients.
  const received=power(path)
  const level=(leg,d)=>{
   const range=Math.max(1,d)
   const incident=path.faces.length===1&&leg.index===0
   return lightGain((incident?emitted:received*total*total)/(range*range))
  }
  for(const leg of legs){
   const end=leg.start.clone().add(leg.delta)
   const gain=level(leg,leg.begin+leg.length*.5)
   ribbon(source,leg.start,end,.32+.42*gain,.43*gain*weight)
  }
  const spacing=1.13,phase=wrap(clock),center=new T.Vector3()
  let index=0
  for(let d=phase*spacing;d<total;d+=spacing){
   while(index<legs.length&&d>legs[index].begin+legs[index].length)index++
   const leg=legs[index]
   if(!leg?.basis)continue
   const radius=Math.min(1.6,.27+d*.17)
   center.copy(leg.start).addScaledVector(leg.delta,(d-leg.begin)/leg.length).addScaledVector(leg.forward,-radius)
   center.y=.168+source*.003
   const fade=Math.min(1,d/.25,(total-d)/.42)
   band(ground,source,center,leg.basis,radius,radius,fade*level(leg,d)*weight,.18)
  }
 }
 return ({paths,scene:layout,cafeRoutes},visible,time,frozen)=>{
  count=0;trailCount=0
  const active=paths.filter(({source,path})=>visible[source]&&power(path)>0)
   .sort((a,b)=>power(b.path)-power(a.path)||String(a.id).localeCompare(String(b.id),'en'))
  const clock=frozen?.81:time*.58
  const used=new Set()
  for(const {source,path} of active){
   if(path.kind!=='reflection')continue
   path.faces.forEach((id,i)=>{
    const {origin,u,v}=layout.surfaces[id]
    if(used.has(id)||v[2]<1)return
    const p=vec(path.points[i+1]),offset=p.clone().sub(vec(origin))
    const a=vec(u),b=vec(v),w=a.length(),h=b.length()
    a.normalize();b.normalize()
    const x=offset.dot(a),y=offset.dot(b)
    const reach=Math.min(3.65,Math.max(x,w-x)-.025)
    const spread=Math.min(2.5,(Math.min(y,h-y)-.018)/Math.sin(1.04))
    if(reach<.2||spread<.15||x<0||x>w)return
    used.add(id)
    const n=a.clone().cross(b).normalize()
    if(n.dot(vec(path.points[i]).sub(p))<0)n.negate()
    p.addScaledVector(n,.038)
    if(x>w/2)a.negate()
    const basis=new T.Matrix4().makeBasis(a,n.clone().cross(a),n)
    const phase=wrap(clock-path.delay*4)
    const energy=lightGain(power(path))
    for(let j=0;j<4;j++){
     const r=(j+phase)/4
     const fade=Math.min(1,8*r,9*(1-r))
     band(wall,source,p,basis,reach*r,spread*r,fade*energy,j===2?.42:.08)
    }
   })
  }
  if(active.length){
   const shown=new Set()
   for(const {source,path} of active){
    if(shown.has(source))continue
    shown.add(source)
    route(source,path,layout,clock,.64)
   }
   // Same fixed café solve and source order as this frame's db values.
   for(let source=0;source<cafeRoutes.length;source++){
    if(!visible[source]||!shown.has(source))continue
    const strongest=cafeRoutes[source]
    if(strongest&&power(strongest)>0)route(source,strongest,layout,clock,1)
   }
  }
  for(let i=count;i<pool.length;i++)pool[i].visible=false
  for(let i=trailCount;i<trails.length;i++)trails[i].visible=false
 }
}
