import {downloadTone, type NodeOption} from '../../domain'
import {exitLanding} from '../../exitLanding'
import {attemptObservedAt, downloadEvidence, latestServices, qualityMatchesGate, type QualityEvidence} from '../../nodeQuality'
import {unlockResult} from '../../unlock'
import {serviceIsProfile} from '../../sharedResults'
import {latencySampleState} from '../../presentation'

export const businesses = {latency:'延迟',download:'下载',service:'解锁',exit:'出口'} as const
export const segmentLabels = {good:'正常',warn:'有异常',bad:'明确失败',empty:'未测／未知',unread:'尚未读全'} as const
export type Business=keyof typeof businesses
export type Segment=keyof typeof segmentLabels
export interface ScopeReading {segment:Segment;at:string}

export function scopeReading(node:NodeOption,business:Business,e?:QualityEvidence):ScopeReading {
  const kind=business==='exit'?'service':business
  if(!e?.reads[kind]?.complete)return {segment:'unread',at:''}
  if(business==='latency'){
    const latest=e.tests.reduce<(typeof e.tests)[number]|undefined>((a,b)=>!a||Date.parse(b.finished_at)>Date.parse(a.finished_at)?b:a,undefined)
    const at=latest?.finished_at||''
    const samples=latest?.samples?.filter(s=>latencySampleState(s).tone!=='empty')||[]
    if(!samples.length)return {segment:'empty',at}
    if(samples.every(s=>!s.success))return {segment:'bad',at}
    const issue=qualityMatchesGate(e,undefined,'latency_issue',e.until)
    return {segment:issue||latest?.persistence_state==='failed'?'warn':'good',at}
  }
  if(business==='download'){
    const {latest}=downloadEvidence(e.downloads)
    return latest?{segment:downloadTone(latest),at:attemptObservedAt(latest)}:{segment:'empty',at:''}
  }
  const records=latestServices(e.services).filter(a=>Boolean(serviceIsProfile(a))===(business==='exit'))
  const at=records.length?attemptObservedAt(records[0]):''
  if(business==='exit'){
    const landing=exitLanding(node,records)
    const segment=landing.purity.tone!=='empty'?landing.purity.tone:landing.tone
    return {segment:segment==='good'||segment==='warn'||segment==='bad'?segment:'empty',at}
  }
  const conclusions=records.map(a=>unlockResult(a))
  if(!conclusions.length||conclusions.every(r=>r.state==='unknown'&&r.tone==='empty'))return {segment:'empty',at}
  if(conclusions.every(r=>r.state==='available'))return {segment:'good',at}
  if(conclusions.every(r=>r.state==='unavailable'&&r.tone==='bad'))return {segment:'bad',at}
  return {segment:'warn',at}
}
