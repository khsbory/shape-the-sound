import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {solve} from '../src/acoustic.ts'
import {compute} from '../plaza/engine.js'
import {storyPose} from '../plaza/intro-story.js'
import {airGain,airRoutes,airborneWavefronts} from '../plaza/airborne-wavefronts.js'

const glass={origin:[0,-3,0],u:[0,6,0],v:[0,0,4],absorption:[.18,.08,.04]}
function fixture(listener:number[]){
 const scene={sources:[{at:[-3,-1,1.3],levels:[88,84,78]}],listener,surfaces:[{origin:[-8,-8,0],u:[16,0,0],v:[0,16,0],absorption:[1,1,1]},glass]}
 const paths=solve(scene)[0].paths.map((path,i)=>({path,id:String(i),source:0}))
 return {scene,paths,present:true}
}
function snapshot(scene:T.Scene){
 const mesh=scene.getObjectByName('airborne-wavefronts') as T.Mesh
 const g=mesh.geometry,index=g.getIndex()!
 let n=0
 for(let i=0;i<g.drawRange.count;i++)n=Math.max(n,index.getX(i)+1)
 return {visible:mesh.visible,position:Array.from(g.getAttribute('position').array.slice(0,n*3)),color:Array.from(g.getAttribute('tint').array.slice(0,n*4)),normal:Array.from(g.getAttribute('normal').array.slice(0,n*3))}
}
test('표시 이득은 전력에 단조이며 접촉 강조가 무음 경로를 만들지 않는다',()=>{
 for(const contact of [false,true]){
  const gains=[0,1,1e4,1e5,1e6,1e7,1e8,1e9].map(p=>airGain(p,contact))
  assert.equal(gains[0],0)
  assert.ok(gains.every((v,i)=>v>=0&&v<=1&&(!i||v>=gains[i-1])))
 }
 assert.ok(airGain(1e7,true)>airGain(1e7))
})
test('반사 표시는 실제 유리 접점을 중심으로 입사 쪽에서 퍼진다',()=>{
 const f=fixture([-3,1,1.3]),raw=structuredClone(f)
 const reflection=airRoutes(f,0).find(r=>r.path.kind==='reflection')
 assert.ok(reflection&&f.paths.includes(reflection))
 assert.deepEqual(reflection.path.faces,[1])
 const scene=new T.Scene(),air=airborneWavefronts(scene)
 air.update({...f,paths:[reflection]},[true,false,false],0,true)
 assert.equal(air.evidence().reflectionCrests[0],1)
 const {position,color}=snapshot(scene)
 assert.ok(position.length>0&&position.every(Number.isFinite))
 const hit=reflection.path.points[1],phase=.38-reflection.path.delay*2
 const radius=.12+(phase-Math.floor(phase))*1.35
 const expected=airGain(reflection.path.power.reduce((a:number,b:number)=>a+b,0),true)*(1-.55*(phase-Math.floor(phase)))
 const {normal}=snapshot(scene)
 let marked=0
 for(let k=0;k<color.length/4;k++){
  if(normal[k*3]||normal[k*3+1]||normal[k*3+2]||Math.abs(color[k*4+3]-expected)>1e-5)continue
  const x=position[k*3],y=position[k*3+1],z=position[k*3+2]
  assert.ok(Math.abs(x+.031)<1e-5)
  assert.ok(Math.abs(Math.hypot((z+hit[1])/radius,(y-hit[2])/(radius*.68))-1)<1e-5)
  marked++
 }
 assert.ok(marked>=32);assert.deepEqual(f,raw)
 air.dispose();assert.equal(scene.children.length,0)
})
test('차폐된 직선에 투과나 반사를 추가하지 않고 회절 경로만 따른다',()=>{
 const f=fixture([3,1,1.3]),routes=airRoutes(f,0)
 assert.ok(routes.length>0&&routes.every(r=>r.path.kind==='diffraction'&&f.paths.includes(r)))
 const scene=new T.Scene(),air=airborneWavefronts(scene)
 air.update(f,[true,false,false],1,true)
 assert.deepEqual(air.evidence().reflectionCrests,[0,0,0])
 assert.equal(air.evidence().crests[0],2)
 assert.ok(air.evidence().glassIntersections[0]>0)
 const mesh=scene.getObjectByName('airborne-wavefronts') as T.Mesh<T.BufferGeometry,T.ShaderMaterial>
 assert.deepEqual(mesh.material.uniforms.paneSize.value.toArray(),[6,4])
 assert.equal(mesh.material.depthTest,true);assert.equal(mesh.material.depthWrite,false)
 const {position,normal,color}=snapshot(scene)
 const gain=airGain(routes[0].path.power.reduce((a:number,b:number)=>a+b,0))
 let crown=0,reach=0
 for(let k=0;k<position.length/3;k++){
  if(!normal[k*3]&&!normal[k*3+1]&&!normal[k*3+2])continue
  crown=Math.max(crown,position[k*3+1]);reach=Math.max(reach,position[k*3]+3)
  assert.ok(color[k*4+3]<=gain+1e-6)
 }
 assert.ok(Math.abs(crown-3.28)<1e-5&&reach>8)
 air.update({...f,present:false},[true,false,false],1,true)
 assert.deepEqual(air.evidence().glassIntersections,[0,0,0])
 assert.deepEqual(mesh.material.uniforms.paneSize.value.toArray(),[0,0])
 air.update({...f,paths:[]},[true,false,false],1,true)
 assert.equal(snapshot(scene).visible,false)
 assert.equal(snapshot(scene).position.length,0)
 air.dispose()
})
test('소개와 일반 화면의 고정 파면은 시간에 독립적이며 표시 설정과 풀 초기화를 따른다',()=>{
 const scene=new T.Scene(),air=airborneWavefronts(scene)
 const visible=[true,true,true]
 const states=[]
 for(const second of [1,7]){
  const f=compute({...storyPose(second),revision:second})
  air.update(f,visible,1,true)
  const a=snapshot(scene),receipt=air.evidence()
  assert.deepEqual(receipt.crests,[2,2,0])
  if(second===7)assert.ok(receipt.glassIntersections[0]>0)
  assert.equal(receipt.glassIntersections[2],0)
  assert.equal(receipt.reflectionCrests[2],0)
  assert.ok(a.position.every(Number.isFinite)&&a.color.every(Number.isFinite))
  air.update(f,visible,8,true);assert.deepEqual(snapshot(scene),a)
  air.update(f,visible,8,false);assert.notDeepEqual(snapshot(scene),a)
  states.push(a)
  const normal={...f,introCafe:false}
  air.update(normal,[false,true,false],0,true)
  const fixed=snapshot(scene)
  air.update(normal,[false,true,false],17,true)
  assert.deepEqual(snapshot(scene),fixed)
  assert.deepEqual(air.evidence().crests.map(Boolean),[false,true,false])
  air.update(normal,[false,false,false],17,false)
  assert.equal(snapshot(scene).visible,false)
  assert.equal(scene.children.length,1)
 }
 assert.notDeepEqual(states[0],states[1])
 air.dispose();air.dispose()
})
