import test from 'node:test'
import assert from 'node:assert/strict'
import {initial,command} from '../plaza/model.js'
import {compute} from '../plaza/engine.js'
import {home,tramY} from '../plaza/street.js'
import {grids,mapTime,prepare,point,sample,summarize,thresholds,band,contours} from '../plaza/map-math.js'

const state=command(initial(),'example')
for(const present of [true,false])test('tram map agrees with fixed café, glass '+present,()=>{
 const g=prepare(state,present)
 const reference=compute({state,present,walker:home,time:mapTime,revision:1,overview:true})
 assert.equal(mapTime,0)
 assert.deepEqual(g.sources[0].at,[-8,tramY(mapTime),1.1])
 assert.deepEqual(g.sources[0],reference.scene.sources[0])
 assert.deepEqual(g.surfaces,reference.scene.surfaces)
 assert.equal(g.sources.length,1)
 for(const grid of Object.values(grids)){
  const values=Float64Array.from({length:grid.nx*grid.ny},(_,i)=>sample(g,...point(grid,i)))
  const summary=summarize(grid,values)
  const anchor=Array.from(values.keys()).filter(i=>point(grid,i).every(n=>n===0))
  assert.equal(anchor.length,1)
  assert.equal(summary.cafe,values[anchor[0]])
  assert.ok(Number.isFinite(summary.cafe))
  assert.ok(Math.abs(summary.cafe-reference.db[0])<=.1)
  assert.equal(summary.quiet.db,Math.min(...values))
  assert.equal(summary.count,grid.step===1?13:5)
  const nearby=Array.from(values).filter((_,i)=>Math.hypot(...point(grid,i))<=2)
  const energy=nearby.reduce((sum,db)=>sum+10**(db/10),0)/nearby.length
  assert.ok(Math.abs(summary.mean-10*Math.log10(energy))<1e-10)
 }
})

test('fixed noise bands and interpolated isolines',()=>{
 assert.deepEqual(thresholds,[55,60,65,70,75,80])
 assert.equal(band(54.99),0)
 assert.equal(band(55),1)
 assert.equal(band(80),6)
 const grid={x0:0,y0:0,step:1,nx:2,ny:2}
 const lines=contours(grid,[50,90,50,90])
 lines.forEach((segments,k)=>{
  assert.equal(segments.length,2)
  for(const pair of segments)for(const [x,y] of pair){
   assert.ok(Math.abs(x-(thresholds[k]-50)/40)<1e-10)
   assert.ok(y>=0&&y<=1)
  }
 })
 assert.throws(()=>summarize(grid,[50,60]))
 assert.throws(()=>summarize(grid,[50,60,70,NaN]))
})
