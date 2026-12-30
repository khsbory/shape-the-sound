import {challenges,challenge,commands,bench} from './challenges.js'
import {tramY} from './street.js'
import {challengeSpeech} from './challenge-speech.js'

const titles=[['Quiet the café','카페를 조용하게'],['The tram has moved','트램이 이동했어요'],['Café and bench together','카페와 벤치를 함께']]
const objectives=[
 ['Move the glass to reduce tram noise at the café by at least 6 dB while keeping the guitar clear.','유리벽을 옮겨 카페에서 기타 소리는 잘 들리게 유지하면서 트램 소리를 6 dB 이상 줄이세요.'],
 ['Adjust the glass for the tram’s new position to cut tram noise at the café by at least 6 dB while keeping the guitar clear.','트램의 새 위치에 맞춰 유리벽을 조절해 카페에서 기타 소리는 잘 들리게 유지하면서 트램 소리를 6 dB 이상 줄이세요.'],
 ['Keep the bench clear and reduce tram noise by at least 6 dB at both the café and the bench while keeping the guitar clear.','벤치 자리를 비워 두고 카페와 벤치 모두에서 기타 소리는 잘 들리게 유지하면서 트램 소리를 6 dB 이상 줄이세요.']
]

export function challengeUI({ko,choose,move,free,listen,compare=()=>{}}){
 const get=id=>document.getElementById(id),panel=document.createElement('div')
 panel.id='challenges'
 panel.innerHTML=`<h2 id="challenge-title" tabindex="-1"></h2>
 <p id="challenge-progress"></p><div id="challenge-list"></div>
 <div id="challenge-play" hidden><p id="challenge-info"></p>
 <p id="challenge-listening" aria-live="off"></p>
 <label id="challenge-listen-label" for="challenge-listen" hidden><span id="challenge-listen-name"></span> <select id="challenge-listen"><option id="challenge-listen-cafe" value="cafe"></option><option id="challenge-listen-bench" value="bench"></option></select></label>
 <div id="challenge-readings" aria-live="off"></div>
 <p id="challenge-status" role="status" aria-live="polite" aria-atomic="true"></p>
 <p id="challenge-phase" role="status" aria-live="polite" aria-atomic="true"></p>
 <p id="challenge-silent-hint" aria-live="off" hidden></p>
 <div id="challenge-reward" hidden><button type="button" id="challenge-compare" aria-describedby="challenge-phase"></button></div>
 <details id="challenge-details"><summary id="challenge-summary"></summary><p id="challenge-rules"></p><p id="challenge-pose"></p></details>
 <div id="challenge-moves"></div>
 <div class="row"><button id="challenge-reset"></button><button id="challenge-next" hidden></button></div></div>
 <div class="row"><button id="challenge-menu" hidden></button><button id="challenge-free"></button></div>`
 get('legend').before(panel)
 const text=(en,kr)=>ko()?kr:en
 const put=(id,value)=>{const n=get(id);if(n.textContent!==value)n.textContent=value}
 const done=new Set(),buttons=[],controls=[]
 const speech=challengeSpeech({ko,say:value=>put('challenge-status',value)})
 let active=null,last=null,pending=false,minimum=0,received=-1,blockedAt=-1
 let acceptedReceiver=null,selectionOnly=false
 let phase='',objectiveTimer=null,solvedTimer=null,passed=false
 const overlay=get('challenge-overlay')
 function clearOverlay(){
  clearTimeout(objectiveTimer);clearTimeout(solvedTimer)
  objectiveTimer=solvedTimer=null
  if(!overlay)return
  overlay.hidden=true
  for(const id of ['challenge-objective','challenge-solved','challenge-caption'])get(id).hidden=true
 }
 function objective(){
  if(!overlay)return
  overlay.hidden=false
  get('challenge-objective').hidden=false
  objectiveTimer=setTimeout(()=>{get('challenge-objective').hidden=true;objectiveTimer=null},2500)
 }
 function solved(){
  if(!overlay)return
  clearTimeout(objectiveTimer);clearTimeout(solvedTimer)
  get('challenge-objective').hidden=true
  get('challenge-solved').hidden=false
  solvedTimer=setTimeout(()=>{get('challenge-solved').hidden=true;solvedTimer=null},1500)
 }
 const selector=get('challenge-listen')
 get('challenge-compare').onclick=compare
 function comparison(value,explicit=false){
  phase=value
  const running=value==='without'||value==='with',waiting=value==='preparing'
  const deferred=value==='silent'&&!explicit
  const hint=text('Open More to play or adjust volume, then unmute to compare.','더 보기에서 재생과 음량을 확인하고 음소거를 해제하세요.')
  get('challenge-reward').hidden=!value
  get('challenge-compare').setAttribute?.('aria-disabled',String(value==='silent'))
  get('challenge-compare').setAttribute?.('aria-describedby',deferred?'challenge-silent-hint':'challenge-phase')
  get('challenge-silent-hint').hidden=!deferred
  put('challenge-silent-hint',deferred?hint:'')
  put('challenge-compare',running||waiting?text('Skip comparison','비교 건너뛰기'):text('Hear the difference','차이 다시 듣기'))
  const caption=value==='without'?text('Without glass','유리벽 없이'):value==='with'?text('With your glass','내 유리벽으로'):''
  if(overlay){
   put('challenge-caption',caption)
   get('challenge-caption').hidden=!running
   if(running){
    clearTimeout(objectiveTimer);clearTimeout(solvedTimer)
    get('challenge-objective').hidden=get('challenge-solved').hidden=true
   }
  }
  put('challenge-phase',running?text('Café · ','카페 · ')+caption+(value==='without'?text(' · 2 s',' · 2초'):text(' · 3 s',' · 3초')):value==='silent'&&explicit?hint:value==='unavailable'?text('Map unavailable. Retry or turn off the map in More.','지도를 준비하지 못했습니다. 다시 시도하거나 더 보기에서 지도를 끄세요.'):value==='ready'?text('Compare at the café','카페에서 비교하기'):'')
  get('challenge-phase').className=value==='silent'&&explicit||value==='unavailable'?'':'sr'
  get('challenge-listening').hidden=running
 }
 selector.onchange=()=>{if(active==='pair')listen(selector.value)}
 function listening(){
  const name=acceptedReceiver==='bench'?text('Bench','벤치'):text('Café','카페')
  put('challenge-listening',acceptedReceiver?text('Listening at: ','듣는 위치: ')+name:text('Preparing sound…','소리 준비 중…'))
 }
 function button(parent,id,fn){
  const b=document.createElement('button');b.type='button';b.id=id;b.onclick=fn
  get(parent).append(b);return b
 }
 challenges.forEach(c=>buttons.push(button('challenge-list','challenge-'+c.id,()=>choose(c.id))))
 commands.forEach(k=>controls.push(button('challenge-moves','challenge-move-'+k,()=>move(k))))
 get('challenge-free').onclick=free
 get('challenge-menu').onclick=()=>choose(null)
 get('challenge-reset').onclick=()=>choose(active)
 get('challenge-next').onclick=()=>choose(challenges[challenges.findIndex(c=>c.id===active)+1]?.id??null)
 function progress(){
  put('challenge-progress',done.size===3?text('All three challenges complete! · 3 / 3','세 단계 모두 완료! · 3 / 3'):text('Completed ','완료 ')+done.size+' / 3')
  const next=challenges.findIndex(c=>!done.has(c.id))
  buttons.forEach((b,i)=>{
   const completed=done.has(challenges[i].id)
   const value=(i+1)+'. '+titles[i][+ko()]+(completed?text(' · Solved',' · 완료'):'')
   b.dataset.completed=String(completed)
   b.dataset.next=String(i===next)
   if(b.textContent!==value)b.textContent=value
  })
 }
 function labels(){
  speech.languageChanged()
  comparison(phase)
  progress()
  const index=challenges.findIndex(c=>c.id===active)
  put('challenge-title',active?(index+1)+'. '+titles[index][+ko()]:text('Your turn','이제 직접 해 보세요'))
  put('challenge-free',text('Free explore','자유 탐색'))
  put('challenge-menu',text('Levels','단계 선택'))
  put('challenge-reset',text('Restart','다시 시작'))
  put('challenge-next',index===2?text('Return to levels','단계 선택으로'):text('Next level','다음 단계'))
  if(!active)return
  const y=tramY(challenge(active).time).toFixed(1)
  put('challenge-info',objectives[index][+ko()])
  if(overlay){
   put('challenge-objective',objectives[index][+ko()])
   put('challenge-solved',text('Solved','성공'))
  }
  put('challenge-listen-name',text('Listen at:','청취 위치 선택:'))
  put('challenge-listen-cafe',text('Café','카페'))
  put('challenge-listen-bench',text('Bench','벤치'))
  listening()
  put('challenge-summary',text('Details','자세히 보기'))
  put('challenge-rules',text('Glass only. Fixed tram Y '+y+' m. At each receiver versus no glass, reduce tram by at least 6 dB and lose at most 2 dB of guitar.','유리벽만 조작합니다. 트램 Y '+y+' m 고정. 각 지점에서 유리벽이 없을 때보다 트램은 6 dB 이상 줄이고 기타 손실은 2 dB 이내로 유지하세요.')+(active==='pair'?text(' Keep the bench clear at X '+bench[0]+', Y '+bench[1]+' m.',' 벤치 X '+bench[0]+', Y '+bench[1]+' m의 자리를 비워 두세요.'):''))
  const names=ko()?['서','동','북','남','반시계 15°','시계 15°']:['West','East','North','South','CCW 15°','CW 15°']
  controls.forEach((b,i)=>b.textContent=names[i])
  if(last)render(last,false)
  else put('challenge-readings',text('Calculating…','계산 중…'))
 }
 function render(f,focus=true){
  const o=f.objective
  if(!active||o?.id!==active)return
  last=f;pending=false
  const rows=o.rows.map(r=>{
   const name=r.id==='cafe'?text('Café','카페'):text('Bench','벤치')
   const result=r.clear===false?text(' · Bench obstructed',' · 벤치 자리 막힘'):r.pass?'':text(' · In progress',' · 미달')
   const loss=i=>(-r.delta[i]).toFixed(2)+' dB'
   const down=-r.delta[0],width=Math.max(0,Math.min(100,down*12.5))
   const label=down<0?text('Tram increase','트램 증가'):text('Tram reduction','트램 감소')
   const amount=Math.abs(down).toFixed(2)+' dB'
   const guitar=text('Guitar loss ','기타 손실 ')+loss(1)
   const goal=text('Goal 6 dB','목표 6 dB')
   return {plain:name+result+'\n'+label+' '+amount+' · '+guitar,html:`<div class="challenge-reading" data-receiver="${r.id==='cafe'?'cafe':'bench'}"><div>${name}${result} · ${label}</div><div class="challenge-value"><b>${amount}</b><span>${goal}</span></div><div class="challenge-track" aria-hidden="true"><i style="width:${width}%"></i></div><small>${guitar}</small></div>`}
  })
  const readings=get('challenge-readings')
  if(typeof readings.replaceChildren==='function')readings.innerHTML=rows.map(r=>r.html).join('')
  else put('challenge-readings',rows.map(r=>r.plain).join('\n'))
  const [x,y,a]=f.state[1]
  put('challenge-pose',text('Glass','유리벽')+' · X '+x+' m · Y '+y+' m · '+a+'°')
  if(focus&&f.revision>blockedAt)speech.receive(f)
  const next=get('challenge-next')
  next.hidden=!o.pass
  if(o.pass){
   done.add(active);progress()
  }else if(document.activeElement===next)controls[0].focus()
 }
 function enter(id,revision=0){
  clearOverlay();passed=false
  speech.reset();comparison('');minimum=revision;received=blockedAt=-1
  active=id;last=null;pending=Boolean(id)
  acceptedReceiver=null;selectionOnly=false;selector.value='cafe'
  get('challenge-listen-label').hidden=id!=='pair'
  get('challenge-details').open=false
  get('challenge-next').disabled=false
  panel.hidden=false;get('challenge-list').hidden=Boolean(id)
  get('challenge-play').hidden=get('challenge-menu').hidden=!id
  get('challenge-next').hidden=true
  put('challenge-status','');put('challenge-pose','')
  labels()
  const title=get('challenge-title')
  if(id){title.setAttribute?.('aria-describedby','challenge-info');objective()}
  else title.removeAttribute?.('aria-describedby')
  title.focus()
 }
 function waiting(revision,moved=false,selection=false){
  if(!active)return
  selectionOnly=selection&&!pending||selection&&selectionOnly
  minimum=revision
  if(moved)speech.move(revision)
  else if(!selection){speech.cancel();put('challenge-status','')}
  pending=true;last=null
  put('challenge-readings',text('Calculating…','계산 중…'))
  get('challenge-next').disabled=true
 }
 function receive(f){
  if(!active||f.objective?.id!==active||f.revision<minimum||f.revision<=received)return
  if((f.receiver??'cafe')!==selector.value)return
  received=f.revision
  acceptedReceiver=f.receiver??'cafe';listening()
  get('challenge-next').disabled=false
  const transition=Boolean(f.objective.pass&&!passed&&!selectionOnly)
  passed=Boolean(f.objective.pass)
  render(f,!selectionOnly)
  if(transition)solved()
  selectionOnly=false
  return transition
 }
 function reject(message,revision){blockedAt=revision;speech.reject(message)}
 function hide(){clearOverlay();speech.reset();panel.hidden=true;active=null;last=null;pending=false}
 return {enter,labels,waiting,receive,reject,hide,comparison,get active(){return active}}

}
