import test from 'node:test'
import assert from 'node:assert/strict'
import {solve,Hz} from '../src/acoustic.ts'
import {layout} from '../tools/fixture.ts'

test('finite edge shares power on a clear ray',()=>{
  const paths=solve(layout(2.6))[0].paths
  for(const kind of ['direct','diffraction'])
    assert.ok(paths.some(p=>p.kind===kind && p.power.every(v=>v>0)),`Missing ${kind} at y=2.6`)
})

test('601 glass positions, direct plus diffraction only',()=>{
  let previous:number[][]=[]
  const failures:string[]=[]
  for(let k=-300;k<=300;k++){
    const y=k*.02, scene=layout(y), results=solve(scene)
    assert.equal(scene.surfaces.length,4)
    assert.equal(results.length,3)
    previous=results.map(({paths},s)=>Hz.map((hz,b)=>{
      const p=paths.filter(p=>p.kind==='direct'||p.kind==='diffraction')
        .reduce((sum,path)=>sum+path.power[b],0)
      const label=`source ${s}, ${hz} Hz, y=${y}`
      assert.ok(Number.isFinite(p)&&p>0,`${label}: invalid power ${p}`)
      const level=10*Math.log10(p)
      if(k>-300){
        const delta=level-previous[s][b]
        if(Math.abs(delta)>1) failures.push(`${label}: ${delta} dB from ${(k-1)*.02}`)
      }
      return level
    }))
  }
  assert.equal(failures.length,0,failures.join('\n'))
})
