// Standalone AudioWorklet. The output branch remains silent.
class PlazaPCM extends AudioWorkletProcessor{
 constructor(options){
  super()
  const {frames,chunkFrames,buffers,policy='strict',warmFrames=0}=options.processorOptions
  this.target=frames
  this.capacity=chunkFrames
  this.pool=buffers
  this.policy=policy
  this.warmFrames=warmFrames
  this.monitoring=policy==='window'||policy==='probe'
  this.active=false
  this.closed=false
  this.first=null
  this.next=null
  this.origin=null
  this.limit=null
  this.streak=0
  this.observed=0
  this.warmMissing=0
  this.warmGaps=0
  this.missing=0
  this.gapCount=0
  this.frames=0
  this.seq=0
  this.current=null
  this.used=0
  this.port.onmessage=({data})=>{
   if(this.closed)return
   if(data.type==='start'&&!this.active){
    this.active=true
    if(this.monitoring)this.streak=0
   }
   if(data.type==='recycle'&&data.buffer instanceof ArrayBuffer&&data.buffer.byteLength===this.capacity*4)this.pool.push(data.buffer)
   if(data.type==='cancel')this.closed=true
  }
 }
 fail(kind,at,extra={}){
  if(this.used)this.flush()
  this.closed=true
  this.port.postMessage({type:'fault',kind,contextFrame:at,frames:this.frames,seq:this.seq,...extra})
  return false
 }
 flush(){
  const buffer=this.current.buffer
  this.port.postMessage({type:'chunk',seq:this.seq++,startFrame:this.next-this.used,count:this.used,buffer},[buffer])
  this.current=null
  this.used=0
 }
 warm(type,frame){
  this.port.postMessage({type,frame,firstFrame:this.first,observedFrames:this.observed,contiguousFrames:this.streak,missingFrames:this.warmMissing,gapCount:this.warmGaps,rate:sampleRate})
 }
 end(){
  if(this.used)this.flush()
  this.port.postMessage({type:'end',frames:this.frames,chunks:this.seq,endFrame:this.next,missingFrames:this.missing,gapCount:this.gapCount})
  this.closed=true
  return false
 }
 process(inputs,outputs){
  if(this.closed)return false
  if(!this.active&&!this.monitoring)return true
  const input=inputs[0],size=outputs[0]?.[0]?.length
  const at=currentFrame
  if(!Number.isSafeInteger(at)||at<0||!Number.isSafeInteger(size)||size<1)return this.fail('invalid-quantum',at)
  if(this.next===null){
   this.next=this.first=at
   if(this.monitoring)this.warm('monitor',at)
  }
  if(at<this.next)return this.fail('context-frame-regression',at,{expected:this.next,missingFrames:at-this.next})
  if(this.origin===null&&this.monitoring){
   if(at>this.next){
    const missingFrames=at-this.next
    this.warmMissing+=missingFrames
    this.warmGaps++
    this.port.postMessage({type:'preroll-gap',kind:'context-frame-gap',expected:this.next,contextFrame:at,offsetFrames:this.next-this.first,missingFrames,contiguousFrames:this.streak})
    this.streak=0
    this.next=at
   }
   if(this.policy==='probe'&&at-this.first>=this.target){
    this.warm('probe-end',at);this.closed=true;return false
   }
   if(this.policy==='probe'||!this.active||this.streak<this.warmFrames){
    if(input?.length!==2||input[0].length!==size||input[1].length!==size)return this.fail('missing-input',at,{quantumFrames:size})
    for(let i=0;i<size;i++)for(let c=0;c<2;c++)if(!Number.isFinite(input[c][i]))return this.fail('non-finite-sample',at+i,{channel:c})
    this.observed+=size
    if(this.active||this.policy==='probe')this.streak+=size
    this.next=at+size
    if(this.observed%8192<size)this.warm('preroll-progress',this.next)
    return true
   }
   this.warm('preroll-end',at)
  }
  if(this.origin===null){
   this.origin=at
   this.limit=at+this.target
   this.port.postMessage({type:'begin',frame:at,rate:sampleRate,channels:2,quantumFrames:size,contiguousFrames:this.streak})
  }
  if(at!==this.next){
   if(this.policy!=='window')return this.fail('context-frame-gap',at,{expected:this.next,missingFrames:at-this.next})
   if(this.used)this.flush()
   const endFrame=Math.min(at,this.limit),missingFrames=endFrame-this.next
   this.port.postMessage({type:'gap',kind:'context-frame-gap',expected:this.next,contextFrame:at,endFrame,offsetFrames:this.next-this.origin,missingFrames,observedJumpFrames:at-this.next,frames:this.frames,seq:this.seq})
   this.missing+=missingFrames
   this.gapCount++
   this.next=endFrame
   if(this.next===this.limit)return this.end()
  }
  if(input?.length!==2||input[0].length!==size||input[1].length!==size)return this.fail('missing-input',at,{quantumFrames:size})
  const n=Math.min(size,this.limit-at)
  for(let i=0;i<n;i++){
   if(!this.current){
    const buffer=this.pool.pop()
    if(!buffer)return this.fail('transfer-pool-overflow',at+i,{unwrittenFrames:n-i})
    this.current=new DataView(buffer)
   }
   for(let c=0;c<2;c++){
    const value=input[c][i]
    if(!Number.isFinite(value))return this.fail('non-finite-sample',at+i,{channel:c})
    const x=Math.max(-1,Math.min(1,value))
    this.current.setInt16(this.used*4+c*2,Math.round(x*(x<0?32768:32767)),true)
   }
   this.used++;this.frames++;this.next++
   if(this.used===this.capacity)this.flush()
  }
  if(this.next===this.limit)return this.end()
  return true
 }
}
registerProcessor('plaza-pcm',PlazaPCM)
