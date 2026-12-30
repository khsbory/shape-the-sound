import test from 'node:test'
import assert from 'node:assert/strict'
import {compute} from '../plaza/engine.js'
import {storyPose,storyStep,stepSecond,caption,certifiedSteps} from '../plaza/intro-story.js'
import {introReading,introRoutes,introVisualEvidence,glassContact,introLights} from '../plaza/intro-visual.js'
import {home,tramY} from '../plaza/street.js'
import {sweepBlock,gameplayBlock} from '../plaza/collision.js'
import {fountainAdmission} from '../plaza/audio.js'
import {introWaves,updateIntroMeter} from '../plaza/intro-visual.js'
import {introTelemetry} from '../plaza/intro-record.js'
import * as T from 'three'

const frame=(second:number)=>compute({...storyPose(second),revision:Math.round(second*600)})

test('1.5초부터 3.5초까지 실제 조작으로 가능한 열두 구간만 사용한다',()=>{
 const states=certifiedSteps()
 assert.equal(storyStep(1.499999),0)
 assert.equal(storyStep(1.5),0)
 for(let i=1;i<=12;i++){
  const t=stepSecond(i)
  assert.equal(storyStep(t-.000001),i-1)
  assert.equal(storyStep(t),i)
  assert.equal(sweepBlock(states[i-1],1,states[i][1],0,home,true),null)
  assert.equal(gameplayBlock(states[i],true,home),null)
 }
 assert.equal(storyStep(3.5),12)
 assert.equal(storyStep(7.999999),12)
 assert.deepEqual([1,2.5,7].map(s=>storyPose(s).step),[0,6,12])
})

test('세 장면의 자막과 실제 트램 시간 및 동작 줄이기 기준을 유지한다',()=>{
 assert.deepEqual([0,1.499,1.5,3.499,3.5,7.999].map(s=>storyPose(s).phase),['before','before','change','change','after','after'])
 assert.deepEqual(['before','change','after'].map(p=>caption(p,false)),['The tram drowns out the guitar.','Move the glass.','Now you can hear the guitar.'])
 assert.deepEqual(['before','change','after'].map(p=>caption(p,true)),['트램 소리에 기타 소리가 묻혀요.','유리벽을 옮기세요.','이제 기타 소리가 들려요.'])
 for(let i=0;i<=80;i++){
  const p=storyPose(i/10),fixed=storyPose(i/10,true)
  assert.equal(p.tram,tramY(p.time))
  assert.ok(Math.abs(p.tram)<.7)
  assert.equal(fixed.sample,i<25?1:7)
  assert.deepEqual(fixed.state,storyPose(fixed.sample).state)
 }
})

test('표시값은 원래 카페 계산에서 오며 표시 강조는 물리 입력을 변경하지 않는다',()=>{
 const frames=[1,2.5,7].map(frame)
 for(const f of frames){
  const raw=structuredClone(f)
  const readings=introReading(f),evidence=introVisualEvidence(f)
  assert.deepEqual(evidence.rawDb,f.db)
  assert.deepEqual(readings.map(r=>r.db),f.db.slice(0,2))
  assert.ok(Math.abs(readings[0].share+readings[1].share-1)<1e-12)
  for(const r of readings){
   assert.equal(r.power,10**(f.db[r.source]/10))
   assert.equal(r.fill,Math.max(0,Math.min(1,(r.db-50)/30)))
   assert.equal(r.salience,.24+.76*Math.sqrt(r.share))
  }
  for(const route of introRoutes(f)){
   assert.ok(route.source===0||route.source===1)
   const original=f.paths.find((p:any)=>p.id===route.id&&p.source===route.source)
   assert.ok(original)
   assert.deepEqual(route.path,original.path)
   assert.equal(route.received,original.path.power.reduce((a:number,b:number)=>a+b,0))
  }
  assert.deepEqual(f,raw)
 }
 const [before,,after]=frames
 assert.equal(glassContact(before),null)
 assert.ok(glassContact(after))
 assert.ok(introRoutes(before).some(r=>r.source===0&&r.path.kind==='direct'))
 assert.ok(!introRoutes(after).some(r=>r.source===0&&r.path.kind==='direct'))
 assert.ok(introRoutes(after).some(r=>r.source===0&&r.received>0))
 assert.ok(introReading(after)[1].salience>introReading(before)[1].salience)
 assert.ok(after.db[0]<before.db[0]-6)
 assert.ok(Math.abs(after.db[1]-before.db[1])<2)
})

test('분수는 솔버에 남고 소개 빛 경로에는 포함되지 않는다',()=>{
 assert.deepEqual(introLights,[true,true,false])
 for(const t of [0,1,1.5,2.5,3.5,7,7.999]){
  const f=frame(t),e=introVisualEvidence(f)
  assert.equal(f.scene.sources.length,3)
  assert.deepEqual(f.scene.sources[2].levels,[58,64,66])
  assert.ok(Number.isFinite(f.db[2]))
  assert.deepEqual(e.lightSources,[0,1])
  assert.equal(e.fountainAdmission,0)
  assert.ok(e.routes.every(r=>r.source!==2))
 }
})

test('분수 입력만 소개에서 닫고 최초 게임 재생 시각부터 정확히 1초 동안 복원한다',()=>{
 for(const mode of ['normal','intro','return']){
  const events:any[]=[],connections:any[]=[]
  const gain={value:1,setValueAtTime(v:number,t:number){events.push(['set',v,t])},linearRampToValueAtTime(v:number,t:number){events.push(['linear',v,t])}}
  const gate={gain,disconnect(){events.push(['disconnect'])}}
  const ctx={currentTime:8.75,createGain(){return gate}}
  const source={connect(node:any){connections.push(node)}}
  const admission=fountainAdmission(ctx,source,mode)
  assert.equal(admission.input,mode==='normal'?source:gate)
  assert.deepEqual(connections,mode==='normal'?[]:[gate])
  assert.equal(gain.value,mode==='normal'?1:0)
  assert.deepEqual(events,[])
  ctx.currentTime=21.375
  admission.start()
  ctx.currentTime=26.75
  admission.start()
  assert.deepEqual(events,mode==='return'?[['set',0,21.375],['linear',1,22.375]]:[])
  const e=admission.evidence()
  assert.equal(e.target,mode==='intro'?0:1)
  assert.equal(e.startSeconds,mode==='return'?21.375:null)
  assert.equal(e.endSeconds,mode==='return'?22.375:null)
  admission.disconnect()
 }
})

test('동작 줄이기에서는 자막 경계가 바뀌어도 두 고정 파면만 그린다',()=>{
 const scene=new T.Scene(),waves=introWaves(scene)
 const positions=(second:number)=>{
  const pose=storyPose(second,true),f=compute({...pose,revision:1})
  waves(f,pose.sample,true)
  const group=scene.getObjectByName('intro-cafe-waves')!
  assert.ok(group.visible)
  const active=group.children.filter(m=>m.visible) as T.Mesh[]
  assert.deepEqual([...new Set(active.map(m=>m.userData.source))].sort(),[0,1])
  return active.map(m=>{
   const values=Array.from(m.geometry.getAttribute('position').array)
   assert.ok(values.every(Number.isFinite))
   return values
  })
 }
 assert.deepEqual(positions(1),positions(2.4))
 assert.deepEqual(positions(2.5),positions(7.9))
 assert.notDeepEqual(positions(1),positions(7))
 waves(null,0,true)
 assert.equal(scene.getObjectByName('intro-cafe-waves')!.visible,false)
})

test('미터는 제출한 카페 프레임의 원래 수치와 고정 축을 사용한다',()=>{
 const rows=Array.from({length:2},()=>{
  const name={textContent:''},value={textContent:''},attrs:Record<string,string>={}
  const bar={firstElementChild:{style:{transform:''}},setAttribute(k:string,v:string){attrs[k]=v}}
  return {name,value,attrs,bar,dataset:{} as Record<string,string>,querySelector(q:string){return q==='[data-name]'?name:q==='[data-db]'?value:bar}}
 })
 const node={hidden:true,dataset:{} as Record<string,string>,setAttribute(){},querySelector(q:string){return rows[q.includes('"0"')?0:1]}}
 for(const t of [1,2.5,7]){
  const f=frame(t)
  updateIntroMeter(node,f,t===2.5)
  assert.equal(node.hidden,false)
  assert.equal(node.dataset.revision,String(f.revision))
  for(const [i,row] of rows.entries()){
   assert.equal(row.name.textContent,(t===2.5?['트램','기타']:['Tram','Guitar'])[i])
   assert.equal(row.value.textContent,f.db[i].toFixed(1)+' dB')
   assert.equal(Number(row.dataset.rawDb),f.db[i])
   assert.equal(row.attrs['aria-valuemin'],'50')
   assert.equal(row.attrs['aria-valuemax'],'80')
   assert.equal(row.bar.firstElementChild.style.transform,'scaleX('+Math.max(0,Math.min(1,(f.db[i]-50)/30))+')')
  }
 }
})

test('동작 줄이기 녹음은 2.5초에 한 번 이동하고 세 자막 구간을 관측한다',()=>{
 const t=introTelemetry(48000,true),origin=96000
 let revision=0
 const solve=(s:number)=>{const pose=storyPose(s,true);return {pose,f:compute({...pose,revision:++revision})}}
 const first=solve(0)
 t.prepare(first.f,first.pose,0,0,{})
 t.begin(origin)
 t.sample(3)
 for(const second of [1.5,2.5,3.5]){
  const {f,pose}=solve(second),at=origin+second*48000
  t.observe(f,pose,at,at+128,{})
  t.sample((at+128)/48000)
 }
 t.sample(9)
 assert.equal(t.verify(),true)
 const s=t.summary()
 assert.deepEqual(s.wallEvents.map((e:any)=>e.scheduledSecond),[2.5])
 assert.deepEqual(s.nearest.map((n:any)=>n.submission.phase),['before','change','after'])
 assert.deepEqual(s.nearest.map((n:any)=>n.submission.sample),[1,7,7])
})
