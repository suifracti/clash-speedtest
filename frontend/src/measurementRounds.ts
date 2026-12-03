import {bytes,date,downloadTarget,downloadSpeed,downloadTone,downloadOutcome,key,median,sampleFor,outcomeLabel,outcomeTone,stateLabel,type Attempt,type ManualRoundSummary,type MeasurementRound,type NodeOption,type Project} from './domain'
import {downloadGroup,servicePassed,serviceExecuted,serviceAvailability,serviceAvailabilitySummary,serviceIsProfile} from './sharedResults'
import {groupSamples,latencySampleState,type TrendPoint,type SamplePoint,type HealthTone} from './presentation'
import {unlockGroup} from './unlock'
import {serviceDriftSummary} from './serviceDrift'
export type Trigger='manual'|'scheduled'|'diagnostic'|'auto_pick'|'unknown'
export const triggerLabel=(trigger?:string)=>({manual:'手动',scheduled:'定时',diagnostic:'有限诊断',auto_pick:'自动精选',unknown:'来源未知'}[trigger||'unknown']||'来源未知')
export function manualRoundLabel(round:ManualRoundSummary){
 const ids=round.service_ids||[],profiles=ids.filter(id=>serviceIsProfile(undefined,id)).length
 const labels=[]
 if(round.latency_count)labels.push('延迟')
 if(round.download_count)labels.push('下载')
 if(profiles)labels.push('出口与信誉')
 if(round.service_count&&(!ids.length||profiles<ids.length))labels.push(ids.some(id=>unlockGroup(id)!=='legacy')?'解锁':'服务')
 if(labels.length>1)return `组合检测 · ${labels.join('、')}`
 if(labels[0]==='下载')return '下载测速'
 return labels[0]==='出口与信誉'?'出口与信誉':`${labels[0]||'手动'}检测`
}
export const manualRoundCount=(round:ManualRoundSummary)=>round.latency_count+round.download_count+round.service_count
export const manualRoundState=(state:string)=>state==='finished'?'已结束':stateLabel(state)
export function downloadCondition(a:Attempt){return JSON.stringify([downloadTarget(a),a.rule.method||'GET',a.rule.rule_version??'unknown',a.rule.mode??'fixed',a.rule.maximum_bytes??'unknown',a.rule.maximum_duration_ns??'unknown',a.rule.sample_every_bytes??'unknown',a.rule.sample_every_ns??'unknown',a.rule.network_path_method??'unverified',a.rule.physical_interface??'unknown',a.rule.dns_mode??'unknown',a.result?.network_path?.method??'unknown',a.result?.network_path?.interface??'unknown',a.result?.network_path?.dns_mode??'unknown',a.result?.network_path?.dns_bind_verified??'unknown',a.result?.network_path?.socket_bind_verified??'unknown',a.result?.network_path?.address_family??'unknown',a.result?.network_path?.address_source??'unknown',a.node_type??'unknown'])}
export function downloadConditionLabel(a:Attempt){
 const p=a.result?.network_path,method=p?.method||a.rule.network_path_method,physical=['physical_socket_v1','physical_socket_auto_family_v1'].includes(method||'')
 const path=physical?`${p?.interface||a.rule.physical_interface||'接口未知'} · ${p?.socket_bind_verified?'绑定已核验':'绑定未核验'}（实际流向未验证）`:'旧出口未验证'
 const duration=a.rule.maximum_duration_ns===undefined?'时限未知':a.rule.rule_version===4||a.rule.mode==='adaptive'?`建连与下载各最多 ${a.rule.maximum_duration_ns/1e9} 秒`:`${a.rule.maximum_duration_ns/1e9} 秒（旧规则）`
 const limit=a.rule.mode==='adaptive'?'速度稳定后结束':'上限 '+(a.rule.maximum_bytes===undefined?'未知':a.rule.maximum_bytes/1048576+' MiB')
 return `${downloadTarget(a)} · ${a.rule.method||'方法未知'} / v${a.rule.rule_version??'?'} · ${limit} · ${duration} · 出口 ${path} · ${p?.address_family||'地址族未知'} / ${p?.address_source||'地址来源未知'}`
}
export function attemptTone(a:Attempt):HealthTone {if(!a.result||!serviceExecuted(a)||a.result.details?.execution_status==='not_executed'||['not_executed','cancelled','interrupted'].includes(a.execution_state))return 'empty';const tone=outcomeTone(a.result.outcome);return tone==='good'&&a.persistence_state==='failed'?'warn':tone}
export function serviceConclusion(a:Attempt){
 const r=a.result;if(!r)return stateLabel(a.execution_state)
 if(a.execution_state==='not_executed'||r.details?.execution_status==='not_executed'||r.outcome==='not_executed')return '未执行'
 if(['cancelled','interrupted','not_executed'].includes(r.outcome))return outcomeLabel(r.outcome)
 if(r.outcome==='flapping'){
  const counts=serviceDriftSummary(a)?.counts
  const passed=counts?.passedOverCompleted?`${counts.passedOverCompleted} 通过`:counts?.passed!==undefined?`已记录通过 ${counts.passed} 次`:''
  if(serviceAvailability(a)===0)return `检测结论不一致（${[passed,'含有证据的判据失败'].filter(Boolean).join('，')}）`
  return `未确认（${['历史多次采样结论不一致','缺少明确判据证据',passed].filter(Boolean).join('，')}）`
 }
 if(r.outcome==='reachable')return 'HTTP 可达（业务／解锁未验证）'
 if(r.outcome==='matched'||r.outcome==='unlocked'){
  if(!servicePassed(a))return '未确认（部分采样未确认或未完成）'
  const counts=serviceDriftSummary(a)?.counts
  const consistent=counts?.passed===counts?.completed?counts?.passedOverCompleted:undefined
  if(r.outcome==='matched')return consistent?`探针规则通过（${consistent} 一致）`:'探针规则通过（仅此端点）'
  const group=unlockGroup(a.service_id||a.rule.service_id||'')
  const notes=[]
  if(consistent)notes.push(`${consistent} 一致`)
  if(a.rule.result_kind==='streaming_unlock'||group==='streaming'||group==='japan')notes.push('播放未验证')
  return notes.length?`解锁规则通过（${notes.join('，')}）`:'解锁规则通过'
 }
 if(r.outcome==='profiled')return '已获取端点画像'
 if(serviceAvailability(a)===0)return '判据未通过（'+outcomeLabel(r.outcome)+'）'
 return '未确认（'+outcomeLabel(r.outcome)+'）'
}
export function downloadNoDataReason(a?:Attempt){
 const r=a?.result
 if(r?.outcome==='local_path_unverified'){
  const phase=r.failure_phase||r.phase||''
  const label=({proxy_setup:'代理准备',proxy_connect_and_handshake:'代理建连／握手',proxy_handshake:'代理协议握手',connection:'建连',dns:'DNS 查询',tls:'TLS 握手',response_headers:'等待响应头',response_body:'读取响应体'} as Record<string,string>)[phase]
  if(label)return `${label}${r.error_class==='timeout'?'超时':'失败'} · 物理出口未确认`
 }
	if(r&&r.bytes_read>0&&['completed','byte_limit','time_limit'].includes(downloadOutcome(a)||'')&&downloadSpeed(a)===null)return '传输耗时未记录'
 if(!r||r.bytes_read>0||!['time_limit','timed_out'].includes(r.outcome))return ''
 if(r.end_reason==='idle_timeout')return '传输停滞 · 未读到下载数据'
 const phase=r.failure_phase||r.phase||''
 return /tls/i.test(phase)?'TLS 握手超时 · 未开始下载':/proxy|connect|dial|dns/i.test(phase)?'连接阶段超时 · 未开始下载':/header|request/i.test(phase)?'等待响应超时 · 未开始下载':'超时 · 未读到下载数据'
}
export function attemptStatus(a:Attempt,download=false){
 if(download&&['cancelled','cancelling','interrupted'].includes(a.execution_state))return stateLabel(a.execution_state)+(a.persistence_state==='failed'?' · 保存失败':'')
 const r=a.result;return `${a.execution_state==='not_executed'?'未执行':r?(!download?(serviceExecuted(a)?'已执行 · ':'')+serviceConclusion(a):download&&r.error_message?.includes('备用源')?r.error_message:download&&r.error_message==='测速源都限流'?'测速源都限流':download&&r.http_status===429?'测速源限流（429）':download&&downloadNoDataReason(a)?downloadNoDataReason(a):download&&a.rule.mode==='adaptive'&&['speed_stable','idle_timeout','source_exhausted','time_limit'].includes(r.end_reason||'')?outcomeLabel(r.end_reason):download&&r.outcome==='byte_limit'?'完成·'+bytes(r.bytes_read).replace('.0 MiB',' MiB'):download&&r.outcome==='time_limit'&&r.bytes_read>0?'部分测量 · '+bytes(r.bytes_read)+' / '+((r.phase_timings_ns?.response_body||0)/1e9).toFixed(2)+' 秒 · 达到时限':outcomeLabel(download?downloadOutcome(a):r.outcome)):stateLabel(a.execution_state)}${a.persistence_state==='failed'?' · 保存失败':a.persistence_state==='saving'?' · 保存中':''}`}
export function durableRoundPoints(rounds:MeasurementRound[],project:Project,target='cloudflare',serviceId='',serviceNames:Record<string,string>={}):TrendPoint[]{
 if(project==='combined')project='latency'
 return rounds.flatMap(r=>{
  const all=r.items.filter(i=>i.project===project);if(!all.length||project==='service'&&serviceId&&!all.some(i=>i.service_id===serviceId))return []
  const attempts=all.map(i=>i.download||i.service||({...i,attempt_id:'planned:'+r.round_id+':'+i.request_id+':'+i.service_id,requested_at:r.started_at,rule:{name:serviceNames[i.service_id||'']||i.service_id,target_url:''}} as Attempt))
  const samples:SamplePoint[]=all.map((i,index)=>{const a=attempts[index],tone=project==='download'?downloadTone(a):attemptTone(a);return {id:a.attempt_id,time:a.finished_at||r.started_at,value:project==='service'?serviceAvailability(a):a.result?(tone==='good'?1:tone==='warn'?.5:0):null,tone,label:a.rule.name||i.service_id||project,description:(a.rule.name||i.service_id||project)+' · '+attemptStatus(a,project==='download')+(i.not_executed_reason?' · '+i.not_executed_reason:'')}})
  const pending=all.filter(i=>i.execution_state==='queued'||i.execution_state==='running'||i.execution_state==='cancelling').length
  const skipped=all.filter(i=>i.execution_state==='not_executed').length,savedFail=all.filter(i=>i.persistence_state==='failed').length,executed=all.filter(i=>i.execution_state!=='not_executed'&&i.service?.result?.details?.execution_status!=='not_executed'&&(i.download?.result||i.service?.result||i.latency)).length
  const actual=all.flatMap(i=>i.latency?[i.latency]:[]),chosen=serviceId?samples.filter((_,i)=>all[i].service_id===serviceId):samples
  const selectedLatencySamples=actual.flatMap(t=>sampleFor(t,target)).sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp)),successfulLatency=selectedLatencySamples.filter(s=>s.success),latencyTone:HealthTone=!selectedLatencySamples.length||selectedLatencySamples.every(s=>latencySampleState(s).tone==='empty')?'empty':!successfulLatency.length?'bad':successfulLatency.length<selectedLatencySamples.length?'warn':'good'
  const tone:HealthTone=project==='latency'?latencyTone:chosen.every(s=>s.tone==='empty')?'empty':chosen.every(s=>s.tone==='good')?'good':chosen.every(s=>s.tone==='bad')?'bad':'warn'
  const first=attempts.length===1?attempts[0]:undefined
  const chosenAttempts=serviceId?attempts.filter((_,index)=>all[index].service_id===serviceId):attempts
  const roundFinishTimes=project==='latency'&&target==='all'?actual.map(t=>t.finished_at):[]
  const latencyTimes=[...roundFinishTimes,...selectedLatencySamples.map(s=>s.timestamp)].filter(at=>at&&!at.startsWith('0001')&&Number.isFinite(Date.parse(at)))
  const measuredAt=latencyTimes.reduce((latest,at)=>!latest||Date.parse(at)>Date.parse(latest)?at:latest,'')
  const states=[...new Set(all.map(i=>i.latency?.status||i.execution_state))]
  return [{id:r.round_id,time:project==='latency'&&measuredAt?measuredAt:r.started_at,executionState:states.length===1?states[0]:r.state,persistenceState:savedFail?'failed':undefined,trigger:r.trigger_type,source:'manual',planned:all.length,attempts:project==='latency'?undefined:attempts,latencyTests:project==='latency'?actual:undefined,samples:project==='latency'?actual.flatMap(t=>t.samples.map(s=>({id:t.attempt_id+':'+s.seq,time:s.timestamp,value:s.success?s.latency_ms:null,...latencySampleState(s),label:s.target||'采样',description:s.target+' · '+(s.success?s.latency_ms+' ms':s.error)}))):samples,value:project==='download'?downloadSpeed(first):project==='latency'?median(successfulLatency.map(s=>s.latency_ms)):serviceAvailabilitySummary(chosenAttempts).rate,tone,
  sampleGroups:project==='latency'?groupSamples(actual.flatMap(t=>[...t.samples].sort((a,b)=>a.seq-b.seq).map(s=>({id:t.attempt_id+':'+s.seq,target:s.target||'',time:s.timestamp,value:s.success?s.latency_ms:null,...latencySampleState(s),label:'采样 '+s.seq,note:s.success?s.error:undefined,error:s.success?undefined:s.error,description:(s.target||'旧目标未知')+' · '+(s.success?s.latency_ms+' ms':s.error||'失败')})))):undefined,
  conditionKey:project==='download'&&first?downloadCondition(first):undefined,
  description:`${date(r.started_at)} · ${triggerLabel(r.trigger_type)} · 轮次 ${r.round_id} · 计划 ${all.length} 项 · 实际执行 ${executed} · 未执行 ${skipped} · 排队/执行中 ${pending} · 保存失败 ${savedFail}${project==='download'&&first?' · '+attemptStatus(first,true)+' · '+downloadConditionLabel(first):''}`} as TrendPoint]
 }).sort((a,b)=>Date.parse(a.time)-Date.parse(b.time))
}
export function linkedAttemptIDs(rounds:MeasurementRound[],project:Project){return new Set(rounds.flatMap(r=>r.items.filter(i=>i.project===project).flatMap(i=>i.download?[i.download.attempt_id]:i.service?[i.service.attempt_id]:i.latency?[i.latency.attempt_id]:[])))}
