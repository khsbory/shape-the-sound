import * as T from 'three'
import {lightGain} from './ripples.js'

const layers=2,columns=32,rows=8,steps=32
const domeSize=(columns+1)*(rows+1),markSize=(steps+1)*3
const capacity=3*(layers*domeSize+(layers+1)*markSize)
const colors=[0xff681b,0x923bff,0x00bdd7].map(c=>new T.Color(c))
const rims=[0xffdf83,0xf0c4ff,0x9ffff0].map(c=>new T.Color(c))
const wrap=x=>x-Math.floor(x)
const power=p=>p.power.reduce((a,b)=>a+b,0)
const point=(out,p)=>out.set(p[0],p[2],-p[1])
const clamp=x=>Math.max(0,Math.min(1,x))

// Absolute display transfer shared with the existing floor renderer.
// Contact emphasis changes vertex colour and alpha only, never path power.
export function airGain(p,contact=false){
 return lightGain(p)*(contact?.88:.64)
}

// Select from accepted paths only. Prefer a local vertical bounce over a
// remote facade. A blocked line of sight is never a reflection candidate.
export function airRoutes(frame,source){
 let direct=null,edge=null,bounce=null,other=null,rank=-1
 for(const item of frame.paths){
  if(item.source!==source)continue
  const p=item.path,w=power(p)
  if(!(w>0&&Number.isFinite(w)))continue
  if(p.kind==='direct')direct=item
  else if(p.kind==='diffraction'){
   if(!edge||w>power(edge.path))edge=item
  }else if(p.kind==='reflection'){
   if(!other||w>power(other.path))other=item
   let priority=-1
   for(const id of p.faces){
    const f=frame.scene.surfaces[id]
    if(!f||Math.abs(f.v[2])<1)continue
    priority=Math.max(priority,frame.present&&id===1?2:id===(frame.present?3:2)?1:0)
   }
   if(priority>=0&&(priority>rank||priority===rank&&w>power(bounce.path))){bounce=item;rank=priority}
  }
 }
 const primary=direct??edge??bounce??other
 return primary?[primary,...(bounce&&bounce!==primary?[bounce]:[])]:[]
}

// The pane coordinates are in metres. Clip each fragment's emitter ray
// against the finite rectangle, including triangles straddling its edges.
const vertexShader=`
 attribute vec4 tint;
 attribute vec3 emitter;
 attribute vec3 highlight;
 uniform vec3 paneOrigin,paneU,paneV,paneN;
 varying vec3 localPoint,localSource,base,edge;
 varying float facing,opacity,mark;
 vec3 pane(vec3 p){
  vec3 d=p-paneOrigin;
  return vec3(dot(d,paneU),dot(d,paneV),dot(d,paneN));
 }
 void main(){
  localPoint=pane(position);
  localSource=pane(emitter);
  base=tint.rgb;edge=highlight;opacity=tint.a;
  mark=dot(normal,normal)<0.5?1.0:0.0;
  facing=dot(normal,normalize(cameraPosition-position));
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
 }`
const fragmentShader=`
 uniform vec2 paneSize;
 varying vec3 localPoint,localSource,base,edge;
 varying float facing,opacity,mark;
 bool inside(vec2 p){return all(greaterThanEqual(p,vec2(0.0)))&&all(lessThanEqual(p,paneSize));}
 void main(){
  if(mark>0.5){
   if(!inside(localPoint.xy))discard;
   gl_FragColor=vec4(base,opacity);
  }else{
   if(paneSize.x>0.0&&localPoint.z*localSource.z<0.0){
    float t=localSource.z/(localSource.z-localPoint.z);
    if(inside(mix(localSource.xy,localPoint.xy,t)))discard;
   }
   float rim=1.0-smoothstep(0.015,0.20,abs(facing));
   gl_FragColor=vec4(mix(base,edge,rim*rim*0.83),opacity*(0.045+0.955*rim));
  }
  #include <colorspace_fragment>
 }`

export function airborneWavefronts(scene){
 const geo=new T.BufferGeometry()
 function attribute(name,size){
  const a=new T.BufferAttribute(new Float32Array(capacity*size),size).setUsage(T.DynamicDrawUsage)
  geo.setAttribute(name,a);return a
 }
 const pos=attribute('position',3),rgba=attribute('tint',4),normals=attribute('normal',3)
 const emitters=attribute('emitter',3),highlights=attribute('highlight',3)
 const attributes=[pos,rgba,normals,emitters,highlights]
 const indices=new T.BufferAttribute(new Uint16Array(3*(layers*columns*rows*6+(layers+1)*steps*12)),1).setUsage(T.DynamicDrawUsage)
 geo.setIndex(indices);geo.setDrawRange(0,0)
 const o=new T.Vector3(),u=new T.Vector3(),v=new T.Vector3(),n=new T.Vector3(),size=new T.Vector2()
 const uniforms={paneOrigin:{value:o},paneU:{value:u},paneV:{value:v},paneN:{value:n},paneSize:{value:size}}
 const mat=new T.ShaderMaterial({uniforms,vertexShader,fragmentShader,transparent:true,depthTest:true,depthWrite:false,side:T.DoubleSide,toneMapped:false})
 mat.forceSinglePass=true
 const mesh=new T.Mesh(geo,mat)
 mesh.name='airborne-wavefronts';mesh.renderOrder=5;mesh.frustumCulled=false;mesh.visible=false
 scene.add(mesh)
 const start=new T.Vector3(),delta=new T.Vector3(),q=new T.Vector3(),normal=new T.Vector3(),color=new T.Color()
 const counts=[0,0,0],contacts=[0,0,0],intersections=[0,0,0]
 const angle=Array.from({length:columns+1},(_,i)=>[Math.cos(i*2*Math.PI/columns),Math.sin(i*2*Math.PI/columns)])
 const elevation=Array.from({length:rows+1},(_,i)=>[Math.cos(i*Math.PI/(2*rows)),Math.sin(i*Math.PI/(2*rows))])
 let count=0,indexCount=0,draws=0,disposed=false
 mesh.onAfterRender=()=>{draws++}
 function prepare(frame){
  size.set(0,0)
  if(!frame.present)return
  const s=frame.scene.surfaces[1]
  point(o,s.origin);point(u,s.u);point(v,s.v)
  size.set(u.length(),v.length());u.normalize();v.normalize();n.crossVectors(u,v).normalize()
 }
 function vertex(source,alpha,c){
  const k=count++,edge=rims[source]
  pos.setXYZ(k,q.x,q.y,q.z);normals.setXYZ(k,normal.x,normal.y,normal.z)
  emitters.setXYZ(k,start.x,start.y,start.z);highlights.setXYZ(k,edge.r,edge.g,edge.b)
  rgba.setXYZW(k,c.r,c.g,c.b,alpha)
 }
 function quad(k,stride){
  const a=indices.array
  a[indexCount++]=k;a[indexCount++]=k+1;a[indexCount++]=k+stride
  a[indexCount++]=k+1;a[indexCount++]=k+stride+1;a[indexCount++]=k+stride
 }
 // A face-local ellipse. Clip its width as well as its centreline to the pane.
 function mark(source,x,y,rx,ry,side,alpha,reflection){
  if(alpha<=.002||rx<.015||ry<.015)return
  const base=count,before=indexCount,width=reflection?.065:.047
  normal.set(0,0,0)
  let previousX,previousY
  for(let i=0;i<=steps;i++){
   const a=i*Math.PI*(reflection?2:1)/steps,dx=Math.cos(a),dy=Math.sin(a)
   const px=x+rx*dx,py=y+ry*dy
   for(let j=-1;j<=1;j++){
    q.copy(o).addScaledVector(u,px+j*width*dx).addScaledVector(v,py+j*width*dy).addScaledVector(n,side*.031)
    color.copy(colors[source]).lerp(rims[source],j===0?.78:.15)
    vertex(source,j===0?alpha:0,color)
   }
   if(i&&Math.max(previousX,px)>=0&&Math.min(previousX,px)<=size.x&&Math.max(previousY,py)>=0&&Math.min(previousY,py)<=size.y){
    const k=base+(i-1)*3;quad(k,3);quad(k+1,3)
   }
   previousX=px;previousY=py
  }
  if(indexCount===before){count=base;return}
  if(reflection)contacts[source]++
  else intersections[source]++
 }
 function dome(source,r,h,gain,p){
  const base=count
  for(let j=0;j<=rows;j++){
   const [horizontal,vertical]=elevation[j]
   for(let i=0;i<=columns;i++){
    const [x,z]=angle[i]
    q.set(start.x+r*horizontal*x,start.y+h*vertical,start.z+r*horizontal*z)
    normal.set(horizontal*x/r,vertical/h,horizontal*z/r).normalize()
    vertex(source,gain,colors[source])
    if(i<columns&&j<rows)quad(base+j*(columns+1)+i,columns+1)
   }
  }
  counts[source]++
  if(!size.x)return
  // Editable glass is vertical. Its intersection with the upper ellipsoid
  // has horizontal semi-axis sqrt(r²-d²) and vertical semi-axis h/r times it.
  delta.subVectors(start,o)
  const d=delta.dot(n)
  if(Math.abs(d)>=r)return
  const radius=Math.sqrt(r*r-d*d)
  mark(source,delta.dot(u),delta.dot(v),radius,h*radius/r,d<0?-1:1,airGain(p,true),false)
 }
 function route(frame,source,routes,clock){
  const path=routes[0].path,p=power(path),gain=airGain(p)
  if(gain<=.002)return
  point(start,frame.scene.sources[source].at)
  const reach=source===0?10.4:source===1?7.6:6.4
  const crown=source===0?3.28:source===1?2.85:2.45
  for(let i=0;i<layers;i++){
   const phase=wrap(clock+i/layers),r=.35+reach*phase
   const h=Math.min(Math.max(.2,crown-start.y),r*.58)
   const fade=clamp(Math.min(phase*12,(1-phase)*10))
   if(gain*fade>.002)dome(source,r,h,gain*fade,p*1)
  }
  if(!size.x)return
  for(const item of routes){
   const bounce=item.path
   if(bounce.kind!=='reflection')continue
   const i=bounce.faces.indexOf(1)
   if(i<0)continue
   point(q,bounce.points[i+1]);delta.subVectors(q,o)
   const x=delta.dot(u),y=delta.dot(v)
   if(x<0||x>size.x||y<0||y>size.y||Math.abs(delta.dot(n))>1e-5)continue
   const side=point(q,bounce.points[i]).sub(o).dot(n)<0?-1:1
   const phase=wrap(clock-bounce.delay*2),radius=.12+phase*1.35
   mark(source,x,y,radius,radius*.68,side,airGain(power(bounce),true)*(1-.55*phase),true)
   break
  }
 }
 function update(frame,visible,time,frozen){
  if(disposed)throw Error('Disposed airborne renderer')
  count=indexCount=draws=0;counts.fill(0);contacts.fill(0);intersections.fill(0)
  mesh.visible=false;geo.setDrawRange(0,0)
  if(!frame)return
  prepare(frame)
  const clock=frozen?.38:time*.22+.16
  for(let source=0;source<3;source++){
   if(!visible[source]||frame.introCafe&&source===2)continue
   const routes=airRoutes(frame,source)
   if(routes.length)route(frame,source,routes,clock)
  }
  if(!indexCount)return
  geo.setDrawRange(0,indexCount)
  for(const a of attributes){
   a.clearUpdateRanges();a.addUpdateRange(0,count*a.itemSize);a.needsUpdate=true
  }
  indices.clearUpdateRanges();indices.addUpdateRange(0,indexCount);indices.needsUpdate=true
  mesh.visible=true
 }
 function evidence(){return {draws,crests:counts.slice(),reflectionCrests:contacts.slice(),glassIntersections:intersections.slice()}}
 function dispose(){
  if(disposed)return
  update(null);disposed=true;scene.remove(mesh);geo.dispose();mat.dispose()
 }
 return {update,evidence,dispose}
}
