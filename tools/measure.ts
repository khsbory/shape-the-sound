import {delays,rt,comparison,timing,sweep} from './fixture.ts'
const report = {}
for(const [key,fn] of Object.entries({delayErrorsMs:delays,rt60Seconds:rt,scene:comparison,timingMs:timing,sweep})){
  try { report[key]=fn() } catch(error){report[key]={error:String(error)}}
}
console.log(JSON.stringify(report,null,2))
