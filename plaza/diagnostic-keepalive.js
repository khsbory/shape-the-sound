export const keepaliveRms=1e-5

export function diagnosticKeepalive(ctx,mode,speakers){
 if(mode!=='record'||speakers!==false)return null
 const buffer=ctx.createBuffer(1,4096,ctx.sampleRate),data=buffer.getChannelData(0)
 // Shuffle equal counts of +1 and -1. Each complete loop has zero DC and unit RMS.
 let seed=0x71a57a
 for(let i=0;i<data.length;i++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0
  const j=Math.floor(seed/4294967296*(i+1))
  data[i]=data[j];data[j]=i%2?1:-1
 }
 const source=ctx.createBufferSource(),gain=ctx.createGain()
 let stopped=false
 function stop(){
  if(stopped)return
  stopped=true
  try{source.stop()}catch(error){if(error.name!=='InvalidStateError')throw error}
  finally{try{source.disconnect()}finally{gain.disconnect()}}
 }
 try{
  source.buffer=buffer;source.loop=true;gain.gain.value=keepaliveRms
  source.connect(gain)
  gain.connect(ctx.destination)
  source.start()
  return {stop}
 }catch(error){stop();throw error}
}
