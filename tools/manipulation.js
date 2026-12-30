import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {solve,Hz} from '../src/acoustic.ts'
import {initial,command,scene} from '../plaza/model.js'
import {street} from '../plaza/engine.js'
import {home} from '../plaza/street.js'
import {clearance,edit,gameplayBlock} from '../plaza/collision.js'

export function fixtures(){
  const example=command(initial(),'example')
  function sweep(name,group,piece,axis,base,anchor){
    const scale=axis===2?4:50
    const first=[-10,-9,0][axis]*scale,last=[10,10,360][axis]*scale
    return {name,group,piece,axis,scale,first,last,anchor,state(value){
      const s=structuredClone(base)
      s[piece][axis]=value
      return s
    }}
  }
  const wood=structuredClone(example)
  wood[3]=[-2.5,0,0]
  const list=[sweep('example-glass-turn','frozen',1,2,example,90),
    sweep('example-wood-y','frozen',3,1,wood,3.4)]
  const representative=[null,
    [1,[-1.8,-5,30],[1,6,0],[8,3,0]],
    [1,[-4,0,0],[1,6,30],[8,3,0]],
    [1,[-4,0,0],[1,6,0],[4,-6,30]]]
  for(let piece=1;piece<=3;piece++)for(let axis=0;axis<3;axis++){
    const base=structuredClone(representative[piece])
    const name=['','glass','canopy','wood'][piece]+'-'+['x','y','turn'][axis]
    list.push(sweep(name,'representative',piece,axis,base,base[piece][axis]))
  }
  const staggered=structuredClone(wood)
  staggered[3]=[-2.5,2,0]
  list.push(sweep('overlap-wood-turn','overlap',3,2,staggered,10))
  list.push(sweep('overlap-glass-y','overlap',1,1,staggered,0))
  return list
}

const cross=(a,b)=>a[0]*b[1]-a[1]*b[0]
const minus=(a,b)=>[a[0]-b[0],a[1]-b[1]]
function segment([x,y,a],width){
  const t=a*Math.PI/180,dx=-Math.sin(t)*width/2,dy=Math.cos(t)*width/2
  return [[x-dx,y-dy],[x+dx,y+dy]]
}
function distance([a,b],p){
  const d=minus(b,a),q=minus(p,a)
  const t=Math.max(0,Math.min(1,(q[0]*d[0]+q[1]*d[1])/(d[0]**2+d[1]**2)))
  return Math.hypot(q[0]-t*d[0],q[1]-t*d[1])
}
function separation([a,b],[c,d]){
  const u=minus(b,a),v=minus(d,c),w=minus(c,a),den=cross(u,v)
  if(Math.abs(den)>1e-12){
    const t=cross(w,v)/den,s=cross(w,u)/den
    if(t>=0&&t<=1&&s>=0&&s<=1)return 0
  }
  return Math.min(distance([a,b],c),distance([a,b],d),distance([c,d],a),distance([c,d],b))
}

// Frozen legacy diagnostics. These fields remain independently comparable.
export const policy={rail:[-11,-5],margin:.1,musician:.65,fountain:1.25,cafe:.6,
  canopyHeight:4,classification:'endpoint geometry only, provisional, no gameplay sweep'}
export function geometryIssues(state){
  const issues=[],glass=segment(state[1],5),wood=segment(state[3],10)
  for(const [name,line] of [['glass',glass],['wood',wood]]){
    const xs=line.map(p=>p[0])
    if(Math.min(...xs)<=policy.rail[1]+policy.margin&&Math.max(...xs)>=policy.rail[0]-policy.margin)
      issues.push(name+':rail')
    for(const [key,p] of [['musician',[0,7]],['fountain',[6,6]],['cafe',[0,0]]])
      if(distance(line,p)<=policy[key])issues.push(name+':'+key)
  }
  if(separation(glass,wood)<=policy.margin)issues.push('glass:wood')
  const [x,y,a]=state[2],t=a*Math.PI/180,c=Math.cos(t),s=Math.sin(t)
  const local=wood.map(([u,v])=>[(u-x)*c+(v-y)*s,-(u-x)*s+(v-y)*c])
  const corners=[[-3,-3],[3,-3],[3,3],[-3,3]]
  if(local.some(([u,v])=>Math.max(Math.abs(u),Math.abs(v))<=3)||
    corners.some((p,i)=>separation(local,[p,corners[(i+1)%4]])<=policy.margin))issues.push('wood:canopy')
  return issues
}

export const gameplayPolicy={controller:'plaza/collision.js',endpoint:'gameplayBlock',
  transition:'edit(select) then edit(pose), full signed angular travel and exact target',
  walker:{...home},present:true,clearance,thresholdDb:1,translationMetres:.02,rotationDegrees:.25,
  listener:[0,0,1.3],bands:Hz,sources:3}
const increment=(obj,key)=>{obj[key]=(obj[key]||0)+1}
const angle=a=>(a%360+360)%360
export function disposition(from,to,piece,walker=home,present=true){
  const start=gameplayBlock(from,present,walker),end=gameplayBlock(to,present,walker)
  if(start||end)return {kind:'endpoint',start,end,sweep:null,full:false}
  const selected=edit(from,'select',piece,walker,present)
  const target=to[piece],degrees=target[2]-from[piece][2]
  const result=edit(selected.state,'pose',target,walker,present,degrees)
  const actual=result.state[piece]
  const full=!result.reason&&result.present===present&&result.state[0]===piece&&
    actual[0]===target[0]&&actual[1]===target[1]&&actual[2]===angle(target[2])&&
    [1,2,3].every(i=>i===piece||result.state[i].every((v,j)=>v===to[i][j]))
  return {kind:full?'legal':'sweep',start,end,sweep:result.reason||(full?null:'partial'),full}
}

export function routeReport(result){
  const counts=new Map(),seen=new Map(),duplicates=[]
  const paths=result.paths.map(p=>{
    const group=[p.kind,...p.faces].join('/')
    const index=counts.get(group)||0
    counts.set(group,index+1)
    const id=group+'/'+index
    const key=p.kind+'|'+p.points.flat().map(x=>Math.round(x/1e-8)).join()
    if(seen.has(key))duplicates.push([seen.get(key),id])
    else seen.set(key,id)
    return {id,kind:p.kind,faces:p.faces,points:p.points,length:p.length,delay:p.delay,power:p.power}
  })
  const totals={direct:[0,0,0],reflection:[0,0,0],single:[0,0,0],multiple:[0,0,0]}
  const countsByKind={direct:0,reflection:0,single:0,multiple:0}
  for(const p of paths){
    const kind=p.kind==='diffraction'?(p.faces.length>1?'multiple':'single'):p.kind
    countsByKind[kind]++
    p.power.forEach((v,i)=>totals[kind][i]+=v)
  }
  return {paths,duplicates,countsByKind,totals,power:Hz.map((_,b)=>paths.reduce((s,p)=>s+p.power[b],0))}
}
function evidence(before,after){
  const a=routeReport(before),b=routeReport(after)
  const transition=(a.countsByKind.single===0)!==(b.countsByKind.single===0)
  const multi=(a.countsByKind.multiple===0)!==(b.countsByKind.multiple===0)
  return {coincidentRoutes:a.duplicates.length+b.duplicates.length,
    singleAvailabilityChanged:transition,multipleAvailabilityChanged:multi,
    possibleFallbackSwitch:transition&&multi,before:a,after:b}
}
export function audit(f,make,solver=solve,first=f.first,last=f.last){
  if(!Number.isInteger(first)||!Number.isInteger(last)||first<f.first||last>f.last||first>=last)
    throw new RangeError('Invalid sweep ticks')
  const gameplay={policy:gameplayPolicy,piece:f.piece,axis:f.axis,positions:0,legalPositions:0,
    illegalPositions:0,endpointReasons:{},pairs:0,legalPairs:0,endpointPairs:0,sweepPairs:0,
    startOnly:0,endOnly:0,both:0,startReasons:{},endReasons:{},sweepReasons:{},
    comparisons:0,legalComparisons:0,endpointComparisons:0,sweepComparisons:0,
    legalFailures:0,endpointFailures:0,sweepFailures:0,peaks:Array(9).fill(null),
    worst:null,failures:[],transitions:[],denominators:false,pass:false}
  const r={fixture:f.name,group:f.group,planes:make===street?21:4,
    from:first/f.scale,to:last/f.scale,step:1/f.scale,positions:0,pairs:0,comparisons:0,
    validPositions:0,invalidPositions:0,validPairs:0,invalidPairs:0,reasons:{},pairReasons:{},
    rawFailures:0,validFailures:0,invalidFailures:0,invalidPower:0,duplicates:0,
    endpoints:[],peaks:Array(9).fill(null),validPeaks:Array(9).fill(null),
    failures:[],invalidSamples:[],duplicateSamples:[],worst:null,gameplay}
  let previous
  for(let tick=first;tick<=last;tick++){
    const value=tick/f.scale,state=f.state(value),issues=geometryIssues(state),g=make(state)
    if(g.surfaces.length!==r.planes||g.sources.length!==3||g.listener.join()!=='0,0,1.3')throw new Error('Unexpected fixture geometry')
    const results=solver(g)
    if(results.length!==3)throw new Error('Missing source')
    const reason=gameplayBlock(state,true,home)
    gameplay.positions++
    if(reason){gameplay.illegalPositions++;increment(gameplay.endpointReasons,reason)}
    else gameplay.legalPositions++
    r.positions++
    if(issues.length)r.invalidPositions++
    else r.validPositions++
    for(const key of issues)increment(r.reasons,key)
    const values=[]
    for(let source=0;source<3;source++){
      const result=results[source],report=routeReport(result)
      if(report.duplicates.length){
        r.duplicates+=report.duplicates.length
        r.duplicateSamples.push({value,source,duplicates:report.duplicates})
      }
      for(let b=0;b<3;b++){
        const power=report.power[b]
        const valid=power>0&&Number.isFinite(power)&&power===result.power[b]
        if(!valid){
          r.invalidPower++
          r.invalidSamples.push({value,source,hz:Hz[b],power,reported:result.power[b],issues})
        }
        values.push(valid?10*Math.log10(power):null)
      }
    }
    if(tick===first||tick===last)r.endpoints.push({value,state,issues,levels:values,
      paths:results.map(v=>v.paths.length),power:results.map(v=>v.power)})
    if(previous){
      const reasons=[...new Set([...previous.issues,...issues])],valid=!reasons.length
      const decision=disposition(previous.state,state,f.piece)
      if(decision.start!==previous.reason||decision.end!==reason)throw Error('Endpoint classification mismatch')
      const {kind,start,end,sweep}=decision
      gameplay.pairs++
      gameplay[kind+'Pairs']++
      gameplay.transitions.push({from:previous.value,to:value,...decision})
      if(start)increment(gameplay.startReasons,start)
      if(end)increment(gameplay.endReasons,end)
      if(start&&end)gameplay.both++
      else if(start)gameplay.startOnly++
      else if(end)gameplay.endOnly++
      if(sweep)increment(gameplay.sweepReasons,sweep)
      r.pairs++
      if(valid)r.validPairs++
      else r.invalidPairs++
      for(const key of reasons)increment(r.pairReasons,key)
      for(let i=0;i<9;i++){
        r.comparisons++
        gameplay.comparisons++
        gameplay[kind+'Comparisons']++
        const source=Math.floor(i/3),hz=Hz[i%3]
        const delta=values[i]===null||previous.values[i]===null?null:values[i]-previous.values[i]
        const pair={source,hz,from:previous.value,to:value,delta,absDb:delta===null?null:Math.abs(delta),reasons}
        if(delta!==null){
          if(!r.peaks[i]||pair.absDb>r.peaks[i].absDb)r.peaks[i]=pair
          if(valid&&(!r.validPeaks[i]||pair.absDb>r.validPeaks[i].absDb))r.validPeaks[i]=pair
          if(kind==='legal'&&(!gameplay.peaks[i]||pair.absDb>gameplay.peaks[i].absDb))gameplay.peaks[i]={...pair,decision}
        }
        if(delta===null||Math.abs(delta)>gameplayPolicy.thresholdDb){
          r.rawFailures++
          if(valid)r.validFailures++
          else r.invalidFailures++
          r.failures.push(pair)
          gameplay[kind+'Failures']++
          if(kind==='legal')gameplay.failures.push({...pair,decision,...evidence(previous.results[source],results[source])})
        }
        if(!r.worst||(pair.absDb??Infinity)>(r.worst.absDb??Infinity))
          r.worst={...pair,...evidence(previous.results[source],results[source])}
        if(kind==='legal'&&(!gameplay.worst||(pair.absDb??Infinity)>(gameplay.worst.absDb??Infinity)))
          gameplay.worst={...pair,decision,...evidence(previous.results[source],results[source])}
      }
    }
    previous={value,state,reason,issues,values,results}
  }
  const a=gameplay,sum=o=>Object.values(o).reduce((n,v)=>n+v,0)
  a.denominators=a.positions===last-first+1&&a.positions===r.positions&&a.positions===a.legalPositions+a.illegalPositions&&
    a.illegalPositions===sum(a.endpointReasons)&&a.pairs===last-first&&a.pairs===r.pairs&&a.transitions.length===a.pairs&&
    a.pairs===a.legalPairs+a.endpointPairs+a.sweepPairs&&a.endpointPairs===a.startOnly+a.endOnly+a.both&&
    sum(a.startReasons)===a.startOnly+a.both&&sum(a.endReasons)===a.endOnly+a.both&&sum(a.sweepReasons)===a.sweepPairs&&
    a.comparisons===r.comparisons&&a.comparisons===9*a.pairs&&
    ['legal','endpoint','sweep'].every(k=>a[k+'Comparisons']===9*a[k+'Pairs'])&&
    a.legalFailures+a.endpointFailures+a.sweepFailures===r.rawFailures&&a.failures.length===a.legalFailures
  if(!a.denominators)throw Error('Audit denominator invariant failed for '+f.name)
  a.pass=a.legalFailures===0&&r.invalidPower===0&&r.duplicates===0
  return r
}

async function main(){
  const args=process.argv.slice(2)
  const baseline=args.find(v=>v.startsWith('--baseline='))?.slice(11)
  const original=baseline?(await import(pathToFileURL(resolve(baseline)).href)).solve:null
  if(baseline&&typeof original!=='function')throw new Error('Baseline must export solve')
  const selected=args.find(v=>v.startsWith('--fixture='))?.slice(10)
  const list=fixtures().filter(f=>(!selected||f.name===selected)&&(!args.includes('--frozen')||f.group==='frozen'))
  if(!list.length)throw new Error('No matching fixture')
  console.log(JSON.stringify({policy,gameplayPolicy,baseline:baseline||null,thresholdDb:1,frequencies:Hz,
    sourceOrder:['tram','musician','fountain'],classification:'Raw and legacy provisional fields retained. Gameplay acceptance uses full collision-controller edits.'}))
  const summary={reports:0,positions:0,pairs:0,comparisons:0,legalPairs:0,endpointPairs:0,sweepPairs:0,
    legalComparisons:0,legalFailures:0,rawFailures:0,legacyFailures:0,frozenRawFailures:0,invalidPower:0,duplicates:0,coverage:[],pass:true}
  for(const f of list)for(const make of [street,scene]){
    const current=audit(f,make)
    const prior=original?audit(f,make,original):null
    const probes=[]
    const ticks=new Set()
    if(f.name==='example-glass-turn')for(let k=356;k<364;k++)ticks.add(k)
    if(f.name==='example-wood-y')for(const center of [-185,170])for(let k=center-3;k<=center+3;k++)ticks.add(k)
    for(const report of [current,prior])if(report?.worst)ticks.add(Math.round(report.worst.from*f.scale))
    for(const k of ticks){
      const from=k/f.scale,to=(k+1)/f.scale
      const inspect=solver=>{
        const a=solver(make(f.state(from))),b=solver(make(f.state(to)))
        return a.map((v,i)=>evidence(v,b[i]))
      }
      probes.push({from,to,current:inspect(solve),baseline:original?inspect(original):null})
    }
    console.log(JSON.stringify({current,baseline:prior,probes}))
    const a=current.gameplay
    summary.reports++
    for(const key of ['positions','pairs','comparisons','rawFailures','invalidPower','duplicates'])summary[key]+=current[key]
    for(const key of ['legalPairs','endpointPairs','sweepPairs','legalComparisons','legalFailures'])summary[key]+=a[key]
    summary.legacyFailures+=current.validFailures
    if(f.group==='frozen')summary.frozenRawFailures+=current.rawFailures
    summary.coverage.push({fixture:f.name,planes:current.planes,piece:f.piece,axis:f.axis,positions:a.positions,
      pairs:a.pairs,legalPairs:a.legalPairs,endpointPairs:a.endpointPairs,sweepPairs:a.sweepPairs,
      comparisons:a.comparisons,legalComparisons:a.legalComparisons,legalFailures:a.legalFailures,
      endpointReasons:a.endpointReasons,sweepReasons:a.sweepReasons,denominators:a.denominators})
    if(!a.pass||(f.group==='frozen'&&current.rawFailures))summary.pass=false
  }
  if(summary.reports!==list.length*2||summary.comparisons!==summary.pairs*9||
    summary.pairs!==summary.legalPairs+summary.endpointPairs+summary.sweepPairs)throw Error('Incomplete audit')
  console.log(JSON.stringify({summary}))
  if(!summary.pass)process.exitCode=1
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main()
