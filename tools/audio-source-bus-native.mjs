// Browser module. Importing it creates no context and requests no output.
import {sourceBus} from '../plaza/source-bus.js'
import {sourceEnergy} from '../plaza/source-energy.js'
import {calibration} from '../plaza/audio-dsp.js'
import {diffuseKernel} from '../plaza/diffuse-return.js'

const centres=[125,1000,4000],amplitude=.125,scale=amplitude**2/2*3/1e9
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-10*Math.max(1,Math.abs(b))
function compare(actual,reference){
 if(!Number.isFinite(actual)||!Number.isFinite(reference)||actual<0||reference<0)throw Error('Invalid measured power')
 if(reference===0)return {db:null,pass:actual<1e-14}
 const db=10*Math.log10(actual/reference)
 return {db:Number.isFinite(db)?db:null,pass:Number.isFinite(db)&&Math.abs(db)<=1}
}
// Independent classification from solver paths. No playback helper or
// crossover response contributes to the expected power.
function reference(paths,source,band){
 let total=0,dry=0,late=0
 for(const item of paths){
  if(item.source!==source)continue
  const p=item.path.power[band],ms=item.path.delay*1000
  let weight=0
  if(band!==0&&item.path.kind==='reflection'&&Number.isFinite(ms)){
   const u=Math.max(0,Math.min(1,(ms-30)/20))
   weight=3*u*u-2*u*u*u
  }
  total+=p;dry+=p*(1-weight);late+=p*weight
 }
 return {total,dry,late}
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
async function render(group,hz,rate,branch){
 const start=Math.ceil(1.4*rate),ctx=new OfflineAudioContext(2,start+rate,rate)
 const buffer=ctx.createBuffer(1,ctx.length,rate),data=buffer.getChannelData(0)
 for(let i=0;i<data.length;i++)data[i]=amplitude*Math.sin(2*Math.PI*hz*i/rate)
 const input=ctx.createBufferSource();input.buffer=buffer
 const bus=sourceBus(ctx,input,ctx.destination,group.source,calibration(rate))
 const zero=[0,0,0]
 bus.update({...group,dry:branch==='late'?zero:group.dry,late:branch==='dry'?zero:group.late},0)
 input.start(0)
 const pcm=await ctx.startRendering()
 return stereo(pcm,start)
}
function kernelEvidence(rate,source){
 const [a,b]=diffuseKernel(rate,source)
 const sums=[]
 let energy=0
 for(let i=0;i<a.length;i++){energy+=a[i]**2+b[i]**2;sums.push(energy)}
 const percentileMs={}
 for(const p of [50,90,95,99])percentileMs[p]=1000*sums.findIndex(x=>x>=energy*p/100)/rate
 return {source,rate,frames:a.length,storageMs:1000*a.length/rate,energy,percentileMs,
  pass:Math.abs(energy-1)<=1e-6&&a.length/rate<=.055&&a.length===b.length&&(rate!==48000||a.length===1888)}
}
async function rejection(rate){
 const rows=[]
 for(let source=0;source<3;source++){
  const group={source,pan:0,dry:[0,0,0],late:[0,1e6,1e6]}
  const anchor=await render(group,1000,rate,'late')
  const anchorCheck=compare(anchor.power,scale*1e6)
  for(const [hz,limitDb] of [[80,-40],[125,-40],[160,-25],[200,-15],[225,-8],[249,-3],[250,null],[300,null],[350,null],[500,null],[4000,null]]){
   const wet=await render(group,hz,rate,'late')
   const ratio=wet.power/anchor.power
   const relativeDb=ratio>0&&Number.isFinite(ratio)?10*Math.log10(ratio):null
   const pass=anchorCheck.pass&&Number.isFinite(ratio)&&ratio>=0&&(limitDb===null||ratio<=10**(limitDb/10))&&(hz!==4000||compare(wet.power,scale*1e6).pass)
   rows.push({source,hz,wet,anchor,anchorCheck,relativeDb,limitDb,pass})
  }
 }
 return rows
}
async function equalInput(rate){
 const rows=[]
 for(let source=0;source<3;source++)for(const [band,hz] of centres.entries()){
  const group={source,pan:0,dry:[1e6,6e5,6e5],late:[0,4e5,4e5]}
  const dry=await render(group,hz,rate,'dry'),late=await render(group,hz,rate,'late')
  const power=dry.power+late.power
  const checks=[compare(dry.power,scale*group.dry[band]),compare(late.power,scale*group.late[band]),compare(power,scale*1e6)]
  const previous=rows.find(r=>r.hz===hz)
  const differenceDb=previous?10*Math.log10(power/previous.power):0
  rows.push({source,hz,dry,late,power,differenceDb,checks,pass:checks.every(c=>c.pass)&&Number.isFinite(differenceDb)&&Math.abs(differenceDb)<=.05})
 }
 return rows
}
export async function audioSourceBusNative(frames,{rate=48000}={}){
 if(typeof OfflineAudioContext!=='function')throw Error('OfflineAudioContext required')
 if(!Array.isArray(frames)||!frames.length)throw Error('Supply solver frames')
 if(!Number.isSafeInteger(rate)||rate<=8000)throw RangeError('Invalid sample rate')
 const rows=[]
 for(const [pose,frame] of frames.entries()){
  const groups=sourceEnergy(frame.paths)
  for(const group of groups)for(const [band,hz] of centres.entries()){
   const raw=reference(frame.referencePaths??frame.paths,group.source,band)
   const solved=frame.referencePower?.[group.source]?.[band]??raw.total
   const dry=await render(group,hz,rate,'dry')
   const late=await render(group,hz,rate,'late')
   const commonInput=await render(group,hz,rate,'both')
   const independent=dry.power+late.power
   const checks={dry:compare(dry.power,scale*raw.dry),late:compare(late.power,scale*raw.late),total:compare(independent,scale*solved)}
   const conserved=close(raw.total,solved)&&close(group.total[band],solved)&&close(group.dry[band],raw.dry)&&close(group.late[band],raw.late)&&close(group.dry[band]+group.late[band],solved)&&(band!==0||group.late[band]===0)
   rows.push({pose,fixture:frame.fixture??null,model:frame.model??'current',time:frame.time??null,source:group.source,hz,raw,solved,pan:group.pan,
    renderedReference:scale*solved,dry,late,independent,checks,conserved,commonInput,
    commonInputDb:solved>0&&commonInput.power>0?10*Math.log10(commonInput.power/(scale*solved)):null,
    crossTerm:commonInput.power-independent,pass:conserved&&Object.values(checks).every(c=>c.pass)})
  }
 }
 const modelPairs=[]
 // 'old' is the Phase 2M starting model. Historical -6 and cumulative -10 dB are pinned in fountain-level.test.ts.
 for(const row of rows.filter(r=>r.model==='old')){
  const next=rows.find(r=>r.model==='current'&&r.fixture===row.fixture&&r.source===row.source&&r.hz===row.hz)
  const ratio=row.source===2?10**(-4/10):1
  const modelRatio=next&&row.solved>0?next.solved/row.solved:null
  const renderedRatio=next&&row.independent>0?next.independent/row.independent:null
  const rendered=compare(next?.independent??0,row.independent*ratio)
  modelPairs.push({fixture:row.fixture,source:row.source,hz:row.hz,ratio,modelRatio,renderedRatio,rendered,
   pass:Boolean(next)&&close(modelRatio,ratio)&&rendered.pass})
 }
 const kernels=[0,1,2].map(source=>kernelEvidence(rate,source))
 const wetRejection=await rejection(rate),equalSourceInput=await equalInput(rate)
 const report={rate,poses:frames.length,rows,modelPairs,kernels,wetRejection,equalSourceInput,
  pass:[rows,modelPairs,kernels,wetRejection,equalSourceInput].every(list=>list.every(r=>r.pass)),
  semantics:'Pre-master stereo mean-square PCM. Model pairs compare Phase 2M (old) to Phase 2N (current), with -4 dB fountain power and unchanged tram and guitar. Independent dry and wet powers are gated at the three centres. Common-input interference and transition-band samples are reported separately. No continuum or hardware guarantee.'}
 if(!report.pass){const error=new Error('Native aggregate power or rejection outside tolerance');error.report=report;throw error}
 return report
}
export async function nativeFixtureReport(options={}){
 const [{compute,street},{initial,command,scene,flatten},{home,tramY},{solve}]=await Promise.all([import('../plaza/engine.js'),import('../plaza/model.js'),import('../plaza/street.js'),import('../src/acoustic.ts')])
 const frames=[]
 function add(fixture,geometry,paths,time,model='current'){
  const independent=structuredClone(geometry)
  independent.sources[0].levels=[88,84,78]
  independent.sources[1].levels=[78,82,79]
  independent.sources[2].levels=model==='old'?[62,68,70]:[58,64,66]
  const expected=solve(independent)
  frames.push({fixture,model,time,paths,referencePaths:flatten(expected),referencePower:expected.map(r=>Array.from(r.power))})
 }
 function pair(name,g,time){
  add(name,g,flatten(solve(g)),time)
  const old=structuredClone(g);old.sources[2].levels=[62,68,70]
  add(name,old,flatten(solve(old)),time,'old')
 }
 for(const [i,state] of [initial(),command(initial(),'example')].entries()){
  for(const time of [0,10,20]){
   const frame=compute({state,walker:home,present:true,overview:true,time,revision:frames.length+1})
   add(`street-${i}-${time}`,frame.scene,frame.paths,time)
  }
  pair(`fixed-${i}`,scene(state),0)
 }
 for(const present of [false,true]){
  const g=street(command(initial(),'example'),present)
  g.sources[0].at[1]=tramY(0)
  pair(present?'cafe-on':'cafe-off',g,0)
 }
 const free=scene(initial());free.surfaces=[]
 pair('free-field',free,0)
 return audioSourceBusNative(frames,options)
}
