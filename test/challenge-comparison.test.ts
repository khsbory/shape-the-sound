import test from 'node:test'
import assert from 'node:assert/strict'
import {challengeComparison} from '../plaza/challenge-comparison.js'
import {compute} from '../plaza/engine.js'
import {home} from '../plaza/street.js'
import {replay} from '../tools/challenge-audit.mjs'
import {sourceEnergy} from '../plaza/source-energy.js'

function winning(){
 const state=replay(['west','west','west','north','north','turn'])
 return compute({state,walker:home,time:999,revision:41,overview:true,present:true,challengeId:'pair',receiver:'bench'})
}
test('벤치 승리 후 카페 비교는 동일 배치와 시각의 실제 두 해석을 사용한다',()=>{
 const f=winning(),before=structuredClone(f)
 assert.equal(f.objective.pass,true)
 for(const present of [false,true]){
  const route=present?f.comparison.with:f.comparison.without
  const expected=compute({state:f.state,walker:home,time:0,revision:41,overview:true,present,challengeId:'pair',receiver:'cafe'})
  assert.equal(route.time,f.time);assert.equal(route.present,present)
  assert.deepEqual(route.scene,expected.scene);assert.deepEqual(route.paths,expected.paths)
  assert.deepEqual(route.scene.listener,[0,0,1.3])
  assert.deepEqual(route.state,f.state)
 }
 const energy=(route,i)=>{const g=sourceEnergy(route.paths)[i];return [...g.dry,...g.late].reduce((a,b)=>a+b,0)}
 for(const i of [0,1]){
  const delta=10*Math.log10(energy(f.comparison.with,i)/energy(f.comparison.without,i))
  assert.ok(Math.abs(delta-f.objective.rows[0].delta[i])<=.1)
 }
 assert.notDeepEqual(f.comparison.with.paths,f.paths)
 assert.deepEqual(f,before)
})
function fixture(cost=0){
 let time=10,enabled=true,id=0
 const jobs=new Map<number,()=>void>(),routes:any[]=[],phases:string[]=[],events:any[]=[]
 const c=challengeComparison({clock:()=>time,enabled:()=>enabled,
  apply:f=>{routes.push(f);time+=cost},show:p=>{phases.push(p);time+=cost},
  record:e=>events.push(e),schedule:fn=>{jobs.set(++id,fn);return id},unschedule:i=>jobs.delete(i)})
 function tick(t:number){time=t;const callbacks=[...jobs.values()];jobs.clear();for(const fn of callbacks)fn()}
 return {c,routes,phases,events,jobs,tick,enable:(value:boolean)=>{enabled=value;c.refresh()}}
}
test('2초와 5초 경계, 원래 벤치 복귀, 시도당 한 번 및 수동 재생',()=>{
 const f=winning(),{c,routes,events,tick,jobs}=fixture()
 c.receive(f);tick(11.999);assert.deepEqual(routes,[f.comparison.without])
 tick(12);tick(14.999);assert.deepEqual(routes,[f.comparison.without,f.comparison.with])
 tick(15);assert.equal(routes.at(-1),f);assert.equal(jobs.size,0)
 assert.deepEqual(events.map(e=>[e.phase,e.contextSeconds]),[['without',10],['with',12],['complete',15]])
 c.receive(f);assert.equal(routes.length,3)
 assert.equal(c.play(),true);assert.equal(c.play(),false);c.stop();assert.equal(routes.at(-1),f)
 c.clear();c.receive(f);assert.equal(c.active,false)
 c.reset();c.receive(f);assert.equal(c.active,true);c.reset()
})
test('각 단계의 소리 적용과 지도 표시가 끝난 뒤부터 2초와 3초를 보장한다',()=>{
 const f=winning(),{c,routes,events,tick,jobs}=fixture(.125)
 c.receive(f)
 tick(12.249);assert.equal(routes.length,1)
 tick(12.25);assert.deepEqual(routes,[f.comparison.without,f.comparison.with])
 assert.deepEqual(events.map(e=>[e.phase,e.contextSeconds,e.startSeconds]),[['without',10.25,10.25],['with',12.5,10.25]])
 tick(15.499);assert.equal(routes.length,2)
 tick(15.5);assert.equal(routes.at(-1),f);assert.equal(jobs.size,0)
})
test('지연된 전환에서도 유리벽이 있는 구간을 실제 전환부터 3초간 유지한다',()=>{
 const f=winning()
 for(const transition of [12.5,15,17]){
  const {c,routes,events,tick,jobs}=fixture()
  c.receive(f);tick(transition)
  assert.deepEqual(routes,[f.comparison.without,f.comparison.with])
  tick(transition+2.999);assert.equal(c.active,true);assert.equal(routes.length,2)
  tick(transition+3);assert.equal(c.active,false);assert.equal(routes.at(-1),f)
  assert.equal(jobs.size,0)
  assert.deepEqual(events.map(e=>[e.phase,e.contextSeconds]),[['without',10],['with',transition],['complete',transition+3]])
 }
})
test('무음 자동 보류와 명시적 비교 요청을 구분하고 재생 설정을 존중한다',()=>{
 const f=winning(),updates:any[]=[],routes:any[]=[]
 const c=challengeComparison({clock:()=>10,enabled:()=>false,apply:r=>routes.push(r),show:(phase,frame,explicit)=>updates.push([phase,explicit])})
 c.receive(f)
 assert.deepEqual(updates,[['silent',false]])
 assert.equal(c.play(),false)
 assert.deepEqual(updates.at(-1),['silent',true])
 c.refresh();assert.deepEqual(updates.at(-1),['silent',false])
 assert.equal(c.active,false);assert.equal(routes.length,0)
})
test('검사 패널을 닫으면 준비와 재생을 정리하고 다시 열어도 수동 재생만 허용한다',async()=>{
 const f=winning(),routes:any[]=[]
 let open=false,cleanups=0,release:()=>void=()=>{}
 const c=challengeComparison({clock:()=>10,enabled:()=>open,apply:r=>routes.push(r),show:()=>{},
  prepare:()=>new Promise<void>(resolve=>{release=resolve}),cancelPreparation:()=>{cleanups++},
  schedule:()=>1,unschedule:()=>{}})
 c.receive(f);assert.equal(c.active,false)
 open=true;c.refresh();assert.equal(c.active,false)
 assert.equal(c.play(),true);await Promise.resolve()
 open=false;c.stop('inspect-closed');assert.equal(cleanups,1)
 open=true;c.refresh();release();await new Promise<void>(resolve=>setTimeout(resolve,0))
 assert.equal(c.active,false);assert.equal(routes.length,0)
 assert.equal(c.play(),true);await Promise.resolve();release()
 await new Promise<void>(resolve=>setTimeout(resolve,0))
 assert.deepEqual(routes,[f.comparison.without])
 open=false;c.stop('inspect-closed');assert.equal(cleanups,2)
 assert.deepEqual(routes,[f.comparison.without,f]);assert.equal(c.active,false)
 open=true;c.refresh();assert.equal(c.active,false);assert.equal(c.play(),true);c.reset()
})
test('무음과 취소는 지연 콜백을 무효화하고 자동 재생하지 않는다',()=>{
 const f=winning()
 for(const action of ['mute','clear','reset','skip']){
  const {c,routes,phases,jobs,tick,enable}=fixture()
  enable(false);c.receive(f);assert.equal(phases.at(-1),'silent');assert.equal(routes.length,0)
  enable(true);assert.equal(routes.length,0);assert.equal(c.play(),true)
  const stale=[...jobs.values()][0]
  if(action==='mute')enable(false)
  else if(action==='clear')c.clear()
  else if(action==='reset')c.reset()
  else c.stop()
  enable(true);tick(20);stale()
  assert.deepEqual(routes,[f.comparison.without,f]);assert.equal(jobs.size,0)
  assert.equal(c.play(),action==='skip'||action==='mute');c.reset()
 }
})
