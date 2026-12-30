export const home={x:-5.9,z:10.5,yaw:.31}
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
export function walk(p,forward,right,turn,dt){
 const yaw=p.yaw+turn*dt*1.5,s=Math.sin(yaw),c=Math.cos(yaw)
 const step=3*dt/Math.max(1,Math.hypot(forward,right))
 return {yaw,x:clamp(p.x+step*(forward*s+right*c),-12,11),
  z:clamp(p.z+step*(right*s-forward*c),-18,18)}
}
export function cameraPose({x,z,yaw,introCamera},overview,aspect){
 if(introCamera===true)return {eye:[1.7,5.2,9.5],target:[-3.65,1.6,-.45],fov:Math.max(37,Math.atan(.57/aspect)*360/Math.PI)}
 if(overview)return {eye:[-3.6,22,20],target:[2.3,0,-2],fov:Math.max(42,Math.atan(14/(30*aspect))*360/Math.PI)}
 return {eye:[x,1.68,z],target:[x+Math.sin(yaw),1.72,z-Math.cos(yaw)],fov:Math.max(61,Math.atan(.8/aspect)*360/Math.PI)}
}
export const tramY=t=>14*Math.sin(.19*t)
export function submit(frame,light,sound){
 light(frame)
 sound?.(frame)
}
export function capture(shot,data,schedule,draw,fail){
 data.frameCount='0'
 delete data.stillReady
 schedule(()=>{
  try{
   draw()
   data.frameCount='1'
   data.stillReady=shot
  }catch(error){fail(error)}
 })
}
