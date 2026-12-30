import test from 'node:test'
import assert from 'node:assert/strict'
import {solve,decay} from '../src/acoustic.ts'
import {corner,x,panel,source,room,layout,delays,rt,comparison,timing} from '../tools/fixture.ts'

test('image delays',()=>{
  const errors=delays()
  assert.ok(errors.every(e=>e!==null && e<=1),JSON.stringify(errors))
})
test('independent RT60',()=>{
  const r=rt()
  assert.ok(r.measured,'UNVERIFIED: missing or invalid reference')
  assert.ok(r.relativeError!==null && r.relativeError<=.15,JSON.stringify(r))
})
test('panel comparison',()=>{
  const {before,after,drop}=comparison()
  assert.equal(drop.length,3)
  assert.ok([...before,...after].every(v=>v>0 && Number.isFinite(v)))
  assert.ok(drop[0]>=6 && drop[1]<=2,JSON.stringify(drop))
})
test('50 moves',()=>{
  const t=timing()
  assert.ok(t.valid && t.max<=200,JSON.stringify(t))
})
test('finite and occluded legs',()=>{
  const reflects=(surfaces:typeof corner.surfaces)=>solve({...corner,surfaces})[0].paths
    .some(p=>p.kind==='reflection' && p.faces.join()==='0')
  assert.ok(reflects([x]))
  assert.ok(!reflects([{...x,origin:[0,3,0]}]))
  for(const [a,b] of [[.5,1.8],[2,1.25]]){
    assert.ok(!reflects([x,panel([a,b,0],[0,.2,0],[0,0,3])]))
  }
})
test('material and inverse square',()=>{
  const bounce=(a:number[])=>solve({...corner,surfaces:[{...x,absorption:a}]})[0].paths
    .find(p=>p.kind==='reflection')!.power
  const hard=bounce([0,0,0]), soft=bounce([.1,.5,.9])
  assert.ok(soft[0]>soft[1] && soft[1]>soft[2] && Math.abs(soft[1]/hard[1]-.5)<1e-8)
  const direct=solve({listener:[0,0,0],sources:[source([1,0,0]),source([2,0,0])],surfaces:[]})
  assert.equal(direct[0].power[0]/direct[1].power[0],4)
})
test('visible edge detour',()=>{
  assert.ok(solve(layout(-6))[0].paths.some(p=>p.kind==='direct'))
  const paths=solve(layout(0))[0].paths
  assert.ok(!paths.some(p=>p.kind==='direct'))
  assert.ok(paths.some(p=>p.kind==='diffraction' && p.points.length===3 &&
    p.delay>Math.hypot(8,.2)/343 && p.power.every(v=>v>0)))
})
test('malformed input',()=>{
  for(const bad of [{...corner,listener:[NaN,1,0]},{...corner,sources:[source([1,2])]},
    {...corner,surfaces:[{...x,v:x.u}]},{...corner,surfaces:[{...x,absorption:[1,2,3]}]}])
    assert.throws(()=>solve(bad))
  assert.throws(()=>decay({...room,size:[1,0,3]}))
})
