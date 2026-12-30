import test from 'node:test'
import assert from 'node:assert/strict'
import {initial,command} from '../plaza/model.js'
import {home} from '../plaza/street.js'
import {walkBlock,navigate} from '../plaza/collision.js'
import {grids,point,prepare,sample,summarize,walkingRoutes,landmarkDescription,labelClear} from '../plaza/map-math.js'

const state=command(initial(),'example')
function verifyRoute(layout:ReturnType<typeof initial>,present:boolean,route:Array<{x:number,z:number}>,x:number,y:number){
 assert.ok(route.length>=2)
 assert.deepEqual(route[0],home)
 assert.equal(route.at(-1)!.x,x)
 assert.equal(route.at(-1)!.z,-y)
 for(let i=1;i<route.length;i++){
  const a=route[i-1],b=route[i]
  assert.ok(b.x>=-12&&b.x<=11&&b.z>=-18&&b.z<=18)
  assert.ok(Math.hypot(b.x-a.x,b.z-a.z)>0)
  assert.equal(walkBlock(layout,present,a,b),null)
  const target={...b,yaw:home.yaw}
  const result=navigate(layout,present,{...a,yaw:home.yaw},target)
  assert.equal(result.reason,null)
  assert.deepEqual(result.walker,target)
 }
}
for(const present of [true,false]){
 test('home reaches acoustic (9,6) by swept walking transitions, glass '+present,t=>{
  const routes=walkingRoutes(state,present)
  const target={x:9,z:-6}
  assert.equal(walkBlock(state,present,target),null)
  assert.ok(walkBlock(state,present,home,target))
  const path=routes.path(9,6)
  assert.ok(path)
  assert.ok(path.length>2)
  verifyRoute(state,present,path,9,6)
  assert.deepEqual(walkingRoutes(state,present).path(9,6),path)
  t.diagnostic(JSON.stringify({present,target:[9,6],reachable:true,route:path.map(p=>[p.x,-p.z])}))
 })
 test('measured map minimum has a complete home route, glass '+present,t=>{
  const g=prepare(state,present),grid=grids.full
  const values=Float64Array.from({length:grid.nx*grid.ny},(_,i)=>sample(g,...point(grid,i)))
  const result=summarize(grid,values,state,present)
  const routes=walkingRoutes(state,present)
  const {x,y,db}=result.quiet
  const path=routes.path(x,y)
  assert.ok(path)
  verifyRoute(state,present,path,x,y)
  const index=Array.from(values.keys()).find(i=>{const [u,v]=point(grid,i);return u===9&&v===6})
  assert.notEqual(index,undefined)
  assert.ok(db<=values[index!])
  for(let i=0;i<values.length;i++)if(values[i]<db){
   const [u,v]=point(grid,i)
   assert.equal(routes.path(u,v),null)
  }
  const raw=summarize(grid,values)
  assert.equal(result.cafe,raw.cafe)
  assert.equal(result.mean,raw.mean)
  assert.equal(result.count,13)
  t.diagnostic(JSON.stringify({present,quiet:result.quiet,dbAt9_6:values[index!],route:path.map(p=>[p.x,-p.z])}))
 })
 test('reachable minimum excludes an open point across the protected rails, glass '+present,()=>{
  const grid={x0:-11,y0:0,step:1,nx:12,ny:1}
  const values=Float64Array.from({length:12},(_,i)=>i===0?1:50+i)
  assert.equal(walkBlock(state,present,{x:-11,z:0}),null)
  assert.equal(walkingRoutes(state,present).path(-11,0),null)
  const raw=summarize(grid,values),legal=summarize(grid,values,state,present)
  assert.equal(raw.quiet.db,1)
  assert.ok(legal.quiet.x>=-6)
  assert.equal(legal.cafe,raw.cafe)
  assert.equal(legal.mean,raw.mean)
 })
}

test('home connects through another vertex when the nearest vertex is blocked',()=>{
 const layout=structuredClone(state)
 layout[1]=[-6,-8,0]
 // The endpoint at acoustic Y=-10.5 blocks home too. Move it north
 // to leave the exact home clear and obstruct the nearest northern vertex.
 layout[1]=[-6,-7.5,0]
 assert.equal(walkBlock(layout,true,home),null)
 assert.equal(walkBlock(layout,true,{x:-6,z:10}),'glass')
 const route=walkingRoutes(layout,true).path(9,6)
 assert.ok(route)
 verifyRoute(layout,true,route,9,6)
})

test('blocked home cannot seed the graph or produce a quiet sample',()=>{
 const layout=structuredClone(state)
 layout[1]=[-6,-8,0]
 assert.equal(walkBlock(layout,true,home),'glass')
 assert.equal(walkingRoutes(layout,true).path(9,6),null)
 assert.throws(()=>summarize(grids.full,new Float64Array(323).fill(60),layout,true),/reachable/)
 assert.ok(walkingRoutes(layout,false).path(9,6))
})

test('landmark descriptions use authored positions and measured directions',()=>{
 assert.equal(landmarkDescription({x:9,y:6}),'About 3.0 m east of the fountain')
 assert.equal(landmarkDescription({x:9,y:6},true),'분수 기준 동쪽 약 3.0 m')
 assert.equal(landmarkDescription({x:0,y:7}),'Musician')
 assert.equal(landmarkDescription({x:0,y:0},true),'카페')
 assert.match(landmarkDescription({x:-5,y:-8}),/southwest of the café/)
})

test('a partial overlap suppresses the entire padded contour label',()=>{
 assert.equal(labelClear([5,5],[]),true)
 assert.equal(labelClear([5,5],[[5.45,4.9,6,5.1]]),false)
 assert.equal(labelClear([5,5],[[4.8,5.33,5.2,5.8]]),false)
 assert.equal(labelClear([5,5],[[4,4,6,6]]),false)
 assert.equal(labelClear([5,5],[[5.6,4.9,6,5.1]]),true)
})
