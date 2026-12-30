// PCM16, interleaved channels, little-endian RIFF/WAVE.
export function wavHeader(rate,channels,frames){
 if(!Number.isSafeInteger(rate)||rate<1||!Number.isSafeInteger(channels)||channels<1||channels>32767||!Number.isSafeInteger(frames)||frames<0)throw RangeError('Invalid PCM format')
 const align=channels*2,bytes=frames*align
 if(bytes>0xffffffff-36||rate*align>0xffffffff)throw RangeError('RIFF size exceeded')
 const buffer=new ArrayBuffer(44),v=new DataView(buffer)
 function tag(at,s){for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i))}
 tag(0,'RIFF');v.setUint32(4,36+bytes,true);tag(8,'WAVE');tag(12,'fmt ')
 v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,channels,true)
 v.setUint32(24,rate,true);v.setUint32(28,rate*align,true)
 v.setUint16(32,align,true);v.setUint16(34,16,true)
 tag(36,'data');v.setUint32(40,bytes,true)
 return new Uint8Array(buffer)
}
export function pcm16(value){
 if(!Number.isFinite(value))throw RangeError('Non-finite PCM sample')
 return Math.round(Math.max(-1,Math.min(1,value))*(value<0?32768:32767))
}
export function wavBytes(rate,channels,samples){
 if(!(samples instanceof Int16Array)||samples.length%channels)throw RangeError('Incomplete PCM frame')
 const header=wavHeader(rate,channels,samples.length/channels)
 const bytes=new Uint8Array(44+samples.length*2),out=new DataView(bytes.buffer)
 bytes.set(header)
 for(let i=0;i<samples.length;i++)out.setInt16(44+i*2,samples[i],true)
 return bytes
}

// Strict callers reject every discontinuity. Window callers require explicit gap messages.
export function recordingLedger(rate,channels,targetFrames,{policy='strict'}={}){
 wavHeader(rate,channels,targetFrames)
 if(!targetFrames)throw RangeError('Empty capture')
 if(!['strict','window'].includes(policy))throw RangeError('Invalid recording policy')
 const chunks=[],gaps=[],errors=[],parts=[]
 let first=null,next=null,frames=0,sequence=0,ended=false,invalid=false,discarded=false,missingFrames=0,gapCount=0,windowComplete=false
 function fault(kind,detail={}){
  invalid=true
  const offset=first===null?null:next-first
  const entry={...detail,kind,atFrame:frames,atMs:frames*1000/rate,offsetFrames:offset,offsetMs:offset===null?null:offset*1000/rate}
  errors.push(entry)
  if(policy==='strict')gaps.push(entry)
  return false
 }
 function begin(frame){
  if(invalid||ended||first!==null||!Number.isSafeInteger(frame)||frame<0||!Number.isSafeInteger(frame+targetFrames))return fault('invalid-start',{frame})
  first=next=frame
  return true
 }
 function append(message,receivedAt){
  const {seq,startFrame,count,buffer}=message
  if(invalid||ended||first===null||!Number.isSafeInteger(seq)||seq!==sequence)return fault('sequence',{expected:sequence,actual:seq,receivedAt})
  if(!Number.isSafeInteger(startFrame)||startFrame!==next)return fault('frame-discontinuity',{expected:next,actual:startFrame,missingFrames:startFrame-next,receivedAt})
  if(!Number.isSafeInteger(count)||count<1||count>first+targetFrames-next||!(buffer instanceof ArrayBuffer)||buffer.byteLength<count*channels*2)return fault('invalid-chunk',{count,receivedAt})
  const bytes=new Uint8Array(buffer,0,count*channels*2)
  parts.push(bytes.slice())
  chunks.push({seq,startFrame,count,receivedAt,offsetFrames:frames,offsetMs:frames*1000/rate,windowOffsetFrames:next-first,windowOffsetMs:(next-first)*1000/rate})
  frames+=count;next+=count;sequence++
  return true
 }
 function gap(m,receivedAt){
  if(policy!=='window'||invalid||ended||first===null||m.kind!=='context-frame-gap'||m.expected!==next||m.seq!==sequence||m.frames!==frames||m.offsetFrames!==next-first||!Number.isSafeInteger(m.contextFrame)||m.contextFrame<=next||m.endFrame!==Math.min(m.contextFrame,first+targetFrames)||m.observedJumpFrames!==m.contextFrame-next||m.missingFrames!==m.endFrame-next||m.missingFrames<=0)return fault('invalid-gap',{expected:next,actual:m.contextFrame,receivedAt})
  gaps.push({...m,receivedAt,atFrame:frames,atMs:frames*1000/rate,offsetMs:(next-first)*1000/rate,durationSeconds:m.missingFrames/rate,durationMs:m.missingFrames*1000/rate})
  missingFrames+=m.missingFrames;gapCount++;next=m.endFrame
  return true
 }
 function finish(message){
  if(ended)return fault('duplicate-end')
  ended=true
  if(first===null||next!==first+targetFrames||frames+missingFrames!==targetFrames||message.frames!==frames||message.chunks!==sequence||message.endFrame!==next||policy==='window'&&(message.missingFrames!==missingFrames||message.gapCount!==gapCount))return fault('incomplete',{expectedFrames:targetFrames,receivedFrames:frames,workletFrames:message.frames,workletChunks:message.chunks,expectedEnd:first===null?null:first+targetFrames,actualEnd:message.endFrame})
  windowComplete=!invalid
  return windowComplete&&missingFrames===0
 }
 function summary(){
  const covered=first===null?0:next-first
  const complete=windowComplete&&!invalid&&!missingFrames&&frames===targetFrames
  return {format:'PCM_S16LE',policy,sampleRateHz:rate,channels,bitsPerSample:16,targetFrames,frames,samples:frames*channels,
   durationSeconds:frames/rate,requestedSeconds:targetFrames/rate,coveredFrames:covered,coveredSeconds:covered/rate,
   firstContextFrame:first,endContextFrameExclusive:next,targetEndContextFrameExclusive:first===null?null:first+targetFrames,
   chunkCount:sequence,chunks,gaps,gapCount,missingFrames,missingSeconds:missingFrames/rate,unobservedFrames:targetFrames-covered,
   errors,malformed:invalid,ended,windowComplete,complete,continuityPass:complete,wavBytes:frames?44+frames*channels*2:null,
   wavTimeline:'Captured frames concatenated in order. See windowOffsetFrames and gaps for the context timeline.'}
 }
 function blob(){
  if(!summary().complete)throw Error('Incomplete PCM capture')
  return new Blob([wavHeader(rate,channels,frames),...parts],{type:'audio/wav'})
 }
 function capturedBlob(){
  if(policy!=='window'||discarded||!frames)throw Error('No captured PCM available')
  return new Blob([wavHeader(rate,channels,frames),...parts],{type:'audio/wav'})
 }
 function discard(){parts.length=0;invalid=true;discarded=true}
 return {begin,append,gap,finish,fault,summary,blob,capturedBlob,discard}
}
