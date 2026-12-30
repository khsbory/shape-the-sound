// Positions in metres. All triples of acoustic values follow Hz order.
export const Hz = [125, 1000, 4000] as const
type Vec = number[]
export type Surface = {origin:Vec, u:Vec, v:Vec, absorption:Vec}
export type Scene = {sources:{at:Vec, levels:Vec}[], listener:Vec, surfaces:Surface[]}
export type Path = {
  kind:'direct'|'reflection'|'diffraction', points:Vec[], faces:number[],
  length:number, delay:number, power:Vec, levels:Vec
}
const c=343, eps=1e-8
const add=(a:Vec,b:Vec,k=1)=>[a[0]+k*b[0],a[1]+k*b[1],a[2]+k*b[2]]
const sub=(a:Vec,b:Vec)=>add(a,b,-1)
const dot=(a:Vec,b:Vec)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const norm=(a:Vec)=>Math.hypot(a[0],a[1],a[2])
const distance=(a:Vec,b:Vec)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])
const unit=(a:Vec)=>{const n=norm(a); return [a[0]/n,a[1]/n,a[2]/n]}
export const displayFloorDb=-300
const db=(power:Vec)=>power.map(v=>v>0?Math.max(displayFloorDb,10*Math.log10(v)):displayFloorDb)
const smooth=(x:number)=>x<=0?0:x>=1?1:x*x*(3-2*x)

function check(ok:unknown){
  if(!ok) throw new RangeError('Invalid acoustic geometry or band data')
}
function triple(a:Vec){
  check(Array.isArray(a) && a.length===3 && Number.isFinite(a[0]) && Number.isFinite(a[1]) && Number.isFinite(a[2]))
}
function material(a:Vec){
  triple(a)
  check(a.every(v=>v>=0 && v<=1))
}

type Edge={start:Vec,axis:Vec,length:number,end:Vec}
function makeEdge(start:Vec,side:Vec):Edge{
  return {start,axis:unit(side),length:norm(side),end:add(start,side)}
}
function projection(p:Vec,o:Vec,axis:Vec){
  return (p[0]-o[0])*axis[0]+(p[1]-o[1])*axis[1]+(p[2]-o[2])*axis[2]
}
function prepare(s:Surface,id:number){
  const {origin,u,v,absorption}=s
  ;[origin,u,v].forEach(triple)
  material(absorption)
  const width=norm(u),heightV=norm(v),xAxis=unit(u),yAxis=unit(v)
  check(width>eps && heightV>eps && Math.abs(dot(xAxis,yAxis))<1e-10)
  const n=unit([u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]])
  const planeOffset=dot(origin,n)
  const lo=origin.map((x,i)=>x+Math.min(0,u[i])+Math.min(0,v[i])-eps)
  const hi=origin.map((x,i)=>x+Math.max(0,u[i])+Math.max(0,v[i])+eps)
  const uu=dot(u,u),vv=dot(v,v)
  const ax=u.map(x=>x/uu),ay=v.map(x=>x/vv)
  const edges=[makeEdge(origin,u),makeEdge(origin,v),makeEdge(add(origin,u),v),makeEdge(add(origin,v),u)]
  return {id,origin,n,planeOffset,lo,hi,xAxis,yAxis,width,heightV,ax,ay,
    axNorm:norm(ax),ayNorm:norm(ay),horizontal:Math.abs(n[2])>1-eps,absorption,edges}
}
type Face=ReturnType<typeof prepare>
const height=(f:Face,p:Vec)=>dot(p,f.n)-f.planeOffset
const mirror=(f:Face,p:Vec)=>add(p,f.n,-2*height(f,p))
function overlaps(f:Face,a:Vec,b:Vec,pad:number){
  const l=f.lo,h=f.hi
  return !(Math.max(a[0],b[0])<l[0]-pad || Math.min(a[0],b[0])>h[0]+pad ||
    Math.max(a[1],b[1])<l[1]-pad || Math.min(a[1],b[1])>h[1]+pad ||
    Math.max(a[2],b[2])<l[2]-pad || Math.min(a[2],b[2])>h[2]+pad)
}
function contains(f:Face,p:Vec,margin=eps){
  return Math.abs(height(f,p))<=eps &&
    Math.abs(projection(p,f.origin,f.ax)-.5)<=.5+margin &&
    Math.abs(projection(p,f.origin,f.ay)-.5)<=.5+margin
}
function aperture(f:Face,p:Vec){
  return Math.min((.5-Math.abs(projection(p,f.origin,f.ax)-.5))/f.axNorm,
    (.5-Math.abs(projection(p,f.origin,f.ay)-.5))/f.ayNorm)
}
function intersection(f:Face,a:Vec,b:Vec,ha:number,hb:number){
  const den=ha-hb
  if(Math.abs(den)<eps)return -1
  const t=ha/den
  if(t<=eps || t>=1-eps)return -1
  const o=f.origin,x=a[0]+t*(b[0]-a[0])-o[0],y=a[1]+t*(b[1]-a[1])-o[1],z=a[2]+t*(b[2]-a[2])-o[2]
  const u=f.ax,v=f.ay
  return Math.abs(x*u[0]+y*u[1]+z*u[2]-.5)<=.5+eps &&
    Math.abs(x*v[0]+y*v[1]+z*v[2]-.5)<=.5+eps?t:-1
}
function hit(f:Face,a:Vec,b:Vec){
  if(!overlaps(f,a,b,0))return null
  const t=intersection(f,a,b,height(f,a),height(f,b))
  return t<0?null:[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])]
}

// Exact segment-to-rectangle distance in the orthonormal face frame.
function clearance2(h:number,dh:number,x:number,dx:number,y:number,dy:number,w:number,v:number){
  let x0=1,x1=1,y0=1,y1=1
  if(Math.abs(dx)>eps){
    const a=-x/dx,b=(w-x)/dx
    const low=Math.min(a,b),high=Math.max(a,b)
    if(low>0 && low<1){x0=low;if(high<1)x1=high}
    else if(high>0 && high<1)x0=high
  }
  if(Math.abs(dy)>eps){
    const a=-y/dy,b=(v-y)/dy
    const low=Math.min(a,b),high=Math.max(a,b)
    if(low>0 && low<1){y0=low;if(high<1)y1=high}
    else if(high>0 && high<1)y0=high
  }
  let left=0,best=Infinity
  const hh=dh*dh,hd=h*dh
  for(;;){
    const right=Math.min(x0,y0),mid=(left+right)/2
    let aa=hh,ab=hd
    const qx=x+mid*dx,qy=y+mid*dy
    if(qx<0 || qx>w){aa+=dx*dx;ab+=dx*(x-(qx<0?0:w))}
    if(qy<0 || qy>v){aa+=dy*dy;ab+=dy*(y-(qy<0?0:v))}
    const t=aa>0?Math.max(left,Math.min(right,-ab/aa)):mid
    const z=h+t*dh,tx=x+t*dx,ty=y+t*dy
    const ex=Math.max(0,-tx,tx-w),ey=Math.max(0,-ty,ty-v)
    const square=z*z+ex*ex+ey*ey
    if(square<best)best=square
    if(best===0 || right===1)return best
    if(x0===right){x0=x1;x1=1}
    if(y0===right){y0=y1;y1=1}
    left=right
  }
}
function radii(d:number,secondary:boolean,out:Vec){
  for(let k=0;k<3;k++){
    const r=Math.sqrt(c/Hz[k]*d/4)
    out[k]=secondary?Math.min(1,2*r):r
  }
  return out
}
function gapWithin(f:Face,a:Vec,b:Vec,ha:number,hb:number,reach:number){
  const same=ha*hb
  if(f.horizontal && same>=0)return Infinity
  const hz=same>0?Math.min(Math.abs(ha),Math.abs(hb)):0
  if(hz>=reach)return Infinity
  const o=f.origin,u=f.xAxis,v=f.yAxis
  const px=a[0]-o[0],py=a[1]-o[1],pz=a[2]-o[2]
  const sx=b[0]-a[0],sy=b[1]-a[1],sz=b[2]-a[2]
  const x=px*u[0]+py*u[1]+pz*u[2],dx=sx*u[0]+sy*u[1]+sz*u[2]
  const w=f.width,q=x+dx
  const ex=Math.max(0,-Math.max(x,q),Math.min(x,q)-w)
  if(ex>reach)return Infinity
  const y=py*v[1]+px*v[0]+pz*v[2],dy=sx*v[0]+sy*v[1]+sz*v[2]
  const vlen=f.heightV,r=y+dy
  const ey=Math.max(0,-Math.max(y,r),Math.min(y,r)-vlen)
  if(hz*hz+ex*ex+ey*ey>reach*reach)return Infinity
  const dh=hb-ha
  if(dh!==0){
    const t=-ha/dh
    if(t>=0 && t<=1){
      const tx=x+t*dx,ty=y+t*dy
      if(tx>=0 && tx<=w && ty>=0 && ty<=vlen)return 0
    }
  }
  const gap=Math.sqrt(clearance2(ha,dh,x,dx,y,dy,w,vlen))
  return gap<reach?gap:Infinity
}
function fringeGap(f:Face,a:Vec,b:Vec,reach:number){
  return overlaps(f,a,b,reach)?gapWithin(f,a,b,height(f,a),height(f,b),reach):Infinity
}
const shade=(gap:number,r:number)=>smooth(1-gap/r)

function incidenceCosine(f:Face,lateral:Vec,prev:Vec,p:Vec,next:Vec){
  const normal=Math.abs(projection(prev,p,f.n)),tangent=projection(prev,p,lateral)
  // Test both legs against a few rounding units at the bounce, in either order.
  const resolution=4*Number.EPSILON*Math.max(Math.abs(p[0]),Math.abs(p[1]),
    Math.abs(p[2])*Math.max(Math.abs(f.n[2]),Math.abs(lateral[2])))
  if(Math.max(normal,Math.abs(tangent))>resolution &&
    Math.max(Math.abs(projection(next,p,f.n)),Math.abs(projection(next,p,lateral)))>resolution)
    return normal/Math.hypot(normal,tangent)

  // Unfold across the plane without subtracting the rounded bounce. If even
  // the full span is unresolved, retain the unprojected aperture.
  const across=Math.abs(projection(prev,f.origin,f.n))+Math.abs(projection(next,f.origin,f.n))
  const full=Math.hypot(across,projection(next,prev,lateral))
  return full>resolution?across/full:1
}

// A vertical reflector's stationary point can move rapidly across its rim.
// Use unfolded distances for the lateral Fresnel footprint and the original
// adjacent-leg aperture for the other dimension. All gains are power gains.
function reflectionWindow(f:Face,p:Vec,prev:Vec,next:Vec,before:number,after:number,a:number,b:number,out:Vec){
  const lateralX=Math.abs(f.xAxis[2])<eps && Math.abs(f.yAxis[2])>1-eps
  const lateralY=Math.abs(f.yAxis[2])<eps && Math.abs(f.xAxis[2])>1-eps
  const vertical=lateralX || lateralY
  let side=Infinity,half=Infinity,other=aperture(f,p)
  if(vertical){
    const x=projection(p,f.origin,f.xAxis),y=projection(p,f.origin,f.yAxis)
    const dx=Math.min(x,f.width-x),dy=Math.min(y,f.heightV-y)
    // Minimizing over height on a vertical edge, the second-order excess
    // length is (side * cos(horizontal incidence))^2 / (2 * reduced).
    // Project the available aperture into the Fresnel cross-section.
    side=(lateralX?dx:dy)*incidenceCosine(f,lateralX?f.xAxis:f.yAxis,prev,p,next)
    other=lateralX?dy:dx
    half=(lateralX?f.width:f.heightV)/2
  }
  const reduced=before*after/(before+after)
  for(let k=0;k<3;k++){
    const wavelength=c/Hz[k]
    const radius=Math.sqrt(wavelength*a*b/(a+b))
    let gain=smooth(other/Math.min(.5,radius))
    if(vertical){
      const footprint=Math.min(half,2,3*Math.sqrt(wavelength*reduced))
      const t=smooth(side/footprint)
      gain*=t*t*t
    }
    out[k]*=gain
  }
}
function reflectionSupport(f:Face,p:Vec,prev:Vec,next:Vec,before:number,after:number,a:number,b:number,first:boolean,last:boolean,out:Vec){
  reflectionWindow(f,p,prev,next,before,after,a,b,out)
  if(!f.horizontal){
    const terminal=Math.min(first?a:Infinity,last?b:Infinity)
    if(terminal<.5){
      const t=smooth(terminal/.5)
      for(let k=0;k<3;k++)out[k]*=t*t*t
    }
  }
}

// Clip the finite edge against the finite sheet. A point contact has no span.
function joinedSpan(g:Face,e:Edge){
  if(Math.abs(height(g,e.start))>eps || Math.abs(height(g,e.end))>eps)return null
  let lo=0,hi=e.length
  for(let i=0;i<2;i++){
    const axis=i===0?g.xAxis:g.yAxis,width=i===0?g.width:g.heightV
    const x=projection(e.start,g.origin,axis),d=dot(e.axis,axis)
    if(Math.abs(d)<1e-12){
      if(x< -eps || x>width+eps)return null
    }else{
      const a=-x/d,b=(width-x)/d
      lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b))
    }
  }
  return hi-lo>eps?[lo-eps,hi+eps]:null
}
type Join={edge:Edge,lo:number,hi:number,sheet:Face}
function joinsFor(f:Face,faces:Face[]){
  const joins:Join[]=[]
  for(const g of faces){
    if(g===f || Math.abs(dot(f.n,g.n))>eps)continue
    for(const edge of f.edges){
      const span=joinedSpan(g,edge)
      if(span)joins.push({edge,lo:span[0],hi:span[1],sheet:g})
    }
  }
  return joins
}
function exposed(f:Face,p:Vec,faces:Face[],joins:(Join[]|undefined)[]){
  for(let i=0;i<faces.length;i++){
    const g=faces[i]
    if(g!==f && contains(g,p,-eps))return false
  }
  const spans=joins[f.id]??(joins[f.id]=joinsFor(f,faces))
  for(let i=0;i<spans.length;i++){
    const {edge,lo,hi}=spans[i],o=edge.start,u=edge.axis
    const x=p[0]-o[0],y=p[1]-o[1],z=p[2]-o[2]
    const t=x*u[0]+y*u[1]+z*u[2]
    if(t>=lo && t<=hi && t>=-eps && t<=edge.length+eps &&
      Math.hypot(x-t*u[0],y-t*u[1],z-t*u[2])<=eps)return false
  }
  return true
}

// Only a positive-length join truncates an edge. Measure the remaining
// exposed distance along the incident edge to that join. A nearby sheet
// touching a single corner cannot extinguish an otherwise exposed bend.
function edgeSupport(f:Face,p:Vec,spans:Join[]|undefined,a:number,b:number,out:Vec){
  if(f.horizontal || !spans?.length)return
  let gap=Infinity
  for(const {edge,lo,hi,sheet} of spans){
    if(!sheet.horizontal)continue
    const t=projection(p,edge.start,edge.axis)
    if(t< -eps || t>edge.length+eps)continue
    const q=add(edge.start,edge.axis,t)
    if(distance(p,q)>eps)continue
    gap=Math.min(gap,Math.max(0,lo-t,t-hi))
  }
  if(gap>=1)return
  const reduced=a*b/(a+b)
  for(let k=0;k<3;k++)out[k]*=smooth(gap/Math.min(1,2*Math.sqrt(c/Hz[k]*reduced)))
}

function detour(a:Vec,b:Vec,e:Edge,out:Vec){
  const o=e.start,u=e.axis
  const ax=a[0]-o[0],ay=a[1]-o[1],az=a[2]-o[2]
  const bx=b[0]-o[0],by=b[1]-o[1],bz=b[2]-o[2]
  const sa=ax*u[0]+ay*u[1]+az*u[2],sb=bx*u[0]+by*u[1]+bz*u[2]
  const ra=Math.hypot(ax-sa*u[0],ay-sa*u[1],az-sa*u[2])
  const rb=Math.hypot(bx-sb*u[0],by-sb*u[1],bz-sb*u[2])
  const t=Math.max(0,Math.min(e.length,ra+rb>eps?(sa*rb+sb*ra)/(ra+rb):sa))
  out[0]=o[0]+t*u[0];out[1]=o[1]+t*u[1];out[2]=o[2]+t*u[2]
  return out
}

const cache=new Map<string,Face>()
function prepared(s:Surface,id:number){
  const key=id+'|'+[s.origin,s.u,s.v,s.absorption].map(a=>{
    triple(a)
    return a.join()
  }).join('|')
  let face=cache.get(key)
  if(!face){
    face=prepare({origin:s.origin.slice(),u:s.u.slice(),v:s.v.slice(),absorption:s.absorption.slice()},id)
    if(cache.size>=128)cache.delete(cache.keys().next().value!)
    cache.set(key,face)
  }
  return face
}

// Independent inspection of an accepted direct or specular path. Shared
// geometric primitives keep the diagnostic's material and aperture gains
// synchronized with solve. No diagnostic allocation occurs in solve.
export function explainPath(scene:Scene,source:number,path:Path){
  check(path.kind==='direct'||path.kind==='reflection')
  const faces=scene.surfaces.map(prepared),points=path.points
  const walls=path.faces.map(id=>faces[id]),direct=path.kind==='direct'
  const emitted=scene.sources[source].levels.map(x=>10**(x/10))
  const lengths=points.slice(1).map((p,i)=>distance(points[i],p))
  const length=lengths.reduce((a,b)=>a+b,0)
  const fringe=[1,1,1],materialGain=[1,1,1],apertureGain=[1,1,1]
  const legs=lengths.map((d,j)=>{
    const a=points[j],b=points[j+1],zone=radii(d,!direct,[0,0,0])
    const screens=faces.map(f=>{
      const own=f===walls[j-1]||f===walls[j]
      const ha=height(f,a),hb=height(f,b)
      const crossing=overlaps(f,a,b,0)?intersection(f,a,b,ha,hb):-1
      const x=projection(a,f.origin,f.xAxis),y=projection(a,f.origin,f.yAxis)
      const dx=projection(b,a,f.xAxis),dy=projection(b,a,f.yAxis)
      const clearance=Math.sqrt(clearance2(ha,hb-ha,x,dx,y,dy,f.width,f.heightV))
      const gap=own?Infinity:fringeGap(f,a,b,zone[0])
      const loss=zone.map(r=>own?0:crossing>=0?1:shade(gap,r))
      for(let k=0;k<3;k++)fringe[k]=direct?Math.min(fringe[k],1-loss[k]):fringe[k]*(1-loss[k])
      return {id:f.id,own,clearance,intersection:crossing<0?null:crossing,
        sameSideHorizontal:f.horizontal&&ha*hb>=0,fringeGap:Number.isFinite(gap)?gap:null,loss}
    })
    return {from:a,to:b,length:d,radii:zone,screens}
  })
  let before=0
  const bounces=walls.map((f,j)=>{
    const a=lengths[j],b=lengths[j+1],gain=[1,1,1]
    before+=a
    reflectionSupport(f,points[j+1],points[j],points[j+2],before,length-before,a,b,j===0,j===walls.length-1,gain)
    for(let k=0;k<3;k++){
      apertureGain[k]*=gain[k]
      materialGain[k]*=1-f.absorption[k]
    }
    return {id:f.id,point:points[j+1],opening:aperture(f,points[j+1]),absorption:f.absorption,apertureGain:gain}
  })
  const spreading=1/(length*length)
  const reconstructed=emitted.map((v,k)=>v*spreading*materialGain[k]*apertureGain[k]*fringe[k])
  return {emitted,length,spreading,fringe,materialGain,apertureGain,legs,bounces,reconstructed}
}

export function solve({sources,listener,surfaces}:Scene){
  triple(listener)
  check(Array.isArray(surfaces) && Array.isArray(sources))
  const faces=surfaces.map(prepared)
  const joins:(Join[]|undefined)[]=new Array(faces.length)
  return sources.map(({at,levels})=>{
    triple(at)
    triple(levels)
    const direct=distance(at,listener)
    check(direct>eps)
    const emitted=levels.map(v=>10**(v/10))
    check(emitted.every(v=>Number.isFinite(v) && v>0))
    const paths:Path[]=[],power=[0,0,0]
    const seen=new Set<string>()
    const zone=[0,0,0],transmission=[1,1,1],distances=[0,0,0,0]
    type Extension={walls:Face[],weight:Vec}
    const pairs=new Map<number,Extension>()
    function extend(first:Face,second:Face,w:Vec,gap:number,r:Vec){
      const key=first.id*faces.length+second.id
      let pair=pairs.get(key)
      if(!pair){
        pair={walls:[first,second],weight:[0,0,0]}
        pairs.set(key,pair)
      }
      for(let k=0;k<3;k++)pair.weight[k]=Math.max(pair.weight[k],w[k]*shade(gap,r[k]))
    }
    function scanLeg(a:Vec,b:Vec,d:number,from:Face|undefined,to:Face|undefined,
      discover:Face|undefined,w:Vec|undefined){
      const r=radii(d,true,zone),reach=r[0]
      let clear=true
      for(let i=0;i<faces.length;i++){
        const f=faces[i],own=f===from || f===to
        if(!overlaps(f,a,b,own?0:reach))continue
        const ha=height(f,a),hb=height(f,b)
        if((ha<=0 && hb>=0 || ha>=0 && hb<=0) && (own || overlaps(f,a,b,0)) &&
          intersection(f,a,b,ha,hb)>=0){
          if(!discover)return false
          clear=false
        }
        if(own)continue
        const gap=gapWithin(f,a,b,ha,hb,reach)
        if(gap===Infinity)continue
        if(discover && w){
          if(to===discover)extend(f,discover,w,gap,r)
          else extend(discover,f,w,gap,r)
        }
        if(clear){
          transmission[0]*=1-shade(gap,r[0])
          transmission[1]*=1-shade(gap,r[1])
          transmission[2]*=1-shade(gap,r[2])
          if(transmission[0]===0 && transmission[1]===0 && transmission[2]===0){
            if(!discover)return false
            clear=false
          }
        }
      }
      return clear
    }
    function record(kind:Path['kind'],points:Vec[],walls:Face[],weight?:Vec,discover?:Face){
      if(weight && !discover && !(weight[0]>0 || weight[1]>0 || weight[2]>0))return
      const count=walls.length
      if(kind==='reflection'){
        for(let j=0;j<count;j++){
          for(let i=0;i<faces.length;i++){
            const f=faces[i]
            if(f!==walls[j] && contains(f,points[j+1]) &&
              height(f,points[j])*height(f,points[j+2])<0)return
          }
        }
      }
      transmission[0]=transmission[1]=transmission[2]=1
      let length=0,valid=true
      for(let j=0;j<=count;j++){
        const a=points[j],b=points[j+1],d=kind==='direct'?direct:distance(a,b)
        if(d<=eps)return
        distances[j]=d
        if(kind!=='direct' && !scanLeg(a,b,d,j>0?walls[j-1]:undefined,walls[j],discover,weight)){
          if(!discover)return
          valid=false
        }
        length+=d
      }
      if(!valid)return
      if(kind==='diffraction'){
        let previous=direct
        for(let j=0;j<count;j++){
          const next=j+1===count?distances[j+1]:distance(points[j+1],listener)
          const extra=Math.max(0,distances[j]+next-previous)
          for(let k=0;k<3;k++)transmission[k]/=3+40*extra*Hz[k]/c
          edgeSupport(walls[j],points[j+1],joins[walls[j].id],distances[j],distances[j+1],transmission)
          previous=next
        }
      }else if(kind==='reflection'){
        for(let k=0;k<3;k++){
          let gain=1
          for(let j=0;j<count;j++)gain*=1-walls[j].absorption[k]
          transmission[k]*=gain
        }
        let before=0
        for(let j=0;j<count;j++){
          const a=distances[j],b=distances[j+1]
          before+=a
          reflectionSupport(walls[j],points[j+1],points[j],points[j+2],before,length-before,a,b,j===0,j===count-1,transmission)
        }
      }
      const bands=[0,0,0]
      for(let k=0;k<3;k++)bands[k]=emitted[k]*transmission[k]*(weight?.[k]??1)/(length*length)
      if(!(bands[0]>0 || bands[1]>0 || bands[2]>0))return
      let key:string=kind
      for(let j=1;j<=count;j++){
        const p=points[j]
        key+='|'+Math.round(p[0]/eps)+','+Math.round(p[1]/eps)+','+Math.round(p[2]/eps)
      }
      if(seen.has(key))return
      seen.add(key)
      for(let k=0;k<3;k++)power[k]+=bands[k]
      paths.push({kind,points,faces:walls.map(f=>f.id),length,delay:length/c,power:bands,levels:db(bands)})
    }
    const screens:{f:Face,w:Vec,d:number}[]=[],shadow=[0,0,0]
    const directZone=radii(direct,false,[0,0,0])
    for(const f of faces){
      if(!overlaps(f,at,listener,directZone[0]))continue
      const ha=height(f,at),hb=height(f,listener)
      const t=overlaps(f,at,listener,0)?intersection(f,at,listener,ha,hb):-1
      let w:Vec,d=Infinity
      if(t>=0){
        w=[1,1,1]
        const p=[at[0]+t*(listener[0]-at[0]),at[1]+t*(listener[1]-at[1]),at[2]+t*(listener[2]-at[2])]
        d=distance(p,at)
      }else{
        const gap=gapWithin(f,at,listener,ha,hb,directZone[0])
        if(gap===Infinity)continue
        w=[shade(gap,directZone[0]),shade(gap,directZone[1]),shade(gap,directZone[2])]
      }
      screens.push({f,w,d})
      for(let k=0;k<3;k++)shadow[k]=Math.max(shadow[k],w[k])
    }
    record('direct',[at,listener],[],shadow.map(v=>1-v))
    for(const {f,w} of screens){
      const single=[f]
      for(const edge of f.edges){
        const p=detour(at,listener,edge,[0,0,0])
        if(!exposed(f,p,faces,joins))continue
        if(distance(at,p)<=eps || distance(listener,p)<=eps)continue
        record('diffraction',[at,p,listener],single,w,f)
      }
    }
    let remaining=128
    function search(walls:Face[],weight:Vec){
      const count=walls.length,cost=4**count
      if(remaining<cost || !(weight[0]>0 || weight[1]>0 || weight[2]>0))return
      remaining-=cost
      const edges:Edge[]=new Array(count)
      const initial=walls.map(f=>f.edges.map(e=>detour(at,listener,e,[0,0,0])))
      const participation=[0,0,0]
      for(let candidate=0;candidate<cost;candidate++){
        const points:Vec[]=[at]
        let divisor=cost
        for(let j=0;j<count;j++){
          divisor/=4
          const index=Math.floor(candidate/divisor)%4
          edges[j]=walls[j].edges[index]
          const p=initial[j][index]
          points.push([p[0],p[1],p[2]])
        }
        points.push(listener)
        for(let pass=0;pass<6;pass++){
          for(let j=0;j<count;j++)detour(points[j],points[j+2],edges[j],points[j+1])
        }
        participation[0]=weight[0];participation[1]=weight[1];participation[2]=weight[2]
        let valid=true
        for(let j=0;j<count;j++){
          const a=points[j],b=points[j+2],d=distance(a,b)
          if(d<=eps){valid=false;break}
          const r=radii(d,true,zone),gap=fringeGap(walls[j],a,b,r[0])
          if(gap===Infinity){valid=false;break}
          for(let k=0;k<3;k++)participation[k]*=shade(gap,r[k])
        }
        if(!valid)continue
        for(let j=0;j<count;j++){
          if(!exposed(walls[j],points[j+1],faces,joins)){valid=false;break}
        }
        if(valid)record('diffraction',points,walls,participation)
      }
    }
    const ordered=screens.filter(s=>Number.isFinite(s.d)).sort((a,b)=>a.d-b.d||a.f.id-b.f.id)
    if(ordered.length>=3)search(ordered.slice(0,3).map(s=>s.f),[1,1,1])
    const strength=(p:Extension)=>Math.max(p.weight[0],p.weight[1],p.weight[2])
    for(const pair of [...pairs.values()].sort((a,b)=>strength(b)-strength(a)||
      a.walls[0].id-b.walls[0].id||a.walls[1].id-b.walls[1].id))search(pair.walls,pair.weight)
    for(const f of faces){
      const image=mirror(f,at),p=hit(f,image,listener)
      if(p)record('reflection',[at,p,listener],[f])
      for(const g of faces){
        if(g===f)continue
        const last=hit(g,mirror(g,image),listener)
        if(!last)continue
        const first=hit(f,image,last)
        if(first)record('reflection',[at,first,last,listener],[f,g])
      }
    }
    return {paths,power,levels:db(power)}
  })
}

type Room={size:Vec,source:Vec,listener:Vec,absorption:Vec[]}
// Independent shoebox impulse response. Each mirrored cell has one image.
// Accumulate pressure before squaring to retain coincident arrivals.
export function decay({size,source,listener,absorption}:Room){
  ;[size,source,listener].forEach(triple)
  check(size.every((d,i)=>source[i]>0 && source[i]<d && listener[i]>0 && listener[i]<d))
  check(norm(sub(source,listener))>eps && absorption.length===6)
  absorption.forEach(material)
  const order=45, fs=16000, half=40
  const axes=size.map((d,i)=>Array.from({length:2*order+1},(_,j)=>{
    const k=j-order, n=Math.abs(k)
    const x=d*k+(n%2?d-source[i]:source[i])-listener[i]
    const low=Math.floor(n/2)+(k<0?n%2:0)
    return {square:x*x,n,gain:Hz.map((_,b)=>
      (1-absorption[2*i][b])**(low/2)*(1-absorption[2*i+1][b])**((n-low)/2))}
  }))
  const count=Math.ceil((order+1)*norm(size)*fs)+2*half+2
  const rir=Hz.map(()=>new Float64Array(count))
  const window=Array.from({length:81},(_,j)=>.5-.5*Math.cos(Math.PI*j/half))
  for(const x of axes[0]) for(const y of axes[1]) for(const z of axes[2]){
    if(x.n+y.n+z.n>order) continue
    const distance=Math.sqrt(x.square+y.square+z.square)
    const sample=distance*fs/c, index=Math.round(sample)
    const amplitude=Hz.map((_,i)=>x.gain[i]*y.gain[i]*z.gain[i]/distance)
    for(let j=0;j<window.length;j++){
      const arg=Math.PI*(index+j-half-sample)
      const kernel=window[j]*(arg===0?1:Math.sin(arg)/arg)
      for(let b=0;b<3;b++) rir[b][index+j]+=kernel*amplitude[b]
    }
  }
  return {rt60:rir.map(h=>fitDecay(roomHighpass(h)))}
}

// scipy.signal.iirfilter(2, 2*10/16000, btype='highpass', ftype='butter', output='sos')
export function roomHighpass(h:Float64Array){
  const b=.99722704990447, a1=-1.9944464105419268, a2=.9944617890759538
  const pad=9, last=h.length-1
  check(last>=pad)
  const x=new Float64Array(h.length+2*pad)
  x.set(h,pad)
  for(let j=1;j<=pad;j++){
    x[pad-j]=2*h[0]-h[j]
    x[pad+last+j]=2*h[last]-h[last-j]
  }
  for(const step of [1,-1]){
    const start=step===1?0:x.length-1
    let z1=-b*x[start], z2=b*x[start]
    for(let i=start;i>=0 && i<x.length;i+=step){
      const t=x[i], y=b*t+z1
      z1=-2*b*t-a1*y+z2
      z2=b*t-a2*y
      x[i]=y
    }
  }
  return x.subarray(pad,pad+h.length)
}
function fitDecay(h:Float64Array){
  let sum=0
  for(let i=h.length-1;i>=0;i--) h[i]=sum+=h[i]*h[i]
  if(!(sum>0))return null
  let n=0,sx=0,sy=0,sxx=0,sxy=0
  for(let i=0;i<h.length;i++){
    const y=10*Math.log10(h[i]/sum)
    if(y< -20) break
    if(y> -5) continue
    n++; sx+=i; sy+=y; sxx+=i*i; sxy+=i*y
  }
  const slope=(n*sxy-sx*sy)/(n*sxx-sx*sx)
  return n>=160 && slope<0 ? -60/(16000*slope) : null
}
