export function readingText(rows,ko=false){
 return rows.map(r=>{
  const name=r.id==='cafe'?(ko?'카페':'Café'):(ko?'벤치':'Bench')
  const down=-r.delta[0],loss=-r.delta[1]
  const amount=Math.abs(down).toFixed(1)+' dB'
  let s=ko?name+' 트램 '+amount+(down<0?' 증가':' 감소')+', 목표 6 dB':name+': tram '+(down<0?'up ':'down ')+amount+', need 6 dB'
  if(loss>2)s+=ko?', 기타 손실 '+loss.toFixed(1)+' dB, 한도 2 dB':', guitar loss '+loss.toFixed(1)+' dB, limit 2 dB'
  if(r.clear===false)s+=ko?', 벤치 자리를 비우세요':', clear the bench'
  return s+'.'
 }).join(' ')
}

export function challengeSpeech({say,ko,now=()=>performance.now(),schedule=setTimeout,unschedule=clearTimeout}){
 let pending=null,timer=null,generation=0,solved=false,lastRevision=-1
 let blockage=null
 function cancel(){
  generation++
  if(timer!==null)unschedule(timer)
  timer=null;pending=null;blockage=null
 }
 function languageChanged(){
  if(blockage&&blockage.korean!==ko()){cancel();say('')}
 }
 function reset(){cancel();solved=false;lastRevision=-1;say('')}
 function move(revision){
  cancel();say('')
  pending={revision,due:now()+500,rows:null}
 }
 function flush(){
  if(!pending?.rows)return
  const ticket=generation,delay=pending.due-now()
  if(delay>0){
   if(timer===null)timer=schedule(()=>{if(ticket!==generation)return;timer=null;flush()},delay)
   return
  }
  const rows=pending.rows
  cancel();say(readingText(rows,ko()))
 }
 function repeat(){
  const ticket=generation
  timer=schedule(()=>{
   if(ticket!==generation)return
   languageChanged()
   if(ticket!==generation)return
   say('')
   timer=schedule(()=>{
    if(ticket!==generation)return
    languageChanged()
    if(ticket!==generation)return
    timer=null
    say(blockage.message)
    blockage.queued=false
   },50)
  },75)
 }
 function reject(message){
  languageChanged()
  if(blockage?.message===message){
   if(!blockage.queued){blockage.queued=true;repeat()}
   return
  }
  cancel();blockage={message,korean:ko(),queued:false};say(message)
 }
 function receive(f){
  if(f.revision<=lastRevision||pending&&f.revision<pending.revision)return
  lastRevision=f.revision
  if(blockage){cancel();say('')}
  const o=f.objective
  if(!f.present){
   cancel();solved=false
   say(ko()?'유리벽을 제거했습니다. B로 복원하세요.':'Glass removed. Restore with B.')
   return
  }
  if(o.pass){
   cancel()
   if(!solved)say(o.id==='pair'?(ko()?'성공! 두 자리 모두 조용해졌어요.':'Solved. Both seats are quiet.'):(ko()?'성공! 카페가 조용해졌어요.':'Solved. The café is quiet.'))
   solved=true;return
  }
  solved=false
  if(pending){pending.rows=o.rows;flush()}
 }
 return {move,receive,reject,reset,cancel,languageChanged}
}
