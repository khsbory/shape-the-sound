import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {solve} from '../src/acoustic.ts'
import {compute,street} from '../plaza/engine.js'
import {home} from '../plaza/street.js'
import {command,initial,world} from '../plaza/model.js'
import {ripples} from '../plaza/ripples.js'

test('frozen glass sectors use real hits and stay inside the panel',()=>{
 for(const time of [1.25,1.1]){
  const scene=new T.Scene(),draw=ripples(scene)
  const f=compute({state:command(initial(),'example'),walker:home,time,present:true})
  const path=f.paths.find(x=>x.source===0&&x.path.kind==='reflection'&&x.path.faces[0]===1)!.path
  const p=new T.Vector3(...world(path.points[1]))
  draw(f,[true,true,true],time,true)
  const arcs=scene.children.filter(m=>m.position.clone().sub(p).length()<.04)
  assert.equal(arcs.length,4)
  console.log(time,path.faces,path.points[1],path.delay,path.levels)
  const sizes=arcs.map(m=>m.scale.x)
  for(const m of arcs){
   m.updateMatrix()
   const pos=m.geometry.attributes.position
   for(let i=0;i<pos.count;i++){
    const v=new T.Vector3(pos.getX(i),pos.getY(i),0).applyMatrix4(m.matrix)
    assert.ok(Math.abs(v.z)<=2.50001&&v.y>=.11999&&v.y<=3.52001)
   }
  }
  draw(f,[true,true,true],time+.4,true)
  assert.deepEqual(arcs.map(m=>m.scale.x),sizes)
  draw({...f,paths:[]},[true,true,true],time,false)
  assert.ok(scene.children.every(m=>!m.visible))
 }
})

test('each street rectangle supports an actual reflected route in the full layout',()=>{
 const g=street(command(initial(),'example'))
 assert.equal(g.surfaces.length,21)
 g.surfaces.forEach(({origin,u,v},id)=>{
  const center=origin.map((x,k)=>x+(u[k]+v[k])/2)
  const point=(sign:number)=>center.map((x,k)=>x+(!u[k]&&!v[k] ? .04 : sign*u[k]*.01))
  const result=solve({...g,listener:point(1),sources:[{at:point(-1),levels:[80,80,80]}]})[0]
  assert.ok(result.paths.some(p=>p.kind==='reflection'&&p.faces.length===1&&p.faces[0]===id&&p.power.every(v=>v>0)),String(id))
 })
})
