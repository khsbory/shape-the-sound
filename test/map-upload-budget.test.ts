import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {terrainMap} from '../plaza/map-layer.js'
import {grids} from '../plaza/map-math.js'

function canvas(){
 const noop=()=>{}
 const context={
  clearRect:noop,fillRect:noop,beginPath:noop,moveTo:noop,lineTo:noop,
  setLineDash:noop,stroke:noop,fill:noop,arc:noop,strokeText:noop,fillText:noop,
  measureText:()=>({width:0}),createLinearGradient:()=>({addColorStop:noop})
 }
 return {width:0,height:0,getContext:()=>context}
}

function record(stage:'coarse'|'full',revision:number){
 const grid=grids[stage]
 return {stage,revision,grid,values:new Float64Array(grid.nx*grid.ny).fill(61)}
}

test('moving map binds a fixed RGBA8 atlas within budget and promotes once',()=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'document')
 const surfaces:ReturnType<typeof canvas>[]=[]
 Object.defineProperty(globalThis,'document',{configurable:true,value:{
  createElement(tag:string){
   assert.equal(tag,'canvas')
   const surface=canvas()
   surfaces.push(surface)
   return surface
  }
 }})
 try{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera()
  camera.position.y=30
  const apply=terrainMap(scene)
  const plane=scene.children[0] as T.Mesh<T.PlaneGeometry,T.MeshBasicMaterial>
  const bound=()=>{
   const texture=plane.material.map
   assert.ok(texture instanceof T.CanvasTexture)
   assert.equal(texture.format,T.RGBAFormat)
   assert.equal(texture.type,T.UnsignedByteType)
   return texture
  }
  function paint(){
   assert.equal(plane.visible,true)
   Reflect.apply(plane.onBeforeRender,plane,[null,scene,camera])
  }
  const full=bound(),initialFull=full.version
  assert.deepEqual([full.image.width,full.image.height],[1536,1728])
  assert.equal(full.anisotropy,4)
  assert.equal(full.generateMipmaps,true)
  assert.equal(surfaces.length,1)
  apply(record('coarse',2))
  const coarse=bound(),initialCoarse=coarse.version
  assert.notEqual(coarse,full)
  assert.equal(coarse.generateMipmaps,false)
  assert.equal(coarse.minFilter,T.LinearFilter)
  assert.equal(coarse.anisotropy,1)
  assert.deepEqual([coarse.image.width,coarse.image.height],[208,234])
  assert.ok(coarse.image.width*coarse.image.height*4<=200000)
  assert.deepEqual(plane.scale.toArray(),[16,18,1])
  paint()
  assert.equal(coarse.version,initialCoarse+1)
  apply(record('coarse',2));paint();paint()
  assert.equal(coarse.version,initialCoarse+1)
  apply(record('coarse',4));paint()
  assert.equal(bound(),coarse)
  assert.equal(coarse.version,initialCoarse+2)
  assert.equal(full.version,initialFull)
  apply(record('full',4));paint()
  assert.equal(bound(),full)
  assert.deepEqual([full.image.width,full.image.height],[1536,1728])
  assert.equal(full.version,initialFull+1)
  apply(record('full',4));paint();paint()
  assert.equal(full.version,initialFull+1)
  // Returning to the retained full map cancels an unpainted preview.
  apply(record('coarse',6));apply(record('full',4));paint()
  assert.equal(bound(),full)
  assert.equal(full.version,initialFull+1)
  assert.equal(coarse.version,initialCoarse+2)
  apply(record('coarse',6));paint()
  assert.equal(bound(),coarse)
  assert.equal(coarse.version,initialCoarse+3)
  assert.deepEqual([coarse.image.width,coarse.image.height],[208,234])
  apply(record('full',6));paint()
  assert.equal(bound(),full)
  assert.equal(full.version,initialFull+2)
  assert.equal(surfaces.length,2)
 }finally{
  if(original)Object.defineProperty(globalThis,'document',original)
  else Reflect.deleteProperty(globalThis,'document')
 }
})
