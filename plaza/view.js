import * as T from 'three'
import {corners,world} from './model.js'
import {city} from './city.js'
import {cameraPose} from './street.js'
import {bench} from './challenges.js'
import {ripples} from './ripples.js'
import {introWaves,introLights} from './intro-visual.js'
import {introDuration,legacyStillDuration} from './intro-story.js'
import {airborneWavefronts} from './airborne-wavefronts.js'
import {terrainMap} from './map-layer.js'
import {batchRigidParts} from './static-batch.js'
import {guitarPlaybackPose,wheelAngle,streetSettings} from './street-life.js'
import {streetAmbience} from './street-ambience.js'
export function create(canvas,labels,geometry,settings=streetSettings(new URLSearchParams()),portrait=false){
 const renderer=new T.WebGLRenderer({canvas,antialias:true})
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.75))
 renderer.shadowMap.enabled=true
 renderer.shadowMap.type=T.PCFShadowMap
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1,.065,160)
 const sky=document.createElement('canvas')
 sky.width=4;sky.height=256
 const ctx=sky.getContext('2d'),wash=ctx.createLinearGradient(0,0,0,256)
 wash.addColorStop(0,'#86b8cf');wash.addColorStop(.56,'#ffedd2')
 ctx.fillStyle=wash;ctx.fillRect(0,0,4,256)
 scene.background=new T.CanvasTexture(sky)
 scene.background.colorSpace=T.SRGBColorSpace
 scene.fog=new T.FogExp2(0xffe5c7,.009)
 scene.add(new T.HemisphereLight(0xfff7f0,0xe4c1aa,1.29))
 const sun=new T.DirectionalLight(0xffdfa8,3.05)
 sun.position.set(-13,21,38)
 sun.castShadow=true
 Object.assign(sun.shadow.camera,{left:-26,right:26,bottom:-26,top:26,near:1,far:90})
 sun.shadow.camera.updateProjectionMatrix()
 sun.shadow.mapSize.set(2048,2048)
 sun.shadow.normalBias=.025
 sun.shadow.bias=-.00012
 scene.add(sun)
 const foregroundLamp=new T.Group()
 foregroundLamp.name='cafe-foreground-lamp'
 scene.add(foregroundLamp)
 const wind={},sign=city(scene,foregroundLamp,wind)
 const ambience=streetAmbience(scene,wind)
 canvas.addEventListener('webglcontextlost',ambience.dispose,{once:true})
 const cream=0xfff4cf,ink=0x214449,red=0xef5531
 const cube=new T.BoxGeometry(),orb=new T.SphereGeometry(1,16,10),disc=new T.CylinderGeometry(1,1,1,32)
 const rigid=new WeakSet()
 function shape(parent,g,color,x,y,z,w,h,d){
  const m=new T.Mesh(g,new T.MeshStandardMaterial({color,roughness:.77}))
  m.position.set(x,y,z)
  m.scale.set(w,h,d)
  m.castShadow=m.receiveShadow=true
  parent.add(m)
  rigid.add(m)
  return m
 }
 const box=(parent,...args)=>shape(parent,cube,...args)
 const round=(p,c,x,y,z,r,h)=>shape(p,disc,c,x,y,z,r,h,r)
 const ball=(p,c,x,y,z,r,h=r)=>shape(p,orb,c,x,y,z,r,h,r)
 function group(x,z){
  const g=new T.Group()
  g.position.set(x,0,z)
  scene.add(g)
  return g
 }
 const tram=group(-8,0),wheels=[]
 box(tram,ink,0,.51,0,2.15,.57,8)
 box(tram,0xb63320,0,1.22,0,2.32,1.18,8.34)
 box(tram,0x263c47,0,2.22,0,2.21,1.18,8.12)
 for(const y of [1.56,2.86,3.04])box(tram,cream,0,y,0,2.4,y===1.56?.12:.19,8.46)
 box(tram,ink,0,3.2,0,2.27,.17,8.2)
 for(let z=-4;z<=4;z++)box(tram,cream,0,2.2,z,2.38,1.27,.08)
 for(const side of [-1,1]){
  for(const x of [-.5,.5]){
   box(tram,0x547581,x,2.25,4.075*side,.89,.94,.034)
   box(tram,0x789299,x,2.55,4.098*side,.85,.22,.025)
   box(tram,ink,x,2.42,4.12*side,.94,.047,.09)
   box(tram,ink,x,1.82,4.13*side,.96,.07,.17)
   box(tram,ink,x,2.06,4.14*side,.032,.42,.036).rotation.z=-.64
  }
  for(const x of [-1,0,1])box(tram,cream,x,2.2,4.18*side,.084,1.21,.08)
  for(const x of [-.76,.76])ball(tram,0xffde80,x,1,4.17*side,.138)
  box(tram,ink,xSafe(),.59,4.17*side,2.47,.18,.24)
  for(const z of [-2.8,2.8]){
   const wheel=new T.Group()
   wheel.position.set(.89*side,.42,z);tram.add(wheel);wheels.push(wheel)
   round(wheel,ink,0,0,0,.39,.29).rotation.z=Math.PI/2
   box(wheel,0x9e885e,.149*side,0,0,.012,.65,.045)
   round(wheel,0x655845,.158*side,0,0,.105,.028).rotation.z=Math.PI/2
   batchRigidParts(wheel,rigid)
   box(tram,cream,1.19*side,1.56,z,.055,2.38,.88)
   for(const dz of [-.2,.2])box(tram,ink,1.228*side,1.56,z+dz,.04,1.22,.32).position.y=2
  }
  for(const i of [-1,1])box(tram,ink,side*.39,4.45,i*.62,.055,.068,2.6).rotation.x=i*1.05
 }
 function xSafe(){return 0}
 const route=sign('7   CENTRE',0,2.86,4.26,1.73,.4,'#282927')
 tram.add(route)
 const player=group(0,-7)
 player.position.y=.12
 player.rotation.y=-.29
 const skin=0xb96e48,hair=0x302329,coat=0x33458c,trousers=0x203548,boot=0x39282b
 const axis=new T.Vector3(0,1,0)
 function limb(parent,color,a,b,r){
  const start=new T.Vector3(...a),end=new T.Vector3(...b)
  const mid=start.clone().lerp(end,.5),delta=end.sub(start)
  const m=round(parent,color,mid.x,mid.y,mid.z,r,delta.length())
  m.quaternion.setFromUnitVectors(axis,delta.normalize())
  return m
 }
 function oval(parent,color,x,y,z,w,h,d){return shape(parent,orb,color,x,y,z,w,h,d)}
 for(const side of [-1,1]){
  const hip=[side*.125,.9,0],knee=[side*.155,.51,side*.045],ankle=[side*.21,.125,side*.08]
  limb(player,trousers,hip,knee,.115)
  ball(player,trousers,...knee,.108)
  limb(player,trousers,knee,ankle,.091)
  oval(player,boot,ankle[0],.082,ankle[2]+.054,.115,.085,.185)
 }
 oval(player,trousers,0,.899,0,.26,.18,.164)
 const lowerParts=player.children.length
 oval(player,coat,-.026,1.212,0,.307,.398,.194).rotation.z=.08
 oval(player,coat,-.035,1.413,0,.35,.148,.18)
 round(player,skin,-.046,1.565,.015,.105,.22)
 oval(player,cream,-.044,1.493,.126,.138,.061,.08)
 const head=new T.Group()
 head.position.set(-.054,1.762,.05);head.rotation.set(.11,.12,-.085)
 player.add(head)
 oval(head,skin,0,0,0,.183,.224,.174)
 oval(head,hair,0,.065,-.045,.2,.195,.172)
 for(const side of [-1,1]){
  oval(head,skin,side*.179,-.025,0,.037,.056,.03)
  ball(head,hair,side*.072,.009,.158,.014)
  oval(head,skin,side*.073,.045,.154,.035,.009,.009)
 }
 oval(head,skin,0,-.035,.174,.033,.042,.034)
 oval(head,hair,0,-.109,.137,.054,.012,.011)
 round(head,0xe6a336,0,.159,-.014,.304,.038)
 round(head,0xf2bc55,0,.229,-.017,.208,.144)
 round(head,0x783d2d,0,.189,-.017,.211,.044)
 limb(player,0x743e2a,[-.23,1.495,.107],[.157,1.04,.219],.027)
 const guitar=new T.Group()
 player.add(guitar)
 guitar.position.set(-.119,1.094,.25)
 guitar.rotation.z=.32
 const outline=new T.Shape()
 outline.moveTo(-.355,0)
 outline.bezierCurveTo(-.36,.225,-.18,.292,-.04,.217)
 outline.bezierCurveTo(.055,.15,.105,.158,.165,.18)
 outline.bezierCurveTo(.355,.235,.404,.07,.351,0)
 outline.bezierCurveTo(.404,-.07,.355,-.235,.165,-.18)
 outline.bezierCurveTo(.105,-.158,.055,-.15,-.04,-.217)
 outline.bezierCurveTo(-.18,-.292,-.36,-.225,-.355,0)
 const body=new T.ExtrudeGeometry(outline,{depth:.095,bevelEnabled:true,bevelThickness:.012,bevelSize:.012,bevelSegments:2,curveSegments:10})
 shape(guitar,body,0x8d4022,0,0,-.047,1,1,1)
 shape(guitar,new T.ShapeGeometry(outline,12),0xe9a04b,0,0,.063,1,1,1)
 const rosette=(color,x,z,r)=>round(guitar,color,x,0,z,r,.008).rotation.x=Math.PI/2
 rosette(0x753a23,.073,.069,.108)
 rosette(0x2b1b1a,.073,.081,.081)
 box(guitar,0x71361e,.56,0,.018,.69,.089,.072)
 box(guitar,0x3b2624,.555,0,.065,.68,.082,.026)
 box(guitar,0x69321e,.963,0,.037,.175,.117,.076)
 box(guitar,0x4b2921,-.163,0,.083,.047,.159,.025)
 for(let j=0;j<10;j++)box(guitar,0xd3ac78,.276+j*.059,0,.082,.006,.081,.006)
 for(let j=0;j<6;j++){
  box(guitar,0xffe1a2,.365,(j-2.5)*.012,.096,1.065,.003,.003)
  ball(guitar,cream,.912+Math.floor(j/2)*.052,j%2?.071:-.071,.039,.017)
 }
 guitar.updateMatrix()
 function arm(shoulder,elbow,grip){
  const picking=!elbow
  const forearm=new T.Group(),palm=new T.Group(),delta=new T.Vector3()
  const upperArm=picking?new T.Group():null,joint=picking?new T.Group():null
  if(picking){
   upperArm.position.set(...shoulder)
   player.add(upperArm,joint)
   round(upperArm,coat,0,.5,0,.089,1)
   ball(joint,coat,0,0,0,.088)
   batchRigidParts(upperArm,rigid);batchRigidParts(joint,rigid)
  }else{
   limb(player,coat,shoulder,elbow,.089)
   ball(player,coat,...elbow,.088)
   forearm.position.set(...elbow)
  }
  player.add(forearm,palm)
  round(forearm,coat,0,.36,0,.074,.72)
  round(forearm,skin,0,.86,0,picking?.046:.051,.28)
  oval(palm,skin,0,0,0,.072,.068,.047)
  batchRigidParts(forearm,rigid);batchRigidParts(palm,rigid)
  function connect(segment,end){
   delta.subVectors(end,segment.position)
   segment.scale.y=delta.length()
   segment.quaternion.setFromUnitVectors(axis,delta.normalize())
  }
  function move(dx,dy,tilt,pose){
   if(picking){
    forearm.position.set(pose.elbowX,pose.elbowY,pose.elbowZ).applyMatrix4(guitar.matrix)
    joint.position.copy(forearm.position)
    connect(upperArm,forearm.position)
    palm.position.set(pose.pickX,pose.pickY,pose.pickZ).applyMatrix4(guitar.matrix)
   }else palm.position.set(grip[0]+dx,grip[1]+dy,grip[2]).applyMatrix4(guitar.matrix)
   palm.rotation.z=tilt
   connect(forearm,palm.position)
  }
  if(!picking)move(0,0,0)
  return move
 }
 const pick=arm([-.3,1.421,.019],null,null)
 const fret=arm([.244,1.401,.016],[.369,1.136,.176],[.652,-.022,.115])
 const torso=new T.Group(),upper=new T.Group()
 torso.position.y=.9;upper.position.y=-.9
 for(const part of player.children.slice(lowerParts))upper.add(part)
 torso.add(upper);player.add(torso)
 batchRigidParts(upper,rigid)
 const playingPose=guitarPlaybackPose({},null,false,true)
 pick(0,0,playingPose.pickTilt,playingPose)
 const water=group(6,-6)
 round(water,cream,0,.26,0,1.84,.5)
 round(water,0x20b3df,0,.52,0,1.62,.1)
 round(water,cream,0,.96,0,.26,.9)
 round(water,0x64d8fa,0,1.43,0,.85,.18)
 for(let i=0;i<8;i++){
  const t=i*Math.PI/4
  ball(water,0x90ebff,.48*Math.cos(t),1.81,.48*Math.sin(t),.1,.45)
 }
 ball(water,0x46cbea,0,2,0,.17,.91)
 // These parts have finished all local edits. The tram parent still moves
 // on every solved frame. Its sign and all editable panels remain separate.
 for(const parent of [tram,head,guitar,player,water])batchRigidParts(parent,rigid)
 const panels=geometry.surfaces.slice(1,4).map(({u,v},i)=>{
  const w=Math.hypot(...u),h=Math.hypot(...v),g=group(0,0)
  const mesh=box(g,[0x50cef6,0xffad22,0xbb663a][i],w/2,h/2,0,w,h,.045)
  if(i!==2)Object.assign(mesh.material,{transparent:true,opacity:i?.28:.2,depthWrite:false})
  for(const y of [0,h])box(g,i===2?0x693626:ink,w/2,y,0,w,.09,.1)
  for(const x of [0,w])box(g,ink,x,h/2,0,.09,h,.1)
  if(i===0){
   for(const y of [.1,h-.04]){
    box(g,ink,w/2,y,0,w+.12,.14,.24)
    box(g,0x78edff,w/2,y+.08,0,w+.12,.045,.25)
   }
   for(const x of [.09,w-.09])box(g,0xa6f8ff,x,h/2,0,.055,h,.13)
   for(const x of [.82,1.1,3.86,4.04]){
    const glint=box(g,0xdfffff,x,h*.59,0,x===.82?.17:.05,2.19,.052)
    glint.rotation.z=-.49
    Object.assign(glint.material,{transparent:true,opacity:.32,depthWrite:false})
    glint.renderOrder=2
   }
  }else if(i===1){
   for(let x=.25;x<w;x+=1){
    const stripe=box(g,cream,x,h/2,0,.5,h,.06)
    Object.assign(stripe.material,{transparent:true,opacity:.32,depthWrite:false})
   }
   for(const x of [0,w])for(const y of [0,h])box(g,ink,x,y,-2,.08,.08,4)
  }else{
   for(let x=.25;x<w;x+=.5)box(g,x%1<.5?0xa3512c:0xd0864c,x,h/2,0,.46,h,.12)
   for(const y of [.6,3.4])box(g,0x773d2a,w/2,y,0,w,.15,.17)
  }
  const border=new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(w,h,.14)),new T.LineBasicMaterial({color:0xffd282}))
  border.position.set(w/2,h/2,0)
  border.renderOrder=6
  g.add(border)
  g.traverse(m=>{if(m.isMesh&&m.material.transparent)m.castShadow=false})
  return {g,border,mesh}
 })
 // Draw the transparent canopy's depth after opaque city geometry, before the map.
 // Its original colour pass still blends over the already rendered street.
 const canopy=panels[1].mesh
 const canopyDepth=new T.Mesh(canopy.geometry,new T.MeshBasicMaterial({transparent:true,colorWrite:false,depthTest:true,depthWrite:true}))
 canopyDepth.position.copy(canopy.position);canopyDepth.scale.copy(canopy.scale)
 canopyDepth.renderOrder=-20;canopyDepth.visible=false
 panels[1].g.add(canopyDepth)
 const field=terrainMap(scene)
 let glassOutline=null
 function showOutline(surface){
  if(!surface){if(glassOutline)glassOutline.visible=false;return}
  if(!glassOutline){
   const geometry=new T.BufferGeometry()
   geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(12),3))
   glassOutline=new T.LineLoop(geometry,new T.LineBasicMaterial({color:0xc3f8ff,transparent:true,opacity:.36,depthTest:true,depthWrite:false,toneMapped:false}))
   glassOutline.frustumCulled=false;glassOutline.renderOrder=1
   scene.add(glassOutline)
  }
  if(glassOutline.userData.surface!==surface){
   const position=glassOutline.geometry.attributes.position
   corners(surface).forEach((point,i)=>position.setXYZ(i,...point))
   position.needsUpdate=true;glassOutline.userData.surface=surface
  }
  glassOutline.visible=true
 }
 let shaderFailed=false
 renderer.debug.onShaderError=()=>{shaderFailed=true}
 const pulse=ripples(scene),air=airborneWavefronts(scene)
 const reducedAir=typeof matchMedia==='function'?matchMedia('(prefers-reduced-motion: reduce)'):null
 // The FPS fixture clears the legend during preparation. Keep the new
 // geometry in that measurement without changing the fixture or floor pass.
 const fpsFixture=typeof location!=='undefined'&&new URLSearchParams(location.search).get('fps')==='30'
 const allAir=[true,true,true]
 let cafeWaves=null
 canvas.addEventListener('webglcontextlost',air.dispose,{once:true})
 const tags=['Tram','Musician','Fountain','Café'].map(name=>{
  const node=document.createElement('span')
  node.textContent=name;labels.append(node);return node
 })
 // Compile the authored scene during creation, before the existing loop.
 // No extra render, measurement callback, or still capture is issued.
 renderer.compile(scene,camera)
 if(shaderFailed)throw Error('Shader compilation failed')
 let benchMesh,benchLabel
 function showBench(active,ko,w,h){
  if(active&&!benchMesh){
   benchMesh=group(bench[0],-bench[1])
   benchMesh.name='challenge-bench-visual-only'
   for(const z of [-.44,.44])box(benchMesh,ink,0,.35,z,.38,.46,.075)
   for(const x of [-.16,0,.16])box(benchMesh,0xb96d35,x,.59,0,.145,.08,1.2)
   for(const z of [-.49,.49])box(benchMesh,ink,.22,.82,z,.055,.62,.055)
   for(const y of [.88,1.06])box(benchMesh,0xc98242,.22,y,0,.07,.14,1.2)
   benchLabel=document.createElement('span');labels.append(benchLabel)
  }
  if(!benchMesh)return
  benchMesh.visible=active
  if(!active){benchLabel.hidden=true;return}
  const p=new T.Vector3(...world(bench)).project(camera)
  const x=(p.x+1)*w/2,y=(1-p.y)*h/2
  benchLabel.hidden=Math.abs(p.z)>1||x<30||x>w-30||y<25||y>h
  const name=ko?'벤치':'Bench'
  if(benchLabel.textContent!==name)benchLabel.textContent=name
  benchLabel.style.left=x+'px';benchLabel.style.top=y+'px'
 }
 let previousCamera=null
 const panelTransforms=[null,null,null]
 function render(frame,index,visible,p,overview,time,staticPose,ko,inspect,mapRecord=null,musicSeconds=null,freezeLife=staticPose){
  const w=canvas.clientWidth,h=canvas.clientHeight
  if(!w||!h)throw Error('Empty viewport')
  if(camera.aspect!==w/h||canvas.width!==Math.floor(w*renderer.getPixelRatio())||canvas.height!==Math.floor(h*renderer.getPixelRatio()))renderer.setSize(w,h,false)
  const {eye,target,fov}=portrait?{eye:[-.95,1.53,-3.85],target:[0,1.22,-7],fov:44}:cameraPose(p,overview,w/h)
  const pose=[...eye,...target,fov,w/h]
  if(!previousCamera||pose.some((v,i)=>v!==previousCamera[i])){
   if(camera.aspect!==w/h||camera.fov!==fov){
    camera.aspect=w/h;camera.fov=fov
    camera.updateProjectionMatrix()
   }
   camera.position.set(...eye);camera.lookAt(...target)
   camera.updateMatrixWorld()
   previousCamera=pose
  }
  showBench(frame.objective?.id==='pair',ko,w,h)
  tram.position.z=-frame.scene.sources[0].at[1]
  const frozen=freezeLife||!settings.motion
  const angle=frozen?0:wheelAngle(tram.position.z)
  for(let i=0;i<wheels.length;i++)wheels[i].rotation.x=angle
  const expressive=Boolean(frame.objective||frame.introCafe)
  guitarPlaybackPose(playingPose,musicSeconds,expressive,frozen||staticPose||Boolean(reducedAir?.matches))
  const {shift,headX,headY,headZ,torsoX,torsoY,torsoZ,pickTilt}=playingPose
  torso.rotation.set(torsoX,torsoY,torsoZ)
  pick(0,0,pickTilt,playingPose)
  fret(shift,.08*shift,.6*shift)
  head.rotation.set(headX,headY,headZ)
  if(glassOutline||frame.outlineGlass)showOutline(frame.present?null:frame.outlineGlass)
  panels.forEach(({g,border},i)=>{
   g.visible=i!==0||frame.present
   if(!g.visible)return
   const surface=frame.scene.surfaces[i+(frame.present?1:0)]
   const transform=[...surface.origin,...surface.u,...surface.v]
   if(!panelTransforms[i]||transform.some((v,j)=>v!==panelTransforms[i][j])){
    const [a,b,c,d]=corners(surface).map(p=>new T.Vector3(...p))
    const x=b.sub(a).normalize(),y=d.sub(a).normalize()
    g.position.copy(a)
    g.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,new T.Vector3().crossVectors(x,y)))
    panelTransforms[i]=transform
   }
   border.visible=inspect&&i+1===index
  })
  const placed=[]
  tags.forEach((node,i)=>{
   const pt=new T.Vector3(...world(i===3?[0,0,1.3]:frame.scene.sources[i].at))
   pt.y=[3.54,2.35,3.05,1.5][i];pt.project(camera)
   const x=(pt.x+1)*w/2,y=(1-pt.y)*h/2
   const hidden=Math.abs(pt.z)>1||x<50||x>w-50||y<38||y>h-30||placed.some(([a,b])=>Math.abs(a-x)<90&&Math.abs(b-y)<32)
   if(node.hidden!==hidden)node.hidden=hidden
   if(hidden)return
   placed.push([x,y])
   const text=(ko?['트램','연주자','분수','카페']:['Tram','Musician','Fountain','Café'])[i]
   if(node.textContent!==text)node.textContent=text
   if(node.style.left!==x+'px')node.style.left=x+'px'
   if(node.style.top!==y+'px')node.style.top=y+'px'
  })
  const cafe=frame.introCafe===true&&p.introCamera===true
  foregroundLamp.visible=!cafe
  ambience.update(settings,time,frozen,cafe)
  let waveReceipt=null
  if(cafe){
   const duration=typeof document!=='undefined'&&document.documentElement.dataset.intro==='still'?legacyStillDuration:introDuration
   if(!Number.isFinite(time)||time<0||time>duration||overview||mapRecord)throw Error('Invalid intro render state')
   cafeWaves??=introWaves(scene)
   pulse(frame,[false,false,false],time,true)
   waveReceipt=cafeWaves(frame,time,staticPose)
  }else{
   cafeWaves?.(null,0,true)
   pulse(frame,visible,time,staticPose)
  }
  air.update(frame,cafe?introLights:fpsFixture?allAir:visible,time,staticPose||Boolean(reducedAir?.matches))
  canopyDepth.visible=Boolean(mapRecord)
  field(mapRecord)
  renderer.render(scene,camera)
  if(shaderFailed||renderer.getContext().isContextLost()||renderer.info.render.calls===0)throw Error('Frame unavailable')
  if(cafe){
   const drawn=waveReceipt.drawn()
   if(!drawn[0]||!drawn[1]||drawn[2]||foregroundLamp.visible)throw Error('Incomplete café wave draw')
   return {revision:frame.revision,second:time,frozen:staticPose,waveDraws:drawn,airborne:air.evidence(),renderCalls:renderer.info.render.calls,foregroundLampVisible:foregroundLamp.visible}
  }
 }
 const ray=new T.Raycaster(),plane=new T.Plane(new T.Vector3(0,1,0),0)
 return {render,disposeAir:air.dispose,disposeAmbience:ambience.dispose,airEvidence:air.evidence,loop:fn=>renderer.setAnimationLoop(fn),projectGround(x,y){
  const r=canvas.getBoundingClientRect(),p=new T.Vector3(x,0,-y).project(camera)
  if(Math.abs(p.z)>1||Math.abs(p.x)>=1||Math.abs(p.y)>=1)return null
  return [r.left+(p.x+1)*r.width/2,r.top+(1-p.y)*r.height/2]
 },ground(e){
  const r=canvas.getBoundingClientRect()
  ray.setFromCamera({x:2*(e.clientX-r.left)/r.width-1,y:1-2*(e.clientY-r.top)/r.height},camera)
  return ray.ray.intersectPlane(plane,new T.Vector3())||ray.ray.at(25,new T.Vector3())
 }}
}
