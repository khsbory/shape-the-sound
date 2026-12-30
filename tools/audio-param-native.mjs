// Historical linear automation RED/GREEN comparison only.
// Phase 2L production uses setTargetAtTime and is tested separately.
// Serve the repository root locally and run in Chrome DevTools:
// await (await import('/tools/audio-param-native.mjs')).run()
// Only OfflineAudioContext is used. No playback or external resources.
import {set,smoothParam} from '../plaza/param-smoothing.js'

const rate=48000,limit=.00015,duration=.08
const red='historical-RED',green='historical-GREEN'
function check(ok,message){if(!ok)throw Error(message)}
function near(actual,expected,tolerance,label){
 check(Number.isFinite(actual)&&Math.abs(actual-expected)<=tolerance,
  `${label}: ${actual} vs ${expected} (tolerance ${tolerance})`)
}

// Historical RED: frozen c3eb637 native control.
function oldSmooth(param,value,t){
 param.cancelAndHoldAtTime(t)
 param.linearRampToValueAtTime(value,t+.08)
}

// Historical GREEN: anchored linear scheduler with its original duration.
function anchoredSmooth(param,value,t){
 smoothParam(param,value,t,duration)
}

async function render(kind,gap){
 const c=new OfflineAudioContext(1,rate*2,rate)
 const source=c.createConstantSource(),gain=c.createGain()
 const p=gain.gain
 check(typeof p.cancelAndHoldAtTime==='function','Native cancelAndHoldAtTime required')
 source.offset.value=1
 source.connect(gain).connect(c.destination)
 source.start()
 p.value=0
 if(kind===red)p.setValueAtTime(.2,0)
 else set(p,.2,0)
 const update=kind===red?oldSmooth:anchoredSmooth
 const times=[]
 const schedule=(when,target)=>c.suspend(when).then(async()=>{
  const t=c.currentTime
  times.push(t)
  try{update(p,target,t)}finally{await c.resume()}
 })
 const first=schedule(.1,.4),second=schedule(.1+gap,.8)
 const [buffer]=await Promise.all([c.startRendering(),first,second])
 const x=buffer.getChannelData(0)
 const [a,b]=times.map(t=>Math.round(t*rate))
 check(a>0&&b>a&&b+rate*duration<x.length,'Invalid suspension frames')
 const width=Math.round(rate*duration)
 const held=.2+.2*Math.min(1,(b-a)/width)
 let maxStep=0,at=0
 for(let i=1;i<x.length;i++){
  const step=Math.abs(x[i]-x[i-1])
  check(Number.isFinite(step),`${kind}/${gap}: nonfinite frame ${i}`)
  if(step>maxStep){maxStep=step;at=i}
 }
 const result={kind,gap,firstFrame:a,updateFrame:b,maxStep,at,
  atSec:at/rate,before:x[at-1],after:x[at],held,update:x[b],
  next:x[b+1],midpoint:x[b+width/2],final:x[b+width+128]}
 return {result,x,a,b,width,held}
}

function verifyGreen({result:r,x,a,b,width,held}){
 const label=`${green}/${r.gap}`
 check(r.maxStep<=limit,`${label}: maxStep ${r.maxStep} at ${r.at}`)
 // Compare every sample with the independent piecewise-linear reference.
 // The suspended context's actual quantum boundaries determine both starts.
 for(let i=0;i<x.length;i++){
  const expected=i<a?.2:i<b?.2+.2*Math.min(1,(i-a)/width):
   held+(.8-held)*Math.min(1,(i-b)/width)
  if(Math.abs(x[i]-expected)>.00001)near(x[i],expected,.00001,`${label} frame ${i}`)
 }
 near(x[a-1],.2,.00001,`${label} initial plateau`)
 if(b>a+width)near(x[b-1],.4,.00001,`${label} completed plateau`)
 near(x[b],held,.00001,`${label} update anchor`)
 near(x[b+1],held+(.8-held)/width,.00001,`${label} first step`)
 check(x[b+1]>x[b]&&x[b+1]<.8,`${label}: missing gradual transition`)
 near(r.midpoint,(held+.8)/2,.00001,`${label} midpoint`)
 near(r.final,.8,.00001,`${label} final plateau`)
}

function verifyRed({result:r,x,b}){
 const label=`${red}/${r.gap}`
 near(x[b-1],.4,.00001,`${label} previous plateau`)
 check(r.maxStep>limit&&r.maxStep>.2,`${label}: expected native RED witness`)
 check(Math.abs(r.at-b)<=1,`${label}: jump outside update boundary`)
 near(r.before,.4,.001,`${label} before jump`)
 near(r.after,r.gap===1?.768:.693,.006,`${label} after jump`)
}

export async function run(){
 check(typeof OfflineAudioContext==='function','Run in Chrome with OfflineAudioContext')
 const rows=[],failures=[]
 for(const kind of [red,green])for(const gap of [.016,.04,.3,1]){
  const sample=await render(kind,gap)
  rows.push(sample.result)
  try{
   if(kind===green)verifyGreen(sample)
   else if(gap>=.3)verifyRed(sample)
  }catch(error){failures.push(error.message)}
 }
 console.table(rows)
 if(failures.length)throw Error(failures.join('\n'))
 return rows
}
