import test from 'node:test'
import assert from 'node:assert/strict'
import {introMode,storyPose} from '../plaza/intro-story.js'
import {introClock,introPCM,introTelemetry,introPaintPoll} from '../plaza/intro-record.js'
import {compute} from '../plaza/engine.js'

const mode=(q:string)=>introMode(new URLSearchParams(q))

test('명시적인 단독 녹음 쿼리만 허용한다',()=>{
 assert.deepEqual(mode('introRecord=1'),{kind:'record'})
 assert.deepEqual(mode(''),{kind:'prompt'})
 for(const q of ['introRecord=0','introRecord=01','introRecord=true','introRecord=','introRecord=1&introRecord=1','introRecord=1&record=180','introRecord=1&fps=30','introRecord=1&shot=intro-1','introRecord=1&benchmark=worker','introRecord=1&soundCase=still','introRecord=1&release=1','introRecord=1&x=1'])assert.equal(mode(q),null)
 for(const s of [1,5,9])assert.deepEqual(mode('shot=intro-'+s),{kind:'still',second:s})
})

test('늦은 콜백에서도 워클릿 기준 시각과 종료 프레임을 유지한다',()=>{
 const c=introClock(48000,115200)
 assert.equal(c.tick(2.65).second,.25)
 assert.equal(c.tick(3.4).second,1)
 assert.equal(c.read((c.endFrame-1)/48000).ended,false)
 assert.equal(c.tick(10.4).ended,true)
 assert.equal(c.endFrame,499200)
 assert.throws(()=>c.tick(10.4))
 assert.throws(()=>c.tick(10.3))
 assert.throws(()=>c.read(NaN))
 assert.throws(()=>introClock(0,1))
})

test('같은 오디오 프레임의 화면 폴링은 관측과 제출을 반복하지 않는다',()=>{
 const rate=48000,clock=introClock(rate,96000),samples:number[]=[]
 const poll=introPaintPoll(rate,{tick:clock.tick,sample:(s:number)=>samples.push(s)})
 const seconds=96128/rate
 assert.equal(poll(seconds,1).second,128/rate)
 assert.deepEqual(poll(seconds,2),{frame:96128,second:-1,ended:false})
 assert.equal(poll(seconds+.1/rate,3).second,-1)
 assert.deepEqual(samples,[seconds])
 assert.throws(()=>poll(96000/rate,4),/Repeated or regressing intro clock/)
 assert.throws(()=>poll(NaN,5),/Invalid context clock/)
 assert.equal(poll(96256/rate,6).second,256/rate)
 assert.equal(poll(10,7).ended,true)
 assert.deepEqual(poll(10,8),{frame:480000,second:-1,ended:true})
 assert.deepEqual(samples,[seconds,96256/rate,10])
 assert.throws(()=>clock.tick(10),/Repeated or regressing intro clock/)
})

function prepared(rate=48000){
 const p=introPCM(rate)
 const warm=Math.ceil(rate*2/128)*128,first=256,origin=first+warm
 const send=(m:any)=>p.receive(m,100,m.frame===undefined?origin/rate:m.frame/rate)
 send({type:'monitor',frame:first,firstFrame:first,observedFrames:0,contiguousFrames:0,missingFrames:0,gapCount:0,rate})
 p.arm()
 send({type:'preroll-end',frame:origin,firstFrame:first,observedFrames:warm,contiguousFrames:warm,missingFrames:0,gapCount:0,rate})
 send({type:'begin',frame:origin,rate,channels:2,quantumFrames:128,contiguousFrames:warm})
 return {p,send,origin,warm,rate}
}

function chunk(seq:number,startFrame:number,count:number,left=1200,right=-900){
 const buffer=new ArrayBuffer(count*4),view=new DataView(buffer)
 for(let i=0;i<count;i++){
  view.setInt16(i*4,left,true);view.setInt16(i*4+2,right,true)
 }
 return {type:'chunk',seq,startFrame,count,buffer}
}

test('44.1 및 48 kHz에서 정확히 8초인 스테레오 PCM16 WAV를 내보낸다',async()=>{
 for(const rate of [44100,48000]){
  const {p,send,origin,warm}=prepared(rate)
  let frames=0,seq=0
  while(frames<p.target){
   const count=Math.min(4096,p.target-frames)
   const m=chunk(seq++,origin+frames,count)
   send(m)
   new Uint8Array(m.buffer).fill(0)
   frames+=count
  }
  send({type:'end',frames,chunks:seq,endFrame:origin+frames,missingFrames:0,gapCount:0})
  const s=p.summary(),blob=p.blob(),bytes=new DataView(await blob.arrayBuffer())
  assert.equal(s.pcm.complete,true);assert.equal(s.pcm.policy,'window')
  assert.equal(s.pcm.durationSeconds,8);assert.equal(s.pcm.samples,rate*16)
  assert.equal(s.pcm.firstContextFrame,origin);assert.equal(s.pcm.endContextFrameExclusive,origin+rate*8)
  assert.equal(s.preRoll.warmEnd.contiguousFrames,warm)
  assert.deepEqual(s.signal.nonzeroSamples,[frames,frames]);assert.deepEqual(s.signal.fullScaleSamples,[0,0])
  assert.equal(blob.size,44+frames*4)
  assert.equal(bytes.getUint16(20,true),1);assert.equal(bytes.getUint16(22,true),2)
  assert.equal(bytes.getUint32(24,true),rate);assert.equal(bytes.getUint16(34,true),16)
  assert.equal(bytes.getUint32(40,true),frames*4)
  assert.equal(bytes.getInt16(44,true),1200);assert.equal(bytes.getInt16(46,true),-900)
  assert.equal(bytes.getInt16(blob.size-2,true),-900)
  assert.throws(()=>send({type:'end'}))
 }
})

test('누락과 잘못된 순서 및 불완전한 종료는 성공으로 처리하지 않는다',()=>{
 for(const kind of ['gap','sequence','short','fault','repeat','empty','rail']){
  const {p,send,origin,rate,warm}=prepared(128)
  if(kind==='sequence')assert.throws(()=>send(chunk(1,origin,4)))
  if(kind==='repeat')assert.throws(()=>send({type:'begin',frame:origin,rate,channels:2,quantumFrames:128,contiguousFrames:warm}))
  if(kind==='fault')assert.throws(()=>send({type:'fault',kind:'context-frame-regression'}))
  if(kind==='gap'){
   send(chunk(0,origin,4))
   assert.throws(()=>send({type:'gap',kind:'context-frame-gap',expected:origin+4,contextFrame:origin+8,endFrame:origin+8,offsetFrames:4,missingFrames:4,observedJumpFrames:4,frames:4,seq:1}))
   assert.equal(p.summary().pcm.missingFrames,4)
   assert.equal(p.partial().size,60)
  }
  if(kind==='short'){
   send(chunk(0,origin,4))
   assert.throws(()=>send({type:'end',frames:4,chunks:1,endFrame:origin+4,missingFrames:0,gapCount:0}))
  }
  if(kind==='empty'||kind==='rail'){
   send(chunk(0,origin,p.target,kind==='empty'?0:32767,12))
   assert.throws(()=>send({type:'end',frames:p.target,chunks:1,endFrame:origin+p.target,missingFrames:0,gapCount:0}))
  }
  assert.throws(()=>p.blob())
  assert.equal(p.summary().failed,true)
 }
})

test('실제 카페 계산 결과와 벽 이동 제출 시각을 기록한다',()=>{
 const rate=48000,origin=rate*3,telemetry=introTelemetry(rate,false)
 let revision=0
 function solve(second:number){
  const pose=storyPose(second)
  return {pose,frame:compute({...pose,revision:++revision})}
 }
 const first=solve(0)
 telemetry.prepare(first.frame,first.pose,rate,rate,{})
 telemetry.begin(origin)
 // The new two-second slide still requires every single wall submission.
 const times=[1,1.5,...Array.from({length:12},(_,i)=>1.5+(i+1)/6),7,7.95]
 for(const second of times){
  const {frame,pose}=solve(second),at=origin+Math.round(second*rate)
  telemetry.observe(frame,pose,at,at+128,{})
  telemetry.sample((at+128)/rate)
 }
 assert.equal(telemetry.verify(),true)
 const summary=telemetry.summary()
 assert.equal(summary.wallEvents.length,12)
 assert.deepEqual(summary.wallEvents.map((e:any)=>e.scheduledSecond),Array.from({length:12},(_,i)=>1.5+(i+1)/6))
 assert.deepEqual(summary.nearest.map((n:any)=>n.submission.phase),['before','change','after'])
 assert.deepEqual(summary.wallEvents.map((e:any)=>e.wall),Array.from({length:12},(_,i)=>[-4,-6+(i+1)*.5,0]))
 assert.deepEqual(summary.nearest.map((e:any)=>e.submission.step),[0,6,12])
 assert.deepEqual(summary.nearest.map((e:any)=>e.submission.wall),[[-4,-6,0],[-4,-3,0],[-4,0,0]])
 for(const n of summary.nearest as any[]){
  assert.equal(n.submission.db.length,3)
  assert.equal(n.submission.delta.length,3)
  assert.ok(n.submission.pathCount>0)
  assert.deepEqual(n.submission.listener,[0,0,1.3])
 }
 const late=solve(7.99)
 assert.throws(()=>telemetry.observe(late.frame,late.pose,origin+rate*8,origin+rate*8,{}))
})

test('벽 단계가 빠지거나 관측 자료가 부족하면 실패한다',()=>{
 const t=introTelemetry(48000,false),p=storyPose(0),f=compute({...p,revision:1})
 t.prepare(f,p,0,0,{})
 t.begin(96000)
 assert.throws(()=>t.verify())
 const next=storyPose(2)
 assert.throws(()=>t.observe(compute({...next,revision:2}),next,192000,192000,{}),/Skipped glass movement/)
 assert.throws(()=>t.begin(96000))
})
