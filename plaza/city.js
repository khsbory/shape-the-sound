import {setback} from './engine.js'
import * as T from 'three'

function texture(w,h,paint){
 const canvas=document.createElement('canvas')
 canvas.width=w;canvas.height=h
 paint(canvas.getContext('2d'))
 const t=new T.CanvasTexture(canvas)
 t.colorSpace=T.SRGBColorSpace
 t.anisotropy=8
 return t
}
export function city(scene,foregroundLamp=scene,wind=null){
 let seed=213
 const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 const stone=0xe4ceb0,iron=0x29363b,glass=0x394c54,green=0x154e48,brass=0xdaac55,red=0xb53d28
 const cube=new T.BoxGeometry(),cyl=new T.CylinderGeometry(1,1,1,16)
 const lampCylinder=cyl.clone(),hem=cube.clone()
 const batches=new Map(),mat=new T.MeshStandardMaterial({roughness:.78})
 const wall=new T.BoxGeometry(),pane=new T.BoxGeometry(),lit=new T.BoxGeometry()
 const plaster=texture(256,256,c=>{
  c.fillStyle='#fffaf2';c.fillRect(0,0,256,256)
  for(let i=0;i<12500;i++){
   c.fillStyle=i%7?'#70482613':'#fffefa58'
   c.fillRect(rnd()*256,rnd()*256,1+rnd()*3,1+rnd()*4)
  }
  const shade=c.createLinearGradient(0,0,256,0)
  shade.addColorStop(0,'#54321955');shade.addColorStop(.12,'#54321900')
  shade.addColorStop(.88,'#54321900');shade.addColorStop(1,'#54321955')
  c.fillStyle=shade;c.fillRect(0,0,256,256)
 })
 function glazing(warm){
  return texture(128,256,c=>{
   const sky=c.createLinearGradient(0,0,0,256)
   sky.addColorStop(0,warm?'#985932':'#a7d9f4')
   sky.addColorStop(.56,warm?'#ffdf8e':'#809dad')
   sky.addColorStop(1,warm?'#734127':'#354655')
   c.fillStyle=sky;c.fillRect(0,0,128,256)
   for(let x=0;x<128;x+=32){
    const y=92+x*.38
    c.fillStyle=warm?'#60261933':'#25334399';c.fillRect(x,y,32,180)
    c.fillStyle=warm?'#ffce7777':'#d8d7be77'
    for(let j=0;j<4;j++)c.fillRect(x+7,y+12+36*j,14,21)
   }
   c.fillStyle='#14253466';c.fillRect(0,0,128,14);c.fillRect(0,0,10,256)
  })
 }
 const materials=new Map([[wall,new T.MeshStandardMaterial({map:plaster,bumpMap:plaster,bumpScale:.026})],
  [pane,new T.MeshStandardMaterial({map:glazing(false),roughness:.33})],
  [lit,new T.MeshStandardMaterial({map:glazing(true),emissive:0x7b380d})]])
 const transform=new T.Object3D(),local=new T.Object3D()
 function origin(x=0,z=0,angle=0){
  transform.position.set(x,0,z);transform.rotation.y=angle;transform.updateMatrix()
 }
 function add(g,color,x,y,z,w,h,d,angle=0,tilt=0){
  local.position.set(x,y,z);local.scale.set(w,h,d);local.rotation.set(tilt,0,angle)
  local.updateMatrix()
  if(!batches.has(g))batches.set(g,[])
  batches.get(g).push([local.matrix.clone().premultiply(transform.matrix),new T.Color(color)])
 }
 const box=(...args)=>add(cube,...args)
 const pole=(c,x,y,z,r,h)=>add(cyl,c,x,y,z,r,h,r)
 function sign(word,x,y,z,w,h,bg='#17423c'){
  const map=texture(1024,192,c=>{
   c.fillStyle=bg;c.fillRect(0,0,1024,192)
   c.strokeStyle=c.fillStyle='#ffdf99';c.lineWidth=6;c.strokeRect(10,10,1004,172)
   c.font='bold 116px Georgia,serif';c.textAlign='center';c.fillText(word,512,134,970)
  })
  const mesh=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map}))
  mesh.position.set(x,y,z).applyMatrix4(transform.matrix)
  mesh.rotation.y=transform.rotation.y
  scene.add(mesh)
  return mesh
 }
 function paving(x,width,side){
  const n=side?8:20,rows=side?12:32
  const map=texture(1024,1024,c=>{
   c.fillStyle='#61584e';c.fillRect(0,0,1024,1024)
   for(let j=0;j<rows;j++)for(let i=-1;i<n;i++){
    const a=1024/n,b=1024/rows,l=(i+j%2*.5)*a+1,t=j*b+1
    const v=(side?67:47)+rnd()*13
    c.fillStyle='hsl('+(25+rnd()*15)+' '+(side?21:9)+'% '+v+'%)'
    c.beginPath();c.roundRect(l,t,a-2-rnd(),b-2-rnd(),side?3:4+rnd()*5);c.fill()
    c.fillStyle='#fff5dc50';c.fillRect(l+4,t+1,a-9,1.6)
    c.fillStyle='#312c293d';c.fillRect(l+3,t+b-5,a-7,2)
   }
   for(let i=0;i<83000;i++){
    c.fillStyle=i%2?'#24160e24':'#fff4e527';c.fillRect(rnd()*1024,rnd()*1024,rnd()*3,2)
   }
  })
  map.wrapS=map.wrapT=T.RepeatWrapping;map.repeat.set(width/5,36)
  const m=new T.Mesh(new T.PlaneGeometry(width,180),new T.MeshStandardMaterial({map,bumpMap:map,bumpScale:.063,roughness:1}))
  m.rotation.x=-Math.PI/2;m.position.set(x,side?.12:0,0);m.receiveShadow=true;scene.add(m)
 }
 paving(0,160,false);paving(7.5,25,true);paving(-16,10,true)
 for(const x of [-11,-5])for(let z=-50;z<=50;z++)box(stone,x,.075,z,.27,.15,.987)
 for(const x of [-8.72,-7.28]){
  box(iron,x,.009,0,.19,.02,176);box(0xb7b2aa,x,.027,0,.081,.022,176)
 }
 for(let z=-48;z<50;z+=12){
  pole(iron,-10.85,3,z,.067,6)
  box(iron,-9.25,5.8,z,3.3,.045,.045)
 }
 box(iron,-8,5.64,0,.023,.023,150)
 const paint=[0xc88964,0xe1c49c,0xb5ada0,0xd89a78,0xe6bd7e,0xb5b8aa]
 const shops=[green,0x643a33,0x344256,0x664832]
 function facade(k){
  const floors=2+(k%3),top=4+floors*3.22,shop=shops[k%4]
  add(wall,paint[k%6],0,top/2,-4,9.04,top,8)
  box(shop,0,1.86,.07,8.95,3.7,.16)
  for(const y of [.34,3.67,4,top-.42,top,top+.26])box(stone,0,y,.15,9.07,.19,y===top?.84:.48)
  box(0x594d4a,0,top+.72,-3.8,9,1.22,7.8)
  box(0x985e45,2,top+1.6,-2,.68,1.8,.8)
  for(const x of [-4.19,4.19]){
   box(stone,x,top/2,.13,.44,top,.34)
   for(let y=.4;y<4;y+=.46)box(stone,x,y,.27,.72,.43,.42)
  }
  for(const x of [-2.6,0,2.6]){
   box(iron,x,1.56,.18,2.31,2.91,.12)
   box(x?glass:0x59382a,x,1.4,.26,2.08,2.4,.09)
   for(const dx of [-1.11,0,1.11])box(shop,x+dx,1.6,.32,.095,2.97,.13)
   box(brass,x,2.49,.33,2.29,.052,.14)
   if(k%2&&x)box(shop,x,2.85,.66,2.48,.14,1.12,0,.24)
   if(!x&&k%3)for(let i=-7;i<=7;i++){
    const a=i*Math.PI/15
    box(stone,1.14*Math.sin(a),2.12+1.14*Math.cos(a),.39,.24,.22,.2,-a)
   }
   for(let f=0;f<floors;f++){
    const y=5.54+f*3.22
    box(stone,x,y,.083,1.72,2.47,.24)
    box(iron,x,y,.211,1.49,2.26,.053)
    add(rnd()>.8?lit:pane,0xffffff,x,y,.245,1.31,2.09,.03)
    for(const dx of [-.79,.79])box(stone,x+dx,y,.32,.14,2.32,.34)
    if(k%3===0)box(shop,x,y+1.21,.37,1.94,.2,.52)
    for(const dx of (k%2?[-.67,0,.67]:[-.67,-.23,.23,.67]))box(stone,x+dx,y,.29,.062,2.18,.095)
    for(const dy of [-1.14,.45,1.14])box(stone,x,y+dy,.28,1.61,.083,.12)
    box(stone,x,y-1.24,.33,1.91,.16,.64)
    if((k+f)%3===1){
     for(const dx of [-1,1])box(shop,x+dx*1.19,y,.16,.59,2.24,.19)
    }else if(f===0||!x){
     for(const dy of [-1.1,-.44])box(iron,x,y+dy,.62,1.83,.055,.055)
     for(let i=-5;i<=5;i++)box(iron,x+i*.17,y-.79,.62,.032,.77,.035)
    }
   }
  }
  if(k%2)sign(['LIBRAIRIE','MAISON','FLEURS'][k%3],0,3.41,.48,3.2,.49,'#3c3332')
 }
 for(let i=-5;i<=4;i++){
  origin(-setback(i+8),i*9,Math.PI/2);facade(i+8)
  origin(setback(i+15),i*9,-Math.PI/2);facade(i+15)
 }
 for(let i=-1;i<=1;i++){origin(4.6+i*9,-21);facade(i+6)}
 for(let i=-1;i<=1;i++){origin(-8+i*9,-57);facade(i+10)}
 // Corner coffee pavilion beside the locked listening table
 origin(5.35,2.6)
 box(green,0,1.88,0,4.5,3.56,4)
 for(const side of [0,-Math.PI/2,Math.PI/2,Math.PI]){
  origin(5.35,2.6,side)
  const d=side===0||side===Math.PI?2:2.25
  for(const x of [-1.32,0,1.32]){
   box(0x33271e,x,1.55,d,1.26,2.72,.12)
   box(0x795744,x,1.72,d+.08,1.11,2.04,.08)
   for(const dx of [-.58,0,.58])box(brass,x+dx,1.73,d+.14,.035,2.15,.065)
   box(brass,x,2.27,d+.15,1.18,.06,.08)
   pole(0xffcd72,x,2.01,d+.16,.12,.16)
  }
  sign('CAFÉ   ·   SOLEIL',0,3.4,d+.08,4,.63)
  for(let i=-6;i<=6;i++){
   const color=i%2?0xffe6b7:red
   box(color,i*.34,2.83,d+.59,.34,.068,1.2,0,.34)
   add(hem,color,i*.34,2.52,d+1.14,.34,.24,.06)
  }
 }
 origin()
 box(iron,5.35,3.85,2.6,4.98,.35,4.55)
 box(brass,5.35,3.7,2.6,5,.07,4.58)
 for(const [x,z] of [[0,0],[.3,3.6],[2.9,6.3],[5.6,6.5],[.75,-2.4]]){
  pole(stone,x,.9,z,.49,.075);pole(iron,x,.52,z,.054,.78);pole(iron,x,.17,z,.28,.068)
  pole(red,x+.16,1.02,z,.075,.16)
  for(const s of [-1,1]){
   pole(0xab6033,x+s*.76,.59,z,.245,.08)
   for(const dx of [-.15,.15])for(const dz of [-.14,.14])pole(iron,x+s*.76+dx,.37,z+dz,.022,.51)
   box(0xa5572d,x+s*.98,.87,z,.058,.34,.46)
  }
 }
 // Decorative street furniture outside the editing area.
 for(const x of [1,7]){
  for(let j=-2;j<=2;j++)box(0x965534,x,.6,11+j*.115,2.35,.069,.1)
  for(const y of [.85,1.05])box(0xb36a3a,x,y,11.28,2.35,.16,.065)
  for(const side of [-.91,.91]){
   box(iron,x+side,.61,11.27,.08,1,.08)
   box(iron,x+side,.34,10.8,.08,.48,.08)
   box(iron,x+side,.54,11,.09,.08,.63)
  }
 }
 const leaf=new T.SphereGeometry(1,6,4)
 for(const [x,z] of [[-1,9],[-3.9,-11],[9,7],[10,-12],[-11.8,-5],[-11.8,10]]){
  // Only the six lamp pieces at (-1,9) need separate visibility.
  const lamp=(color,y,r,h)=>add(x===-1&&z===9?lampCylinder:cyl,color,x,y,z,r,h,r)
  lamp(iron,2.1,.058,4)
  lamp(iron,.53,.14,.82)
  lamp(brass,3.79,.24,.09)
  lamp(0xffda93,4.1,.2,.55)
  lamp(iron,4.42,.31,.11)
  lamp(iron,4.55,.09,.23)
  for(const dx of [-.55,.55]){
   pole(0xa45234,x+dx,.41,z,.31,.56)
   pole(0xbc714d,x+dx,.66,z,.35,.1)
   pole(0x513827,x+dx,.704,z,.31,.03)
   for(let j=0;j<84;j++){
    const t=j*2.4,r=.32*Math.sqrt(rnd())
    add(leaf,[0x365c36,0x83a553,0x568441][j%3],x+dx+r*Math.cos(t),
     .84+rnd()*.3-r*.35,z+r*Math.sin(t),.068,.19,.036,rnd()*2.6-1.3,rnd()*2-1)
   }
  }
 }
 for(const [g,items] of batches){
  const mesh=new T.InstancedMesh(g,materials.get(g)??mat,items.length)
  items.forEach(([matrix,color],i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color)})
  mesh.castShadow=mesh.receiveShadow=true
  if(g===lampCylinder)foregroundLamp.add(mesh)
  else scene.add(mesh)
  if(wind&&(g===leaf||g===hem)){
   mesh.matrixAutoUpdate=false
   wind[g===leaf?'leaves':'hem']=mesh
  }
 }
 return sign
}
