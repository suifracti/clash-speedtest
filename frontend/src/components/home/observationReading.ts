import type {AttemptBusiness,AttemptReading} from './attemptObservation'
import {date, median, sampleFor, type Attempt,type NodeScope} from '../../domain'
import {latencyCondition} from '../../historyCompare'
import {latencySiteSamples,mainLatencyFailure} from '../../inspectorLatency'
import {latencyTargetId} from '../../latencyTargets'
import {triggerLabel} from '../../measurementRounds'
import {unobservedState,type TrendPoint} from '../../presentation'

export type ReaderTime = 'latest'|'history'|'monitor'
export interface ObservationReading {
  attempts?: Partial<Record<AttemptBusiness,AttemptReading>>
  exitFocus?:Record<string,string>
  serviceFocus?: Record<string,{round:string;attempt:Attempt}>
  section: 'combined'|'latency'|'download'|'service'|'exit'
  time: ReaderTime
  a?: TrendPoint
  b?: TrendPoint|null // undefined follows the comparable predecessor, null is explicitly cleared.
  site?: {target:string;point:TrendPoint}
}

export function readerIdentity(node:NodeScope) {
  return JSON.stringify([node.profile_id,node.node_key,node.node_identity_key,node.config_revision_key])
}
export function roundKey(point:TrendPoint) {return JSON.stringify([point.source,point.id])}
export function roundLabel(point:TrendPoint) {
  return date(point.time)+' · '+(point.source==='monitor'?'持续监测':triggerLabel(point.trigger))
}
export function roundRevision(point:TrendPoint) {
  return [...new Set([...(point.latencyTests||[]),...(point.monitorSamples||[])].map(t=>t.config_revision_key).filter(Boolean))].join(' / ')||'未知'
}
export function canonicalRound(points:TrendPoint[],candidate:TrendPoint) {
  return points.find(p=>roundKey(p)===roundKey(candidate))??points.find(p=>p.source===candidate.source&&p.latencyTests?.some(t=>candidate.latencyTests?.some(c=>c.attempt_id===t.attempt_id&&readerIdentity(c)===readerIdentity(t))))??candidate
}
export function siteObservation(point:TrendPoint|undefined,target:string) {
  const samples=latencySiteSamples(point,target)
  const responses=samples.filter(s=>s.value!==null).length
  const repeated=samples.slice(1).flatMap(s=>s.value===null?[]:[s.value])
  const stable=median(repeated)
  const value=stable??samples[0]?.value??null
  const basis=stable!==null?'稳定中位':'首次'
  const label=value!==null?Math.round(value)+' ms':!samples.length?(unobservedState(point)||'该轮未测'):samples.every(s=>s.executionState==='cancelled')?'已取消':samples.every(s=>s.tone==='empty')?'未执行':mainLatencyFailure(samples.flatMap(s=>s.error?[s.error]:[]))||'无响应'
  return {samples,responses,value,basis,label}
}
function siteCondition(point:TrendPoint,target:string) {
  const plan=point.latencyPlan
  if(point.source!=='manual'||point.oldConfig||!plan?.target||!plan.count||!plan.timeout)return
  const tests=point.latencyTests?.filter(t=>sampleFor(t,target).length)
  if(!tests?.length)return
  const keys=tests.map(test=>{
    const cond=latencyCondition(test)
    if(!cond.verified||!test.profile_id||!test.node_key||!test.node_identity_key||!test.config_revision_key||!test.source||!test.node_type)return
    const urls=[...new Set(sampleFor(test,target).map(s=>s.target))].sort()
    const path=test.network_path
    if(urls.some(url=>!url)||!path?.node_server_ip||['unknown','unverified'].includes(path.node_server_ip)||sampleFor(test,target).length!==plan.count)return
    return JSON.stringify([readerIdentity(test),test.node_type,test.source,cond.key,urls,path.node_server_ip,path.node_server_port,plan.target,plan.count,plan.timeout])
  })
  if(keys.every(k=>k&&k===keys[0]))return keys[0]
}
export function comparableSite(a:TrendPoint,b:TrendPoint,target:string) {
  const condition=siteCondition(a,target)
  return !!condition&&condition===siteCondition(b,target)
}
export function previousRound(points:TrendPoint[],a:TrendPoint|undefined,targets:string[]) {
  if(!a)return
  const measured=targets.filter(id=>latencySiteSamples(a,id).length)
  if(!measured.length)return
  for(let i=points.length-1;i>=0;i--){
    const b=points[i]
    if(Date.parse(b.time)<Date.parse(a.time)&&measured.every(id=>comparableSite(a,b,id)))return b
  }
}
export function siteComparison(a:TrendPoint|undefined,b:TrendPoint|undefined,target:string) {
  if(!a||!b)return {value:'—',reason:''}
  const av=siteObservation(a,target),bv=siteObservation(b,target)
  let reason=''
  if(av.value===null||bv.value===null)reason='缺少站点实值'
  else if(av.basis!==bv.basis)reason='取值口径不同'
  else {
    const left=siteCondition(a,target),right=siteCondition(b,target)
    if((a.source&&b.source&&a.source!==b.source)||a.oldConfig||b.oldConfig)reason='来源或配置不可比'
    else if(!left||!right){
      const missingIP=[a,b].some(p=>p.latencyTests?.some(t=>sampleFor(t,target).length&&(!t.network_path?.node_server_ip||['unknown','unverified'].includes(t.network_path.node_server_ip))))
      reason=missingIP?'条件证据不足 · 实际连接 IP 未确认':'条件证据不足 · 方法、路径或采样计划未确认'
    }else if(left!==right)reason='条件不同 · 路径、配置或采样计划不一致'
  }
  if(reason)return {value:'不可比',reason}
  const diff=Math.round(av.value!-bv.value!)
  return {value:(diff>0?'+':'')+diff+' ms',reason:''}
}
export function siteDifference(a:TrendPoint|undefined,b:TrendPoint|undefined,target:string) {
  return siteComparison(a,b,target).value
}
export function roundMethods(point:TrendPoint) {
  const methods=new Set(point.latencyTests?.map(t=>[t.method||'方法未知','v'+(t.method_version??'?'),t.network_path?.interface||'路径未知'].join(' ')))
  const sites=new Set(point.sampleGroups?.map(g=>latencyTargetId(g.target)||g.name))
  if(!methods.size)methods.add('方法未知')
  return [...methods].join(' / ')+(methods.size?' · ':'')+([...sites].join('、')||'目标未知')
}
