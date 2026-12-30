import test from 'node:test'
import assert from 'node:assert/strict'
import * as acoustic from '../src/acoustic.ts'

test('SciPy SOS forward/backward parity with DC, impulse and unequal endpoints',()=>{
  // Independent direct-form I recurrence using the operator's SciPy SOS.
  // Constant prehistory gives zero previous outputs at steady state.
  const x=Array.from({length:1024},(_,i)=>2+i/1024+(i===73?5:0))
  const padded=[...x.slice(1,10).reverse().map(v=>2*x[0]-v),...x,
    ...x.slice(-10,-1).reverse().map(v=>2*x.at(-1)!-v)]
  function pass(input:number[]){
    let a=input[0], b=a, u=0, v=0
    return input.map(t=>{
      const y=.99722704990447*(t-2*a+b)+1.9944464105419268*u-.9944617890759538*v
      b=a; a=t; v=u; u=y
      return y
    })
  }
  const expected=pass(pass(padded).reverse()).reverse().slice(9,-9)
  const actual=acoustic.roomHighpass(Float64Array.from(x))
  assert.equal(actual.length,x.length)
  expected.forEach((v,i)=>assert.ok(Math.abs(actual[i]-v)<1e-9,
    `SOS sample ${i}: expected ${v}, got ${actual[i]}`))
})
