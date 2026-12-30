import test from 'node:test'
import assert from 'node:assert/strict'
import {solve,explainPath} from '../src/acoustic.ts'
import {initial,command,scene,evaluate} from '../plaza/model.js'
import {street,compute} from '../plaza/engine.js'
import {home} from '../plaza/street.js'
import {clearance,gameplayBlock,edit,sweepBlock} from '../plaza/collision.js'
import {audit,fixtures,disposition,gameplayPolicy} from '../tools/manipulation.js'
import {diagnose} from '../tools/evidence-diagnose.js'

test('audit uses the published gameplay clearances and preset listener',()=>{
  assert.deepEqual(gameplayPolicy.clearance,clearance)
  assert.deepEqual(clearance,{panel:.08,walker:.25,tram:1.7,musician:1,fountain:1.7})
  assert.deepEqual(gameplayPolicy.walker,home)
  assert.equal(gameplayPolicy.present,true)
  assert.equal(gameplayPolicy.thresholdDb,1)
  const example=command(initial(),'example')
  assert.equal(gameplayBlock(example,true,home),null)
  assert.equal(evaluate(example).win,true)
  const f=compute({state:example,present:true,time:0,walker:home,revision:1,overview:false})
  assert.equal(f.win,true)
})

test('all original fixture ticks agree with independent controller calls',()=>{
  const cases=fixtures()
  assert.equal(cases.length,13)
  const axes=new Set<string>()
  let pairs=0
  for(const f of cases){
    if(f.group==='representative')axes.add([f.piece,f.axis].join('/'))
    let a=f.state(f.first/f.scale)
    const counts={legal:0,endpoint:0,sweep:0}
    for(let tick=f.first+1;tick<=f.last;tick++){
      const b=f.state(tick/f.scale),i=f.piece
      const before=structuredClone(a),after=structuredClone(b)
      const start=gameplayBlock(a,true,home),end=gameplayBlock(b,true,home)
      const d=disposition(a,b,i)
      assert.equal(d.start,start)
      assert.equal(d.end,end)
      if(start||end){
        assert.equal(d.kind,'endpoint')
        assert.equal(d.sweep,null)
        assert.equal(d.full,false)
      }else{
        const selected=edit(a,'select',i,home,true).state
        const degrees=f.axis===2?1/f.scale:0
        const result=edit(selected,'pose',b[i],home,true,degrees)
        const expected=command(selected,'pose',b[i])
        const hit=sweepBlock(selected,i,expected[i],degrees,home,true)
        assert.equal(result.reason,hit)
        assert.equal(d.sweep,hit)
        assert.equal(d.full,!hit)
        assert.equal(d.kind,hit?'sweep':'legal')
        if(!hit)assert.deepEqual(result.state,expected)
      }
      assert.deepEqual(a,before)
      assert.deepEqual(b,after)
      counts[d.kind as keyof typeof counts]++
      a=b
      pairs++
    }
    assert.equal(counts.legal+counts.endpoint+counts.sweep,f.last-f.first)
    console.log(JSON.stringify({fixture:f.name,...counts}))
  }
  assert.equal(axes.size,9)
  assert.equal(pairs,cases.reduce((n:number,f:{first:number,last:number})=>n+f.last-f.first,0))
})

test('legal endpoints can enclose an illegal full turn or translation',()=>{
  const a=command(initial(),'example'),b=structuredClone(a)
  b[1][2]=360
  assert.equal(gameplayBlock(a,true,home),null)
  assert.equal(gameplayBlock(b,true,home),null)
  const turn=disposition(a,b,1)
  assert.equal(turn.kind,'sweep')
  assert.equal(turn.full,false)
  assert.ok(turn.sweep)
  const c=structuredClone(a)
  c[1]=[1.9,0,0]
  assert.equal(gameplayBlock(c,true,home),null)
  assert.equal(disposition(a,c,1).kind,'sweep')
  const outer=structuredClone(a)
  outer[2]=[11,6,0]
  const bounds=disposition(a,outer,2)
  assert.equal(bounds.kind,'sweep')
  assert.equal(bounds.sweep,'bounds')
  const wrap=structuredClone(a)
  wrap[1][2]=359.75
  assert.equal(disposition(wrap,b,1).full,true)
})

test('wall presence and endpoint categories match gameplay',()=>{
  const a=command(initial(),'example'),b=structuredClone(a)
  b[1][1]=.02
  const walker={x:-4,z:0,yaw:0}
  assert.equal(disposition(a,b,1,walker,true).kind,'endpoint')
  assert.equal(disposition(a,b,1,walker,false).kind,'legal')
  const invalid=structuredClone(a)
  invalid[3]=[-4,0,0]
  assert.ok(disposition(a,invalid,3).end)
  assert.ok(disposition(invalid,a,3).start)
  assert.equal(disposition(invalid,invalid,2).kind,'endpoint')
})

test('raw and gameplay denominators reconcile for every complete fixture',()=>{
  const stub=(g:{sources:unknown[]})=>g.sources.map(()=>({paths:[{kind:'direct',faces:[],points:[[0,0,0],[1,0,0]],length:1,delay:1/343,power:[1,1,1]}],power:[1,1,1]}))
  for(const f of fixtures())for(const make of [scene,street]){
    const r=audit(f,make,stub),g=r.gameplay
    assert.equal(r.positions,f.last-f.first+1)
    assert.equal(r.pairs,f.last-f.first)
    assert.equal(r.comparisons,r.pairs*9)
    assert.equal(g.denominators,true)
    assert.equal(g.legalPairs+g.endpointPairs+g.sweepPairs,r.pairs)
    assert.equal(g.legalComparisons+g.endpointComparisons+g.sweepComparisons,r.comparisons)
    assert.equal(g.legalComparisons,9*g.legalPairs)
    assert.equal(g.endpointPairs,g.startOnly+g.endOnly+g.both)
    assert.equal(g.transitions.length,r.pairs)
    assert.equal(g.pass,true)
  }
})

test('a discontinuity in any legal band fails the gameplay gate',()=>{
  const f=fixtures().find((v:{name:string})=>v.name==='canopy-turn')!
  let index=0
  const fake=()=>{
    const power=[1,1,++index===1?1:2]
    return [0,1,2].map(()=>({paths:[{kind:'direct',faces:[],points:[[0,0,0],[1,0,0]],length:1,delay:1/343,power}],power}))
  }
  const r=audit(f,scene,fake,0,1)
  assert.equal(r.gameplay.legalPairs,1)
  assert.equal(r.gameplay.legalFailures,3)
  assert.equal(r.gameplay.pass,false)
  assert.equal(r.rawFailures,3)
})

test('finite point grazing preserves bottom diffraction while a joined span closes it',()=>{
  const base=scene(command(initial(),'example'))
  const glass=base.surfaces[1]
  const sheet={origin:[-4,0,0],u:[1,1,0],v:[1,-1,0],absorption:[.1,.1,.1]}
  const bottom=(s:typeof sheet)=>solve({...base,surfaces:[s,glass]})[0].paths.some(p=>
    p.kind==='diffraction'&&p.points.slice(1,-1).some(q=>Math.hypot(q[0]+4,q[1],q[2])<1e-8))
  assert.equal(bottom(sheet),true)
  assert.equal(bottom({...sheet,origin:[-4.1,0,0]}),false)
  assert.equal(bottom({...sheet,origin:[-3.9,0,0]}),true)
})

test('pinned evidence reconstructs direct and specular band power',()=>{
  const report=diagnose()
  assert.deepEqual(report.listener,[home.x,-home.z,1.68])
  assert.equal(report.surfaces.length,21)
  assert.equal(report.comparison.passive,true)
  assert.ok(report.comparison.directScreens.length>0)
  assert.equal(report.reference.relativeDb,0)
  for(const r of report.tramRoutes){
    assert.ok(r.relativeReconstructionError.every((v:number)=>v<1e-8))
    assert.equal(r.detail.legs.length,r.points.length-1)
  }
  const frame=compute(report.request)
  for(const item of frame.paths){
    if(item.path.kind==='diffraction')continue
    const d=explainPath(frame.scene,item.source,item.path)
    d.reconstructed.forEach((v:number,k:number)=>assert.ok(Math.abs(v-item.path.power[k])<=1e-8*Math.max(1,v)))
  }
})
