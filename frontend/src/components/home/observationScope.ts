import {downloadTone, type Attempt, type NodeScope, type NodeOption} from '../../domain'
import {exitLanding} from '../../exitLanding'
import {attemptObservedAt, latestServices, latencySummaryHasIssue} from '../../nodeQuality'
import {unlockResult} from '../../unlock'
import {serviceIsProfile} from '../../sharedResults'
import {latencySampleState} from '../../presentation'

export const businesses = {latency:'延迟',download:'下载',service:'解锁',exit:'出口'} as const
export const segmentLabels = {good:'正常',warn:'有异常',bad:'明确失败',empty:'未测／未知',unread:'尚未读全'} as const
export type Business=keyof typeof businesses
export type Segment=keyof typeof segmentLabels
export interface ScopeReading {segment:Segment;at:string}

export interface ObservationRow extends NodeScope {
  latency?:{finished_at:string;median_ms:number|null;failures?:string[];notes?:string[]}
  attempts?:Omit<Attempt,keyof NodeScope>[]
}

export function scopeReading(node:NodeOption,business:Business,row:ObservationRow):ScopeReading {
  if(business==='latency'){
    const latest=row.latency,at=latest?.finished_at||''
    if(!latest)return {segment:'empty',at}
    const failures=latest.failures||[]
    if(latest.median_ms===null){
      const measured=failures.some(error=>latencySampleState({success:false,error}).tone!=='empty')
      return {segment:measured?'bad':'empty',at}
    }
    return {segment:latencySummaryHasIssue(latest.median_ms,failures,latest.notes||[])?'warn':'good',at}
  }
  const attempts=(row.attempts||[]).map(a=>({...node,...a}))
  if(business==='download'){
    const latest=attempts[0]
    return latest?{segment:downloadTone(latest),at:attemptObservedAt(latest)}:{segment:'empty',at:''}
  }
  const records=latestServices(attempts).filter(a=>Boolean(serviceIsProfile(a))===(business==='exit'))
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
