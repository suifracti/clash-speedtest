import {date,downloadReading,downloadTarget,type Attempt,type MeasurementRound,type NodeOption} from '../../domain'
import {attemptObservedAt} from '../../nodeQuality'
import {attemptStatus,durableRoundPoints,triggerLabel} from '../../measurementRounds'
import {downloadGroup,serviceIsProfile} from '../../sharedResults'
import {readerIdentity} from './observationReading'
import type {TrendPoint} from '../../presentation'

export type AttemptBusiness='download'|'service'|'exit'
export interface AttemptRound {
  id:string
  linked:boolean
  partial?:boolean
  time:string
  trigger:Attempt['trigger_type']
  attempts:Attempt[]
}
export interface AttemptReading {
  a?:AttemptRound
  b?:AttemptRound|null
  pairA?:string
  pairB?:string
  focus?:{attempt:Attempt;round:AttemptRound}
}

// Unlinked legacy attempts stay independent, even at the same timestamp.
// Link skipped/planned items only when the saved round names the exact node.
export function attemptRounds(node:NodeOption,kind:AttemptBusiness,records:Attempt[],rounds:MeasurementRound[]):AttemptRound[]{
  const project=kind==='exit'?'service':kind
  const identity=readerIdentity(node)
  const forNode=rounds.map(r=>({...r,items:r.items.filter(i=>readerIdentity(i)===identity)}))
  const groups=new Map<string,AttemptRound>(),linked=new Map<string,string>()
  function add(a:Attempt,id:string,roundID:string|undefined,trigger:Attempt['trigger_type']){
    if(readerIdentity(a)!==identity||(kind==='exit'&&!serviceIsProfile(a))||(kind==='service'&&!unlockObservation(a)))return
    const time=attemptObservedAt(a)
    let group=groups.get(id)
    if(!group){group={id,linked:!!roundID,time,trigger,attempts:[]};groups.set(id,group)}
    if(time&&(!group.time||Date.parse(time)>Date.parse(group.time)))group.time=time
    const index=group.attempts.findIndex(t=>t.attempt_id===a.attempt_id)
    if(index>=0)group.attempts[index]=a
    else group.attempts.push(a)
  }
  for(const p of durableRoundPoints(forNode,project,'all')){
    for(const a of p.attempts||[]){linked.set(a.attempt_id,p.id);add(a,'round:'+p.id,p.id,p.trigger)}
  }
  for(const a of records){
    const id=a.round_id||linked.get(a.attempt_id)
    add(a,id?'round:'+id:'attempt:'+a.attempt_id,id,a.trigger_type)
  }
  return [...groups.values()].sort((a,b)=>Date.parse(b.time)-Date.parse(a.time)||b.id.localeCompare(a.id))
}

export const roundCaption=(r:AttemptRound)=>[date(r.time),triggerLabel(r.trigger),r.partial?'轮内单项 · 整轮尚未读全':r.linked?'整轮 '+r.attempts.length+' 项':'独立记录'].join(' · ')
export const unlockObservation=(a:Attempt)=>!serviceIsProfile(a)||['google_region','cloudflare_challenge','cloudflare_trace'].includes(serviceID(a))
export const serviceID=(a:Attempt)=>a.service_id||a.rule.service_id||''
export function observedPoint(a:Attempt,round:AttemptRound,project:AttemptBusiness):TrendPoint {
  return {id:round.linked?round.id.slice(6):a.attempt_id,time:attemptObservedAt(a),trigger:round.trigger as TrendPoint['trigger'],source:'manual',value:null,tone:'empty',description:attemptStatus(a,project==='download'),attempts:[a]}
}

export function downloadComparison(a?:Attempt,b?:Attempt){
  if(!a||!b)return {value:'—',reason:'请选择两次下载记录'}
  if(a.rule.rule_version===3||b.rule.rule_version===3)return {value:'不可比',reason:'v3 未记录连接与正文预算口径'}
  const left=downloadGroup(a),right=downloadGroup(b),x=downloadReading(a),y=downloadReading(b)
  if(!x||!y)return {value:'不可比',reason:'至少一次没有有效速度'}
  const knownPath=(t:Attempt)=>[t.node_type,t.source,t.rule.method,t.rule.network_path_method,t.rule.physical_interface,t.rule.dns_mode,t.result?.network_path?.address_family,t.result?.network_path?.address_source].every(v=>!!v&&!['unknown','unverified'].includes(v))
  if(!knownPath(a)||!knownPath(b)||!left.comparable||!right.comparable||!a.source||!b.source||!downloadTarget(a)||!downloadTarget(b)||a.persistence_state!=='saved'||b.persistence_state!=='saved')return {value:'不可比',reason:'保存、方法、预算或实际路径证据不足'}
  if(readerIdentity(a)!==readerIdentity(b)||a.source!==b.source||left.key!==right.key||x.label!==y.label)return {value:'不可比',reason:'来源、配置、预算、实际路径或取值口径不同'}
  const diff=x.value-y.value
  return {value:(diff>0?'+':'')+diff.toFixed(2)+' MiB/s',reason:''}
}

// Service rounds can be aligned automatically only when every recorded rule
// and verified observed path matches; selected rounds can always be read.
function serviceConditions(a:Attempt){
  if(!a.source||!a.rule.rule_version||!a.rule.method||!a.rule.target_url||!a.rule.success_criterion||a.persistence_state!=='saved')return
  const raw=a.result?.network_path||a.result?.details?.network_path
  try{
    const path=typeof raw==='string'?JSON.parse(raw):raw
    if(path?.socket_bind_verified!==true||path.dns_bind_verified!==true||[path.method,path.interface,path.dns_mode,path.address_family,path.address_source].some(v=>!v||v==='unknown'||v==='unverified'))return
    const rule=a.rule as Record<string,unknown>
    return JSON.stringify([readerIdentity(a),serviceID(a),a.source,...['rule_version','target_url','method','success_criterion','redirect_policy','timeout_seconds','drift_samples','maximum_body_bytes','accept','api_version_header','result_kind','region'].map(k=>rule[k]),path.method,path.interface,path.dns_mode,path.address_family,path.address_source])
  }catch{return}
}
export function sameServiceRound(a:AttemptRound,b:AttemptRound){
  const left=a.attempts.map(serviceConditions).sort(),right=b.attempts.map(serviceConditions).sort()
  return left.length>0&&left.length===right.length&&left.every((key,i)=>!!key&&key===right[i])
}
export function selectedAttempt(round:AttemptRound|undefined,id:string|undefined){
  return id?round?.attempts.find(a=>a.attempt_id===id):round?.attempts.length===1?round.attempts[0]:undefined
}
