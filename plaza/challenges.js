import {initial,goal} from './model.js'
import {home,tramY} from './street.js'
import {edit,gameplayBlock,walkBlock} from './collision.js'

export const bench=[2,1,1.3]
export const commands=['west','east','north','south','turn','back']
export const challenges=[
 {id:'cafe',time:0,names:['Café','카페']},
 {id:'north',time:Math.asin(.5)/.19,names:['Northbound tram','북쪽 트램']},
 {id:'pair',time:18.65962702438959,names:['Café and bench','카페와 벤치']}
]
export function challenge(id){
 const level=challenges.find(c=>c.id===id)
 if(!level)throw Error('Unknown challenge')
 return level
}
export function startPose(){
 const state=initial(),reason=gameplayBlock(state,true,home)
 if(reason)throw Error('Invalid challenge start '+reason)
 return state
}
export function step(state,key){
 if(state[0]!==1||!commands.includes(key))throw Error('Invalid challenge command')
 const result=edit(state,key,undefined,home,true)
 if(result.reason)return result
 const reason=gameplayBlock(result.state,true,home)
 return reason?{state,present:true,reason}:result
}
export function outcome(id,state,present,cafe,second){
 const level=challenge(id),rows=[{id:'cafe',delta:cafe,pass:present&&goal(cafe)}]
 if(id==='pair'){
  if(!second)throw Error('Missing bench measurement')
  const clear=!walkBlock(state,true,{x:bench[0],z:-bench[1]})
  rows.push({id:'bench',delta:second,clear,pass:present&&clear&&goal(second)})
 }
 return {id,tram:tramY(level.time),rows,pass:rows.every(r=>r.pass)}
}
