import test from 'node:test'
import assert from 'node:assert/strict'
import {initial,command} from '../plaza/model.js'
import {walkBlock} from '../plaza/collision.js'
import {grids,point,summarize,mapBounds,mapPixel,labelFits} from '../plaza/map-math.js'
import {releaseLedger,releaseStats,presentationFence} from '../plaza/acceptance.js'

const state=command(initial(),'example')
for(const present of [true,false])test('quiet map sample respects the exact walker layout '+present,()=>{
 const grid=grids.full
 const rejected=present?[8,-2]:[8,8]
 assert.equal(walkBlock(state,present,{x:rejected[0],z:-rejected[1]}),present?'cafe':'timber')
 const values=Float64Array.from({length:grid.nx*grid.ny},(_,i)=>{
  const [x,y]=point(grid,i)
  return x===rejected[0]&&y===rejected[1]?1:55+i/1000
 })
 const raw=summarize(grid,values),legal=summarize(grid,values,state,present)
 assert.equal(raw.quiet.db,1)
 assert.equal(walkBlock(state,present,{x:legal.quiet.x,z:-legal.quiet.y}),null)
 const allowed=Array.from(values).filter((_,i)=>{
  const [x,y]=point(grid,i)
  return !walkBlock(state,present,{x,z:-y})
 })
 assert.equal(legal.quiet.db,Math.min(...allowed))
 assert.equal(legal.cafe,raw.cafe);assert.equal(legal.mean,raw.mean);assert.equal(legal.count,13)
})
test('map texture agrees with acoustic north and common physical bounds',()=>{
 for(const grid of Object.values(grids)){
  assert.deepEqual(mapBounds(grid),{width:16,height:18,left:-6,top:10,cx:2,cz:-1})
  assert.deepEqual(mapPixel(grid,-6,10,96),[0,0])
  assert.deepEqual(mapPixel(grid,10,-8,96),[1536,1728])
  assert.deepEqual(mapPixel(grid,0,0,96),[576,960])
 }
 assert.equal(labelFits([2.1,2.1],[[2,2]],16,18),false)
 assert.equal(labelFits([.1,5],[],16,18),false)
 assert.equal(labelFits([4,2],[[2,2]],16,18),true)
})
const info=(revision:number,releaseAt:number)=>({revision,releaseAt,handlerAt:releaseAt+1,accepted:true,active:true})
const paint=(revision:number,visibleAt:number)=>({revision,appliedRevision:revision,renderedRevision:revision,stage:'full',appliedAt:visibleAt-4,renderedAt:visibleAt-3,visibleAt})
test('release clock survives late sends and requires matching rendered full',()=>{
 const log=releaseLedger(),s=log.release(info(4,100),null)
 log.painted(paint(3,130))
 log.painted({...paint(4,140),stage:'coarse'})
 log.painted({...paint(4,145),renderedRevision:3})
 assert.equal(s.status,'pending')
 log.painted({...paint(4,190),started:80,sent:135,workerMs:40})
 assert.equal(s.releaseMs,90);assert.equal(s.preRelease,false)
 log.painted(paint(4,250));assert.equal(s.releaseMs,90)
 const z=log.release(info(5,300),paint(5,290))
 assert.equal(z.releaseMs,0);assert.equal(z.preRelease,true)
 const delayed=log.release({...info(6,310),handlerAt:330},paint(6,320))
 assert.equal(delayed.releaseMs,10);assert.equal(log.stats().zero,1)
})
test('cancelled, rejected, missing and superseded attempts stay outside ranks',()=>{
 const log=releaseLedger()
 log.release(info(1,10),null);log.interrupt(1,11,'coalesced')
 log.release(info(2,20),null);log.interrupt(2,21)
 const lost=log.release(info(3,30),null);log.expire(lost.id,30031)
 log.release({...info(4,40),cancelled:true},null)
 log.release({...info(5,50),accepted:false},null)
 log.painted(paint(1,100));log.painted(paint(2,100));log.painted(paint(3,100))
 assert.deepEqual(log.stats(),{attempts:5,valid:0,zero:0,pending:0,interrupted:1,coalesced:1,missing:1,rejected:1,cancelled:1,p50:null,p95:null,max:null,dropped:4})
 for(let n=1;n<=20;n++)log.release(info(10+n,100),paint(10+n,100+n))
 const stats=releaseStats(log.samples)
 assert.equal(stats.valid,20);assert.equal(stats.p50,10);assert.equal(stats.p95,19);assert.equal(stats.max,20)
})
test('presentation requires two visible callbacks and refuses superseded frames',()=>{
 const queue:Array<()=>void>=[]
 let rev=7,clock=100,done=0,aborted=0
 const start=()=>presentationFence({revision:7,current:()=>rev,rendered:()=>7,visible:()=>true,
  frame:(fn:()=>void)=>queue.push(fn),now:()=>++clock,done:()=>done++,abort:()=>aborted++})
 start();assert.equal(done,0);queue.shift()!();assert.equal(done,0)
 rev=8;queue.shift()!();assert.equal(aborted,1);assert.equal(done,0)
 rev=7;start();queue.shift()!();queue.shift()!();assert.equal(done,1);assert.equal(queue.length,0)
})
