import test from 'node:test'
import assert from 'node:assert/strict'
import {initial,command,evaluate,liveFrame} from '../plaza/model.js'
import {home,walk,cameraPose,tramY,submit} from '../plaza/street.js'
test('eye and overview are independent of walking and aspect',()=>{
 const a=cameraPose(home,false,1.8), b=cameraPose(home,true,1)
 assert.ok(a.eye[1]>=1.65&&a.eye[1]<=1.7&&a.target[2]<a.eye[2])
 assert.ok(b.eye[1]>15&&b.eye[2]>0)
 assert.ok(cameraPose(home,true,.6).fov>b.fov)
 const p=walk(home,1,1,0,.1)
 assert.ok(Math.abs(Math.hypot(p.x-home.x,p.z-home.z)-.3)<1e-8)
 assert.deepEqual(walk(home,0,0,0,1),home)
 assert.ok(walk(home,1,0,0,100).z>=-18)
})
test('tram follows rail and never changes A/B',()=>{
 for(const s of [initial(),command(initial(),'example')]){
  const score=evaluate(s),f=liveFrame(score,3)
  assert.deepEqual(f.scene.sources[0].at,[-8,tramY(3),1.1])
  assert.ok(Math.abs(tramY(3.01)-tramY(3))<.05)
  assert.notEqual(tramY(3),0)
  assert.deepEqual(score,evaluate(s))
  let seen
  submit(f,x=>seen=x,x=>assert.equal(x,seen))
  assert.equal(seen,f)
  for(const {source,path} of f.paths)assert.deepEqual(path.points[0],f.scene.sources[source].at)
 }
})

import {capture} from "../plaza/street.js"
test("one deferred still submission and no readiness on failure",()=>{
 for(const shot of ["eye","overview"])for(const error of [true,false]){
  const queue=[],data={}
  let calls=0,failed=false
  capture(shot,data,fn=>queue.push(fn),()=>{
   calls++
   assert.equal(data.stillReady,undefined)
   if(error)throw Error("lost")
  },()=>failed=true)
  assert.equal(calls,0)
  assert.equal(queue.length,1)
  queue.shift()()
  assert.equal(queue.length,0)
  assert.equal(calls,1)
  assert.equal(failed,error)
  assert.equal(data.frameCount,error?"0":"1")
  assert.equal(data.stillReady,error?undefined:shot)
 }
})
