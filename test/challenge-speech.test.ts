import test from 'node:test'
import assert from 'node:assert/strict'
import {challengeSpeech,readingText} from '../plaza/challenge-speech.js'

function fixture(){
 let time=0,id=0,korean=false
 const jobs=new Map<number,{at:number,fn:()=>void}>(),spoken:string[]=[]
 const changes:{at:number,value:string}[]=[]
 let status=''
 const speech=challengeSpeech({say:(s:string)=>{
  if(s)spoken.push(s)
  if(status!==s){status=s;changes.push({at:time,value:s})}
 },ko:()=>korean,now:()=>time,
  schedule:(fn:()=>void,ms:number)=>{jobs.set(++id,{at:time+ms,fn});return id},unschedule:(i:number)=>jobs.delete(i)})
 function tick(ms:number){
  const end=time+ms
  for(;;){
   const entry=[...jobs].sort((a,b)=>a[1].at-b[1].at)[0]
   if(!entry||entry[1].at>end)break
   jobs.delete(entry[0]);time=entry[1].at;entry[1].fn()
  }
  time=end
 }
 return {speech,spoken,changes,tick,korean:()=>{korean=true}}
}
const frame=(revision:number,down=4.2,pass=false)=>({revision,present:true,objective:{id:'pair',pass,rows:[{id:'cafe',delta:[-down,-.1]},{id:'bench',delta:[-5,-2.4]}]}})

test('연속 이동은 마지막 입력 500 ms 뒤 최신 확정값만 읽는다',()=>{
 const {speech,spoken,tick}=fixture()
 speech.receive(frame(1));tick(600);assert.equal(spoken.length,0)
 speech.move(2);speech.receive(frame(2,1));tick(300)
 speech.move(3);tick(100);speech.receive(frame(2,2));speech.receive(frame(3));tick(399)
 assert.deepEqual(spoken,[]);tick(1)
 assert.deepEqual(spoken,['Café: tram down 4.2 dB, need 6 dB. Bench: tram down 5.0 dB, need 6 dB, guitar loss 2.4 dB, limit 2 dB.'])
 speech.receive(frame(3));speech.receive(frame(4));tick(800);assert.equal(spoken.length,1)
})
test('느린 계산과 시점 변경에서도 마지막 수치가 사라지지 않는다',()=>{
 const {speech,spoken,tick,korean}=fixture()
 speech.move(8);tick(600);speech.receive(frame(7));assert.deepEqual(spoken,[])
 korean();speech.receive(frame(9));assert.equal(spoken.length,1);assert.match(spoken[0],/카페.*벤치.*기타 손실/)
 speech.move(10);speech.receive(frame(10));tick(200);speech.receive(frame(11));tick(300);assert.equal(spoken.length,2)
})
test('충돌과 재시작은 대기 수치를 취소하며 성공은 즉시 한 번 읽는다',()=>{
 const {speech,spoken,tick}=fixture()
 speech.move(1);speech.receive(frame(1));tick(490);speech.reject('Change blocked · tram corridor');tick(600)
 assert.deepEqual(spoken,['Change blocked · tram corridor'])
 speech.move(2);speech.receive(frame(2));speech.reset();tick(600);assert.equal(spoken.length,1)
 speech.move(3);speech.receive(frame(3,8,true));assert.equal(spoken[1],'Solved. Both seats are quiet.')
 speech.receive(frame(4,8,true));tick(600);assert.equal(spoken.length,2)
 speech.move(5);speech.receive(frame(5));speech.cancel();tick(800);assert.equal(spoken.length,2)
})
test('같은 차단은 재알림 하나만 예약하고 완료 뒤 별도 입력은 다시 알린다',()=>{
 const {speech,spoken,changes,tick}=fixture()
 const message='Change blocked · tram corridor'
 speech.reject(message);speech.reject(message);speech.reject(message)
 assert.deepEqual(changes,[{at:0,value:message}])
 tick(75);assert.deepEqual(changes.at(-1),{at:75,value:''})
 tick(49);assert.deepEqual(spoken,[message])
 tick(1);assert.deepEqual(changes.at(-1),{at:125,value:message})
 tick(500)
 assert.deepEqual(changes,[{at:0,value:message},{at:75,value:''},{at:125,value:message}])
 assert.deepEqual(spoken,[message,message])
 speech.reject(message);tick(200)
 assert.equal(changes.length,5);assert.equal(spoken.length,3)
})
test('이동, 지도 프레임, 초기화, 언어 변경은 대기 중인 차단 재알림을 취소한다',()=>{
 for(const action of ['move','frame','reset','cancel','language','success','different']){
  for(const elapsed of [20,90]){
   const {speech,spoken,tick,korean}=fixture()
   speech.reject('Blocked');speech.reject('Blocked');speech.reject('Blocked');tick(elapsed)
   if(action==='move'){speech.move(2);speech.receive(frame(2))}
   if(action==='frame')speech.receive(frame(2))
   if(action==='reset')speech.reset()
   if(action==='cancel')speech.cancel()
   if(action==='language'){korean();speech.languageChanged()}
   if(action==='success'){speech.receive(frame(2,8,true));speech.receive(frame(3,8,true))}
   if(action==='different')speech.reject('Other')
   tick(1000)
   assert.equal(spoken.filter(s=>s==='Blocked').length,1,action)
   if(action==='move'){assert.equal(spoken.length,2);assert.match(spoken[1],/tram down/)}
   else if(action==='success')assert.deepEqual(spoken,['Blocked','Solved. Both seats are quiet.'])
   else if(action==='different')assert.deepEqual(spoken,['Blocked','Other'])
   else assert.deepEqual(spoken,['Blocked'])
   speech.reset();speech.reject('Blocked');speech.reject('Blocked');tick(500)
   assert.equal(spoken.filter(s=>s==='Blocked').length,3,action)
  }
 }
})
test('긴 차단 입력도 두 타이머 구간에서 재알림 하나만 남긴다',()=>{
 for(const cancel of [false,true]){
  const {speech,spoken,tick}=fixture()
  for(let i=0;i<10000;i++)speech.reject('Blocked')
  tick(90)
  for(let i=0;i<10000;i++)speech.reject('Blocked')
  if(cancel)speech.cancel()
  tick(60000)
  assert.deepEqual(spoken,cancel?['Blocked']:['Blocked','Blocked'])
  speech.reject('Blocked');tick(200)
  assert.equal(spoken.length,cancel?2:3)
 }
})
test('원시 기타 한도와 벤치 차단 및 증가 방향을 구별한다',()=>{
 const s=readingText([{id:'cafe',delta:[1,-2]},{id:'bench',delta:[-7,-2.001],clear:false}])
 assert.match(s,/tram up 1.0 dB/);assert.match(s,/clear the bench/);assert.equal(s.match(/guitar loss/g)?.length,1)
})
