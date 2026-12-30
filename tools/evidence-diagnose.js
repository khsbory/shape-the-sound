import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {Hz,explainPath} from '../src/acoustic.ts'
import {compute} from '../plaza/engine.js'
import {initial,command} from '../plaza/model.js'
import {home} from '../plaza/street.js'
import {gameplayBlock} from '../plaza/collision.js'

const names=['rail pavement','glass','canopy','timber','west pavement','east pavement','west curb','east curb',
  ...[-2,-1,0,1,2].flatMap(i=>['west facade '+i,'east facade '+i]),
  ...[-1,0,1].map(i=>'north facade '+i)]
const total=p=>p.power.reduce((a,b)=>a+b,0)
const db=p=>p>0?10*Math.log10(p):null
const sum=a=>a.reduce((x,y)=>x+y,0)
const named=id=>({id,name:names[id]})
export function diagnose(){
  const request={revision:1,state:command(initial(),'example'),walker:{...home},time:1.25,present:true,overview:false}
  if(gameplayBlock(request.state,true,request.walker))throw Error('Pinned pose is illegal')
  const frame=compute(request)
  if(frame.scene.surfaces.length!==21||frame.scene.sources.length!==3)throw Error('Unexpected scene')
  const ranking=frame.paths.map(item=>({...item,power:total(item.path)})).sort((a,b)=>b.power-a.power||a.id.localeCompare(b.id,'en'))
  const reference=ranking[0]
  const describe=item=>({id:item.id,source:item.source,kind:item.path.kind,faces:item.path.faces.map(named),
    points:item.path.points,length:item.path.length,delayMs:item.path.delay*1000,
    bandPower:item.path.power,bandDb:item.path.levels,totalPower:item.power,totalDb:db(item.power),
    relativeDb:db(item.power/reference.power)})
  const tram=ranking.filter(item=>item.source===0)
  const direct=tram.find(item=>item.path.kind==='direct')
  const first=tram.find(item=>item.path.kind==='reflection'&&item.path.faces.length===1)
  if(!direct||!first)throw Error('Missing tram direct or first-order arrival')
  const routes=tram.filter(item=>item.path.kind!=='diffraction').map(item=>{
    const detail=explainPath(frame.scene,0,item.path)
    for(const leg of detail.legs)for(const screen of leg.screens)screen.name=names[screen.id]
    for(const bounce of detail.bounces)bounce.name=names[bounce.id]
    const errors=detail.reconstructed.map((v,k)=>Math.abs(v-item.path.power[k])/Math.max(1e-30,Math.abs(item.path.power[k])))
    if(errors.some(v=>!Number.isFinite(v)||v>1e-8))throw Error('Power reconstruction failed for '+item.id)
    if(detail.legs.some(leg=>leg.screens.some(s=>!s.own&&s.intersection!==null)))throw Error('Unresolved blocker for '+item.id)
    return {...describe(item),detail,relativeReconstructionError:errors}
  })
  const a=routes.find(r=>r.id===direct.id),b=routes.find(r=>r.id===first.id)
  const directFree=a.detail.emitted.map(v=>v*a.detail.spreading)
  const reflectionFree=b.detail.emitted.map((v,k)=>v*b.detail.spreading*b.detail.materialGain[k]*b.detail.apertureGain[k])
  const directScreens=a.detail.legs.flatMap(leg=>leg.screens.filter(s=>s.loss.some(v=>v>0)))
  const reflectionScreens=b.detail.legs.flatMap(leg=>leg.screens.filter(s=>s.loss.some(v=>v>0)))
  const reversed=b.totalPower>a.totalPower&&sum(reflectionFree)<=sum(directFree)
  const passive=b.detail.spreading<=a.detail.spreading+1e-12&&
    [a,b].every(r=>[r.detail.fringe,r.detail.materialGain,r.detail.apertureGain].flat().every(v=>v>=0&&v<=1+1e-12))
  if(!passive)throw Error('Non-passive gain or impossible path length')
  const mechanism=reversed?'direct-fringe-loss-reverses-free-field-order':
    b.totalPower<=a.totalPower?'direct-at-least-as-strong':'inspect-remaining-gains'
  return {request,frequencies:Hz,listener:frame.scene.listener,sources:frame.scene.sources,
    surfaces:frame.scene.surfaces.map((s,id)=>({...named(id),...s})),
    metric:'10 log10(sum of three linear band powers), relative to the strongest listener path across all sources',
    reference:describe(reference),ranking:ranking.map(describe),tramRoutes:routes,
    comparison:{direct:a.id,firstReflection:b.id,reflectionMinusDirectDb:b.totalDb-a.totalDb,
      directFreeBandPower:directFree,reflectionWithoutFringeBandPower:reflectionFree,
      freeFieldDifferenceDb:db(sum(reflectionFree)/sum(directFree)),
      directFringeDb:db(a.totalPower/sum(directFree)),reflectionFringeDb:db(b.totalPower/sum(reflectionFree)),
      directScreens,reflectionScreens,passive,mechanism,
      model:'Direct uses the maximum per-band obstruction over the full Fresnel zone. Secondary legs multiply their individual fringe transmissions with radius capped at 1 m.'},
    cafe:{db:frame.db,delta:frame.delta,win:frame.win}}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)console.log(JSON.stringify(diagnose(),null,2))
