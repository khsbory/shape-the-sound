import {bandControl,crossover} from './audio-dsp.js'
import {energyPolicy} from './source-energy.js'

// Complementary binary-delay lattice. At 48 kHz there are 1024 occupied
// samples after 864 silent samples. The 18 ms onset represents approximately
// 6.17 m of excess travel. Finite storage is independent of room RT60.
export const fieldPolicy=Object.freeze({stages:10,preDelay:.018,minStep:1/48000,maxStep:512/48000,highpassHz:energyPolicy.lateHighpassHz,order:8})
export function diffuseKernel(rate,source){
 if(!Number.isSafeInteger(rate)||rate<=8000||!Number.isInteger(source)||source<0||source>2)throw RangeError('Invalid diffuse kernel')
 const start=Math.round(rate*fieldPolicy.preDelay)
 const stages=Math.max(8,Math.round(Math.log2(rate*1024/48000)))
 let left=new Float64Array([1]),right=new Float64Array([0])
 // Signed orthogonal rotations followed by a shift of the second channel.
 // Permuting the binary shifts changes the complementary sequence per bus.
 const order=Array.from({length:stages},(_,i)=>(i*(stages-1)+source*3+stages)%stages)
 for(let stage=0;stage<stages;stage++){
  const d=2**order[stage],sign=((stage+source*2)%5<2)?-1:1
  const a=new Float64Array(left.length+d),b=new Float64Array(a.length)
  for(let i=0;i<left.length;i++){
   a[i]=(left[i]-sign*right[i])*Math.SQRT1_2
   b[i+d]=(sign*left[i]+right[i])*Math.SQRT1_2
  }
  left=a;right=b
 }
 const channels=[new Float32Array(start+left.length),new Float32Array(start+left.length)]
 for(let i=0;i<left.length;i++){
  channels[0][start+i]=(left[i]+right[i])*Math.SQRT1_2
  channels[1][start+i]=(left[i]-right[i])*Math.SQRT1_2
 }
 return channels
}

// Web Audio highpass Q is expressed in dB. The four sections form an
// eighth-order Butterworth highpass, -3.0103 dB at 250 Hz. Its response
// rolls off continuously. The calibrated LR network also nulls 125 Hz.
function highpass(ctx,input){
 let node=input
 for(let k=0;k<fieldPolicy.order/2;k++){
  const f=ctx.createBiquadFilter()
  f.type='highpass';f.frequency.value=fieldPolicy.highpassHz
  f.Q.value=20*Math.log10(1/(2*Math.cos((2*k+1)*Math.PI/(2*fieldPolicy.order))))
  node.connect(f);node=f
 }
 return node
}
export function fieldMagnitude(hz,rate){
 if(hz===0)return 0
 const r=Math.tan(Math.PI*fieldPolicy.highpassHz/rate)/Math.tan(Math.PI*hz/rate)
 return 1/Math.sqrt(1+r**(2*fieldPolicy.order))
}
export function fieldCalibration(matrix,rate){
 // Correct the two nonzero centre targets before the LR inverse. The low
 // column is unused because all low-band power has already moved to dry.
 return matrix.map(row=>row.map((v,i)=>i===0?0:v/fieldMagnitude(energyPolicy.bands[i],rate)))
}
export function diffuseReturn(ctx,input,output,source,matrix){
 const kernel=diffuseKernel(ctx.sampleRate,source)
 const buffer=ctx.createBuffer(2,kernel[0].length,ctx.sampleRate)
 for(let i=0;i<2;i++)buffer.getChannelData(i).set(kernel[i])
 const field=ctx.createConvolver()
 field.normalize=false;field.buffer=buffer
 input.connect(field)
 const filtered=highpass(ctx,field)
 const control=bandControl(crossover(ctx,filtered,output),fieldCalibration(matrix,ctx.sampleRate))
 return {update:control.update,disconnect(){field.disconnect()},get power(){return control.power},get gains(){return control.gains}}
}
