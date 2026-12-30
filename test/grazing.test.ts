import test from 'node:test'
import assert from 'node:assert/strict'
import {compute} from '../plaza/engine.js'
import {edit,gameplayBlock,navigate} from '../plaza/collision.js'
import {home} from '../plaza/street.js'
import {initial} from '../plaza/model.js'
import {solve,explainPath,Hz} from '../src/acoustic.ts'

test('A reflection with a rounded-away horizontal step survives in both directions',()=>{
  const a=[129830981.63745709,12072580.090031534,0],b=[129830981.63745709,12072580.090031525,20]
  const surfaces=[{origin:[129830971.6416618,12072579.800072182,-10],
    u:[19.991590589384312,.5799187067517898,0],v:[0,0,40],absorption:[0,0,0]}]
  for(const [at,listener] of [[a,b],[b,a]]){
    const scene={sources:[{at,levels:[0,0,0]}],listener,surfaces}
    const path=solve(scene)[0].paths.find(p=>p.kind==='reflection')
    assert.ok(path)
    assert.deepEqual(path.power,[.0025,.0025,.0025])
    const detail=explainPath(scene,0,path)
    assert.ok(detail.apertureGain.every(Number.isFinite))
    assert.deepEqual(detail.reconstructed,path.power)
  }
})

function fountain(input:Parameters<typeof compute>[0]){
  assert.ok(!gameplayBlock(input.state,true,input.walker))
  const paths=compute(input).paths.filter(p=>p.source===2).map(p=>p.path)
  for(const faces of ['1','5,1'])
    assert.ok(paths.some(p=>p.kind==='reflection' && p.faces.join()===faces && p.power.every(x=>x>0)))
  const bands=Hz.map((_,k)=>paths.reduce((sum,p)=>sum+p.power[k],0))
  return 10*Math.log10(bands.reduce((a,b)=>a+b))
}

test('Café glass rotation, full fountain power',()=>{
  const state=initial()
  state[0]=1
  state[1]=[2.132187368697487,2.345542658586055,136.5999999999999]
  const pose=[state[1][0],state[1][1],136.9999999999999]
  const next=edit(state,'pose',pose,home,true,.4)
  assert.ok(!next.reason)
  assert.deepEqual(next.state[1],pose)
  const input={state,present:true,walker:home,time:0,revision:3,overview:true,challengeId:'cafe',receiver:'cafe'}
  const delta=fountain({...input,state:next.state,revision:4})-fountain(input)
  assert.ok(Math.abs(delta)<=1,delta+' dB')
})

test('Free walk of 2 cm, full fountain power',()=>{
  const state=initial()
  state[0]=1
  state[1]=[-.18118470807094145,3.549195250030607,105]
  const walker={x:-3.209480294189353,z:-2.8532394883149514,yaw:0}
  const target={x:-3.1974854846763106,z:-2.8372355967648994,yaw:0}
  const next=navigate(state,true,walker,target)
  assert.ok(!next.reason)
  assert.deepEqual(next.walker,target)
  const input={state,present:true,walker,time:6.084635005099699,revision:75,overview:false}
  const delta=fountain({...input,walker:next.walker,revision:76})-fountain(input)
  assert.ok(Math.abs(delta)<=1,delta+' dB')
})

test('Normal incidence retains the original band windows at the rim',()=>{
  const scene={sources:[{at:[1,0,0],levels:[0,0,0]}],listener:[2,0,0],
    surfaces:[{origin:[0,-.5,-3],u:[0,6,0],v:[0,0,6],absorption:[0,0,0]}]}
  const path=solve(scene)[0].paths.find(p=>p.kind==='reflection')
  assert.ok(path)
  Hz.forEach((hz,k)=>{
    const x=.5/Math.min(2,3*Math.sqrt(343/hz*2/3))
    assert.ok(Math.abs(path.power[k]-(x*x*(3-2*x))**3/9)<1e-14)
  })
})

test('Oblique reflection uses projected edge distance in each band on either face axis',()=>{
  // A 3-4-5 triangle gives horizontal cosine 0.6 at fixed leg lengths 1 and 2.
  const u=[0,6,0],v=[0,0,6]
  for(const [a,b] of [[u,v],[v,u]]){
    const scene={sources:[{at:[.6,-.8,0],levels:[0,0,0]}],listener:[1.2,1.6,0],
      surfaces:[{origin:[0,-.5,-3],u:a,v:b,absorption:[0,0,0]}]}
    const path=solve(scene)[0].paths.find(p=>p.kind==='reflection')
    assert.ok(path)
    Hz.forEach((hz,k)=>{
      const x=.3/Math.min(2,3*Math.sqrt(343/hz*2/3))
      assert.ok(Math.abs(path.power[k]-(x*x*(3-2*x))**3/9)<1e-14)
    })
  }
})
