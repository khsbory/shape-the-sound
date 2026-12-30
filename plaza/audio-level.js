// Phase 2I-C. One authored linear gain for the entire game mix.
// Revisit only after measuring the unmodified default 180 s capture.
export const commonGain=45
export const defaultVolume=.35
export const volumeCeiling=.55
export const outputBound=.42
export function masterTarget(value){
 return Number.isFinite(value)?Math.max(0,Math.min(1,value))*volumeCeiling*commonGain:0
}
export function outputCurve(){
 return Float32Array.from({length:4097},(_,i)=>outputBound*Math.tanh((i/2048-1)/outputBound))
}
export function levelEvidence(){
 return {commonGain,defaultVolume,volumeCeiling,masterTarget:masterTarget(defaultVolume),outputBound,
  position:'Shared master before the existing tanh shaper',automaticGain:false,exportNormalization:false}
}
