import test from 'node:test'
import assert from 'node:assert/strict'
import {audit} from '../tools/continuity.js'
import {compute} from '../plaza/engine.js'
import {command,initial} from '../plaza/model.js'
import {home} from '../plaza/street.js'
test('all paths, three independent sweeps',()=>{
 for(const {failures,peaks} of audit()){
  assert.equal(peaks.length,9)
  assert.deepEqual(failures,[])
 }
})
test('street glass A/B and independent listener',()=>{
 const q={walker:home,state:command(initial(),'example'),time:0,present:true}
 const a=compute(q),b=compute({...q,present:false}),c=compute({...q,walker:{...home,x:0}})
 assert.ok(a.scene.surfaces.length>=20&&a.win&&!b.win)
 assert.deepEqual(a.db,c.db)
 assert.notDeepEqual(a.paths,c.paths)
 assert.deepEqual(a.scene.listener,b.scene.listener)
 const again=compute(q)
 assert.deepEqual(a.paths,again.paths)
 assert.deepEqual(a.db,again.db)
 assert.deepEqual(a.delta,again.delta)
 for(const key of [1,2,3]){
  const state=command(command(q.state,'select',key),'east')
  const moved=compute({...q,state})
  assert.notDeepEqual(moved.scene.surfaces[key],a.scene.surfaces[key])
  assert.notDeepEqual(moved.paths,a.paths)
 }
 const moved=compute({...q,time:2})
 assert.notDeepEqual(moved.paths,a.paths)
 assert.deepEqual(compute(q).paths,a.paths)
})

import {layout} from '../tools/fixture.ts'
import {solve} from '../src/acoustic.ts'
test('prepared planes survive in-place edits and listener changes without stale levels',()=>{
 const scene=layout(0)
 const baseline=solve(scene)
 scene.surfaces[1].origin[1]-=6
 assert.deepEqual(solve(scene),solve(layout(-6)))
 scene.surfaces[1].origin[1]+=6
 scene.surfaces[0].absorption[0]=1
 assert.notDeepEqual(solve(scene),baseline)
 scene.surfaces[0].absorption[0]=.08
 scene.sources[1].at[1]=5
 assert.notDeepEqual(solve(scene)[1],baseline[1])
 scene.sources[1].at[1]=7
 scene.listener[1]=1
 assert.notDeepEqual(solve(scene),baseline)
 scene.listener[1]=0
 assert.deepEqual(solve(scene),baseline)
})
