import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {compute,street} from '../plaza/engine.js'
import {initial,flatten} from '../plaza/model.js'
import {home,submit,tramY,walk} from '../plaza/street.js'
import {bench,challenges,startPose,step} from '../plaza/challenges.js'
import {solve} from '../src/acoustic.ts'
import {sourceController} from '../plaza/source-bus.js'
import {sourceEnergy} from '../plaza/source-energy.js'
import {replay} from '../tools/challenge-audit.mjs'

const cafe=[0,0,1.3]
const report=process.env.CHALLENGE_REPORT?JSON.parse(readFileSync(process.env.CHALLENGE_REPORT,'utf8').trim().split(/\r?\n/).at(-1)!):null
function witness(id:string){
 if(report){
  assert.equal(report.pass,true)
  const w=report.levels.find(l=>l.id===id).accepted,state=replay(w.path)
  assert.deepEqual(state[1],w.pose)
  return state
 }
 if(id==='cafe')return replay(Array(12).fill('north'))
 if(id==='pair')return replay(['west','west','west','north','north','turn'])
 // Find a legal winning pose using only the public movement commands.
 let state=startPose()
 for(let n=0;n<32;n++){
  const result=step(state,'north')
  if(result.reason)break
  state=result.state
  if(compute({state,walker:home,present:true,overview:true,time:0,revision:n,challengeId:id}).objective.pass)return state
 }
 assert.fail('No legal north witness')
}
function consume(f){
 const ctx={state:'running',currentTime:1}
 const buses=Array.from({length:3},()=>({update:()=>0,snapshot:()=>({})}))
 const controller=sourceController(ctx,buses)
 let submitted
 submit(f,visual=>assert.equal(visual,f),audio=>{submitted=audio;controller.update(audio)})
 assert.equal(submitted,f)
 const latest=controller.snapshot().latest
 assert.equal(latest.revision,f.revision)
 assert.equal(latest.sceneTime,f.time)
 assert.deepEqual(latest.groups,sourceEnergy(f.paths))
 controller.close()
 return latest.groups
}
function level(group){
 return 10*Math.log10([...group.dry,...group.late].reduce((a,b)=>a+b,0))
}
function verifyScene(f,listener){
 const expected=street(f.state,f.present)
 expected.listener=listener
 expected.sources[0].at[1]=tramY(f.time)
 assert.deepEqual(f.scene,expected)
 const paths=flatten(solve(expected))
 // Glass removal preserves physical IDs while solver face indices shift.
 const acoustic=items=>items.map(({source,path})=>({source,path}))
 assert.deepEqual(acoustic(f.paths),acoustic(paths))
 assert.deepEqual(sourceEnergy(f.paths),sourceEnergy(paths))
 for(const {source,path} of f.paths){
  assert.deepEqual(path.points[0],expected.sources[source].at)
  assert.deepEqual(path.points.at(-1),listener)
 }
}
for(const {id,time} of challenges){
 for(const receiver of id==='pair'?['cafe','bench']:['cafe']){
  test(`${id} ${receiver} submitted receiver and glass comparison`,()=>{
   const state=witness(id)
   const frame=(present,revision)=>compute({state,present,walker:home,time:999,revision,overview:true,challengeId:id,...(receiver==='bench'?{receiver}:{})})
   const on=frame(true,41),off=frame(false,42)
   assert.equal(on.objective.pass,true)
   assert.equal(off.objective.pass,false)
   const a=consume(on),b=consume(off)
   const row=on.objective.rows.find(r=>r.id===receiver)
   for(const i of [0,1]){
    const actual=level(a[i])-level(b[i])
    assert.ok(Math.abs(actual-row.delta[i])<=.1,`${id}/${receiver}/${i}: ${actual} vs ${row.delta[i]} dB`)
   }
   for(const f of [on,off]){
    assert.equal(f.time,time)
    assert.equal(f.receiver,receiver)
    verifyScene(f,receiver==='bench'?bench:cafe)
   }
   const moved=compute({state,present:true,walker:walk(home,1,0,1,.05),time:123,revision:43,overview:false,challengeId:id,receiver})
   assert.deepEqual(moved.paths,on.paths)
   assert.deepEqual(moved.objective,on.objective)
   if(id==='pair'){
    const other=compute({state,present:true,walker:home,time:0,revision:44,overview:true,challengeId:id,receiver:receiver==='bench'?'cafe':'bench'})
    assert.deepEqual(other.objective,on.objective)
    assert.deepEqual(other.cafeRoutes,on.cafeRoutes)
    assert.notDeepEqual(other.paths,on.paths)
   }
  })
 }
}
test('free walk, ordinary worker and intro retain their own listeners',()=>{
 const state=initial(),walker=walk(home,1,1,1,.05)
 for(const overview of [false,true])for(const present of [false,true]){
  const f=compute({state,walker,present,overview,time:3,revision:7})
  assert.equal(f.objective,undefined);assert.equal(f.receiver,undefined)
  assert.equal(f.time,3)
  verifyScene(f,[walker.x,-walker.z,1.68]);consume(f)
 }
 const intro=compute({state,walker,present:true,overview:false,time:1,revision:8,introCafe:true})
 assert.equal(intro.introCafe,true);assert.equal(intro.objective,undefined)
 verifyScene(intro,cafe);consume(intro)
})
test('challenge entry stays isolated from benchmark, recording, FPS and diagnostics',()=>{
 const source=readFileSync(new URL('../plaza/main.js',import.meta.url),'utf8')
 assert.ok(source.includes("if(measure==='worker'||measure==='map')"))
 assert.ok(source.includes("const ordinary=!still&&!acceptance&&!params.has('introRecord')&&!params.has('benchmark')&&!params.has('shot')&&!params.has('record')&&!params.has('fps')&&!params.has('soundCase')"))
 assert.ok(source.includes('const allowChallenges=ordinary&&Boolean(introRoute)&&params.size===0'))
 assert.match(source,/if\(allowChallenges\)\{\s*el\('inspect'\)\.open=true\s*offerChallenges\(\)/)
})
