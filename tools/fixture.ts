import {solve, decay, Hz} from '../src/acoustic.ts'
import {readFileSync} from 'node:fs'
import {performance} from 'node:perf_hooks'

export const source = (at: number[], levels = [80,80,80]) => ({at,levels})
export const panel = (origin:number[], u:number[], v:number[], absorption=[.2,.2,.2]) =>
  ({origin,u,v,absorption})
export const x = panel([0,0,0],[0,6,0],[0,0,4])
export const y = panel([0,0,0],[6,0,0],[0,0,4])
export const corner = {sources:[source([1,2,1])], listener:[4,1,2], surfaces:[x,y]}
export const room = {size:[8,6,3], source:[2,2,1.3], listener:[5,3.5,1.5],
  absorption:Array.from({length:6},()=>[.2,.2,.2])}
export function layout(offset:number) {
  return {listener:[0,0,1.3], sources:[
    source([-8,0,1.1],[88,84,78]), source([0,7,1.3],[78,82,79]),
    source([6,6,.6],[68,74,76])], surfaces:[
    panel([-12,-10,0],[24,0,0],[0,22,0],[.08,.12,.18]),
    panel([-4,offset-2.5,0],[0,5,0],[0,0,3.4],[.18,.08,.04]),
    panel([-2,3,4],[6,0,0],[0,6,0],[.25,.35,.45]),
    panel([8,-2,0],[0,10,0],[0,0,4],[.15,.25,.35])]}
}
export function reference() {
  try {
    const data=JSON.parse(readFileSync(process.env.ASTRA_RT60_REFERENCE || 'tools/reference.json','utf8').replace(/^\uFEFF/,''))
    if(data.method==='pra-0.11.1-box45-E5-20' && Number.isFinite(data.rt60) && data.rt60>0) return data.rt60
  } catch {}
  return null
}
export function delays() {
  const paths=solve(corner)[0]?.paths ?? []
  // Mirrored source (-1,2,1) and (-1,-2,1) to (4,1,2).
  return [Math.sqrt(27),Math.sqrt(35)].map((length,i)=>{
    const p=paths.find(p=>p.kind==='reflection' && p.faces.join()===(i?'0,1':'0'))
    return p ? Math.abs(p.delay-length/343)*1000 : null
  })
}
export function comparison(){
  const power=(offset:number)=>solve(layout(offset)).map(s=>s.power.reduce((a,b)=>a+b,0))
  const before=power(-6), after=power(0)
  return {before,after,drop:before.map((v,i)=>10*Math.log10(v/after[i]))}
}
export function timing(){
  const scenes=Array.from({length:50},(_,i)=>layout((i-25)/100))
  for(const scene of scenes) solve(scene)
  const times=[]
  let valid=true
  for(const scene of scenes){
    const start=performance.now()
    const result=solve(scene)
    times.push(performance.now()-start)
    valid &&= result.length===3 && result.every(s=>s.paths.length && s.power.length===3 &&
      s.power.every(v=>v>0 && Number.isFinite(v))) && result[0].paths.some(p=>p.kind==='diffraction')
  }
  times.sort((a,b)=>a-b)
  return {valid,median:(times[24]+times[25])/2,p95:times[47],max:times[49],node:process.version,platform:process.platform,arch:process.arch}
}
export function rt(){
  const measured=reference(), estimate=decay(room)?.rt60[0] ?? null
  return {measured,estimate,relativeError:measured && estimate ? Math.abs(estimate/measured-1):null}
}

export function sweep(){
  function series(){
    return layout(0).sources.map(({at})=>({
      at,bands:Hz.map(hz=>({hz,maxAbsDb:-1,deltaDb:0,fromY:0,toY:0}))
    }))
  }
  const directDiffraction=series(), total=series()
  const invalid:{source:number,hz:number,y:number,kind:string}[]=[]
  let previous:number[][][]=[]
  for(let k=-300;k<=300;k++){
    const y=k*.02
    previous=solve(layout(y)).map(({paths,power},s)=>{
      const accepted=Hz.map((_,b)=>paths.reduce((sum,p)=>
        p.kind==='direct'||p.kind==='diffraction'?sum+p.power[b]:sum,0))
      return [accepted,power].map((values,m)=>values.map((v,b)=>{
        if(!Number.isFinite(v)||v<=0){
          invalid.push({source:s,hz:Hz[b],y,kind:m?'total':'directDiffraction'})
          return NaN
        }
        const level=10*Math.log10(v)
        if(k>-300){
          const deltaDb=level-previous[s][m][b]
          const peak=(m?total:directDiffraction)[s].bands[b]
          if(Math.abs(deltaDb)>peak.maxAbsDb)
            Object.assign(peak,{maxAbsDb:Math.abs(deltaDb),deltaDb,fromY:(k-1)*.02,toY:y})
        }
        return level
      }))
    })
  }
  return {positions:601,stepM:.02,invalid,directDiffraction,total}
}
