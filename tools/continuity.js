import {layout} from './fixture.ts'
import {solve,Hz} from '../src/acoustic.ts'
export function audit(make=layout){
 return ['glassY','trainY','listenerY'].map(axis=>{
  const peaks=[], failures=[]
  let prev
  for(let k=-300;k<=300;k++){
   const y=k/50, scene=make(axis==='glassY'?y:0)
   if(axis==='trainY')scene.sources[0].at[1]=y
   if(axis==='listenerY')scene.listener[1]=y
   prev=solve(scene).flatMap(({paths},source)=>Hz.map((hz,b)=>{
    const p=paths.reduce((s,path)=>s+path.power[b],0),i=source*3+b
    if(!(p>0&&Number.isFinite(p)))failures.push({source,hz,y,invalid:true})
    const db=10*Math.log10(p)
    if(prev){
     const delta=Math.abs(db-prev[i]), pair={source,hz,from:(k-1)/50,to:y,delta}
     if(!peaks[i]||delta>peaks[i].delta)peaks[i]=pair
     if(delta>1)failures.push(pair)
    }
    return db
   }))
  }
  return {axis,positions:601,pairs:600,peaks,failures}
 })
}
