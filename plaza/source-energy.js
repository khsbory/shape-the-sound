// Solver powers before amplitude calibration. The low band stays entirely dry.
export const energyPolicy=Object.freeze({sources:3,bands:Object.freeze([125,1000,4000]),early:.03,late:.05,lateHighpassHz:250,lowBandDry:true})
const zero=()=>[0,0,0]
export function arrivalPan(path){
 const a=path.points?.at(-2),b=path.points?.at(-1)
 if(!a||!b)return 0
 const x=a[0]-b[0],y=a[1]-b[1],r=Math.hypot(x,y)
 return Number.isFinite(r)&&r>0?x/r:0
}
export function lateFraction(path){
 if(path.kind!=='reflection'||!Number.isFinite(path.delay))return 0
 const x=Math.max(0,Math.min(1,(path.delay-energyPolicy.early)/(energyPolicy.late-energyPolicy.early)))
 return x*x*(3-2*x)
}
export function sourceEnergy(paths){
 const groups=Array.from({length:3},(_,source)=>({source,dry:zero(),late:zero(),total:zero(),pan:0,power:0,count:0}))
 for(const {source,path} of paths){
  if(!Number.isInteger(source)||source<0||source>=3)throw RangeError('Invalid source index')
  const p=path?.power,g=groups[source]
  if(p?.length!==3)throw RangeError('Expected three band powers')
  const fraction=lateFraction(path)
  let power=0
  for(let b=0;b<3;b++){
   const x=p[b]
   if(!Number.isFinite(x)||x<0)throw RangeError('Invalid source power')
   const late=b===0?0:x*fraction
   g.total[b]+=x;g.late[b]+=late;g.dry[b]+=x-late
   power+=x
  }
  if(!power)continue
  g.power+=power
  if(!Number.isFinite(g.power))throw RangeError('Source power overflow')
  g.pan+=power*arrivalPan(path)
  g.count++
 }
 for(const g of groups)g.pan=g.power?Math.max(-1,Math.min(1,g.pan/g.power)):0
 return groups
}
