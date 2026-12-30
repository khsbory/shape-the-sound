import test from 'node:test'
import assert from 'node:assert/strict'
import {initial,goal} from '../plaza/model.js'
import {home,tramY} from '../plaza/street.js'
import {compute,street} from '../plaza/engine.js'
import {solve} from '../src/acoustic.ts'
import {gameplayBlock,walkBlock} from '../plaza/collision.js'
import {walkingRoutes} from '../plaza/map-math.js'
import {bench,challenges,startPose,step,outcome} from '../plaza/challenges.js'
import {replay,overlapGate} from '../tools/challenge-audit.mjs'

const frame=(state,id,time=99,present=true)=>compute({state,walker:home,time,present,overview:true,revision:17,challengeId:id})
test('challenge start and actual public control paths',()=>{
 assert.deepEqual(startPose(),initial())
 assert.equal(gameplayBlock(startPose(),true,home),null)
 for(const c of challenges)assert.equal(frame(startPose(),c.id).objective.pass,false)
 const teaching=replay(Array(12).fill('north'))
 assert.deepEqual(teaching[1],[-4,0,0])
 assert.equal(frame(teaching,'cafe').objective.pass,true)
 assert.equal(frame(teaching,'north').objective.pass,false)
 assert.equal(frame(teaching,'cafe',0,false).objective.pass,false)
 const edge=replay(Array(6).fill('south'))
 assert.equal(step(edge,'south').reason,'bounds')
 assert.throws(()=>step(initial(),'example'))
 assert.throws(()=>step(initial(),'select'))
})
test('rail clock, source paths, free scene and receiver isolation',()=>{
 for(const c of challenges){
  const a=frame(initial(),c.id,0),b=frame(initial(),c.id,500)
  assert.equal(a.revision,17);assert.equal(a.time,c.time)
  assert.equal(a.scene.sources[0].at[1],tramY(c.time))
  assert.deepEqual(a.objective,b.objective)
  assert.deepEqual(a.scene.listener,[0,0,1.3])
  assert.equal(a.receiver,'cafe')
  for(const p of a.paths)assert.deepEqual(p.path.points[0],a.scene.sources[p.source].at)
  const off=frame(initial(),c.id,20,false)
  for(const r of off.objective.rows)assert.ok(r.delta.every(v=>v===0))
 }
 const free=frame(initial(),undefined,3)
 assert.deepEqual(free.scene.listener,[home.x,-home.z,1.68])
 assert.equal(free.objective,undefined);assert.equal(free.scene.sources[0].at[1],tramY(3))
})
test('bench station is reachable and uses independent matched street solves',()=>{
 const route=walkingRoutes(initial()).path(bench[0],bench[1])
 assert.ok(route)
 for(let i=1;i<route.length;i++)assert.equal(walkBlock(initial(),true,route[i-1],route[i]),null)
 assert.deepEqual(bench,[2,1,1.3])
 assert.equal(challenges[2].time,18.65962702438959)
 assert.ok(Math.abs(tramY(challenges[2].time)+5.5)<1e-12)
 function check(path){
  const state=replay(path),f=frame(state,'pair')
  function deltaAt(listener){
   const measure=present=>{
    const g=street(state,present);g.listener=listener;g.sources[0].at[1]=tramY(challenges[2].time)
    return solve(g).map(r=>10*Math.log10(r.power.reduce((a,b)=>a+b,0)))
   }
   const reference=measure(false)
   return measure(true).map((v,i)=>v-reference[i])
  }
  const cafe=deltaAt([0,0,1.3]),seat=deltaAt(bench)
  const clear=!walkBlock(state,true,{x:bench[0],z:-bench[1]})
  assert.deepEqual(f.delta,cafe)
  assert.deepEqual(f.objective.rows.map(r=>r.id),['cafe','bench'])
  assert.deepEqual(f.objective.rows.map(r=>r.delta),[cafe,seat])
  assert.equal(f.objective.rows[1].clear,clear)
  assert.equal(f.objective.pass,goal(cafe)&&goal(seat)&&clear)
  return f
 }
 const baseline=check(Array(12).fill('north'))
 assert.equal(frame(baseline.state,'cafe').objective.pass,true)
 const witness=check(['west','west','west','north','north','turn'])
 assert.equal(witness.objective.pass,true)
 assert.equal(witness.objective.rows[1].clear,true)
 for(const row of witness.objective.rows){
  assert.equal(row.pass,true)
  assert.ok(row.delta[0]<=-6&&row.delta[1]>=-2)
 }
})
test('both receivers require at least 6 dB tram reduction and at most 2 dB guitar loss',()=>{
 assert.equal(goal([-6,-2]),true)
 assert.equal(goal([-5.999,-2]),false)
 assert.equal(goal([-6,-2.001]),false)
 assert.equal(outcome('pair',initial(),true,[-6,-2.001],[-6,-2]).pass,false)
 assert.equal(outcome('pair',initial(),true,[-6,-2],[-5.999,-2]).pass,false)
 assert.equal(outcome('pair',initial(),true,[-6,-2],[-6,-2]).pass,true)
 assert.equal(outcome('pair',initial(),true,[-6,-2],[-6,-2.001]).pass,false)
 assert.equal(outcome('pair',initial(),true,[-5.999,-2],[-6,-2]).pass,false)
})

test('centre overlap uses each earlier level as denominator and enforces all three bounds',()=>{
 const centres=(start,count)=>new Set(Array.from({length:count},(_,i)=>String(start+i)))
 const a=centres(0,6),b=centres(4,9),pair=centres(10,15)
 const gate=overlapGate([a,b,pair])
 assert.equal(gate.pass,true)
 assert.equal(gate.minimumPairPositions,15)
 assert.deepEqual(gate.overlaps, [
  {levels:[1,2],intersection:2,denominator:6,bound:2,pass:true},
  {levels:[1,3],intersection:0,denominator:6,bound:2,pass:true},
  {levels:[2,3],intersection:3,denominator:9,bound:3,pass:true}
 ])
 assert.equal(overlapGate([a,b,centres(10,14)]).pass,false)
 assert.equal(overlapGate([a,centres(3,9),pair]).pass,false)
 assert.equal(overlapGate([a,b,new Set([...centres(20,12),'0','1','2'])]).pass,false)
 assert.equal(overlapGate([a,b,centres(9,15)]).pass,false)
 assert.equal(overlapGate([centres(0,5),centres(3,9),pair]).pass,false)
})
test('verified exhaustive challenge report matches measured placement',{skip:!process.env.CHALLENGE_REPORT},async()=>{
 const {readFileSync}=await import('node:fs')
 const report=JSON.parse(readFileSync(process.env.CHALLENGE_REPORT,'utf8').trim().split(/\r?\n/).at(-1))
 assert.equal(report.pass,true)
 assert.equal(report.reachablePoses,13350)
 assert.equal(report.reachablePositions,1027)
 assert.deepEqual(report.levels.map(l=>l.winningPositions),[91,52,60])
 assert.equal(report.levels[2].winningPoses,338)
 assert.equal(report.levels[2].time,challenges[2].time)
 assert.deepEqual(report.bench,bench)
 assert.equal(report.minimumPairPositions,15)
 assert.equal(report.overlapPass,true)
 assert.deepEqual(report.overlaps.map(o=>o.levels),[[1,2],[1,3],[2,3]])
 assert.deepEqual(report.overlaps.slice(1).map(o=>o.intersection),[21,0])
 for(const o of report.overlaps){
  assert.equal(o.denominator,report.levels[o.levels[0]-1].winningPositions)
  assert.equal(o.bound,Math.floor(o.denominator/3))
  assert.ok(Number.isInteger(o.intersection)&&o.intersection>=0&&3*o.intersection<=o.denominator)
  assert.equal(o.pass,true)
 }
 const w=report.levels[2].accepted,state=replay(w.path),f=frame(state,'pair')
 assert.deepEqual(state[1],w.pose)
 assert.equal(f.objective.pass,true)
 assert.deepEqual(f.delta,w.deltas[3])
 assert.deepEqual(f.objective.rows[1].delta,w.deltas[2])
})

test('external Chrome keyboard replay of independently audited witnesses',{skip:!process.env.CHALLENGE_CDP||!process.env.CHALLENGE_REPORT},async()=>{
 const {readFileSync}=await import('node:fs')
 const report=JSON.parse(readFileSync(process.env.CHALLENGE_REPORT,'utf8').trim().split(/\r?\n/).at(-1))
 assert.equal(report.pass,true)
 const socket=new WebSocket(process.env.CHALLENGE_CDP)
 await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject})
 let serial=0
 const pending=new Map()
 socket.onmessage=e=>{const m=JSON.parse(String(e.data));if(m.id)pending.get(m.id)?.(m)}
 function send(method,params={}){
  const id=++serial
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method))},10000)
   pending.set(id,m=>{clearTimeout(timer);pending.delete(id);m.error?reject(Error(m.error.message)):resolve(m.result)})
   socket.send(JSON.stringify({id,method,params}))
  })
 }
 const read=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true})).result.value
 const key=async(key,code,vk)=>{
  for(const type of ['rawKeyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:vk})
 }
 const wait=async expression=>{
  for(let i=0;i<200;i++){if(await read(expression))return;await new Promise(r=>setTimeout(r,50))}
  assert.fail('Missing browser state '+expression)
 }
 async function press(id){
  for(let i=0;i<100;i++){
   if(await read('document.activeElement.id')===id){await key('Enter','Enter',13);return}
   await key('Tab','Tab',9)
  }
  assert.fail('Cannot reach '+id)
 }
 try{
  await send('Page.bringToFront')
  await wait('!document.getElementById("intro").hidden')
  await press('intro-skip')
  await wait('document.activeElement.id==="challenge-title"')
  const ids=await read('Array.from(document.querySelectorAll("#challenges [id]"),n=>n.id)')
  assert.equal(new Set(ids).size,ids.length,'Duplicate challenge ID')
  assert.equal(ids.filter(id=>id.startsWith('challenge-move-')).length,6)
  assert.ok(ids.includes('challenge-north'))
  assert.ok(ids.includes('challenge-move-north'))
  assert.match(await read('document.getElementById("challenge-progress").textContent'),/0 \/ 3/)
  for(const l of report.levels){
   await press('challenge-'+l.id)
   await wait('document.getElementById("challenge-pose").textContent.length>0')
   const witness=l.accepted
   assert.deepEqual(replay(witness.path)[1],witness.pose)
   for(const k of witness.path){
    const rev=await read('document.documentElement.dataset.revision')
    await press('challenge-move-'+k)
    await wait('document.documentElement.dataset.revision!=='+JSON.stringify(rev))
   }
   await wait('!document.getElementById("challenge-next").hidden')
   const ax=await send('Accessibility.getFullAXTree')
   assert.ok(ax.nodes.some(n=>n.role?.value==='status'&&!n.ignored))
   assert.ok(ax.nodes.some(n=>n.role?.value==='button'&&/Free explore|자유 탐색/.test(n.name?.value)))
   await press('challenge-menu')
  }
  await press('challenge-free')
  await wait('document.activeElement.id==="west"')
  assert.equal(await read('document.documentElement.hasAttribute("data-challenge")'),false)
 }finally{socket.close()}
})
