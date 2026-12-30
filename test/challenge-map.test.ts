import test from 'node:test'
import assert from 'node:assert/strict'
import {challenges,startPose,step} from '../plaza/challenges.js'
import {compute} from '../plaza/engine.js'
import {home,tramY} from '../plaza/street.js'
import {grids,point,mapTime,mapLayoutKey,prepare,profileTime,sample,summarize} from '../plaza/map-math.js'
import {matchesMapProfile} from '../plaza/map.js'
import {mapCadence,mapWorkQueue} from '../plaza/map-cadence.js'

const grid=grids.coarse
function gridValues(g:ReturnType<typeof prepare>){
 return Array.from({length:grid.nx*grid.ny},(_,i)=>{
  const [x,y]=point(grid,i)
  return sample(g,x,y)
 })
}
test('단계별 고정 시각의 카페 표본과 즉시 계산이 일치한다',()=>{
 let state=startPose()
 for(let i=0;i<9;i++){
  const result=step(state,'north');assert.ok(!result.reason);state=result.state
 }
 const keys=new Set<string>()
 for(const c of challenges)for(const present of [true,false]){
  const profile={id:c.id,time:c.time,epoch:2}
  const g=prepare(state,present,profile),values=gridValues(g)
  const summary=summarize(grid,values,state,present,profile)
  const f=compute({state,present,walker:home,time:99,revision:1,overview:true,challengeId:c.id})
  assert.equal(f.time,c.time);assert.equal(g.sources[0].at[1],tramY(c.time))
  assert.ok(Math.abs(summary.cafe-f.db[0])<1e-8)
  assert.equal(f.objective.id,c.id);assert.equal(f.objective.tram,tramY(c.time))
  const data={time:c.time,challengeId:c.id,epoch:2,summary,source:g.sources[0].at}
  assert.ok(matchesMapProfile(data,profile));assert.ok(!matchesMapProfile({...data,time:99},profile))
  assert.ok(!matchesMapProfile(data,{...profile,epoch:3}));assert.ok(!matchesMapProfile(data,null))
  keys.add(mapLayoutKey(state,present,profile))
 }
 assert.equal(keys.size,6)
 const profile={id:'cafe',time:0,epoch:2}
 assert.notEqual(mapLayoutKey(state,true,profile),mapLayoutKey(state,true,{...profile,epoch:3}))
 assert.notEqual(mapLayoutKey(state,true,profile),mapLayoutKey(state,true))
 assert.equal(profileTime(),mapTime);assert.equal(prepare(state,true).sources[0].at[1],tramY(0))
 assert.deepEqual(Object.keys(summarize(grid,gridValues(prepare(state,true)),state,true)),['quiet','cafe','mean','count','radius'])
 for(const p of [{...profile,time:NaN},{...profile,time:1},{...profile,id:'bad'},{...profile,epoch:-1}])assert.throws(()=>prepare(state,true,p))
})

test('같은 배치의 이전 단계 작업을 취소하고 새 프로필만 승격한다',async()=>{
 const output:string[]=[],jobs:any[]=[],errors:unknown[]=[]
 let resume!:()=>void
 const wait=new Promise<void>(resolve=>{resume=resolve})
 const queue=mapWorkQueue({create:(job:any)=>job,async compute(job:any,stage:string){if(job.revision===1)await wait;return job.profile.id+'/'+stage},emit:(v:string)=>output.push(v),fail:(_:number,e:unknown)=>errors.push(e)})
 const cadence=mapCadence({now:()=>0,send:(revision:number,mode:string)=>queue.accept({revision,mode,profile:jobs[revision]})})
 jobs[1]={id:'north',time:challenges[1].time,epoch:1};cadence.change(1,true)
 cadence.cancel();queue.accept({revision:2,cancel:true})
 jobs[3]={id:'pair',time:challenges[2].time,epoch:2};cadence.change(3);cadence.finish(3)
 resume();await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(errors,[]);assert.deepEqual(output,['pair/coarse','pair/full'])
})
