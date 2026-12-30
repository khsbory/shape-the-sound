import test from 'node:test'
import assert from 'node:assert/strict'
import {audioClock,playbackExclusion} from '../plaza/audio-clock.js'

test('normal training, sustained slow progression and recovery use original endpoints',()=>{
 for(const rate of [.243,.206,0,.89]){
  const c=audioClock(),ctx={}
  for(let i=0;i<=60;i++)assert.equal(c.sample(ctx,i*500,Math.floor(i*24000/128)*128/48000),false)
  for(let i=1;i<=9;i++)assert.equal(c.sample(ctx,30000+i*500,30+i*.5*rate),false)
  assert.equal(c.sample(ctx,35000,30+5*rate),true)
  assert.equal(c.sample(ctx,35500,30+5.5*rate),true)
  assert.equal(c.ranges.length,1)
  const range=c.ranges[0]
  assert.deepEqual(range.start,{at:30000,contextSeconds:30})
  assert.equal(range.end.at,35500)
  assert.ok(Math.abs(range.rate-rate)<1e-9)
  assert.equal(c.sample(ctx,36000,30.5+5.5*rate),false)
  assert.equal(range.reason,'recovered')
 }
})

test('normal, threshold, brief slowdown and interrupted evidence never qualify',()=>{
 for(const rate of [.9,1,1.01]){
  const c=audioClock(),ctx={}
  for(let i=0;i<=360;i++)assert.equal(c.sample(ctx,i*500,12+i*.5*rate),false)
  assert.deepEqual(c.ranges,[])
 }
 const eligible={playing:true,hidden:false,muted:false,volume:35,state:'running'}
 assert.equal(playbackExclusion(eligible),null)
 for(const change of [{playing:false},{hidden:true},{muted:true},{volume:0},{state:'suspended'}]){
  const c=audioClock(),ctx={},reason=playbackExclusion({...eligible,...change})
  assert.ok(reason)
  c.sample(ctx,0,1);c.sample(ctx,4999,2)
  for(let i=0;i<=80;i++)assert.equal(c.sample(ctx,5000+i*500,2,reason),false)
  assert.equal(c.sample(ctx,45001,2),false)
  assert.equal(c.sample(ctx,50000,3),false)
  assert.equal(c.sample({},50500,0),false)
  assert.deepEqual(c.ranges,[])
 }
})

test('finish does not manufacture a slow interval from a partial sample',()=>{
 const c=audioClock(),ctx={}
 for(let i=0;i<=10;i++)c.sample(ctx,i*500,i*.1)
 c.sample(ctx,5001,1)
 c.interrupt('complete')
 assert.equal(c.ranges[0].end.at,5000)
 assert.equal(c.ranges[0].reason,'complete')
})
