import * as T from 'three'
import {palette,thresholds,band,point,contours,mapBounds,mapPixel,labelFits,labelClear,grids} from './map-math.js'
import {eachWorldBox} from './static-batch.js'

const elevation=.145

// Project each visible object's conservative world bounds from the actual
// overview camera onto the map. Reject the entire padded glyph rectangle.
function projectedObstacles(scene,camera,plane,grid){
 const boxes=[],box=new T.Box3(),eye=new T.Vector3()
 camera.getWorldPosition(eye)
 const {left,top,width,height}=mapBounds(grid)
 scene.traverseVisible(object=>{
  if(object===plane||(!object.isMesh&&!object.isLine)||!object.layers.test(camera.layers))return
  const materials=Array.isArray(object.material)?object.material:[object.material]
  if(!materials.some(m=>m?.visible&&m.opacity>0&&(m.depthWrite||m.colorWrite)))return
  let parent=object
  while(parent.parent&&parent.parent!==scene)parent=parent.parent
  const tram=parent.isGroup&&parent.position.x===-8&&parent.position.y===0
  eachWorldBox(object,box,b=>{
   if(b.isEmpty()||b.max.y<=elevation||b.min.y>=eye.y)return
   // Reserve the moving tram's full authored travel on every map revision.
   if(tram){
    b.min.z-=parent.position.z+14;b.max.z+=14-parent.position.z
   }
   let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity
   for(const y of [Math.max(elevation,b.min.y),Math.min(eye.y-.0001,b.max.y)]){
    const t=(eye.y-elevation)/(eye.y-y)
    for(const x of [b.min.x,b.max.x])for(const z of [b.min.z,b.max.z]){
     const u=eye.x+(x-eye.x)*t-left,v=top+eye.z+(z-eye.z)*t
     x0=Math.min(x0,u);x1=Math.max(x1,u);y0=Math.min(y0,v);y1=Math.max(y1,v)
    }
   }
   if(x1>=0&&y1>=0&&x0<=width&&y0<=height)boxes.push([x0,y0,x1,y1])
  })
 })
 return boxes
}

// Texture top is acoustic north, which is negative world Z after the X rotation.
// Each stage owns a fixed-size canvas and texture. No resize on a new revision.
function target(grid,scale,preview){
 const {width,height}=mapBounds(grid)
 const surface=document.createElement('canvas')
 surface.width=width*scale;surface.height=height*scale
 const c=surface.getContext('2d')
 if(!c)throw Error('Map texture unavailable')
 const texture=new T.CanvasTexture(surface)
 texture.colorSpace=T.SRGBColorSpace
 texture.anisotropy=preview?1:4
 if(preview){texture.generateMipmaps=false;texture.minFilter=T.LinearFilter}
 return {surface,c,texture,scale,token:''}
}
export function terrainMap(scene){
 const full=target(grids.full,96,false)
 let coarse=null
 const material=new T.MeshBasicMaterial({map:full.texture,transparent:true,depthTest:true,depthWrite:false,fog:false,toneMapped:false})
 const plane=new T.Mesh(new T.PlaneGeometry(1,1),material)
 plane.rotation.x=-Math.PI/2
 plane.renderOrder=-10
 plane.visible=false
 scene.add(plane)
 let pending=null
 function raster({grid,values},occluders,destination){
  const {surface,c,texture,scale}=destination
  const {width,height}=mapBounds(grid)
  c.clearRect(0,0,surface.width,surface.height)
  const pixel=p=>mapPixel(grid,...p,scale)
  const side=grid.step*scale
  c.globalAlpha=.46
  for(let i=0;i<values.length;i++){
   const [x,y]=pixel(point(grid,i))
   c.fillStyle=palette[band(values[i])]
   c.fillRect(x-side/2,y-side/2,side,side)
  }
  c.globalAlpha=1;c.lineCap='round';c.lineJoin='round'
  const lines=contours(grid,values)
  const labels=[],used=[[-grid.x0,grid.y0+height]]
  c.textAlign='center';c.textBaseline='middle'
  c.font='bold '+(.43*scale)+'px system-ui,sans-serif'
  lines.forEach((segments,k)=>{
   c.beginPath()
   for(const [a,b] of segments){c.moveTo(...pixel(a));c.lineTo(...pixel(b))}
   c.setLineDash(k%2?[]:[.13*scale,.075*scale])
   c.strokeStyle='#10292ee6';c.lineWidth=.079*scale;c.stroke()
   c.strokeStyle='#fffdf1';c.lineWidth=.032*scale;c.stroke()
   const candidates=segments.map(([a,b])=>[(a[0]+b[0])/2-grid.x0,grid.y0+height-(a[1]+b[1])/2])
   candidates.sort(([x,y],[a,b])=>Math.hypot(x-width/2,y-height/2)-Math.hypot(a-width/2,b-height/2))
   const metrics=c.measureText(String(thresholds[k]))
   const halfWidth=Math.max(.49,Math.max(metrics.actualBoundingBoxLeft||0,metrics.actualBoundingBoxRight||0)/scale+.09)
   const halfHeight=Math.max(.35,Math.max(metrics.actualBoundingBoxAscent||0,metrics.actualBoundingBoxDescent||0)/scale+.09)
   const candidate=candidates.find(p=>labelFits(p,used,width,height)&&p[0]-halfWidth>=.75&&p[0]+halfWidth<=width-.75&&p[1]-halfHeight>=.75&&p[1]+halfHeight<=height-.75&&labelClear(p,occluders,halfWidth,halfHeight))
   if(candidate){used.push(candidate);labels.push([...candidate,thresholds[k]])}
  })
  c.setLineDash([])
  c.lineWidth=.112*scale;c.strokeStyle='#10292e';c.fillStyle='#fffdf1'
  for(const [x,y,db] of labels){
   c.strokeText(String(db),x*scale,y*scale,.78*scale)
   c.fillText(String(db),x*scale,y*scale,.78*scale)
  }
  const [x,y]=pixel([0,0])
  c.beginPath();c.arc(x,y,.145*scale,0,Math.PI*2);c.fill();c.lineWidth=.055*scale;c.stroke()
  c.beginPath();c.moveTo(x-.075*scale,y);c.lineTo(x+.075*scale,y);c.moveTo(x,y-.075*scale);c.lineTo(x,y+.075*scale);c.stroke()
  c.globalCompositeOperation='destination-in'
  for(const [dx,dy] of [[surface.width,0],[0,surface.height]]){
   const gradient=c.createLinearGradient(0,0,dx,dy),edge=.75*scale/(dx+dy)
   gradient.addColorStop(0,'transparent');gradient.addColorStop(edge,'black')
   gradient.addColorStop(1-edge,'black');gradient.addColorStop(1,'transparent')
   c.fillStyle=gradient;c.fillRect(0,0,surface.width,surface.height)
  }
  c.globalCompositeOperation='source-over'
  texture.needsUpdate=true
 }
 // Three has updated the actual camera and scene matrices at this point.
 plane.onBeforeRender=(_renderer,_scene,camera)=>{
  if(!pending)return
  const {record,destination,token}=pending
  raster(record,projectedObstacles(scene,camera,plane,record.grid),destination)
  destination.token=token;pending=null
 }
 return function apply(record){
  plane.visible=Boolean(record)
  if(!record){pending=null;return}
  // 16 x 18 m at 13 px/m gives 208 x 234 RGBA8 texels (194688 bytes).
  const destination=record.stage==='full'?full:(coarse??=target(grids.coarse,13,true))
  const token=record.revision+'/'+record.stage
  if(material.map!==destination.texture)material.map=destination.texture
  if(destination.token!==token){
   const {width,height,cx,cz}=mapBounds(record.grid)
   plane.position.set(cx,elevation,cz);plane.scale.set(width,height,1)
   pending={record,destination,token}
  }else pending=null
 }
}
