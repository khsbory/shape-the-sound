import test from 'node:test'
import assert from 'node:assert/strict'
import {layout,comparison} from '../tools/fixture.ts'
import {solve} from '../src/acoustic.ts'
import {initial,command,scene,world,evaluate,goal,corners} from '../plaza/model.js'
import {mix} from '../plaza/audio.js'
import {sourceEnergy} from '../plaza/source-energy.js'

test('keyboard commands and rigid panels',()=>{
 for(const i of [1,2,3]){
  let s=command(initial(),'select',i)
  s=command(command(s,'east'),'north')
  assert.deepEqual(s[i].slice(0,2),[[-3.5,-5.5],[1.5,6.5],[8.5,3.5]][i-1])
  s=command(s,'turn')
  assert.equal(s[i][2],15)
  const p=scene(s).surfaces[i], [a,b,c,d]=corners(p)
  assert.deepEqual(a,world(p.origin))
  assert.ok(Math.abs(Math.hypot(...p.u)-[0,5,6,10][i])<1e-9)
  assert.ok(Math.abs((a[0]+c[0])/2-s[i][0])<1e-9)
  assert.deepEqual(command(s,'reset'),initial())
 }
})
test('fixture and consumer contracts',()=>{
 for(const offset of [-6,0]){
  const s=offset?initial():command(initial(),'example')
  const f=evaluate(s)
  // Keep the historical physical fixture intact. Only the game fountain changed.
  const expected=structuredClone(layout(offset))
  assert.deepEqual(expected.sources[2].levels,[68,74,76])
  expected.sources[2].levels=[58,64,66]
  assert.deepEqual(f.scene,expected)
  assert.deepEqual(f.results,solve(expected))
  assert.equal(f.win,!offset)
  assert.match(f.text,offset?/미달/:/달성/)
  assert.match(f.text,offset?/0.00 dB/:/-14.53 dB/)
  assert.equal(new Set(f.paths.map(p=>p.id)).size,f.paths.length)
  f.paths.forEach(({source,path})=>{
   assert.ok(f.results[source].paths.includes(path))
   const m=mix(path)
   assert.equal(m.delay,path.delay)
   assert.ok(Math.abs(m.gain**2-path.power.reduce((a,b)=>a+b)/1e9)<1e-10)
  })
 }
 assert.ok(goal([-6,-2]))
 assert.ok(!goal([-5.99,0])&&!goal([-7,-2.01]))
 assert.ok(comparison().drop[0]>14)
})
test('aggregate appearance, power changes and silence retain solver scale',()=>{
 const item=evaluate(initial()).paths[0],path=item.path
 const a=sourceEnergy([item])[item.source]
 const b=sourceEnergy([{...item,path:{...path,power:path.power.map(v=>v*4)}}])[item.source]
 assert.equal(Math.sqrt(b.power),2*Math.sqrt(a.power))
 assert.equal(a.pan,mix(path).pan)
 const silent=sourceEnergy([])[item.source]
 assert.equal(silent.pan,0);assert.equal(silent.power,0)
 assert.deepEqual(silent.dry,[0,0,0]);assert.deepEqual(silent.late,[0,0,0])
})
test('keyboard A/B and pointer pose agree',()=>{
 let state=initial()
 for(let j=0;j<12;j++)state=command(state,'north')
 assert.deepEqual(state,command(initial(),'example'))
 assert.deepEqual(command(initial(),'pose',[-4,0,0]),state)
 for(let j=0;j<24;j++)state=command(state,'back')
 assert.deepEqual(state,command(initial(),'example'))
 assert.deepEqual(command(command(state,'west'),'east'),state)
 assert.deepEqual(command(command(state,'south'),'north'),state)
})
test('alternating wall poses retain three independent source budgets',()=>{
 const frames=[evaluate(initial()),evaluate(command(initial(),'example'))]
 for(let i=0;i<100;i++){
  const f=frames[i%2],groups=sourceEnergy(f.paths)
  assert.equal(groups.length,3)
  for(const [s,g] of groups.entries())for(let b=0;b<3;b++){
   const expected=f.results[s].power[b]
   assert.ok(Math.abs(g.dry[b]+g.late[b]-expected)<=1e-10*Math.max(1,expected))
  }
 }
})
