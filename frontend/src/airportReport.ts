import {key,type NodeOption} from './domain'
import type {QualityEvidence} from './nodeQuality'
import {shanghaiDay} from './usageDaily'
import {activeLatencyTargets} from './latencyTargets'
import {manualLatencyPoint,monitorLatencyPoints} from './presentation'
import {latencyHistoryStats} from './latencyHistory'
import {exitLanding} from './exitLanding'
export function airportFailureKind(error:string){return /timeout|deadline|超时/i.test(error)?'超时':/dns|resolve|域名/i.test(error)?'DNS':/tls|certificate|证书/i.test(error)?'TLS':/refused|reset|connect|连接/i.test(error)?'连接失败':/HTTP/i.test(error)?'HTTP':'其他'}
export function excludedFailure(error:string){return /cancel|not_executed|取消|未执行/i.test(error)}
export function airportReport(nodes:NodeOption[],data:Record<string,QualityEvidence>){
 const rounds=new Map<string,{responses:number;samples:number}>(),failures=new Map<string,number>(),days=new Map<string,number[]>(),seen=new Set<string>()
 let incomplete=false
 function sample(id:string,round:string,at:string,success:boolean,ms:number,error=''){
  if(seen.has(id)||excludedFailure(error))return;seen.add(id)
  const count=rounds.get(round)||{responses:0,samples:0};count.samples++;if(success)count.responses++;rounds.set(round,count)
  if(success&&Number.isFinite(ms)){const day=shanghaiDay(new Date(at)),values=days.get(day)||[];values.push(ms);days.set(day,values)}
  else if(!success){const kind=airportFailureKind(error);failures.set(kind,(failures.get(kind)||0)+1)}
 }
 for(const node of nodes){const e=data[key(node)];if(!e){incomplete=true;continue};incomplete ||= !e.reads.latency.complete||!e.reads.monitor.complete
  for(const t of e.tests)for(const s of t.samples||[])sample(t.attempt_id+':'+s.seq+':'+s.target,t.attempt_id,s.timestamp,s.success,s.latency_ms,s.error)
  for(const s of e.monitor)if(s.probe_type==='rtt')sample(s.sample_id,key(node)+':'+(s.run_id||s.sample_id),s.timestamp,s.success,s.latency/1e6,s.error_class)
 }
 const list=[...rounds.values()],responses=list.reduce((n,r)=>n+r.responses,0),samples=list.reduce((n,r)=>n+r.samples,0),total=list.length
 return {total,responses,samples,rate:samples?responses/samples*100:null,failedRounds:list.filter(r=>r.responses<r.samples).length,incomplete,failures:[...failures].sort((a,b)=>b[1]-a[1]),trend:[...days].sort(([a],[b])=>a.localeCompare(b)).map(([day,values])=>({id:day,time:day+'T12:00:00+08:00',value:values.reduce((a,b)=>a+b,0)/values.length,tone:'good' as const,description:`${day} · ${values.length} 次响应样本`}))}
}

export function filterAirportNodes(nodes:NodeOption[],region:string,line:string,protocol:string){
 return nodes.filter(n=>(region==='all'||n.country_code===region)&&(line==='all'||n.display_name.includes(line))&&(protocol==='all'||n.type===protocol))
}
export function airportNodeStats(evidence?:QualityEvidence){
 const stats=latencyHistoryStats(activeLatencyTargets.map(target=>({...target,context:'',points:[
  ...(evidence?.tests||[]).map(test=>manualLatencyPoint(test,target.id)),
  ...monitorLatencyPoints(evidence?.monitor||[],target.id),
 ]})))
 const stableRounds=stats.rounds.flatMap(round=>round.stable===null?[]:[round.stable]).sort((a,b)=>a-b)
 const percentile=(p:number)=>{const x=(stableRounds.length-1)*p,i=Math.floor(x);return stableRounds[i]+(stableRounds[Math.ceil(x)]-stableRounds[i])*(x-i)}
 return {...stats,volatility:stableRounds.length>=5?percentile(.9)-percentile(.1):null}
}

export function airportExitSummary(nodes:NodeOption[],data:Record<string,QualityEvidence>){
 let puritySum=0,purityCount=0,purityClean=0,purityRisky=0,purityDivergent=0,purityFallback=0,purityIssueNodes=0,cfCount=0,cfGood=0,cfWarn=0,cfBad=0
 for(const node of nodes){
  const e=data[key(node)]
  if(!e?.services?.length)continue
  const landing=exitLanding(node,e.services)
  if(landing.purity.score!==null){
   purityCount++;puritySum+=landing.purity.score
   if(landing.purity.divergent)purityDivergent++
   if(landing.purity.singleFallback)purityFallback++
   if(landing.purity.score>=80&&!landing.purity.singleFallback&&!landing.purity.divergent)purityClean++
   else if(landing.purity.score<50)purityRisky++
  }else if(landing.reputationIssues.length){
   purityIssueNodes++
  }
  if(landing.cfChallenge.tone!=='empty'){
   cfCount++
   if(landing.cfChallenge.tone==='good')cfGood++
   else if(landing.cfChallenge.tone==='warn')cfWarn++
   else cfBad++
  }
 }
 const purityAvg=purityCount?Math.round(puritySum/purityCount):null
 const purityGrade=purityAvg===null?'':purityAvg>=80?'纯净':purityAvg>=60?'较净':purityAvg>=40?'一般':'较差'
 const purityTone=purityAvg===null?'empty':purityAvg>=80&&!purityDivergent&&!purityFallback?'good':purityAvg>=50?'warn':'bad'
 return {
  purityCount,purityAvg,purityGrade,purityTone,purityClean,purityRisky,purityDivergent,purityFallback,purityIssueNodes,
  cfCount,cfGood,cfWarn,cfBad,
 }
}
