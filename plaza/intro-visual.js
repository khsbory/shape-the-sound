import * as T from 'three'
import {world} from './model.js'

export const meterMin=50,meterMax=80
export const introLights=Object.freeze([true,true,false])
const clamp=x=>Math.max(0,Math.min(1,x))
const sum=values=>values.reduce((a,b)=>a+b,0)
const power=path=>sum(path.power)
const sourcePower=source=>sum(source.levels.map(v=>10**(v/10)))
const energyGain=p=>p>0?clamp((10*Math.log10(p)-35)/50):0
const vector=p=>new T.Vector3(...world(p))
const wrap=x=>x-Math.floor(x)
const palette=[0xff681b,0x923bff]
const highlights=[0xffdf83,0xf0c4ff]

// This is a display transfer only. The same share function is applied to
// both sources. Neither the acoustic frame nor its audio input is modified.
export function introReading(frame){
 if(frame.introCafe!==true||frame.db.length!==3||!frame.db.every(Number.isFinite))throw Error('Missing café levels')
 const powers=frame.db.slice(0,2).map(v=>10**(v/10)),total=sum(powers)
 return powers.map((p,source)=>{
  const db=frame.db[source],share=p/total
  return {source,db,power:p,share,fill:clamp((db-meterMin)/(meterMax-meterMin)),salience:.24+.76*Math.sqrt(share)}
 })
}

// Select actual paths, including a genuine glass-edge path when present.
// A glass hit marker is a projected obstructed line of sight, never a new
// receiver path or an inferred reflection.
export function introRoutes(frame){
 const readings=introReading(frame),routes=[]
 for(const reading of readings){
  const source=reading.source
  const candidates=frame.paths.filter(p=>p.source===source&&power(p.path)>0)
   .sort((a,b)=>power(b.path)-power(a.path)||String(a.id).localeCompare(String(b.id),'en'))
  const direct=candidates.find(p=>p.path.kind==='direct')
  const edge=candidates.find(p=>p.path.kind==='diffraction'&&p.path.faces.includes(1))
  const primary=direct??edge??candidates[0]
  const chosen=new Set([primary,edge,candidates[0]].filter(Boolean))
  for(const item of chosen){
   const received=power(item.path),emitted=sourcePower(frame.scene.sources[source])
   routes.push({source,id:item.id,path:item.path,received,emitted,
    weight:reading.salience*(item===primary?1:.48),share:reading.share})
  }
 }
 return routes
}

export function glassContact(frame){
 const from=frame.scene.sources[0].at,to=frame.scene.listener
 const {origin,u,v}=frame.scene.surfaces[1]
 const a=new T.Vector3(...origin),b=new T.Vector3(...u),c=new T.Vector3(...v)
 const n=b.clone().cross(c).normalize(),s=new T.Vector3(...from),d=new T.Vector3(...to).sub(s)
 const denominator=n.dot(d)
 if(Math.abs(denominator)<1e-9)return null
 const t=n.dot(a.clone().sub(s))/denominator
 if(t<=0||t>=1)return null
 const point=s.clone().addScaledVector(d,t),offset=point.clone().sub(a)
 const x=offset.dot(b)/b.lengthSq(),y=offset.dot(c)/c.lengthSq()
 if(x<0||x>1||y<0||y>1)return null
 if(n.dot(s.clone().sub(point))<0)n.negate()
 const distance=s.distanceTo(point)
 return {point:point.toArray(),normal:n.toArray(),x,y,distance,
  incidentPower:sourcePower(frame.scene.sources[0])/Math.max(1,distance*distance)}
}

export function introVisualEvidence(frame){
 return {rawDb:[...frame.db],display:introReading(frame),
  routes:introRoutes(frame).map(({source,id,path,received,emitted,weight})=>({source,id,kind:path.kind,faces:[...path.faces],points:path.points.map(p=>[...p]),received,emitted,weight})),
  contact:glassContact(frame),lightSources:[...new Set(introRoutes(frame).map(r=>r.source))],fountainAdmission:0}
}

export function updateIntroMeter(node,frame,ko){
 const labels=ko?['트램','기타']:['Tram','Guitar']
 node.setAttribute('aria-label',ko?'카페에서 계산한 음원별 레벨':'Calculated sound levels at the café')
 for(const item of introReading(frame)){
  const row=node.querySelector('[data-source="'+item.source+'"]')
  const name=row.querySelector('[data-name]'),bar=row.querySelector('[role="meter"]'),value=row.querySelector('[data-db]')
  const numeric=item.db.toFixed(1),text=numeric+' dB'
  if(name.textContent!==labels[item.source])name.textContent=labels[item.source]
  if(value.textContent!==text)value.textContent=text
  bar.setAttribute('aria-label',labels[item.source])
  bar.setAttribute('aria-valuemin',String(meterMin));bar.setAttribute('aria-valuemax',String(meterMax))
  bar.setAttribute('aria-valuenow',String(Math.max(meterMin,Math.min(meterMax,item.db))))
  bar.setAttribute('aria-valuetext',text)
  bar.firstElementChild.style.transform='scaleX('+item.fill+')'
  row.dataset.rawDb=String(item.db);row.dataset.salience=String(item.salience)
 }
 node.dataset.revision=String(frame.revision)
 node.hidden=false
}

// A pooled strip renderer. All ground geometry is made from solved legs.
// Each crest is clipped to the longitudinal interval of its own leg.
export function introWaves(scene){
 const group=new T.Group(),pool=[]
 group.name='intro-cafe-waves';scene.add(group)
 let count=0,currentSource=0
 const draws=[0,0,0]
 const segments=24
 function strip(point,width,color,opacity,order){
  if(opacity<=.002||width<=0)return
  let mesh=pool[count++]
  if(!mesh){
   const geo=new T.BufferGeometry(),positions=new Float32Array((segments+1)*6),indices=[]
   for(let i=0;i<segments;i++){
    const k=2*i
    indices.push(k,k+1,k+2,k+1,k+3,k+2)
   }
   geo.setAttribute('position',new T.BufferAttribute(positions,3).setUsage(T.DynamicDrawUsage))
   geo.setIndex(indices)
   const material=new T.MeshBasicMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,toneMapped:false})
   material.forceSinglePass=true
   mesh=new T.Mesh(geo,material);mesh.frustumCulled=false
   mesh.onAfterRender=()=>{draws[mesh.userData.source]++}
   group.add(mesh);pool.push(mesh)
  }
  mesh.userData.source=currentSource
  const pos=mesh.geometry.attributes.position
  for(let i=0;i<=segments;i++)for(let side=0;side<2;side++){
   const p=point(i/segments,(side-.5)*width)
   pos.setXYZ(i*2+side,p.x,p.y,p.z)
  }
  pos.needsUpdate=true
  mesh.visible=true;mesh.renderOrder=order
  mesh.material.color.setHex(color);mesh.material.opacity=clamp(opacity)
 }
 function crest(point,source,width,alpha){
  strip(point,width*2.2,0x241524,alpha*.72,7)
  strip(point,width*1.38,palette[source],alpha,8)
  strip(point,width*.39,highlights[source],alpha*.95,9)
 }
 function leg(source,a,b,begin,clock,gain,weight){
  const start=vector(a),end=vector(b),delta=end.clone().sub(start)
  delta.y=0
  const length=delta.length()
  if(length<.01)return
  const forward=delta.normalize(),side=new T.Vector3(-forward.z,0,forward.x)
  start.y=.177+.008*source
  const at=(s,w)=>start.clone().addScaledVector(forward,Math.max(0,Math.min(length,s))).addScaledVector(side,w)
  const alpha=clamp(gain*weight)
  const ribbon=(t,w)=>at(t*length,w)
  strip(ribbon,.43,0x28172c,.32*alpha,4)
  strip(ribbon,.29,palette[source],.61*alpha,5)
  strip(ribbon,.065,highlights[source],.72*alpha,6)
  const spacing=1.04
  let d=wrap(clock-begin/spacing)*spacing
  for(;d<length;d+=spacing){
   const reach=Math.min(.78,.31+.095*(begin+d),Math.sqrt(Math.max(0,d)*1.8))
   if(reach<.07)continue
   const front=(t,w)=>{
    const q=2*t-1
    return at(d-.23*q*q+w,reach*q)
   }
   crest(front,source,.09+.037*weight,alpha*Math.min(1,d/.15,(length-d)/.12))
  }
 }
 function wall(frame,contact,clock){
  const {origin,u,v}=frame.scene.surfaces[1]
  const a=vector(origin),b=vector(u),c=vector(v),normal=vector(contact.normal)
  const width=b.length(),height=c.length()
  b.normalize();c.normalize()
  const x=contact.x*width,y=contact.y*height
  const gain=energyGain(contact.incidentPower)
  const point=(x0,y0)=>a.clone().addScaledVector(b,x0).addScaledVector(c,y0).addScaledVector(normal,.055)
  for(const sign of [-1,1]){
   const reach=(sign<0?x:width-x)-.08
   if(reach<.1)continue
   for(let i=0;i<3;i++){
    const r=(i+wrap(clock))/3
    const radius=reach*r
    const spread=Math.min(.84,Math.max(0,Math.min(y,height-y)-.08))*r
    const front=(t,w)=>{
     const q=t*2-1
     return point(x+sign*Math.min(reach,Math.max(0,radius*(1-.25*q*q)+w)),y+q*spread)
    }
    crest(front,0,.075,gain*Math.min(1,7*r,6*(1-r)))
   }
  }
 }
 return (frame,second,frozen=false)=>{
  group.visible=Boolean(frame?.introCafe)
  if(!group.visible)return
  count=0;draws.fill(0)
  const clock=frozen?.43:second*.92
  const contact=glassContact(frame)
  for(const route of introRoutes(frame)){
   const {source,path,received,emitted,weight}=route
   if(!introLights[source])continue
   currentSource=source
   let begin=0
   for(let i=1;i<path.points.length;i++){
    const a=path.points[i-1],b=path.points[i]
    const distance=vector(a).distanceTo(vector(b))
    const incident=path.faces.length===1&&i===1
    const mid=Math.max(1,begin+distance*.5)
    const p=incident?emitted/(mid*mid):received*(path.length/mid)**2
    const gain=energyGain(p)*(incident?1:Math.min(1,Math.sqrt(received/1e7)+.2))
    leg(source,a,b,begin,clock,gain,weight)
    begin+=distance
   }
  }
  currentSource=0
  if(contact)wall(frame,contact,clock)
  for(let i=count;i<pool.length;i++)pool[i].visible=false
  return {drawn:()=>draws.slice()}
 }
}
