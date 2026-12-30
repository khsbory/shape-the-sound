// The manifest order is the acoustic solver's source order.
// LUFS values are operator-supplied offline measurements of the prepared WAVs.
export const sourceManifest=Object.freeze([
 ['tram','361055',1080000,'ec97931d6d68e37ddc9a227cd647a0c442b17a622a5802fbf0a26048f4cf1d9a',2160044,22.5,0.045481257079774004,0.255706787109375,-18.58,-9.360000000000003,-11.84,-27.93],
 ['guitar','615550',1006541,'2afbbe77db6ddd2d314936f98d902715c53c5d86293126db1ddf495db8b98229',2013126,20.969604166666667,0.04499863755156179,0.251068115234375,-27.94,0,-12.0,-27.94],
 ['fountain','663691',811200,'c1619e1879fc0a04d9e531affedf515bed3a32a1a77f98fcc587e39b74f2f3fe',1622444,16.9,0.035991442893249646,0.53982954051927,-26.0,-1.9400000000000013,-4.28,-27.94]
].map(([tag,id,frames,sha256,wavBytes,loopDurationSec,rms,peak,preNormalizationLufs,normalizationGainDb,measuredTruePeakDbtp,measuredLufs],source)=>Object.freeze({
 source,tag,id,frames,sha256,rate:48000,file:tag+'.wav',wavBytes,loopDurationSec,channels:1,pcmBits:16,rms,peak,
 targetLufs:-27.94,measuredLufs,preNormalizationLufs,normalizationGainDb,measuredTruePeakDbtp
})))

export function inspectPCM(samples){
 if(!(samples instanceof Float32Array)||!samples.length)throw Error('Empty source PCM')
 const words=new Uint32Array(samples.buffer,samples.byteOffset,samples.length)
 let sum=0,peak=0,hash=2166136261
 for(let i=0;i<samples.length;i++){
  const x=samples[i]
  if(!Number.isFinite(x)||Math.abs(x)>1)throw Error('Invalid source sample')
  sum+=x*x;peak=Math.max(peak,Math.abs(x));hash=Math.imul(hash^words[i],16777619)>>>0
 }
 return {rms:Math.sqrt(sum/samples.length),peak,floatWordHash:hash.toString(16).padStart(8,'0'),first:samples[0],last:samples.at(-1)}
}

// Decode the file's native sample grid without creating an AudioContext.
export function parseWave(bytes){
 const view=new DataView(bytes)
 const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true)
 const tag=i=>String.fromCharCode(...new Uint8Array(bytes,i,4))
 if(view.byteLength<12||tag(0)!=='RIFF'||tag(8)!=='WAVE'||u32(4)+8!==view.byteLength)throw Error('Invalid RIFF/WAVE length or signature')
 let fmt=null,data=null
 for(let pos=12;pos<view.byteLength;){
  if(pos+8>view.byteLength)throw Error('Truncated WAV chunk header')
  const name=tag(pos),size=u32(pos+4),at=pos+8,end=at+size
  pos=end+(size&1)
  if(end>view.byteLength||pos>view.byteLength)throw Error('Truncated WAV chunk')
  if(name==='fmt '){
   if(fmt||size<16)throw Error('Invalid WAV format chunk')
   let code=u16(at)
   const channels=u16(at+2),rate=u32(at+4),align=u16(at+12),bits=u16(at+14)
   if(code===65534){
    if(size<40||u16(at+16)<22||u16(at+16)+18>size||u16(at+18)!==bits)throw Error('Invalid extensible WAV format')
    const suffix=[0,0,16,0,128,0,0,170,0,56,155,113]
    if(suffix.some((x,i)=>view.getUint8(at+28+i)!==x))throw Error('Unsupported WAV subtype')
    code=u32(at+24)
   }
   if(channels!==1||rate<8000||rate>192000||align!==bits/8||u32(at+8)!==rate*align||
    !(code===1&&[16,24,32].includes(bits)||code===3&&bits===32))throw Error('Unsupported mono WAV format')
   fmt={code,rate,bits,align}
  }else if(name==='data'){
   if(data)throw Error('Duplicate WAV data')
   data={at,size}
  }
 }
 if(!fmt||!data||!data.size||data.size%fmt.align)throw Error('Missing or misaligned WAV samples')
 const {rate,code,bits,align}=fmt,frames=data.size/align
 const samples=new Float32Array(frames)
 for(let i=0,p=data.at;i<frames;i++,p+=align){
  if(code===3)samples[i]=view.getFloat32(p,true)
  else if(bits===16)samples[i]=view.getInt16(p,true)/32768
  else if(bits===24)samples[i]=(u16(p)+view.getInt8(p+2)*65536)/8388608
  else samples[i]=view.getInt32(p,true)/2147483648
 }
 return {samples,rate,frames,bits,encoding:code===3?'float':'pcm',...inspectPCM(samples)}
}

export function sourcePhase(contextFrames,contextRate,rate,frames){
 if(!Number.isSafeInteger(contextFrames)||contextFrames<0||![contextRate,rate,frames].every(n=>Number.isSafeInteger(n)&&n>0))throw RangeError('Invalid loop seek')
 const numerator=contextFrames*rate,period=frames*contextRate
 if(!Number.isSafeInteger(numerator)||!Number.isSafeInteger(period))throw RangeError('Loop seek exceeds exact integer range')
 const remainder=numerator%period
 return {nativeFrame:Math.floor(remainder/contextRate),fractionNumerator:remainder%contextRate,fractionDenominator:contextRate}
}

export function sourceURL(file,base,page){
 const origin=new URL(page),root=new URL(base||'./',origin),url=new URL('sfx/'+file,root)
 if(!['http:','https:'].includes(origin.protocol)||url.origin!==origin.origin||url.username||url.password)throw Error('Same-origin source URL required')
 return url.href
}
async function digest(bytes){
 if(!globalThis.crypto?.subtle)throw Error('SHA-256 unavailable. Use localhost or a secure origin.')
 const result=await globalThis.crypto.subtle.digest('SHA-256',bytes)
 return Array.from(new Uint8Array(result),x=>x.toString(16).padStart(2,'0')).join('')
}
export function sourceCache({manifest=sourceManifest,fetcher=(...args)=>globalThis.fetch(...args),hash=digest,
 base=import.meta.env?.BASE_URL??'./',page=globalThis.location?.href,timeoutMs=15000}={}){
 let pending=null,loaded=null,error=null
 async function load(entry){
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),timeoutMs)
  try{
   const url=sourceURL(entry.file,base,page)
   const response=await fetcher(url,{mode:'same-origin',credentials:'same-origin',redirect:'error',cache:'no-cache',signal:controller.signal})
   if(!response.ok)throw Error('HTTP '+response.status)
   const bytes=await response.arrayBuffer()
   const sha256=await hash(bytes)
   if(sha256!==entry.sha256)throw Error('WAV SHA-256 mismatch')
   if(bytes.byteLength!==entry.wavBytes)throw Error('Unexpected WAV byte length')
   const decoded=parseWave(bytes)
   if(decoded.rate!==entry.rate||decoded.frames!==entry.frames||entry.channels!==1||decoded.bits!==entry.pcmBits||decoded.encoding!=='pcm'||
    !Number.isFinite(entry.loopDurationSec)||Math.abs(decoded.frames/decoded.rate-entry.loopDurationSec)>1e-12)throw Error('Unexpected native sample grid')
   // Allow PCM16 quantization around the supplied per-source amplitude references.
   if(!Number.isFinite(entry.rms)||Math.abs(decoded.rms-entry.rms)>.0001)throw Error('Unexpected loop RMS')
   if(!Number.isFinite(entry.peak)||Math.abs(decoded.peak-entry.peak)>.0001)throw Error('Unexpected loop peak')
   const {samples,...facts}=decoded
   const evidence=Object.freeze({...facts,source:entry.source,tag:entry.tag,freesoundId:entry.id,license:'CC0-1.0',
    material:'recorded',file:entry.file,wavSha256:sha256,bytes:bytes.byteLength,channels:1,loopFrames:decoded.frames})
   return Object.freeze({evidence,copyTo(buffer){
    if(buffer.length!==samples.length||buffer.sampleRate!==samples.rate&&buffer.sampleRate!==decoded.rate||buffer.numberOfChannels!==1)throw Error('Native buffer grid mismatch')
    buffer.getChannelData(0).set(samples)
   }})
  }catch(cause){throw Error(entry.file+' · '+String(cause),{cause})}
  finally{clearTimeout(timer)}
 }
 function preload(){
  if(pending)return pending
  if(loaded)return Promise.resolve(loaded)
  error=null
  pending=Promise.all(manifest.map(load)).then(items=>{
   loaded=Object.freeze(items);return loaded
  }).catch(reason=>{error=reason;throw reason}).finally(()=>{pending=null})
  return pending
 }
 return {preload,get value(){return loaded},get error(){return error},
  get status(){return loaded?'ready':pending?'loading':error?'error':'idle'}}
}
export const recordedLoops=sourceCache()
const provenance=new WeakMap()
export function recordedBuffer(ctx,item){
 const info=item.evidence
 const buffer=ctx.createBuffer(1,info.loopFrames,info.rate)
 item.copyTo(buffer)
 const actual=inspectPCM(buffer.getChannelData(0))
 if(actual.floatWordHash!==info.floatWordHash)throw Error('Native buffer PCM mismatch')
 provenance.set(buffer,Object.freeze({...info,...actual}))
 return buffer
}
export function bufferEvidence(buffer){return provenance.get(buffer)??null}
