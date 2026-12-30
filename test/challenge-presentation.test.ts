import test from 'node:test'
import assert from 'node:assert/strict'
import {compute} from '../plaza/engine.js'
import {introDuration,storyPose,storyStep,stepSecond,certifiedSteps,checkStoryFrame} from '../plaza/intro-story.js'
import {challengeComparison} from '../plaza/challenge-comparison.js'
import {home} from '../plaza/street.js'
import {replay} from '../tools/challenge-audit.mjs'
import {sourceEnergy} from '../plaza/source-energy.js'
import {grids,point,prepare,sample,summarize,mapLayoutKey} from '../plaza/map-math.js'
import {matchesMapProfile} from '../plaza/map.js'

function introFrame(second:number){
 const pose=storyPose(second)
 return checkStoryFrame(compute({...pose,revision:Math.round(second*600)}),pose)
}

function energy(frame:any,source:number){
 const {dry,late}=sourceEnergy(frame.paths)[source]
 return [...dry,...late].reduce((sum:number,value:number)=>sum+value,0)
}

test('라이브 소개는 8초이며 1.5초부터 3.5초까지 승인된 열두 이동을 재생한다',()=>{
 assert.equal(introDuration,8)
 const states=certifiedSteps()
 assert.deepEqual([0,1.499999,1.5,3.499999,3.5,7.999999].map(t=>storyPose(t).phase),
  ['before','before','change','change','after','after'])
 assert.equal(storyStep(1.5),0)
 for(let i=1;i<=12;i++){
  const t=stepSecond(i)
  assert.ok(Math.abs(t-(1.5+i/6))<1e-9)
  assert.equal(storyStep(t-.000001),i-1)
  assert.equal(storyStep(t),i)
  assert.deepEqual(storyPose(t).state,states[i])
 }
 for(const t of [3.5,5,7.999999,8])assert.deepEqual(storyPose(t).state,states[12])
})

test('첫 1.5초의 실제 카페 재생 경로는 큰 트램 소리를 유지하고 3.5초에 차음된다',()=>{
 const states=certifiedSteps()
 const after=introFrame(3.5)
 for(const t of [0,.25,.5,.75,1,1.25,1.499999]){
  const before=introFrame(t)
  const original=compute({...storyPose(t),state:states[0],revision:before.revision})
  assert.deepEqual(before.state,states[0])
  assert.deepEqual(before.scene,original.scene)
  assert.deepEqual(before.paths,original.paths)
  assert.ok(before.paths.some((p:any)=>p.source===0&&p.path.kind==='direct'))
  for(const source of [0,1]){
   assert.ok(energy(before,source)>0)
   assert.equal(energy(before,source),energy(original,source))
  }
 }
 const before=introFrame(1.499999)
 assert.ok(!after.paths.some((p:any)=>p.source===0&&p.path.kind==='direct'))
 assert.ok(energy(after,0)>0)
 assert.ok(after.db[0]<before.db[0]-6)
 assert.ok(Math.abs(after.db[1]-before.db[1])<2)
 assert.ok(10*Math.log10(energy(before,0)/energy(after,0))>6)
 assert.deepEqual(after.state,states[12])
})

function winning(epoch=7,revision=41){
 const state=replay(['west','west','west','north','north','turn'])
 const frame=compute({state,walker:home,time:999,revision,overview:true,present:true,challengeId:'pair',receiver:'bench'})
 assert.equal(frame.objective.pass,true)
 return {...frame,challengeEpoch:epoch}
}

function reference(winner:any,present:boolean){
 return compute({state:structuredClone(winner.state),walker:{...home},time:winner.time,
  revision:winner.revision,overview:true,present,challengeId:winner.objective.id,receiver:'cafe'})
}

function fixture(winner:any){
 let now=10,id=0,enabled=true
 const jobs=new Map<number,()=>void>()
 const audio:any[]=[],views:any[]=[],events:any[]=[]
 // show의 두 번째 인수는 현재 장면에 제출할 독립 프레임이다.
 // 기존처럼 단계 문자열만 전달하면 화면에는 설치된 승리 프레임이 남는다.
 const comparison=challengeComparison({
  clock:()=>now,enabled:()=>enabled,
  apply:(frame:any)=>audio.push(frame),
  show:(phase:string,frame?:any)=>views.push({phase,frame:frame??winner}),
  record:(event:any)=>events.push(event),
  schedule:(fn:()=>void)=>{jobs.set(++id,fn);return id},
  unschedule:(ticket:number)=>jobs.delete(ticket)
 })
 function tick(time:number){
  now=time
  const pending=[...jobs.values()]
  jobs.clear()
  for(const callback of pending)callback()
 }
 return {comparison,audio,views,events,jobs,tick,mute:()=>{enabled=false;comparison.refresh()}}
}

function checkView(view:any,audio:any,winner:any,present:boolean){
 const expected=reference(winner,present),frame=view.frame
 assert.equal(view.phase,present?'with':'without')
 assert.equal(frame.present,present,'화면의 유리 상태가 비교 음향과 일치해야 한다')
 assert.equal(frame.receiver,'cafe')
 assert.equal(frame.revision,winner.revision)
 assert.equal(frame.challengeEpoch,winner.challengeEpoch)
 assert.equal(frame.time,winner.time)
 assert.equal(frame.overview,true)
 assert.deepEqual(frame.walker,winner.walker)
 assert.deepEqual(frame.state,winner.state)
 assert.deepEqual(frame.scene,expected.scene)
 assert.deepEqual(frame.paths,expected.paths)
 assert.deepEqual(frame.cafeRoutes,expected.cafeRoutes)
 assert.deepEqual(frame.db,expected.db)
 assert.deepEqual(frame.scene,audio.scene)
 assert.deepEqual(frame.paths,audio.paths)
 assert.equal(frame.present,audio.present)
 assert.equal(frame.receiver,audio.receiver)
 assert.equal(frame.time,audio.time)
 assert.notEqual(frame,winner)
}

test('벤치 승리 후 자동 비교와 재생 모두 실제 카페 화면과 음향을 2초 및 3초 동안 동기화한다',()=>{
 const winner=winning(),before=structuredClone(winner)
 const {comparison,audio,views,events,tick,jobs}=fixture(winner)
 comparison.receive(winner)
 for(const start of [10,15]){
  if(start===15)assert.equal(comparison.play(),true)
  const open=views.at(-1)
  checkView(open,audio.at(-1),winner,false)
  const originalOpen=structuredClone(open.frame)
  assert.deepEqual(winner,before)
  tick(start+1.999)
  checkView(views.at(-1),audio.at(-1),winner,false)
  tick(start+2)
  checkView(views.at(-1),audio.at(-1),winner,true)
  assert.deepEqual(open.frame,originalOpen)
  assert.notDeepEqual(open.frame.paths,views.at(-1).frame.paths)
  assert.deepEqual(winner,before)
  tick(start+4.999)
  checkView(views.at(-1),audio.at(-1),winner,true)
  tick(start+5)
  assert.equal(comparison.active,false)
  assert.equal(audio.at(-1),winner)
  assert.equal(views.at(-1).frame,winner)
  assert.equal(views.at(-1).frame.receiver,'bench')
  assert.equal(jobs.size,0)
  assert.deepEqual(winner,before)
 }
 assert.deepEqual(events.map(e=>[e.phase,e.contextSeconds]),[
  ['without',10],['with',12],['complete',15],['without',15],['with',17],['complete',20]
 ])
})

function mapSnapshot(winner:any,present:boolean){
 const profile={id:winner.objective.id,time:winner.time,epoch:winner.challengeEpoch}
 const geometry=prepare(winner.state,present,profile),grid=grids.coarse
 const values=Array.from({length:grid.nx*grid.ny},(_,i)=>{
  const [x,y]=point(grid,i)
  return sample(geometry,x,y)
 })
 return {revision:winner.revision,present,state:structuredClone(winner.state),
  challengeId:profile.id,time:profile.time,epoch:profile.epoch,source:geometry.sources[0].at,
  values,summary:summarize(grid,values,winner.state,present,profile)}
}

function mapOwner(frame:any,record:any){
 const profile={id:frame.objective?.id,time:frame.time,epoch:frame.challengeEpoch}
 return frame.overview&&frame.revision===record.revision&&frame.present===record.present&&
  matchesMapProfile(record,profile)&&
  mapLayoutKey(frame.state,frame.present,profile)===mapLayoutKey(record.state,record.present,profile)&&
  Math.abs(record.summary.cafe-frame.db[0])<=.1
}

test('비교 화면은 각 단계의 실제 소음 지도 하나에만 대응하고 이전 회차 및 배치의 지도를 거부한다',()=>{
 const winner=winning(),before=structuredClone(winner)
 const open=mapSnapshot(winner,false),installed=mapSnapshot(winner,true)
 assert.notDeepEqual(open.values,installed.values)
 assert.ok(open.summary.cafe-installed.summary.cafe>=6)
 const {comparison,views,tick}=fixture(winner)
 comparison.receive(winner)
 for(const start of [10,15]){
  if(start===15)assert.equal(comparison.play(),true)
  for(const [offset,expected,other] of [[0,open,installed],[2,installed,open]] as const){
   tick(start+offset)
   const frame=views.at(-1).frame
   assert.equal(mapOwner(frame,expected),true,'현재 화면은 같은 회차와 유리 상태의 실제 지도에 대응해야 한다')
   assert.equal(mapOwner(frame,other),false)
   assert.equal(mapOwner(frame,{...expected,revision:expected.revision-1}),false)
   assert.equal(mapOwner(frame,{...expected,epoch:expected.epoch-1,summary:{...expected.summary,epoch:expected.epoch-1}}),false)
   assert.equal(mapOwner(frame,{...expected,challengeId:'cafe'}),false)
   assert.equal(mapOwner(frame,{...expected,time:0}),false)
   const moved=structuredClone(expected)
   moved.state[1][0]+=.5
   assert.equal(mapOwner(frame,moved),false)
   assert.deepEqual(winner,before)
  }
  tick(start+5)
  assert.equal(mapOwner(views.at(-1).frame,installed),true)
  assert.deepEqual(winner,before)
 }
})

test('건너뛰기와 종료 및 재시작 이후 지연된 비교 콜백은 새 화면이나 승리 기록을 변경하지 않는다',()=>{
 for(const action of ['skip','clear','reset','mute']){
  const winner=winning(),before=structuredClone(winner)
  const {comparison,views,audio,jobs,tick,mute}=fixture(winner)
  comparison.receive(winner)
  const stale=[...jobs.values()][0]
  assert.equal(typeof stale,'function')
  if(action==='skip')comparison.stop()
  else if(action==='clear')comparison.clear()
  else if(action==='reset')comparison.reset()
  else mute()
  assert.equal(comparison.active,false)
  assert.equal(views.at(-1).frame,winner)
  assert.equal(audio.at(-1),winner)
  assert.equal(jobs.size,0)
  const counts=[views.length,audio.length]
  tick(16);stale()
  assert.deepEqual([views.length,audio.length],counts)
  assert.deepEqual(winner,before)
  if(action==='reset'){
   const next=winning(8,42),snapshot=structuredClone(next)
   comparison.receive(next)
   const current=views.at(-1)
   stale()
   assert.equal(views.at(-1),current)
   checkView(current,audio.at(-1),next,false)
   assert.deepEqual(next,snapshot)
   comparison.reset()
  }
 }
})
