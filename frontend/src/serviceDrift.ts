import type {Attempt} from './domain'

type SampleStatus='passed'|'blocked'|'failed'|'unknown'
type DriftState='true'|'false'|'unknown'
export interface ServiceSampleRecord {
 index:number
 outcome:string
 status:SampleStatus
 region?:string
 google_region?:string
 cf_country?:string
 cf_colo?:string
 ip?:string
 ttfb_ms?:number
 duration_ms?:number
 http_status?:number
 reason?:string
}
export interface ServiceDriftSummary {
 planned?:number
 completed?:number
 passed?:number
 counts:ServiceSampleCounts
 records:ServiceSampleRecord[]|null
 ipDrift:DriftState
 regionDrift:DriftState
 flapping:boolean
 observedIPs:string[]
 observedRegions:string[]
 observedColos:string[]
 observedOutcomes:string[]
 business:string
 observation:string
}

interface ServiceSampleCounts {
 planned?:number
 completed?:number
 passed?:number
 passedOverCompleted?:string
 completedOverPlanned?:string
 conflicting:boolean
}

export const singleServiceSample='单次 · 未查漂移'
const string=(v:unknown)=>typeof v==='string'?v.trim():''
function integer(v:unknown){
 if(typeof v!=='number'&&(typeof v!=='string'||!/^\d+$/.test(v.trim())))return undefined
 const n=Number(v)
 return Number.isSafeInteger(n)&&n>=0?n:undefined
}
const count=(v:unknown)=>{const n=integer(v);return n!==undefined&&n<=10?n:undefined}
const knownCounts=(...values:(number|undefined)[])=>[...new Set(values.filter((v):v is number=>v!==undefined))]
const ratio=(n?:number,d?:number)=>n!==undefined&&d!==undefined&&d>0&&n<=d?`${n}/${d}`:undefined
function list(v:unknown){
 if(string(v).startsWith('[')){
  try{v=JSON.parse(string(v))}catch{return []}
 }
 return [...new Set((Array.isArray(v)?v:string(v).split(/[,，]/)).map(string).filter(Boolean))]
}
const flag=(v:unknown):DriftState=>v===true||v==='true'?'true':v===false||v==='false'?'false':'unknown'
const statuses=new Set<SampleStatus>(['passed','blocked','failed','unknown'])
function sampleRecordArray(raw:unknown):unknown[]|null{
 let value:unknown=raw
 try{if(typeof value==='string')value=JSON.parse(value)}catch{return null}
 return Array.isArray(value)&&value.length<=10?value:null
}
function readSampleRecords(value:unknown[]|null):ServiceSampleRecord[]|null{
 if(!value)return null
 const seen=new Set<number>(),records:ServiceSampleRecord[]=[]
 for(const entry of value){
  if(!entry||typeof entry!=='object')continue
  const row=entry as Record<string,unknown>
  const index=count(row.index),outcome=string(row.outcome),status=row.status as SampleStatus
  if(!index||seen.has(index)||!outcome||!statuses.has(status))continue
  seen.add(index)
  records.push({index,outcome,status,region:string(row.region),google_region:string(row.google_region),
   cf_country:string(row.cf_country),cf_colo:string(row.cf_colo),ip:string(row.ip),
   ttfb_ms:integer(row.ttfb_ms),duration_ms:integer(row.duration_ms),http_status:integer(row.http_status),reason:string(row.reason)})
 }
 return value.length&&!records.length?null:records.sort((a,b)=>a.index-b.index)
}
export const serviceSampleRecords=(raw:unknown)=>readSampleRecords(sampleRecordArray(raw))

export function serviceDriftSummary(attempt?:Attempt,serviceId?:string):ServiceDriftSummary|undefined{
 if(!attempt?.result)return undefined
 const r=attempt.result,d=r.details||{},id=attempt.service_id||attempt.rule.service_id||serviceId
 const storedRecords=sampleRecordArray(d.sample_records),records=readSampleRecords(storedRecords)
 const plans=knownCounts(count(d.drift_samples_planned),count(d.sample_planned),count(d.drift_samples),count(attempt.rule.drift_samples))
 const recordedCompleted=count(d.drift_samples_completed),legacyTotal=count(d.sample_total),recordedPassed=count(d.sample_success)
 const completions=knownCounts(recordedCompleted,legacyTotal,records?.length)
 const passes=knownCounts(recordedPassed,records?.filter(s=>s.status==='passed').length)
 // Keep legacy classification inputs. Display ratios require a real plan and/or actual count.
 const planned=plans[0]??(records?.length?records.at(-1)?.index:legacyTotal)
 const completed=completions[0],passed=passes[0]
 const partialRecords=!!storedRecords&&(!records||storedRecords.length!==records.length||records.some((s,i)=>s.index!==i+1))
 const displayPlanned=plans.length===1&&plans[0]>0?plans[0]:undefined
 const displayCompleted=completions.length===1?(partialRecords?recordedCompleted??legacyTotal:completed):undefined
 const displayPassed=passes.length===1?(partialRecords?recordedPassed:passed):undefined
 const failed=count(d.sample_failure)??0
 const knownOutcomes=(displayPassed??0)+failed
 const conflicting=plans.length>1||plans[0]===0||completions.length>1||passes.length>1||partialRecords
  ||(displayCompleted!==undefined&&displayPlanned!==undefined&&displayCompleted>displayPlanned)
  ||(displayCompleted!==undefined&&knownOutcomes>displayCompleted)||(displayPlanned!==undefined&&knownOutcomes>displayPlanned)
  ||(displayPlanned!==undefined&&(records?.at(-1)?.index??0)>displayPlanned)
 const sampleCounts:ServiceSampleCounts={planned:displayPlanned,completed:displayCompleted,passed:displayPassed,conflicting,
  passedOverCompleted:conflicting?undefined:ratio(displayPassed,displayCompleted),
  completedOverPlanned:conflicting?undefined:ratio(displayCompleted,displayPlanned)}
 const ipDrift=flag(d.ip_drift_detected),regionDrift=flag(d.region_drift_detected)
 const flapping=r.outcome==='flapping'||flag(d.flapping_detected)==='true'
 const observedIPs=list(d.observed_ips),observedRegions=list(d.observed_regions),observedColos=list(d.observed_colos)
 const ag=id==='antigravity',multi=(planned??0)>1
 const blockedRegions=list(d.blocked_regions)
 const regionRejected=records?.filter(s=>s.outcome==='region_blocked')??[]
 const outcomes=list(d.observed_outcomes)
 const rejected=records!==null?regionRejected.length:(outcomes.length===1&&outcomes[0]==='region_blocked'?count(d.sample_failure):undefined)
 const rejectedRegions=blockedRegions.length?blockedRegions:[...new Set(regionRejected.map(s=>ag?s.google_region:s.region).filter(Boolean))]
 const counts:string[]=[]
 if(sampleCounts.passedOverCompleted)counts.push(`${sampleCounts.passedOverCompleted} 次通过`)
 else if(displayPassed!==undefined)counts.push(`已记录通过 ${displayPassed} 次`)
 if(rejected)counts.push(`${rejected} 次地区受限${rejectedRegions.length?` (${rejectedRegions.join(', ')})`:''}`)
 else if(records===null&&(r.outcome==='region_blocked'||blockedRegions.length))counts.push(`已记录地区受限${blockedRegions.length?` (${blockedRegions.join(', ')})`:''}`)
 if(failed>(rejected||0))counts.push(`${failed-(rejected||0)} 次判据未通过`)
 if(flapping)counts.push('业务结论摇摆')
 if(sampleCounts.completedOverPlanned)counts.push(`实际采样 ${sampleCounts.completedOverPlanned} 次`)
 else{
  if(displayCompleted!==undefined)counts.push(`实际采样 ${displayCompleted} 次`)
  if(displayPlanned!==undefined)counts.push(`计划采样 ${displayPlanned} 次`)
 }
 if(conflicting)counts.push('采样计数不一致')
 if(multi&&r.outcome==='rate_limited')counts.push('限流提前停止')
 const regionLabel=ag||id==='google_region'?'Google 地区':attempt.rule.result_kind==='exit_profile'||attempt.rule.result_kind==='ip_quality'?'探针地区':'服务地区'
 const observations:string[]=[]
 if(observedRegions.length)observations.push(`${regionLabel}：${observedRegions.join(', ')}${regionDrift==='true'?'（地区漂移）':''}`)
 else if(ag&&string(d.google_region))observations.push(`Google 判定 ${string(d.google_region)}`)
 if(regionDrift==='true'&&!observedRegions.length)observations.push('地区漂移')
 if(observedIPs.length)observations.push(`${ag?'CF 观察':'观察到'} ${observedIPs.length} 个出口 IP${ipDrift==='true'?'（IP 漂移）':''}${ag?'（不代表 Google）':''}`)
 else if(ipDrift==='true')observations.push(ag?'CF 观察到 IP 漂移（不代表 Google）':'IP 漂移')
 else if(ag&&[d.cf_country||d.country_code,d.cf_colo||d.cloudflare_colo,d.ip].some(v=>string(v)))observations.push(`CF 观察 ${[d.cf_country||d.country_code,d.cf_colo||d.cloudflare_colo,d.ip].map(string).filter(Boolean).join(' · ')}（不代表 Google）`)
 if(observedColos.length)observations.push(`边缘机房 ${observedColos.join(', ')}`)
 const blockedIPs=list(d.blocked_ips)
 if(blockedIPs.length)observations.push(`${ag?'地区受限样本的 CF 观察 IP（不代表 Google）':'受限样本的观察 IP'}：${blockedIPs.join(', ')}`)
 if(multi&&!observations.length&&ipDrift==='unknown'&&regionDrift==='unknown')observations.push('出口 IP 与地区漂移未确认')
 return {planned,completed,passed,counts:sampleCounts,records,ipDrift,regionDrift,flapping,observedIPs,observedRegions,observedColos,observedOutcomes:outcomes,
  business:multi||flapping||conflicting?counts.join(' · '):planned===1?singleServiceSample:'',observation:observations.join(' · ')}
}

export function serviceSampleConclusion(sample:ServiceSampleRecord){
 const specific:Record<string,string>={region_blocked:'地区受限',region_limited:'地区受限',rate_limited:'限流',
  verification_required:'需人机验证',challenge:'验证拦截',service_rejected:'服务拒绝',timed_out:'超时',
  transport_error:'传输失败',cancelled:'已取消',not_executed:'未执行',credentials_required:'需要凭据',auth_failed:'凭据失效'}
 return specific[sample.outcome]||({passed:'通过',blocked:'判据未通过',failed:'请求失败',unknown:'结论未确认'})[sample.status]
}

export function exitIPDriftLabel(attempt?:Attempt){
 const d=attempt?.result?.details
 if(!d||flag(d.ip_drift_detected)!=='true')return ''
 const observed=list(d.observed_ips)
 return observed.length>1?`IP 漂移 (${observed.length})`:'IP 漂移'
}
