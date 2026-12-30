import test from 'node:test'
import assert from 'node:assert/strict'
import {solve} from '../src/acoustic.ts'
import {layout} from '../tools/fixture.ts'
import {initial,command,evaluate,scene,flatten} from '../plaza/model.js'
import {street,compute} from '../plaza/engine.js'
import {home,tramY} from '../plaza/street.js'
import {sourceEnergy} from '../plaza/source-energy.js'

const oldLevels=[[88,84,78],[78,82,79],[68,74,76]]
const phase2MLevels=[[88,84,78],[78,82,79],[62,68,70]]
const newLevels=[[88,84,78],[78,82,79],[58,64,66]]
const db=(r:any)=>10*Math.log10(r.power.reduce((a:number,b:number)=>a+b,0))
function near(a:number,b:number){assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=1e-10*Math.max(1,Math.abs(b)),`${a} vs ${b}`)}
function checkStep(before:any,after:any,changeDb:number,display?:number[]){
 const a=sourceEnergy(flatten(before)),b=sourceEnergy(flatten(after))
 for(let s=0;s<3;s++){
  const k=s===2?10**(changeDb/10):1
  if(s<2)assert.deepEqual(after[s],before[s])
  near(db(after[s])-db(before[s]),s===2?changeDb:0)
  if(display)near(display[s],db(after[s]))
  assert.equal(after[s].paths.length,before[s].paths.length)
  for(let band=0;band<3;band++){
   assert.ok(before[s].power[band]>0)
   near(after[s].power[band]/before[s].power[band],k)
   near(10*Math.log10(after[s].power[band]/before[s].power[band]),s===2?changeDb:0)
   near(b[s].total[band],after[s].power[band])
   near(b[s].dry[band],a[s].dry[band]*k)
   near(b[s].late[band],a[s].late[band]*k)
   for(const [i,p] of before[s].paths.entries()){
    const q=after[s].paths[i]
    assert.equal(p.kind,q.kind);assert.deepEqual(p.faces,q.faces)
    assert.deepEqual(p.points,q.points);assert.equal(p.delay,q.delay)
    near(q.power[band],p.power[band]*k)
   }
  }
  near(a[s].pan,b[s].pan)
 }
}
function compare(oldScene:any,newScene:any,display?:number[]){
 assert.deepEqual(oldScene.sources.map((s:any)=>s.levels),oldLevels)
 assert.deepEqual(newScene.sources.map((s:any)=>s.levels),newLevels)
 const expected=structuredClone(oldScene)
 expected.sources[2].levels=newLevels[2].slice()
 assert.deepEqual(newScene,expected)
 const phase2M=structuredClone(oldScene)
 phase2M.sources[2].levels=phase2MLevels[2].slice()
 assert.deepEqual(phase2M.sources.map((s:any)=>s.levels),phase2MLevels)
 const before=solve(oldScene),middle=solve(phase2M),after=solve(newScene)
 checkStep(before,middle,-6)
 checkStep(middle,after,-4,display)
 checkStep(before,after,-10,display)
 return {before,middle,after}
}
test('closed historical layouts preserve all geometry and change only the game fountain',()=>{
 for(const offset of [-6,0]){
  const state=offset?initial():command(initial(),'example')
  const score=evaluate(state),old=layout(offset)
  const {before,middle,after}=compare(old,scene(state),score.db)
  assert.deepEqual(score.results,after)
  assert.ok(score.lines[2].startsWith('분수 '+(db(before[2])-10).toFixed(2)+' dB'))
  assert.ok(score.lines[2].startsWith('분수 '+(db(middle[2])-4).toFixed(2)+' dB'))
  assert.deepEqual(layout(offset),old)
 }
})
test('street, café and walking listener retain the same source power ratios',()=>{
 for(const state of [initial(),command(initial(),'example')])for(const present of [false,true])for(const time of [0,10,20]){
  const frame=compute({state,present,time,walker:home,overview:true,revision:1})
  const current=street(state,present)
  current.sources[0].at[1]=tramY(time)
  const old=structuredClone(current)
  old.sources.forEach((s:any,i:number)=>{s.levels=oldLevels[i].slice()})
  compare(old,current,frame.db)
  old.listener=[home.x,-home.z,1.68]
  const {after}=compare(old,frame.scene)
  for(let s=0;s<3;s++)assert.deepEqual(frame.paths.filter((p:any)=>p.source===s).map((p:any)=>p.path),after[s].paths)
 }
})
test('independent free-field source calibration and zero-path budget',()=>{
 const current=scene(initial());current.surfaces=[]
 const old=structuredClone(current);old.sources[2].levels=[68,74,76]
 const {after}=compare(old,current)
 for(const [s,result] of after.entries()){
  const distance=Math.hypot(...current.sources[s].at.map((x:number,i:number)=>x-current.listener[i]))
  for(let b=0;b<3;b++)near(result.power[b],10**(newLevels[s][b]/10)/distance**2)
 }
 for(const g of sourceEnergy([]))assert.deepEqual([g.dry,g.late,g.total],[[0,0,0],[0,0,0],[0,0,0]])
})
