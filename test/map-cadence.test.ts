import test from 'node:test'
import assert from 'node:assert/strict'
import {mapCadence,previewIntervalMs,quietMs,mapForFrame,currentFull,gridSampler,mapWorkQueue} from '../plaza/map-cadence.js'
import {initial,command} from '../plaza/model.js'
import {grids,point,prepare,sample,summarize} from '../plaza/map-math.js'
import {releaseLedger} from '../plaza/acceptance.js'

function clock(){
 let time=0,serial=0
 const tasks=new Map<number,{at:number,fn:()=>void}>()
 const sent:Array<{at:number,revision:number,mode:string}>=[]
 function schedule(fn:()=>void,delay:number){
  const id=++serial
  tasks.set(id,{at:time+delay,fn})
  return id
 }
 function advance(ms:number){
  const end=time+ms
  for(;;){
   const next=[...tasks].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0]
   if(!next)break
   const [id,t]=next
   tasks.delete(id);time=t.at;t.fn()
  }
  time=end
 }
 const cadence=mapCadence({now:()=>time,schedule,unschedule:(id:number)=>tasks.delete(id),
  send:(revision:number,mode:string)=>sent.push({at:time,revision,mode})})
 return {cadence,sent,advance,tasks}
}

test('continuous layout edits produce previews and one quiet promotion',()=>{
 const {cadence,sent,advance,tasks}=clock()
 for(let i=1;i<=12;i++){
  cadence.change(i)
  if(i<12)advance(250)
 }
 assert.equal(sent.length,12)
 assert.ok(sent.every((s,i)=>s.mode==='coarse'&&s.revision===i+1))
 advance(quietMs-1)
 assert.equal(sent.length,12)
 advance(1)
 assert.deepEqual(sent.at(-1),{at:11*250+quietMs,revision:12,mode:'promote'})
 advance(5000)
 assert.equal(sent.length,13);assert.equal(tasks.size,0)
})

test('burst coalesces waiting previews without extending their throttle deadline',()=>{
 const {cadence,sent,advance}=clock()
 cadence.change(1)
 for(let i=2;i<=5;i++){advance(15);cadence.change(i)}
 assert.equal(sent.length,1)
 advance(previewIntervalMs-60)
 assert.deepEqual(sent.at(-1),{at:previewIntervalMs,revision:5,mode:'coarse'})
 advance(quietMs)
 assert.deepEqual(sent.map(s=>s.mode),['coarse','coarse','promote'])
})

test('release starts unsent work immediately and invalidates queued timer callbacks',()=>{
 const {cadence,sent,advance,tasks}=clock()
 cadence.change(1);advance(10);cadence.change(2)
 const abandoned=[...tasks.values()].map(t=>t.fn)
 assert.equal(cadence.finish(1),false)
 assert.equal(cadence.finish(2),true)
 assert.deepEqual(sent.at(-1),{at:10,revision:2,mode:'both'})
 assert.equal(cadence.finish(2),false)
 abandoned.forEach(fn=>fn());advance(1000)
 assert.equal(sent.length,2)
})

test('release promotes an in-flight preview exactly once',()=>{
 const {cadence,sent,advance}=clock()
 cadence.change(7);advance(12)
 assert.equal(cadence.finish(7),true)
 assert.deepEqual(sent.at(-1),{at:12,revision:7,mode:'promote'})
 advance(quietMs*2)
 assert.equal(sent.length,2)
})

test('cancel and supersession reject obsolete callbacks and releases',()=>{
 const {cadence,sent,advance,tasks}=clock()
 cadence.change(1);advance(5);cadence.change(2)
 const obsolete=[...tasks.values()].map(t=>t.fn)
 cadence.cancel();obsolete.forEach(fn=>fn())
 assert.equal(cadence.finish(2),false)
 advance(1000);assert.equal(sent.length,1)
 cadence.change(3,true)
 assert.equal(sent.at(-1)?.mode,'both')
 assert.equal(cadence.finish(3),false)
 advance(1000);assert.equal(sent.length,2)
})

test('retained map keeps its real identity and cannot complete a current release',()=>{
 const old=Object.freeze({revision:2,stage:'full',values:Object.freeze([61])})
 const preview=Object.freeze({revision:4,stage:'coarse'})
 const full=Object.freeze({revision:4,stage:'full'})
 assert.equal(mapForFrame(null,old,4,true),old)
 assert.equal(mapForFrame(null,old,4,false),null)
 assert.equal(mapForFrame(preview,old,4,true),preview)
 assert.equal(mapForFrame(full,old,4,true),full)
 assert.equal(currentFull(old,4),false)
 assert.equal(currentFull(preview,4),false)
 assert.equal(currentFull(full,4),true)
 const ledger=releaseLedger()
 const attempt=ledger.release({revision:4,accepted:true,active:true,releaseAt:20,handlerAt:21},null)
 const times={appliedAt:25,renderedAt:26,visibleAt:40}
 ledger.painted({...old,...times,appliedRevision:2,renderedRevision:2})
 ledger.painted({...preview,...times,appliedRevision:4,renderedRevision:4})
 assert.equal(attempt.status,'pending')
 ledger.painted({...full,...times,appliedRevision:4,renderedRevision:4})
 assert.equal(attempt.status,'complete');assert.equal(attempt.releaseMs,20)
})

function workHarness(){
 const starts:string[]=[],replies:string[]=[],errors:string[]=[],created:number[]=[]
 const waiting:Array<()=>void>=[]
 const queue=mapWorkQueue({
  create:(job:{revision:number})=>{created.push(job.revision);return job},
  compute:(job:{revision:number},stage:string,current:()=>boolean)=>new Promise(resolve=>{
   const name=job.revision+'/'+stage
   starts.push(name)
   waiting.push(()=>resolve(current()?name:null))
  }),
  emit:(name:string)=>replies.push(name),
  fail:(revision:number,error:unknown)=>errors.push(revision+'/'+String(error))
 })
 async function complete(){
  assert.ok(waiting.length)
  waiting.shift()!()
  await Promise.resolve();await Promise.resolve()
 }
 return {queue,starts,replies,errors,created,complete}
}

test('worker promotes a running preview and reuses its work object',async()=>{
 const {queue,starts,replies,created,complete}=workHarness()
 queue.accept({revision:2,mode:'coarse'})
 assert.equal(queue.accept({revision:2,mode:'promote'}),true)
 assert.equal(queue.accept({revision:2,mode:'promote'}),false)
 await complete();await complete()
 assert.deepEqual(starts,['2/coarse','2/full'])
 assert.deepEqual(replies,starts);assert.deepEqual(created,[2])
})

test('worker parks after preview and ignores promotion following cancellation',async()=>{
 const {queue,starts,replies,complete}=workHarness()
 queue.accept({revision:2,mode:'coarse'});await complete()
 assert.deepEqual(starts,['2/coarse'])
 queue.accept({revision:3,cancel:true})
 assert.equal(queue.accept({revision:2,mode:'promote'}),false)
 queue.accept({revision:4,mode:'coarse'});await complete()
 assert.equal(queue.accept({revision:4,mode:'promote'}),true)
 await complete()
 assert.deepEqual(replies,['2/coarse','4/coarse','4/full'])
})

test('worker drops obsolete slices and preserves default benchmark stages',async()=>{
 const {queue,starts,replies,errors,complete}=workHarness()
 queue.accept({revision:1})
 await complete()
 assert.deepEqual(starts,['1/coarse','1/full'])
 queue.accept({revision:2,cancel:true})
 queue.accept({revision:3,mode:'coarse'})
 await complete()
 queue.accept({revision:4,cancel:true})
 queue.accept({revision:5})
 await complete();await complete();await complete()
 assert.deepEqual(replies,['1/coarse','5/coarse','5/full'])
 assert.deepEqual(errors,[])
})

for(const present of [true,false])test('coarse promotion reproduces every full node and reachable summary, glass '+present,()=>{
 const state=command(initial(),'example'),before=structuredClone(state)
 const g=prepare(state,present),independent=prepare(structuredClone(state),present)
 const sampler=gridSampler(point,(x:number,y:number)=>sample(g,x,y))
 const coarse=Float64Array.from({length:90},(_,i)=>sampler.read(grids.coarse,i))
 assert.equal(sampler.solves,90)
 const transferred=structuredClone(coarse,{transfer:[coarse.buffer]})
 assert.equal(coarse.byteLength,0)
 const full=Float64Array.from({length:323},(_,i)=>sampler.read(grids.full,i))
 const direct=Float64Array.from({length:323},(_,i)=>sample(independent,...point(grids.full,i)))
 assert.equal(sampler.solves,323)
 assert.deepEqual(full,direct)
 for(let i=0;i<transferred.length;i++){
  const [x,y]=point(grids.coarse,i)
  const index=(y-grids.full.y0)*grids.full.nx+x-grids.full.x0
  assert.equal(transferred[i],full[index])
 }
 assert.deepEqual(summarize(grids.full,full,state,present),summarize(grids.full,direct,state,present))
 assert.deepEqual(state,before)
})
