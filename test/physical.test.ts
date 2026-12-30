import test from 'node:test'
import assert from 'node:assert/strict'
import {solve,displayFloorDb} from '../src/acoustic.ts'
import {layout,panel,source} from '../tools/fixture.ts'

test('attached glass edge and finite floor contact',()=>{
  const scene=layout(0)
  const [floor,glass]=scene.surfaces
  const bends=(surfaces=scene.surfaces)=>solve({...scene,surfaces})[0].paths
    .filter(p=>p.kind==='diffraction').flatMap(p=>p.points.slice(1,-1))
  const bottom=(p:number[])=>Math.hypot(p[0]+4,p[1],p[2])<1e-8
  const points=bends()
  assert.ok(points.some(p=>p[2]>0))
  assert.ok(!points.some(bottom),JSON.stringify(points))
  assert.ok(!bends([{...floor,origin:[-12,-10,1e-10]},glass]).some(bottom))
  assert.ok(bends([{...floor,origin:[-12,1,0]},glass]).some(bottom))
  const grazing=panel([-4,0,0],[1,1,0],[1,-1,0])
  assert.ok(bends([grazing,glass]).some(bottom))
  assert.ok(bends([floor,{...glass,origin:[-4,-2.5,.3]}]).some(p=>Math.abs(p[2]-.3)<1e-8))
})

test('train behind zero to three finite barriers',()=>{
  const listener=[0,0,1.3], sources=[source([-8,0,1.1],[88,84,78])]
  const floor=panel([-12,-10,0],[24,0,0],[0,22,0],[.08,.12,.18])
  const walls=[-6,-4,-2].map(x=>panel([x,-2.5,0],[0,5,0],[0,0,3.4],[.18,.08,.04]))
  const runs=[0,1,2,3].map(n=>solve({listener,sources,surfaces:[floor,...walls.slice(0,n)]})[0])
  console.log(JSON.stringify(runs.map(({paths,power,levels})=>({
    bends:paths.map(p=>p.points.length-2),power,levels,totalDb:10*Math.log10(power.reduce((a,b)=>a+b))
  }))))
  runs.forEach(({paths,power,levels},n)=>{
    assert.ok(paths.length>0,`No route through ${n} barriers`)
    assert.ok(power.every((v,i)=>v>0 && Number.isFinite(v) && (!n || v<=runs[n-1].power[i])))
    assert.ok([...levels,10*Math.log10(power.reduce((a,b)=>a+b))].every(Number.isFinite))
    if(n) assert.ok(paths.some(p=>p.kind==='diffraction' && p.points.length===n+2 &&
      p.power.every(v=>v>0) && p.points.slice(1,-1).every(([x,y,z],i)=>
        x===walls[i].origin[0] && z>0 && (z===3.4 || Math.abs(y)===2.5))))
    for(const p of paths){
      assert.ok([...p.points.flat(),p.length,p.delay,...p.power,...p.levels].every(Number.isFinite))
      for(const wall of walls.slice(0,n)){
        const x=wall.origin[0]
        p.points.slice(1).forEach((b,i)=>{
          const a=p.points[i], t=(x-a[0])/(b[0]-a[0])
          if(t>0 && t<1) assert.ok(Math.abs(a[1]+t*(b[1]-a[1]))>=2.5 ||
            a[2]+t*(b[2]-a[2])>=3.4)
        })
      }
    }
  })
})

test('silent bands and sealed enclosure retain zero power',()=>{
  const scene={sources:[source([1,1,1])],listener:[3,1,1]}
  const box=[0,2].flatMap(k=>[
    panel([k,0,0],[0,2,0],[0,0,2]),
    panel([0,k,0],[2,0,0],[0,0,2]),
    panel([0,0,k],[2,0,0],[0,2,0])
  ])
  const sealed=solve({...scene,surfaces:box})[0]
  assert.ok(Number.isFinite(displayFloorDb))
  assert.deepEqual(sealed.paths,[])
  assert.deepEqual(sealed.power,[0,0,0])
  assert.deepEqual(sealed.levels,Array(3).fill(displayFloorDb))
  const floor=panel([0,0,0],[4,0,0],[0,2,0],[1,.5,0])
  const bounce=solve({...scene,surfaces:[floor]})[0].paths.find(p=>p.kind==='reflection')!
  assert.equal(bounce.power[0],0)
  assert.equal(bounce.levels[0],displayFloorDb)
  assert.ok(bounce.power[1]>0 && bounce.power[2]>bounce.power[1])
})
