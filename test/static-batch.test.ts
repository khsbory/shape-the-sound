import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {batchRigidParts,eachWorldBox} from '../plaza/static-batch.js'
import {compute,street,strongestCafeRoutes} from '../plaza/engine.js'
import {initial,command,flatten,goal} from '../plaza/model.js'
import {home,tramY} from '../plaza/street.js'
import {solve} from '../src/acoustic.ts'
import {ripples} from '../plaza/ripples.js'

function part(parent:T.Group,geometry:T.BufferGeometry,color:number){
 const m=new T.Mesh(geometry,new T.MeshStandardMaterial({color,roughness:.77}))
 m.castShadow=m.receiveShadow=true
 parent.add(m)
 return m
}
function close(a:number[],b:number[],epsilon=1e-6){
 assert.equal(a.length,b.length)
 a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<=epsilon,`${i}: ${v} vs ${b[i]}`))
}

test('rigid local instances preserve geometry, colour, nonuniform transforms and moving parents',()=>{
 const root=new T.Group(),parent=new T.Group()
 root.add(parent);root.position.set(-8,0,-14)
 parent.rotation.set(.11,.12,-.085);parent.position.set(-.054,1.762,.05)
 const geometry=new T.BoxGeometry()
 const a=part(parent,geometry,0x214449),b=part(parent,geometry,0xfff4cf)
 a.position.set(-.5,2.06,4.14);a.scale.set(.032,.42,.036);a.rotation.z=-.64
 b.position.set(.5,1.56,-2.8);b.scale.set(.055,2.38,.88);b.rotation.x=1.05
 const originals=[a,b]
 root.updateMatrixWorld(true)
 const matrices=originals.map(m=>m.matrix.clone())
 const colors=originals.map(m=>m.material.color.toArray())
 let disposed=0,geometryDisposed=0
 geometry.addEventListener('dispose',()=>geometryDisposed++)
 originals.forEach(m=>m.material.addEventListener('dispose',()=>disposed++))
 const batches=batchRigidParts(parent,new WeakSet(originals))
 assert.equal(batches.length,1);assert.equal(parent.children.length,1)
 const batch=batches[0]
 assert.equal(batch.count,2);assert.equal(batch.geometry,geometry)
 assert.equal(batch.material.roughness,.77);assert.equal(batch.material.fog,true)
 assert.deepEqual(batch.material.color.toArray(),[1,1,1])
 assert.equal(batch.castShadow,true);assert.equal(batch.receiveShadow,true)
 assert.equal(disposed,2);assert.equal(geometryDisposed,0)
 assert.ok(batch.boundingBox&&!batch.boundingBox.isEmpty())
 assert.ok(batch.boundingSphere&&batch.boundingSphere.radius>0)
 const actual=new T.Matrix4(),color=new T.Color()
 for(const z of [-14,0,14]){
  root.position.z=z;root.updateMatrixWorld(true)
  const boxes:T.Box3[]=[]
  eachWorldBox(batch,new T.Box3(),(box:T.Box3)=>boxes.push(box.clone()))
  assert.equal(boxes.length,2)
  for(let i=0;i<2;i++){
   batch.getMatrixAt(i,actual);batch.getColorAt(i,color)
   close(actual.elements,matrices[i].elements)
   close(color.toArray(),colors[i])
   const expected=new T.Matrix4().multiplyMatrices(parent.matrixWorld,matrices[i])
   const actualWorld=new T.Matrix4().multiplyMatrices(batch.matrixWorld,actual)
   close(actualWorld.elements,expected.elements)
   const expectedBox=geometry.boundingBox!.clone().applyMatrix4(expected)
   close(boxes[i].min.toArray(),expectedBox.min.toArray(),1e-12)
   close(boxes[i].max.toArray(),expectedBox.max.toArray(),1e-12)
   const normal=new T.Vector3(.2,.3,.4).normalize()
   const na=normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(actualWorld))
   const nb=normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(expected))
   close(na.toArray(),nb.toArray())
  }
 }
})

test('only explicitly eligible opaque siblings are batched and original city bounds stay aggregated',()=>{
 const parent=new T.Group(),g=new T.BoxGeometry()
 const a=part(parent,g,0x112233),b=part(parent,g,0x334455)
 const transparent=part(parent,g,0x667788),unlisted=part(parent,g,0x880000)
 transparent.material.transparent=true;transparent.material.opacity=.32
 const border=new T.LineSegments(new T.EdgesGeometry(g),new T.LineBasicMaterial())
 const sign=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial())
 const single=part(parent,new T.SphereGeometry(),0xffcc00)
 const other=new T.Group();parent.add(other,border,sign)
 const nested=part(other,g,0xffcc00)
 const eligible=new WeakSet([a,b,transparent,single,nested])
 const [batch]=batchRigidParts(parent,eligible)
 assert.equal(batch.count,2)
 for(const m of [transparent,unlisted,border,sign,single,other])assert.equal(m.parent,parent)
 assert.equal(nested.parent,other)
 assert.equal(batchRigidParts(parent,eligible).length,0)
 const city=new T.InstancedMesh(g,new T.MeshStandardMaterial(),2)
 city.setMatrixAt(0,new T.Matrix4().makeTranslation(-10,0,0))
 city.setMatrixAt(1,new T.Matrix4().makeTranslation(10,0,0))
 const boxes:T.Box3[]=[]
 eachWorldBox(city,new T.Box3(),(box:T.Box3)=>boxes.push(box.clone()))
 assert.equal(boxes.length,1);assert.equal(boxes[0].min.x,-10.5);assert.equal(boxes[0].max.x,10.5)
})

test('independent fixed café solve matches worker polylines and original listener, dB and goal calculations',()=>{
 for(const present of [false,true])for(const state of [initial(),command(initial(),'example')])for(const time of [0,1.1,1.25,6.75]){
  const walker={...home,x:home.x+.25,z:home.z-.125}
  const f=structuredClone(compute({state,present,walker,time,revision:13,overview:true}))
  const g=street(state,present)
  g.sources[0].at[1]=tramY(time)
  assert.deepEqual(g.listener,[0,0,1.3])
  const fixed=solve({...f.scene,listener:[0,0,1.3]})
  const expected=fixed.map(s=>{
   const sum=(p:typeof s.paths[number])=>p.power.reduce((a,b)=>a+b,0)
   return s.paths.reduce<typeof s.paths[number]|null>((best,p)=>!best||sum(p)>sum(best)?p:best,null)
  })
  assert.deepEqual(f.cafeRoutes,expected)
  const levels=(results:ReturnType<typeof solve>)=>results.map(s=>10*Math.log10(s.power.reduce((a,b)=>a+b)))
  const db=levels(fixed)
  const base=present?levels(solve({...g,surfaces:g.surfaces.filter((_,i)=>i!==1)})):db
  const delta=db.map((v,i)=>v-base[i])
  assert.deepEqual(f.db,db);assert.deepEqual(f.delta,delta);assert.equal(f.win,goal(delta))
  g.listener=[walker.x,-walker.z,1.68]
  assert.deepEqual(f.scene,g)
  const paths=flatten(solve(g))
  if(!present)for(const item of paths){
   const ids=item.id.split('/')
   for(let i=2;i<ids.length-1;i++)if(+ids[i]>0)ids[i]=String(+ids[i]+1)
   item.id=ids.join('/')
  }
  assert.deepEqual(f.paths,paths)
 }
})

test('café route selection retains solver order for equal power, zero power and empty sources',()=>{
 const first={power:[1,2,3]},second={power:[3,2,1]},zero={power:[0,0,0]}
 const result=strongestCafeRoutes([{paths:[first,second]},{paths:[zero]},{paths:[]}])
 assert.equal(result[0],first);assert.equal(result[1],zero);assert.equal(result[2],null)
})

test('shared ribbon geometry preserves independent transparent materials and visibility',()=>{
 const scene=new T.Scene(),draw=ripples(scene)
 const f=compute({state:initial(),present:true,walker:home,time:1.25,revision:1,overview:true})
 draw(f,[true,true,true],1.25,false)
 const trails=scene.children.filter(m=>m.renderOrder===2) as T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>[]
 assert.ok(trails.length>1)
 assert.equal(new Set(trails.map(m=>m.geometry)).size,1)
 assert.equal(new Set(trails.map(m=>m.material)).size,trails.length)
 for(const m of trails){
  assert.equal(m.material.transparent,true);assert.equal(m.material.depthWrite,false)
  assert.equal(m.material.side,T.DoubleSide);assert.equal(m.material.forceSinglePass,true)
  assert.equal(m.geometry.getAttribute('color').itemSize,4)
 }
 draw(f,[false,false,false],1.25,false)
 assert.ok(scene.children.every(m=>!m.visible))
 draw(f,[true,true,true],1.25,false)
 assert.ok(trails.every(m=>m.visible))
})
