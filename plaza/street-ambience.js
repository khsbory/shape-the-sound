import * as T from 'three'

function painted(w,h,paint){
 const c=document.createElement('canvas');c.width=w;c.height=h
 paint(c.getContext('2d'))
 const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace
 return map
}
export function streetAmbience(scene,wind){
 const clear=scene.background,fog=scene.fog
 const cloudy=painted(1024,512,c=>{
  c.drawImage(clear.image,0,0,1024,512)
  c.save();c.scale(1,.43)
  for(const [x,y,r] of [[65,235,88],[139,213,118],[235,246,84],[305,261,62],[577,103,89],[655,82,115],[747,112,73],[841,290,85],[924,264,112],[1015,302,83]]){
   const g=c.createRadialGradient(x,y,0,x,y,r)
   g.addColorStop(0,'#fff9e9aa');g.addColorStop(.55,'#fff9e975');g.addColorStop(1,'#fff9e900')
   c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r)
  }
  c.restore()
 })
 const soft=painted(64,64,c=>{
  const g=c.createRadialGradient(32,32,0,32,32,32)
  g.addColorStop(0,'#ffffffff');g.addColorStop(.38,'#ffffff88');g.addColorStop(1,'#ffffff00')
  c.fillStyle=g;c.fillRect(0,0,64,64)
 })
 // One instanced ground pass. Keep the map and path geometry in front.
 const spots=[[0,-7,.83,.5],[0,0,1.6,1.25],[.3,3.6,1.6,1.25],[2.9,6.3,1.6,1.25],[5.6,6.5,1.6,1.25],[.75,-2.4,1.6,1.25],[6,-6,4.8,4.8],[5.35,2.6,6.4,5.8],[1,11,3.2,1.3],[7,11,3.2,1.3]]
 const lamps=[[-1,9],[-3.9,-11],[9,7],[10,-12],[-11.8,-5],[-11.8,10]]
 for(const [x,z] of lamps)for(const dx of [-.55,.55])spots.push([x+dx,z,1.1,1.1])
 const ground=new T.InstancedMesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({map:soft,color:0x392517,transparent:true,opacity:.33,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}),spots.length)
 const dummy=new T.Object3D();dummy.rotation.x=-Math.PI/2
 spots.forEach(([x,z,w,d],i)=>{
  dummy.position.set(x,.123,z);dummy.scale.set(w,d,1);dummy.updateMatrix();ground.setMatrixAt(i,dummy.matrix)
 })
 ground.renderOrder=-30;scene.add(ground)
 const glow=new T.Group(),light=new T.SpriteMaterial({map:soft,color:0xffce76,opacity:.23,transparent:true,depthWrite:false,blending:T.AdditiveBlending,fog:true})
 for(const [x,z] of lamps){
  const s=new T.Sprite(light);s.position.set(x,4.1,z);s.scale.setScalar(1.42);glow.add(s)
 }
 scene.add(glow)
 let disposed=false
 function update(settings,time,frozen,cafe){
  ground.visible=settings.contact;glow.visible=settings.bloom
  glow.children[0].visible=!cafe
  scene.background=settings.clouds?cloudy:clear
  // Preserve the original warm fog colour and shader variant.
  fog.density=settings.haze?.012:0
  const t=frozen?0:time
  const leaf=.072*Math.sin(t*1.73)+.028*Math.sin(t*2.97)
  const cloth=.065*Math.sin(t*1.31)+.02*Math.sin(t*2.41)
  // Shear about the planter rim and the stitched upper edge respectively.
  wind.leaves.matrix.makeShear(0,0,leaf,0,0,0).setPosition(-.704*leaf,0,0)
  wind.hem.matrix.makeShear(0,0,0,cloth,0,0).setPosition(0,0,-2.64*cloth)
  wind.leaves.matrixWorldNeedsUpdate=wind.hem.matrixWorldNeedsUpdate=true
 }
 function dispose(){
  if(disposed)return
  disposed=true;scene.background=clear;scene.remove(ground,glow)
  ground.dispose();ground.geometry.dispose();ground.material.dispose();light.dispose();soft.dispose();cloudy.dispose()
 }
 return {update,dispose}
}
