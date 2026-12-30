import {initial} from './model.js'
import {edit,gameplayBlock,sweepBlock} from './collision.js'
import {home,tramY} from './street.js'

export const introDuration=8
export const introChange=1.5,introSettled=3.5,introCut=2.5
export const legacyStillDuration=10
export const introShots=Object.freeze({'intro-1':1,'intro-5':5,'intro-9':9})
export function introMode(params){
 const entries=[...params]
 if(!entries.length)return {kind:'prompt'}
 if(entries.length===1&&entries[0][0]==='introRecord'&&entries[0][1]==='1')return {kind:'record'}
 if(entries.length===1&&entries[0][0]==='shot'&&Object.hasOwn(introShots,entries[0][1]))return {kind:'still',second:introShots[entries[0][1]]}
 return null
}

// The rail crosses the café normal at story second five. Both the renderer
// and the acoustic worker use this same continuous section of tramY.
export const trackTime=second=>Math.PI/.19+(second-5)*.052
export const stepSecond=step=>introChange+step/6
export function storyStep(second){
 let step=0
 while(step<12&&second>=stepSecond(step+1))step++
 return step
}
export function certifiedSteps(){
 const states=[initial()]
 for(let i=1;i<=12;i++){
  const previous=states.at(-1),result=edit(previous,'north',undefined,home,true)
  const expected=[-4,-6+i*.5,0]
  if(result.reason||!result.present||result.state[1].some((v,j)=>v!==expected[j])||sweepBlock(previous,1,expected,0,home,true)||gameplayBlock(result.state,true,home))throw Error('Illegal café move '+i)
  states.push(result.state)
 }
 return states
}
let steps
export function storyPose(second,reduced=false,legacyStill=false){
 const duration=legacyStill?legacyStillDuration:introDuration
 if(!Number.isFinite(second)||second<0||second>duration)throw RangeError('Invalid intro clock')
 steps??=certifiedSteps()
 const sample=reduced?(second<introCut?1:7):second
 const timeline=legacyStill?sample-2.5:sample
 const step=storyStep(timeline),time=trackTime(sample)
 const phaseTime=legacyStill?second-2.5:second
 return {second,sample,step,time,tram:tramY(time),state:structuredClone(steps[step]),walker:{...home},present:true,overview:false,introCafe:true,
  phase:phaseTime<introChange?'before':phaseTime<introSettled?'change':'after'}
}
export function caption(phase,ko){
 if(phase==='before')return ko?'트램 소리에 기타 소리가 묻혀요.':'The tram drowns out the guitar.'
 if(phase==='change')return ko?'유리벽을 옮기세요.':'Move the glass.'
 if(phase==='after')return ko?'이제 기타 소리가 들려요.':'Now you can hear the guitar.'
 throw Error('Unknown intro phase')
}
export function checkStoryFrame(frame,pose){
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
 if(frame.introCafe!==true||frame.present!==true||frame.overview!==false||frame.time!==pose.time||
  !same(frame.walker,home)||!same(frame.state,pose.state)||!same(frame.scene.listener,[0,0,1.3])||
  !same(frame.scene.sources[0].at,[-8,tramY(pose.time),1.1])||!frame.paths.length||
  frame.db.length!==3||!frame.db.every(Number.isFinite))throw Error('Unexpected café frame')
 return frame
}
