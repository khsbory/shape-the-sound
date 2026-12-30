import test from 'node:test'
import assert from 'node:assert/strict'
import {initial,command,scene} from '../plaza/model.js'
import {home,walk} from '../plaza/street.js'
import {clearance,segment,placementBlock,sweepBlock,walkBlock,gameplayBlock,edit,navigate,controlledWalk} from '../plaza/collision.js'

const at=(x:number,y:number,yaw=0)=>({x,z:-y,yaw})
const example=()=>command(initial(),'example')
function layout(i:number,pose:number[]){
 const s=command(initial(),'select',i)
 return command(s,'pose',pose)
}

test('stock poses, home, panel dimensions and pure transforms stay intact',()=>{
 for(const s of [initial(),example()]){
  assert.equal(gameplayBlock(s,true,home),null)
  assert.equal(gameplayBlock(s,false,home),null)
  for(const i of [1,3]){
   const [a,b]=segment(i,s[i]),surface=scene(s).surfaces[i]
   assert.deepEqual(a,surface.origin.slice(0,2))
   assert.deepEqual(b,surface.origin.slice(0,2).map((n:number,j:number)=>n+surface.u[j]))
  }
 }
 assert.deepEqual(edit(initial(),'example',undefined,home,false),{state:example(),present:true,reason:null})
 assert.deepEqual(edit(example(),'reset',undefined,home,true).state,initial())
 let state=initial()
 for(let n=0;n<12;n++){
  const r=edit(state,'north',undefined,home,true)
  assert.equal(r.reason,null)
  state=r.state
 }
 assert.deepEqual(state,example())
 assert.equal(edit(initial(),'east',undefined,home,true).reason,null)
 assert.equal(edit(initial(),'turn',undefined,home,true).reason,null)
})

test('protected rolling strip has positive clearance for both wall lengths',()=>{
 for(const i of [1,3]){
  const s=layout(i,[-5,4,0])
  const edge=-8+clearance.tram+clearance.panel
  assert.equal(placementBlock(s,i,[edge,4,0]),'tram')
  assert.equal(placementBlock(s,i,[edge+.01,4,0]),null)
  assert.equal(placementBlock(s,i,[-8,10,0]),'tram')
  assert.equal(sweepBlock(s,i,[-10,4,0]),'tram')
 }
 const s=initial()
 const rejected=edit(s,'pose',[-10,-6,0],home,true)
 assert.equal(rejected.reason,'tram')
 assert.equal(rejected.state,s)
 assert.deepEqual(command(s,'pose',[-10,-6,0])[1],[-10,-6,0])
})

test('fast translations with legal endpoints cannot cross fixed footprints',()=>{
 for(const [from,to,reason] of [
  [[-3,7,0],[3,7,0],'musician'],
  [[3,7,0],[9,7,0],'fountain'],
  [[-3,0,0],[2,0,0],'cafe']
 ] as [number[],number[],string][]){
  const s=layout(1,from)
  if(reason==='fountain')s[3]=[10,-4,0]
  assert.equal(placementBlock(s,1,from),null)
  assert.equal(placementBlock(s,1,to),null)
  assert.equal(sweepBlock(s,1,to,0),reason)
  assert.equal(edit(s,'pose',to,home,true,0).state,s)
 }
 const wood=layout(3,[8,3,0])
 // At x=7.5 the long wall spans y=6 and enters the fountain clearance.
 assert.equal(edit(wood,'west',undefined,home,true).reason,'fountain')
 assert.equal(edit(wood,'east',undefined,home,true).reason,null)
 assert.equal(placementBlock(wood,3,[6,6,0]),'fountain')
 assert.equal(placementBlock(wood,3,[0,7,0]),'musician')
 assert.equal(placementBlock(wood,3,[0,0,90]),'cafe')
})

test('positive source, table and pavilion clearances apply before contact',()=>{
 const s=initial()
 assert.equal(placementBlock(s,1,[-1.05,7,0]),'musician')
 assert.equal(placementBlock(s,1,[-1.1,7,0]),null)
 assert.equal(placementBlock(s,1,[4.25,7,0]),'fountain')
 assert.equal(placementBlock(s,1,[4.2,7,0]),null)
 assert.equal(placementBlock(s,1,[-1.05,0,0]),'cafe')
 assert.equal(placementBlock(s,1,[-1.2,0,0]),null)
 assert.equal(placementBlock(s,1,[2.78,-2,0]),'cafe')
 assert.equal(placementBlock(s,1,[2.7,-2,0]),null)
})

test('signed arcs detect interior musician collision and complete revolutions',()=>{
 const s=layout(1,[-2,7,0])
 for(const degrees of [180,-180,360,-720,1080]){
  const to=[-2,7,(degrees%360+360)%360]
  assert.equal(placementBlock(s,1,to),null)
  assert.equal(sweepBlock(s,1,to,degrees), 'musician')
  assert.equal(edit(s,'pose',to,home,true,degrees).reason,'musician')
 }
 assert.equal(sweepBlock(s,1,[-2,7,15],15),null)
 assert.equal(sweepBlock(s,1,[-2,7,15],-345),'musician')
 const near=layout(1,[-5,4,0])
 assert.equal(sweepBlock(near,1,[-5,4,180],180),'tram')
 assert.equal(edit(near,'back',undefined,home,true).reason,null)
 const timber=layout(3,[8,3,0])
 assert.equal(sweepBlock(timber,3,[8,3,180],180),'fountain')
})

test('canopy is elevated, editor protects listener and intersecting panels',()=>{
 const roof=layout(2,[1,6,0])
 assert.equal(edit(roof,'pose',[-8,0,90],home,true,90).reason,null)
 assert.equal(scene(roof).surfaces[2].origin[2],4)
 const s=initial(),p=at(-3,-6)
 assert.equal(edit(s,'pose',[-2,-6,0],p,true).reason,'listener')
 assert.equal(edit(s,'pose',[-2,-6,0],p,false).reason,null)
 const overlap=layout(3,[-2,2,0])
 assert.equal(placementBlock(overlap,1,[-2,2,0]),'timber')
 assert.equal(gameplayBlock(s,true,at(-4,-6)),'listener')
 assert.equal(edit(initial(),'example',undefined,at(-4,0),false).reason,'listener')
})

test('walking uses world -Z, detects both panels and respects glass A/B',()=>{
 const s=initial()
 assert.equal(walkBlock(s,true,at(-5,6),at(-3,6)),null)
 assert.equal(walkBlock(s,true,at(-5,0),at(-3,0)),null)
 const a=at(-5,-6),b=at(-3,-6)
 assert.equal(walkBlock(s,true,a,b),'glass')
 assert.equal(walkBlock(s,false,a,b),null)
 for(const present of [true,false]){
  assert.equal(walkBlock(s,present,at(7,2),at(9,2)),'timber')
  const r=controlledWalk(s,present,at(7,2),0,1,0,1)
  assert.equal(r.reason,'timber')
  assert.ok(r.walker.x>7&&r.walker.x<8-clearance.walker-clearance.panel)
  assert.equal(walkBlock(s,present,r.walker),null)
  const away=controlledWalk(s,present,r.walker,0,-1,0,.1)
  assert.equal(away.reason,null)
  assert.ok(away.walker.x<r.walker.x)
 }
 assert.deepEqual(controlledWalk(s,false,a,0,1,0,1).walker,walk(a,0,1,0,1))
})

test('swept navigation stops before café, source discs and tram strip',()=>{
 const s=initial()
 for(const [a,b,reason] of [
  [at(-2,0),at(2,0),'cafe'],
  [at(2,-2),at(9,-2),'cafe'],
  [at(6,3),at(6,9),'fountain'],
  [at(-3,7),at(3,7),'musician'],
  [at(-5,4),at(-11,4),'tram']
 ] as [ReturnType<typeof at>,ReturnType<typeof at>,string][]){
  assert.equal(walkBlock(s,true,a),null)
  assert.equal(walkBlock(s,true,a,b),reason)
  const r=navigate(s,true,a,{...b,yaw:1.25})
  assert.equal(r.reason,reason)
  assert.equal(walkBlock(s,true,a,r.walker),null)
  assert.ok(walkBlock(s,true,r.walker,b))
  assert.equal(navigate(s,true,r.walker,a).reason,null)
 }
})

test('blocked walk keeps requested yaw and home cannot teleport through glass',()=>{
 const s=initial(),a=at(-4.34,-6)
 const r=controlledWalk(s,true,a,0,1,1,.08)
 assert.equal(r.reason,'glass')
 assert.equal(r.walker.yaw,walk(a,0,1,1,.08).yaw)
 assert.ok(r.walker.x>a.x&&r.walker.x<-4-clearance.walker-clearance.panel)
 assert.equal(walkBlock(s,true,a,r.walker),null)
 assert.equal(walkBlock(s,true,r.walker),null)
 assert.equal(walkBlock(s,true,r.walker,walk(a,0,1,1,.08)),'glass')
 const turn=controlledWalk(s,true,r.walker,0,0,1,.1)
 assert.equal(turn.reason,null)
 assert.equal(turn.walker.x,r.walker.x)
 const back=navigate(s,true,at(-3,-6),home)
 assert.equal(back.reason,'glass')
 assert.notDeepEqual(back.walker,home)
 assert.equal(walkBlock(s,true,back.walker),null)
 assert.deepEqual(navigate(s,false,at(-3,-6),home).walker,home)
 assert.deepEqual(walk(home,0,0,0,1),home)
})
