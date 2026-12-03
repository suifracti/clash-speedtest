import {date, outcomeLabel, type Attempt, type ServiceRule} from './domain'
import {attemptObservedAt} from './nodeQuality'
import {serviceAvailability, servicePassed} from './sharedResults'
import {serviceDriftSummary, serviceSampleConclusion} from './serviceDrift'

type Verdict = 'pass' | 'rejected' | 'unconfirmed' | 'unmeasured'
export interface AiRound {
 verdict:Verdict
 samples:number
 detailed:boolean
 unresolved:string[]
 label:string
 google:string[]
 cfCountries:string[]
 ips:string[]
 regionDrift:boolean
 ipDrift:boolean
 googleObservations:number
 ipObservations:number
}

const passes = new Set(['matched', 'unlocked'])
const refusals = new Set(['region_blocked', 'region_limited', 'service_rejected', 'banned', 'challenge'])
const unmeasured = new Set(['cancelled','user_cancelled','not_executed','skipped_config','interrupted','credentials_required','running','queued'])
const regionCode = (v:unknown) => typeof v==='string' && /^[A-Z]{2}$/.test(v) && !['XX','ZZ'].includes(v) ? v : ''

export function aiRound(a:Attempt, rule:ServiceRule):AiRound {
 const d=a.result?.details||{}, outcome=a.result?.outcome||a.execution_state
 const summary=serviceDriftSummary(a), records=summary?.records
 const ag=rule.service_id==='antigravity'
 const kind=a.rule.result_kind||rule.result_kind
 const entryOnly=['web_access','endpoint_reachability'].includes(kind) || rule.service_id==='grok_web'
 const samplePass=(o:string)=>ag?o==='matched':passes.has(o) || entryOnly && o==='reachable'
 const planned=summary?.planned
 const completed=records?.length??summary?.completed
 const passed=records?.filter(s=>s.status==='passed' && samplePass(s.outcome)).length??summary?.passed
 const conflictingCounts=!!records && (completed!==summary?.completed || passed!==summary?.passed)
 const skipped=unmeasured.has(a.execution_state)||unmeasured.has(outcome)||d.execution_status==='not_executed'
 const validRecords=records?.every((s,i)=>s.index===i+1 && s.status==='passed' && samplePass(s.outcome))
 const observed=summary?.observedOutcomes||[]
 const complete=!conflictingCounts && observed.every(samplePass) && (d.sample_records===undefined || (!!records?.length && validRecords && records.length===planned))
  && (planned===undefined || (planned>0 && (completed===undefined || completed===planned)))
  && (passed===undefined || passed>0 && passed===(completed??planned??passed))
  && !(Number(d.sample_failure)>0 || summary?.flapping)
 const pass=!entryOnly && !skipped && servicePassed(a) && samplePass(outcome) && complete
 const rejected=records?.some(s=>refusals.has(s.outcome) || s.status==='blocked' && ['criteria_mismatch','http_rejected'].includes(s.outcome))
  || observed.some(o=>refusals.has(o)) || serviceAvailability(a)===0 || (d.sample_semantics_version==='2' && Number(d.sample_failure)>0)
 const verdict:Verdict=skipped?'unmeasured':pass?'pass':rejected?'rejected':'unconfirmed'
 const samples=pass?(passed??(planned===1?1:0)):0
 const parts:string[]=[]
 if(pass){
  const criterion=ag && ((a.rule.rule_version??0)>=6 || d.reply_preview)?'模型回答判据通过':
   kind==='unlock'?'网页解锁规则通过':'规则通过'
  parts.push(criterion)
 }else if(skipped)parts.push(outcomeLabel(unmeasured.has(a.execution_state)?a.execution_state:outcome))
 else if(!a.result)parts.push('未取得业务结果')
 else if(outcome==='reachable'||entryOnly && passes.has(outcome))parts.push('网页入口可达，模型调用待确认')
 else if(summary?.flapping && rejected)parts.push('业务结论摇摆')
 else if(outcome==='flapping')parts.push('混合记录，业务结论待确认')
 else if(!samplePass(outcome))parts.push(outcomeLabel(outcome))
 else parts.push('业务证据不完整')
 const counts=summary?.counts,label=entryOnly?'次入口判据通过':'次通过'
 if(!conflictingCounts&&passed===counts?.passed&&counts?.passedOverCompleted)parts.push(`${counts.passedOverCompleted} ${label}`)
 else if(!conflictingCounts&&passed!==undefined&&passed===counts?.passed)parts.push(`已记录 ${passed} ${label}`)
 if(conflictingCounts)parts.push('逐次记录与汇总计数不一致')
 else if(counts?.conflicting)parts.push('采样计数不一致')
 if(records?.length){
  const reasons=new Map<string,number>()
  for(const s of records){
   if(s.status==='passed' && samplePass(s.outcome))continue
   const label=serviceSampleConclusion(s)
   reasons.set(label,(reasons.get(label)||0)+1)
  }
  for(const [label,n] of reasons)parts.push(`${label} ${n} 次`)
 }else{
  if(d.first_unconfirmed_outcome)parts.push(outcomeLabel(String(d.first_unconfirmed_outcome)))
  const observedIssues=observed.filter(o=>!samplePass(o) && o!==outcome && o!==d.first_unconfirmed_outcome)
  if(observedIssues.length)parts.push(`已记录${observedIssues.map(outcomeLabel).join('、')}`)
  if(a.result && (!planned||planned>1))parts.push('仅有汇总记录')
 }
 if(planned===1)parts.push('单次采样')
 if(counts?.completedOverPlanned&&counts.completed!==counts.planned)parts.push(`已采 ${counts.completedOverPlanned}`)
 const google=ag?[...new Set([...(summary?.observedRegions||[]),...(records||[]).map(s=>s.google_region),d.google_region].map(regionCode).filter(Boolean))]:[]
 const cfCountries=ag?[...new Set([...(records||[]).map(s=>s.cf_country),d.cf_country||d.country_code].map(regionCode).filter(Boolean))]:[]
 const ips=ag?[...new Set([...(summary?.observedIPs||[]),...(records||[]).map(s=>s.ip),d.ip].filter((v):v is string=>typeof v==='string' && !!v.trim()))]:[]
 const outcomes=new Set([outcome,...observed,String(d.first_unconfirmed_outcome||''),...(records||[]).map(s=>s.outcome)])
 const unresolved=['timed_out','rate_limited','transport_error','not_executed','cancelled'].filter(o=>outcomes.has(o))
 // Summary fields can repeat observations already stored on individual samples.
 const googleObservations=Math.max(google.length, records?.filter(s=>regionCode(s.google_region)).length??0, summary?.regionDrift==='false'?2:0)
 const ipObservations=Math.max(ips.length, records?.filter(s=>s.ip?.trim()).length??0, summary?.ipDrift==='false'?2:0)
 return {verdict,samples,detailed:!!records?.length,unresolved,label:parts.join(' · '),google,cfCountries,ips,googleObservations,ipObservations,
  regionDrift:ag && summary?.regionDrift==='true',ipDrift:ag && summary?.ipDrift==='true'}
}

const known=(v:unknown):v is string=>typeof v==='string' && !!v.trim() && !/^(unknown|unverified|unobserved|legacy)$/i.test(v.trim())

function crossSampleCondition(a:Attempt, rule:ServiceRule){
 const r:Attempt['rule']&{redirect_policy?:string;maximum_body_bytes?:number;accept?:string;api_version_header?:string;region?:string}=a.rule
 const {rule_version:currentVersion}=rule as ServiceRule&{rule_version?:number}
 const version=r.rule_version
 if(r.service_id!==rule.service_id || version===undefined || !Number.isInteger(version) || version<1 ||
    (currentVersion!==undefined && version!==currentVersion) ||
    !known(r.method) || !known(r.target_url) || !known(r.success_criterion) || r.result_kind!==rule.result_kind)return
 const raw=a.result?.network_path??a.result?.details?.network_path
 let path:unknown
 try{path=typeof raw==='string'?JSON.parse(raw):raw}catch{return}
 if(!path || typeof path!=='object' || Array.isArray(path))return
 const p=path as Record<string,unknown>
 const literal=p.dns_mode==='node_literal_no_dns' && p.address_source==='literal_ip'
 if(!known(p.method) || !known(p.interface) || !known(p.dns_mode) || !known(p.address_source) ||
    !known(p.address_family) || !/^ipv[46]$/i.test(p.address_family) || p.socket_bind_verified!==true ||
    (literal?p.dns_bind_verified!==false:p.dns_bind_verified!==true))return
 // Match frozen business semantics and observed routing, not the sampling plan.
 // The workbench scales the round timeout with the sample count.
 return JSON.stringify([r.service_id,r.rule_version,r.method,r.target_url,r.success_criterion,r.result_kind,
  r.redirect_policy,r.maximum_body_bytes,r.accept,r.api_version_header,r.region,
  p.method,p.interface,p.interface_index,p.dns_mode,p.address_family.toLowerCase(),p.address_source])
}

function documentedRefusal(a:Attempt){
 const result=a.result
 if(!result || unmeasured.has(a.execution_state) || unmeasured.has(result.outcome) || result.details?.execution_status==='not_executed')return
 const summary=serviceDriftSummary(a), details=result.details
 const namedRefusal=(outcome:string)=>refusals.has(outcome)||outcome==='originals_only'
 const businessStatus=(status?:number)=>status!==429 && status!==401
 if(details?.sample_records!==undefined){
  const records=summary?.records||[]
  const rejected=records.filter(s=>s.status==='blocked' && businessStatus(s.http_status) && (namedRefusal(s.outcome) ||
   s.outcome==='http_rejected' && s.http_status!==undefined && s.http_status>=400 && s.http_status<500 ||
   s.outcome==='criteria_mismatch' && s.http_status!==undefined))
  if(rejected.length){
   const passed=records.filter(s=>s.status==='passed' && s.outcome==='matched').length
   const reasons=[...new Set(rejected.map(serviceSampleConclusion))].join('、')
   return {swing:passed>0,detail:`${rejected.length} 次明确拒绝（${reasons}）`}
  }
  return
 }
 // Do not infer denial from legacy failure totals or from a flapping flag alone.
 const explicitAggregate=details?.sample_semantics_version==='2' && Number(details.sample_failure)>0 &&
  summary?.observedOutcomes.some(namedRefusal)
 if(explicitAggregate || businessStatus(result.http_status) && (namedRefusal(result.outcome) ||
    ['http_rejected','criteria_mismatch'].includes(result.outcome) && serviceAvailability(a)===0)){
  return {swing:!!explicitAggregate && !!summary?.observedOutcomes.includes('matched'),
   detail:explicitAggregate?summary!.observedOutcomes.filter(namedRefusal).map(outcomeLabel).join('、'):outcomeLabel(result.outcome)}
 }
}

interface RecentRisk {rank:1|2;label:string}

// This is a separate signal on the already loaded recent history. Do not widen
// the strict same-condition history, or borrow observations from an old scope.
export function antigravityRecentRisk(latest:Attempt, current:Attempt[], rule:ServiceRule):RecentRisk|undefined{
 if(rule.service_id!=='antigravity' || ![latest.profile_id,latest.node_key,latest.node_identity_key,latest.config_revision_key].every(known))return
 const condition=crossSampleCondition(latest,rule)
 if(!condition)return
 const rows=[...new Map(current.map(a=>[a.attempt_id,a])).values()].flatMap(a=>{
  const at=attemptObservedAt(a)
  return at && crossSampleCondition(a,rule)===condition ? [{a,at,time:Date.parse(at)}] : []
 })
 const rejected=rows.flatMap(row=>{
  const refusal=documentedRefusal(row.a)
  return refusal?[{...row,...refusal}]:[]
 })
 if(!rejected.length)return
 const last=rejected.reduce((a,b)=>b.time>a.time?b:a)
 const swings=rejected.filter(row=>row.swing).length
 let passesAfter=0
 for(const {a,time} of rows){
  if(time<=last.time)continue
  const round=aiRound(a,rule)
  // Modern explicit 1/1 checks have a single-result summary, not sample_records.
  const d=a.result?.details
  const single=round.samples===1 && d?.sample_semantics_version==='2' && d.sample_completion==='complete'
  if(round.verdict==='pass' && (round.detailed || single))passesAfter+=round.samples
 }
 // One new pass keeps eligibility, but two actual observations are the minimum for repeated evidence.
 const repeated=passesAfter>=2
 const outcome=repeated?`拒绝后已确认 ${passesAfter} 次通过，保留历史风险`:
  passesAfter?`拒绝后仅确认 ${passesAfter} 次通过，风险待复核`:'拒绝后尚无可核实的通过，风险待复核'
 return {rank:repeated?1:2,label:`近期同规则、同实际路径有 ${rejected.length} 轮明确拒绝${swings?`（${swings} 轮业务摇摆）`:''}，最近 ${date(last.at)}（${last.detail}） · ${outcome}`}
}

export function aiHistory(rounds:AiRound[], latest:AiRound, rule:ServiceRule, recentRisk?:RecentRisk){
 const passed=rounds.filter(r=>r.verdict==='pass').length
 const rejected=rounds.filter(r=>r.verdict==='rejected').length
 const unknown=rounds.filter(r=>r.verdict==='unconfirmed').length
 const google=[...new Set(rounds.flatMap(r=>r.google))]
 const cfCountries=[...new Set(rounds.flatMap(r=>r.cfCountries))]
 const ips=new Set(rounds.flatMap(r=>r.ips))
 const regionDrift=google.length>1 || rounds.some(r=>r.regionDrift)
 const ipDrift=ips.size>1 || rounds.some(r=>r.ipDrift)
 const repeatedRegion=rule.service_id==='antigravity' && !regionDrift && rounds.reduce((n,r)=>n+r.googleObservations,0)>=2
 const repeatedIP=rule.service_id==='antigravity' && !ipDrift && rounds.reduce((n,r)=>n+r.ipObservations,0)>=2
 const summary=[rule.name,latest.label,`同条件 ${passed}/${rounds.length} 轮通过`]
 if(rejected && rounds.length>1)summary.push(`${rejected} 轮有明确拒绝`)
 if(unknown && rounds.length>1){
  const causes=[...new Set(rounds.filter(r=>r.verdict==='unconfirmed').flatMap(r=>r.unresolved))].map(outcomeLabel)
  summary.push(`${unknown} 轮未确认${causes.length?'（'+causes.join('、')+'）':''}`)
 }
 const skipped=rounds.length-passed-rejected-unknown
 if(skipped)summary.push(`${skipped} 轮未取得业务结论`)
 if(recentRisk)summary.push(recentRisk.label)
 if(rule.service_id==='antigravity'){
  summary.push(google.length?`Google 地区 ${google.join('、')}${regionDrift?'（漂移）':''}`:regionDrift?'Google 地区漂移':'Google 地区待确认')
  const cf=ipDrift?'CF 观察到出口 IP 漂移':ips.size?'CF 观察到 1 个出口 IP':'CF 出口 IP 待确认'
  summary.push(cf+(cfCountries.length?`（CF 地区 ${cfCountries.join('、')}）`:''))
 }
 // Fractions describe comparable rounds. Timeouts and quotas reduce coverage,
 // never the fraction of business verdicts that explicitly passed.
 return {passed,rejected,unknown,confirmedRate:passed/Math.max(1,passed+rejected),coverage:(passed+rejected)/Math.max(1,passed+rejected+unknown),
  samples:latest.samples,detailed:latest.detailed,latestIPs:latest.ips,regionDrift,ipDrift,repeatedRegion,repeatedIP,recentRisk,basis:summary.join(' · ')}
}
export type AiEvidence=ReturnType<typeof aiHistory>
