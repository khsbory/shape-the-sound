import test from 'node:test'
import assert from 'node:assert/strict'
import {challengeUI} from '../plaza/challenge-ui.js'

test('완료 문구와 다음 미완료 단계는 순서와 언어에 따라 갱신된다',()=>{
 const nodes=new Map<string,ElementStub>()
 class ElementStub{
  id='';textContent='';hidden=false;value='';onchange?:()=>void;dataset:Record<string,string>={}
  set innerHTML(html:string){
   for(const match of html.matchAll(/id="([^"]+)"/g))nodes.set(match[1],new ElementStub())
  }
  append(node:ElementStub){nodes.set(node.id,node)}
  before(){}
  focus(){}
  contains(){return false}
 }
 const get=(id:string)=>nodes.get(id)!
 nodes.set('legend',new ElementStub())
 const original=Object.getOwnPropertyDescriptor(globalThis,'document')
 Object.defineProperty(globalThis,'document',{configurable:true,value:{getElementById:get,createElement:()=>new ElementStub()}})
 try{
  let korean=false
  let requested=''
  const ui=challengeUI({ko:()=>korean,choose:()=>{},move:()=>{},free:()=>{},listen:value=>{requested=value;ui.waiting(3,false,true)}})
  const ids=['cafe','north','pair']
  const buttons=ids.map(id=>get('challenge-'+id))
  const en=['1. Quiet the café','2. The tram has moved','3. Café and bench together']
  const kr=['1. 카페를 조용하게','2. 트램이 이동했어요','3. 카페와 벤치를 함께']
  function check(done:number[],next:number){
   assert.deepEqual(buttons.map(b=>b.dataset.next),ids.map((_,i)=>String(i===next)))
   assert.deepEqual(buttons.map(b=>b.dataset.completed),ids.map((_,i)=>String(done.includes(i))))
   assert.deepEqual(buttons.map(b=>b.textContent),(korean?kr:en).map((title,i)=>title+(done.includes(i)?korean?' · 완료':' · Solved':'')))
   assert.equal(get('challenge-free').textContent,korean?'자유 탐색':'Free explore')
   assert.equal(get('challenge-free').dataset.next,undefined)
  }
  function solve(id:string){
   ui.enter(id)
   ui.receive({revision:1,present:true,state:[null,[-4,0,0]],objective:{id,pass:true,rows:[]}})
   ui.enter(null)
  }
  ui.enter(null);check([],0)
  solve('north');check([1],0)
  korean=true;ui.labels();check([1],0)
  solve('cafe');check([0,1],2)
  solve('pair');check([0,1,2],-1)
  assert.equal(get('challenge-progress').textContent,'세 단계 모두 완료! · 3 / 3')
  korean=false;ui.labels();check([0,1,2],-1)
  assert.equal(get('challenge-progress').textContent,'All three challenges complete! · 3 / 3')
  ui.enter('pair',2)
  const selector=get('challenge-listen')
  assert.equal(selector.value,'cafe');assert.equal(get('challenge-listen-label').hidden,false)
  const reading=(revision:number,receiver:string)=>({revision,receiver,present:true,state:[null,[-4,0,0]],objective:{id:'pair',pass:false,rows:[{id:receiver,delta:[-3,-1]}]}})
  ui.receive(reading(2,'cafe'))
  assert.equal(get('challenge-listening').textContent,'Listening at: Café')
  selector.value='bench';selector.onchange!()
  assert.equal(requested,'bench')
  ui.receive(reading(2,'bench'));ui.receive(reading(3,'cafe'))
  assert.equal(get('challenge-readings').textContent,'Calculating…')
  assert.equal(get('challenge-listening').textContent,'Listening at: Café')
  ui.receive(reading(3,'bench'))
  assert.equal(get('challenge-listening').textContent,'Listening at: Bench')
  assert.match(get('challenge-readings').textContent,/Bench/)
  korean=true;ui.labels()
  assert.equal(get('challenge-listening').textContent,'듣는 위치: 벤치')
  assert.equal(selector.value,'bench')
  ui.enter('north',4);assert.equal(get('challenge-listen-label').hidden,true)
  ui.enter('pair',5);assert.equal(selector.value,'cafe')
 }finally{
  if(original)Object.defineProperty(globalThis,'document',original)
  else Reflect.deleteProperty(globalThis,'document')
 }
})
