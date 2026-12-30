// Selection affects audio only. Solver rows and their power arrays remain intact.
export const pathPolicy=Object.freeze({limit:3,incumbentRatio:1.05,sources:3})
const order=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0
const valid=x=>Number.isFinite(x)&&x>=0

export function pathBudget(paths,previous=new Set()){
 const groups=Array.from({length:pathPolicy.sources},(_,source)=>({source,selected:[],residual:[0,0,0],count:0}))
 const candidates=groups.map(()=>[]),seen=new Set(),ids=new Set()
 for(const item of paths){
  const {source,id,path}=item
  if(!Number.isInteger(source)||!groups[source]||typeof id!=='string'||!id||seen.has(id))throw Error('Invalid audio path identity')
  seen.add(id)
  const p=path.power
  if(p?.length!==3||!valid(p[0])||!valid(p[1])||!valid(p[2]))throw Error('Invalid audio path power')
  const power=p[0]+p[1]+p[2]
  if(!Number.isFinite(power))throw Error('Audio power overflow')
  if(power===0)continue
  candidates[source].push({item,id,power,score:power*(previous.has(id)?pathPolicy.incumbentRatio:1)})
 }
 for(const group of groups){
  const rows=candidates[group.source]
  rows.sort((a,b)=>b.score-a.score||b.power-a.power||order(a,b))
  for(const {item,id} of rows){
   if(group.selected.length<pathPolicy.limit){group.selected.push(item);ids.add(id);continue}
   group.count++
   for(let i=0;i<3;i++){
    group.residual[i]+=item.path.power[i]
    if(!Number.isFinite(group.residual[i]))throw Error('Residual power overflow')
   }
  }
 }
 return {groups,ids}
}

// The pending set is bounded by the selected set. A retiring slot remains
// occupied until its output is silent, even if its old ID disappears.
export function pathSlots(create,pan){
 const slots=Array.from({length:3},()=>[])
 let previous=new Set(),pending=new Map(),closed=false
 function advance(now){
  if(closed)return
  for(const group of slots)for(const v of group)if(v.id!==null)v.taps.advance(now)
  for(const [id,item] of pending){
   const group=slots[item.source]
   if(group.some(v=>v.outgoing===id&&v.silentAt>now))continue
   let voice=group.find(v=>v.id===null&&v.ready<=now)
   if(!voice&&group.length<pathPolicy.limit){voice=create(item.source);group.push(voice)}
   if(!voice)continue
   voice.outgoing=null
   voice.begin(id,item.path,pan(item.path),now)
   pending.delete(id)
  }
 }
 function update(paths,now){
  if(closed)return null
  const plan=pathBudget(paths,previous)
  previous=plan.ids
  pending=new Map()
  for(const group of plan.groups){
   const voices=slots[group.source]
   for(const v of voices)if(v.id!==null&&!previous.has(v.id)){
    v.outgoing=v.id
    v.release(now)
   }
   for(const item of group.selected){
    const voice=voices.find(v=>v.id===item.id)
    if(voice)voice.update(item.path,pan(item.path),now)
    else pending.set(item.id,item)
   }
  }
  advance(now)
  return plan
 }
 function wake(now){
  let due=Infinity
  for(const group of slots)for(const v of group)if(v.id!==null)due=Math.min(due,v.taps.wake)
  for(const [id,item] of pending){
   const group=slots[item.source]
   let ready=group.length<pathPolicy.limit?now:Infinity,retired=now
   for(const v of group){
    if(v.id===null)ready=Math.min(ready,v.ready)
    if(v.outgoing===id)retired=Math.max(retired,v.silentAt)
   }
   due=Math.min(due,Math.max(now,ready,retired))
  }
  return due
 }
 function clear(){
  closed=true;previous.clear();pending.clear()
  for(const group of slots){for(const v of group)v.taps.cancel();group.length=0}
 }
 return {update,advance,wake,clear,get pending(){return pending.size},
  snapshot(){return slots.map(group=>group.map(v=>({id:v.id,outgoing:v.outgoing??null,ready:v.ready,silentAt:v.silentAt})))}}
}
