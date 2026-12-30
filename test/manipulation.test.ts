import test from 'node:test'
import assert from 'node:assert/strict'
import {solve,Hz} from '../src/acoustic.ts'
import {command,initial,scene} from '../plaza/model.js'
import {street} from '../plaza/engine.js'
import {audit,fixtures,geometryIssues,routeReport} from '../tools/manipulation.js'

const example=()=>command(initial(),'example')

test('frozen manipulation fixtures retain example poses, endpoints and matching geometry',()=>{
  const cases=fixtures()
  const glass=cases.find((f:{name:string})=>f.name==='example-glass-turn')!
  const wood=cases.find((f:{name:string})=>f.name==='example-wood-y')!
  assert.deepEqual(glass.state(90),[1,[-4,0,90],[1,6,0],[8,3,0]])
  assert.deepEqual(wood.state(-9),[1,[-4,0,0],[1,6,0],[-2.5,-9,0]])
  assert.deepEqual(wood.state(10),[1,[-4,0,0],[1,6,0],[-2.5,10,0]])
  assert.equal(wood.last-wood.first+1,951)
  assert.equal(glass.last-glass.first+1,1441)
  assert.equal(scene(example()).surfaces.length,4)
  assert.equal(street(example()).surfaces.length,21)
  assert.equal(cases.filter((f:{group:string})=>f.group==='representative').length,9)
  for(const f of cases.filter((f:{group:string})=>f.group==='representative')){
    assert.deepEqual(geometryIssues(f.state(f.anchor)),[],f.name)
  }
  assert.ok(geometryIssues(glass.state(90)).includes('glass:rail'))
})

test('coincident image surfaces count a geometric ray once',()=>{
  const floor={origin:[-5,-5,0],u:[10,0,0],v:[0,10,0],absorption:[.2,.2,.2]}
  const g={sources:[{at:[-2,0,1],levels:[80,80,80]}],listener:[2,0,1],surfaces:[floor]}
  const single=solve(g)[0], duplicate=solve({...g,surfaces:[floor,structuredClone(floor)]})[0]
  assert.deepEqual(duplicate.power,single.power)
  assert.equal(duplicate.paths.filter(p=>p.kind==='reflection').length,1)
  assert.equal(routeReport(duplicate).duplicates.length,0)
})

test('parallel limiting geometry retains real finite delays and unique routes',()=>{
  for(const make of [scene,street])for(const angle of [89.75,90,90.25]){
    const s=example()
    s[1]=[-4,0,angle]
    const result=solve(make(s))[0]
    assert.ok(result.paths.some(p=>p.kind==='diffraction'))
    assert.equal(routeReport(result).duplicates.length,0)
    for(const p of result.paths){
      const length=p.points.slice(1).reduce((sum,b,i)=>sum+Math.hypot(...b.map((x,j)=>x-p.points[i][j])),0)
      assert.ok(Math.abs(length/343-p.delay)<1e-12)
    }
    for(let b=0;b<Hz.length;b++)assert.equal(result.power[b],result.paths.reduce((sum,p)=>sum+p.power[b],0))
  }
})

test('a visible single bend does not disable a two-screen bend',()=>{
  const wall=(x:number,y:number,h:number)=>({origin:[x,y,0],u:[0,5,0],v:[0,0,h],absorption:[.2,.2,.2]})
  const g={listener:[0,0,1.3],sources:[{at:[-8,0,1.1],levels:[88,84,78]}],
    surfaces:[wall(-4,-2.5,3.4),wall(-2,-.5,4)]}
  const r=solve(g)[0]
  assert.ok(r.paths.some(p=>p.kind==='diffraction'&&p.faces.length===1))
  assert.ok(r.paths.some(p=>p.kind==='diffraction'&&p.faces.join()==='0,1'))
  assert.equal(routeReport(r).duplicates.length,0)
})

// The complete nine-axis map is available from tools/manipulation.js.
// These windows exercise the supplied transitions and every representative
// axis without using a coarse step or dropping invalid raw positions.
test('adjacent real path sums at frozen transitions and representative poses',()=>{
  const failures:unknown[]=[]
  for(const f of fixtures()){
    const windows=f.name==='example-glass-turn'?[[80,100]]:
      f.name==='example-wood-y'?[[-4.2,-3.2],[2.9,3.9]]:
      [[f.anchor-8/f.scale,f.anchor+8/f.scale]]
    for(const [from,to] of windows)for(const make of [scene,street]){
      const r=audit(f,make,solve,Math.round(from*f.scale),Math.round(to*f.scale))
      assert.equal(r.positions,Math.round((to-from)*f.scale)+1)
      assert.equal(r.pairs,r.positions-1)
      assert.equal(r.validPositions+r.invalidPositions,r.positions)
      assert.equal(r.validPairs+r.invalidPairs,r.pairs)
      assert.equal(r.comparisons,r.pairs*9)
      assert.equal(r.peaks.length,9)
      console.log(JSON.stringify({fixture:r.fixture,planes:r.planes,from:r.from,to:r.to,
        positions:r.positions,pairs:r.pairs,invalidPositions:r.invalidPositions,
        invalidPairs:r.invalidPairs,reasons:r.reasons,rawFailures:r.rawFailures,
        validFailures:r.validFailures,invalidFailures:r.invalidFailures,invalidPower:r.invalidPower}))
      if(r.invalidPower||r.duplicates||r.validFailures||(f.group==='frozen'&&r.rawFailures))
        failures.push({fixture:r.fixture,planes:r.planes,invalidPower:r.invalidPower,
          duplicates:r.duplicates,rawFailures:r.rawFailures,validFailures:r.validFailures,peaks:r.peaks})
    }
  }
  assert.deepEqual(failures,[])
})
