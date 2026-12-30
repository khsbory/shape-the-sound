// Guitar 615550, SHA-256 2afbbe77db6ddd2d314936f98d902715c53c5d86293126db1ddf495db8b98229.
// Operator-supplied centred spectral-flux peaks, in native 10 ms hops.
export const loopSeconds=1006541/48000
export const cues=Object.freeze([34,73,81,89,111,146,155,165,186,222,239,250,262,279,297,335,373,386,399,411,424,433,446,484,522,539,560,569,579,597,608,625,635,675,685,695,708,720,749,757,769,777,787,799,807,825,840,859,872,884,898,913,936,972,987,1005,1016,1029,1047,1069,1085,1111,1126,1134,1142,1161,1180,1202,1214,1224,1236,1273,1289,1310,1319,1329,1348,1363,1387,1398,1411,1423,1435,1449,1460,1473,1481,1497,1509,1536,1560,1576,1589,1610,1623,1633,1648,1662,1687,1714,1726,1744,1765,1782,1801,1814,1840,1875,1889,1908,1917,1934,1951,1988,2024,2040,2059])
export const effectKeys=Object.freeze(['motion','contact','bloom','clouds','haze'])
export function streetSettings(params){
 const state={}
 for(const key of effectKeys){
  const values=params.getAll('life-'+key)
  state[key]=!(values.length===1&&values[0]==='0')
 }
 return state
}
export function setEffect(state,key,value){
 if(!effectKeys.includes(key)||typeof value!=='boolean')throw RangeError('Invalid street effect')
 state[key]=value
}
export function resetEffects(state){
 for(const key of effectKeys)state[key]=true
}
export function sourceSeconds(now,epoch){
 return Number.isFinite(now)&&Number.isFinite(epoch)&&epoch>=0&&now>=epoch?now-epoch:null
}
export function wheelAngle(z){return z/.39}
const smooth=x=>x*x*(3-2*x)
// Write into a caller-owned pose. The loop seam uses real adjacent cues.
export function guitarPose(out,seconds,frozen=false){
 if(frozen||!Number.isFinite(seconds)||seconds<0){
  out.stroke=out.fret=out.nod=out.turn=0
  return out
 }
 const t=seconds%loopSeconds,n=cues.length
 let lo=0,hi=n
 while(lo<hi){const m=(lo+hi)>>1;if(cues[m]/100<=t)lo=m+1;else hi=m}
 const i=(lo+n-1)%n,j=lo%n
 const a=cues[i]/100-(lo===0?loopSeconds:0),b=cues[j]/100+(lo===n?loopSeconds:0)
 const u=(t-a)/(b-a),age=t-a,until=b-t
 // A short pick attack, a slower recovery and a small anticipatory lift.
 const strike=Math.exp(-age/.074)*Math.sin(Math.min(1,age/.045)*Math.PI/2)
 const lift=Math.exp(-until/.045)*Math.sin(Math.min(1,until/.055)*Math.PI/2)
 const phase=2*Math.PI*t/loopSeconds
 out.stroke=.047*lift-.067*strike
 const f0=Math.sin(i*2*Math.PI*9/n),f1=Math.sin(j*2*Math.PI*9/n)
 out.fret=.044*(f0+(f1-f0)*smooth(u))
 out.nod=.027*Math.sin(phase*7)+.025*strike
 out.turn=.045*Math.sin(phase*3)+.32*out.fret
 return out
}

// Guitar-local coordinates. The strings end at z=.0975. The palm's
// .047 depth radius makes its back tangent to that plane throughout.
export function guitarPlaybackPose(out,seconds,expressive=false,frozen=false){
 guitarPose(out,seconds,frozen)
 const active=expressive&&!frozen&&Number.isFinite(seconds)&&seconds>=0
 const stroke=out.stroke*(active?4.375:1)
 const nod=out.nod*(active?2:1),turn=out.turn*(active?2:1)
 const weight=active?.025*Math.sin(2*Math.PI*(seconds%loopSeconds)/loopSeconds):0
 out.pickX=-.035-.12*stroke
 out.pickY=.014+stroke
 out.pickZ=.1445
 out.pickTilt=2.1*stroke
 // Follow the wrist with the elbow, limiting changes in segment length.
 // The sleeve ends at 72% of the forearm, clear of the string plane.
 out.elbowX=-.305-.65*stroke
 out.elbowY=.465+.65*stroke
 out.elbowZ=.25
 out.shift=out.fret*(active?1.35:1)
 out.headX=.11+nod
 out.headY=.12+turn
 out.headZ=-.085-.3*nod
 out.torsoX=active?.8*nod:0
 out.torsoY=active?1.2*turn:0
 // Double the previous torso response independently of the new pick gain.
 out.torsoZ=active?.65*turn-1.4*out.stroke+weight:0
 out.weight=weight
 return out
}
