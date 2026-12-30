// Import this module from the same-origin browser module server. Nothing
// runs on import. OfflineAudioContext never connects to hardware speakers.
import {pathBudget} from '../plaza/path-budget.js'
import {diffuseReturn} from '../plaza/diffuse-return.js'
import {calibration,dspVoice} from '../plaza/audio-dsp.js'
import {mix} from '../plaza/audio.js'

const centres=[125,1000,4000]
const signs=[[1,1,1,1],[1,-1,1,-1],[1,1,-1,-1],[1,-1,-1,1]]
function probe(ctx,hz,sign){
 const b=ctx.createBuffer(1,ctx.length,ctx.sampleRate),data=b.getChannelData(0)
 for(let i=0;i<data.length;i++)data[i]=sign*.125*Math.sin(2*Math.PI*hz*i/ctx.sampleRate)
 const src=ctx.createBufferSource();src.buffer=b;src.start(0)
 return src
}
function stereo(buffer,start){
 const result=[]
 for(let ch=0;ch<2;ch++){
  const data=buffer.getChannelData(ch)
  let energy=0,peak=0
  for(let i=start;i<data.length;i++){
   if(!Number.isFinite(data[i]))throw Error('Nonfinite native PCM')
   energy+=data[i]*data[i];peak=Math.max(peak,Math.abs(data[i]))
  }
  result.push({power:energy/(data.length-start),peak})
 }
 return {left:result[0],right:result[1],power:result[0].power+result[1].power}
}
async function measure(group,hz,rate,code,fieldOnly=false){
 const start=Math.ceil(1.4*rate),ctx=new OfflineAudioContext(2,start+rate,rate)
 const matrix=calibration(rate)
 if(!fieldOnly)for(const [i,item] of group.selected.entries()){
  const input=probe(ctx,hz,code[i]),voice=dspVoice(ctx,input,ctx.destination,group.source,matrix)
  voice.begin(item.id,item.path,mix(item.path).pan,0)
 }
 const field=diffuseReturn(ctx,probe(ctx,hz,code[3]),ctx.destination,group.source,matrix)
 field.update(group.residual,0)
 return stereo(await ctx.startRendering(),start)
}
function compare(actual,reference){
 if(!Number.isFinite(actual)||!Number.isFinite(reference)||actual<0||reference<0)throw Error('Invalid measured power')
 if(reference===0)return {db:null,pass:actual<1e-14}
 const db=10*Math.log10(actual/reference)
 return {db,pass:Number.isFinite(db)&&Math.abs(db)<=1}
}

// Each code column is orthogonal to every other column. Averaging squared
// PCM over all four renders removes inter-route cross terms exactly for a
// linear stationary graph. Row zero is also the common-input measurement.
export async function audioPathNative(frames,{rate=48000}={}){
 if(typeof OfflineAudioContext!=='function')throw Error('OfflineAudioContext required')
 if(!Array.isArray(frames)||!frames.length)throw Error('Supply solver frames')
 if(!Number.isSafeInteger(rate)||rate<=8000)throw RangeError('Invalid sample rate')
 const rows=[]
 let previous=new Set()
 for(const [pose,frame] of frames.entries()){
  const plan=pathBudget(frame.paths,previous);previous=plan.ids
  for(const group of plan.groups)for(const [band,hz] of centres.entries()){
   let oldPower=0,omittedPower=0
   const selected=new Set(group.selected.map(item=>item.id))
   for(const item of frame.paths)if(item.source===group.source){
    oldPower+=item.path.power[band]
    if(!selected.has(item.id))omittedPower+=item.path.power[band]
   }
   const inputPower=.125**2/2
   const reference=inputPower*3*oldPower/1e9,fieldReference=inputPower*3*omittedPower/1e9
   const renders=[]
   for(const code of signs)renders.push(await measure(group,hz,rate,code))
   const independent=renders.reduce((s,r)=>s+r.power,0)/renders.length
   const field=await measure(group,hz,rate,signs[0],true)
   const check=compare(independent,reference),fieldCheck=compare(field.power,fieldReference)
   rows.push({pose,source:group.source,hz,selected:[...selected],omitted:group.count,
    oldPower,omittedPower,reference,independent,check,fieldReference,field,fieldCheck,
    commonInput:renders[0],commonInputDb:reference>0&&renders[0].power>0?10*Math.log10(renders[0].power/reference):null,
    codedStereo:renders,pass:check.pass&&fieldCheck.pass})
  }
 }
 const report={rate,poses:frames.length,rows,pass:rows.every(r=>r.pass),
  semantics:'Pre-master stereo mean-square PCM. Four orthogonal sign probes estimate incoherent power. Common-input PCM includes stationary interference and is reported separately.'}
 if(!report.pass){const error=new Error('Native path budget outside tolerance');error.report=report;throw error}
 return report
}

export async function nativeFixtureReport(options={}){
 const [{compute},{initial,command},{home}]=await Promise.all([import('../plaza/engine.js'),import('../plaza/model.js'),import('../plaza/street.js')])
 const frames=[]
 for(const state of [initial(),command(initial(),'example')])for(const time of [0,10,20]){
  frames.push(compute({state,walker:home,present:true,overview:true,time,revision:frames.length+1}))
 }
 return audioPathNative(frames,options)
}
