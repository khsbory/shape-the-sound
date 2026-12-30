import test from 'node:test'
import assert from 'node:assert/strict'
import {Worker} from 'node:worker_threads'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {introMode,storyPose,certifiedSteps,checkStoryFrame,caption,introDuration} from '../plaza/intro-story.js'
import {introControls} from '../plaza/intro.js'
import {initial,command,flatten} from '../plaza/model.js'
import {home,tramY,capture,cameraPose} from '../plaza/street.js'
import {gameplayBlock,sweepBlock,edit} from '../plaza/collision.js'
import {street,compute} from '../plaza/engine.js'
import {solve} from '../src/acoustic.ts'

const mode=(query:string)=>introMode(new URLSearchParams(query))
test('소개와 정지 화면의 URL을 분리한다',()=>{
 assert.deepEqual(mode(''),{kind:'prompt'})
 for(const second of [1,5,9]){
  const q='shot=intro-'+second
  assert.deepEqual(mode(q),{kind:'still',second})
  for(const extra of ['shot=eye',q,'record=180','fps=30','benchmark=map','soundCase=still','release=1','other=1'])assert.equal(mode(q+'&'+extra),null)
 }
 for(const q of ['shot=eye','shot=overview','shot=evidence','shot=intro-2','shot=intro-01','record=180','fps=30','benchmark=worker','soundCase=cafe-on','audioStartProbe=1','release=1'])assert.equal(mode(q),null)
})

test('모든 북쪽 이동은 실제 0.5 m 조작과 전체 구간 충돌 검사를 통과한다',()=>{
 const states=certifiedSteps()
 assert.equal(states.length,13);assert.deepEqual(states[0],initial())
 assert.deepEqual(states.at(-1),command(initial(),'example'))
 for(const [i,s] of states.entries()){
  assert.equal(gameplayBlock(s,true,home),null)
  assert.deepEqual(s[1],[-4,-6+i*.5,0])
  if(i){
   assert.equal(sweepBlock(states[i-1],1,s[1],0,home,true),null)
   assert.deepEqual(edit(states[i-1],'north',undefined,home,true).state,s)
   // Twelve legal half-metre moves occupy seconds 1.5 through 3.5.
   assert.equal(storyPose(1.5+i/6-.001).step,i-1)
   assert.equal(storyPose(1.5+i/6).step,i)
  }
 }
 assert.equal(introDuration,8)
 assert.deepEqual([1,2.5,7].map(s=>storyPose(s).step),[0,6,12])
 assert.deepEqual([1,5,9].map(s=>storyPose(s,false,true).step),[0,6,12])
 assert.notEqual(storyPose(1).tram,storyPose(1.1).tram)
 for(const s of [-1,8.01,NaN,Infinity])assert.throws(()=>storyPose(s))
})

test('동작 줄이기는 실제 전후 위치 두 개만 사용한다',()=>{
 const samples=new Set()
 for(let i=0;i<=80;i++){
  const p=storyPose(i/10,true),reference=storyPose(i<25?1:7)
  assert.deepEqual(p.state,reference.state);assert.equal(p.time,reference.time)
  samples.add(JSON.stringify([p.state,p.time,p.tram]))
 }
 assert.equal(samples.size,2)
 assert.equal(storyPose(2.4,false).step,5)
 assert.equal(storyPose(2.4,true).step,0)
 assert.equal(storyPose(2.6,true).step,12)
 assert.equal(storyPose(2.6,false).step,6)
 assert.equal(caption('change',false),'Move the glass.')
 assert.equal(caption('change',true),'유리벽을 옮기세요.')
 assert.deepEqual([1.499,1.5,2.5,3.499,3.5].map(t=>storyPose(t,true).phase),['before','change','change','change','after'])
})

test('실제 워커의 카페 경로와 보호된 솔버가 일치하고 트램 대 기타 비율이 감소한다',async()=>{
 const worker=new Worker(new URL('../plaza/worker.js',import.meta.url))
 try{
  const frames=[]
  for(const second of [1,2.5,7]){
   const pose=storyPose(second)
   const reply=once(worker,'message')
   worker.postMessage({...pose,revision:second})
   const [f]=await reply
   assert.equal(f.revision,second);checkStoryFrame(f,pose)
   const g=street(pose.state,true);g.sources[0].at[1]=tramY(pose.time)
   assert.deepEqual(f.scene,g);assert.deepEqual(g.listener,[0,0,1.3])
   assert.deepEqual(f.walker,home)
   const results=solve(g)
   assert.deepEqual(f.paths,flatten(results))
   for(const [i,r] of results.entries())assert.ok(Math.abs(f.db[i]-10*Math.log10(Array.from(r.power as number[]).reduce((a,b)=>a+b,0)))<1e-8)
   const ordinary=compute({...pose,introCafe:false,revision:second})
   assert.deepEqual(ordinary.scene.listener,[home.x,-home.z,1.68])
   assert.deepEqual(ordinary.db,f.db)
   assert.throws(()=>checkStoryFrame(ordinary,pose))
   frames.push(f)
  }
  const [before,,after]=frames
  const direct=(f:any)=>f.paths.some((p:any)=>p.source===0&&p.path.kind==='direct'&&p.path.power.some((x:number)=>x>0))
  assert.ok(direct(before));assert.ok(!direct(after))
  const relative=(f:any)=>f.db[0]-f.db[1]
  assert.ok(relative(before)-relative(after)>=3,JSON.stringify({before:before.db,after:after.db}))
  assert.ok(after.delta[0]<=-3,JSON.stringify(after.delta))
  assert.ok(after.delta[1]>=-2)
 }finally{await worker.terminate()}
})

test('사용자 시작과 건너뛰기 및 Esc 처리기를 분리하고 제거한다',()=>{
 class Target{
  listeners=new Map<string,Function>()
  addEventListener(name:string,fn:Function){this.listeners.set(name,fn)}
  removeEventListener(name:string,fn:Function){if(this.listeners.get(name)===fn)this.listeners.delete(name)}
  fire(name:string,event:any={}){this.listeners.get(name)?.(event)}
 }
 for(const choice of ['skip','escape','start']){
  const start=new Target(),skip=new Target(),escape=new Target()
  let ready=false,launches=0,ends=0
  const remove=introControls({start,skip,escape,ready:()=>ready,launch:()=>launches++,finish:()=>{ends++;remove()}})
  start.fire('click',{isTrusted:true});assert.equal(launches,0)
  ready=true;start.fire('click',{isTrusted:false});assert.equal(launches,0)
  if(choice==='start'){start.fire('click',{isTrusted:true});start.fire('click',{isTrusted:true})}
  if(choice==='escape')escape.fire('keydown',{key:'Escape',preventDefault(){},stopImmediatePropagation(){}})
  else skip.fire('click')
  assert.equal(ends,1);assert.equal(launches,choice==='start'?1:0)
  start.fire('click',{isTrusted:true});skip.fire('click');assert.equal(ends,1)
  assert.equal(start.listeners.size+skip.listeners.size+escape.listeners.size,0)
 }
})

test('정지 화면은 한 번만 제출하고 실패 시 준비 신호를 남기지 않는다',()=>{
 for(const second of [1,5,9])for(const fail of [false,true]){
  const data:any={},jobs:Function[]=[]
  let renders=0,errors=0
  capture('intro-'+second,data,(fn:Function)=>jobs.push(fn),()=>{renders++;if(fail)throw Error('lost')},()=>errors++)
  assert.equal(jobs.length,1);jobs.shift()!();assert.equal(jobs.length,0)
  assert.equal(renders,1);assert.equal(errors,Number(fail));assert.equal(data.frameCount,fail?'0':'1')
  assert.equal(data.stillReady,fail?undefined:'intro-'+second)
 }
 assert.notDeepEqual(cameraPose({introCamera:true},false,1),cameraPose(home,false,1))
})

test('게임 복귀 버튼과 오류 정리 경로가 실제 DOM에 연결된다',async()=>{
 const source=async(path:string)=>readFile(new URL('../'+path,import.meta.url),'utf8')
 const [html,main,intro]=await Promise.all(['index.html','plaza/main.js','plaza/intro.js'].map(source))
 assert.match(html,/<button id="west">/)
 assert.match(main,/el\('inspect'\)\.open=true\s+el\('west'\)\.focus\(\)/)
 assert.match(main,/state=initial\(\);walker=home;time=0;present=true;overview=false/)
 assert.match(intro,/worker\?\.terminate\(\)/)
 assert.match(intro,/await graph\.start\(\)\s+if\(disposed\)return/)
 assert.match(intro,/main\.inert=false/)
 assert.match(intro,/root\.dataset\.fallback='false'/)
 assert.match(intro,/if\(still\)\{[\s\S]*document\.fonts\.ready/)
})
