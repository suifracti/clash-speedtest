import {activeLatencyTargets,latencyTargetId} from './latencyTargets'
export type Page = 'recommend'|'home'|'airports'|'monitor'|'history'|'settings'|'data'
export type Project = 'latency'|'download'|'service'|'combined'
export interface NodeScope { profile_id:string;node_key:string;node_identity_key:string;config_revision_key:string }
export interface NodeOption extends NodeScope { profile_name:string;display_name:string;type:string;country_code:string;country_flag:string }
export interface NodeChanges {added:string[];removed:string[];renamed:{from:string;to:string}[]}
export interface Subscription {node_changes?:NodeChanges; id:string;airport_id:string;name:string;url_display:string;url_configured:boolean;note?:string;user_agent?:string;updated_at?:string;last_attempt_at?:string;last_attempt_failed?:boolean;node_count:number;has_cache:boolean;status?:string;usage?:{upload:number|null;download:number|null;total?:number;expire?:number;raw_header?:string;updated_at?:string} }
// A provider may report one counter only. Never coerce its missing peer to zero.
export function subscriptionUsed(usage:Subscription['usage']):number|null {
  const up=usage?.upload,down=usage?.download
  if(typeof up!=='number'||typeof down!=='number'||!Number.isSafeInteger(up)||!Number.isSafeInteger(down)||up<0||down<0||!Number.isSafeInteger(up+down))return null
  return up+down
}
export interface Airport { id:string;name:string;subscriptions?:Subscription[];website_url?:string;backup_url?:string;note?:string;url_display:string;node_count:number;has_cache:boolean;updated_at?:string;maintenance?:{refresh_hours:number;next_refresh?:string;last_attempt?:string;last_result?:string;links:{label:string;url:string;monthly_day:number;done_month?:string}[]} }
export interface LatencySample {seq:number;target?:string;timestamp:string;latency_ms:number;success:boolean;error?:string}
export interface DNSQueryEvidence {type:string;response_code?:string;answer_count:number;answer_record_count?:number;cname_count?:number;outcome:string;transport?:string}
export interface NetworkPath {address_fallback?:string;address_fallback_failure?:string;family_attempts?:{address_family:string;outcome:string;duration_ns:number}[];method:string;interface?:string;interface_index?:number;dns_mode?:string;dns_bind_verified:boolean;socket_bind_verified:boolean;tcp_bindings:number;udp_bindings:number;node_server_host?:string;node_server_ip?:string;node_server_port?:string;address_family?:string;address_source?:string;dns_queries?:DNSQueryEvidence[];failure_reason?:string;preparation_duration_ns?:number;dns_duration_ns?:number;tun_evidence?:string;bindings?:unknown[]}
export interface LatencyTest extends NodeScope {source?:string;method?:string;method_version?:number;network_path?:NetworkPath;attempt_id:string;display_name:string;node_type:string;target?:string;requested_at:string;finished_at:string;status:string;latency_ms:number;total_samples:number;success_samples:number;failure_samples:number;samples:LatencySample[];persistence_state:string;persistence_error?:string;error_message?:string}
export interface BatchItem extends NodeScope {item_id:string;batch_id:string;display_name:string;execution_state:string;persistence_state:string;persistence_error?:string;error_message?:string;result?:LatencyTest}
export interface LatencyBatch {timeout_seconds?:number;test_project?:string;batch_id:string;request_id:string;target_id?:string;state:string;requested_at:string;sample_count?:number;item_count:number;items?:BatchItem[]}
export interface ServiceRule {service_id:string;superseded_by?:string;name:string;category:string;description:string;region?:string;result_kind:string;success_criterion:string;timeout_seconds:number;batch_default?:boolean}
export function isReputationRule(rule:Pick<ServiceRule,'service_id'> & Partial<Pick<ServiceRule,'result_kind'>>){const id=rule.service_id.toLowerCase(),kind=(rule.result_kind||'').toLowerCase();return ['exit_ipv4','exit_ipv6','cloudflare_trace','google_region','cloudflare_challenge','ping0_ip_quality','ipquery_ip_quality','iplogs_ip_quality'].includes(id)||id.startsWith('ping0_')||id.startsWith('ippure_')||id.startsWith('ipok_')||id.startsWith('ipquery_')||id.startsWith('iplogs_')||kind==='exit_profile'||kind==='ip_quality'}
export interface Attempt extends NodeScope {source?:string;live_bytes_read?:number;not_executed_reason?:string;round_id?:string;trigger_type?:string;attempt_id:string;request_id:string;display_name:string;node_type?:string;service_id?:string;requested_at:string;started_at?:string;finished_at?:string;execution_state:string;persistence_state:string;persistence_error?:string;rule:{mode?:'adaptive';result_kind?:string;rule_version?:number;drift_samples?:number;method?:string;sample_every_bytes?:number;sample_every_ns?:number;service_id?:string;name?:string;target_url:string;success_criterion?:string;maximum_bytes?:number;maximum_duration_ns?:number;network_path_method?:string;physical_interface?:string;dns_mode?:string};result?:{content_type?:string;response_summary?:string;target_url?:string;timing_ns?:Record<string,number>;phase_timings_ns?:Record<string,number>;network_path?:NetworkPath;phase?:string;failure_phase?:string;error_class?:string;end_reason?:string;stable_speed_mbps?:number;partial_measurement?:boolean;retry_after_seconds?:number;fallback_from_http_status?:number;competing_probes?:string[];outcome:string;bytes_read:number;duration_ns?:number;duration_ms?:number;finished_at:string;error_message?:string;summary?:string;http_status?:number;details?:Record<string,unknown>;samples?:{elapsed_ns:number;speed_mbps?:number;cumulative_bytes:number}[]}}
export interface HistoryPage<T> {tests?:T[];attempts?:T[];has_more:boolean;complete:boolean}
export interface MonitorJob {next_run_at?:string;scope_kind?:string;unresolved_node_count?:number;unresolved_nodes?:{node_key:string;node_identity_key:string;config_revision_key:string;display_name:string;reason:string}[];id:string;name:string;profile_id:string;profile_name:string;nodes:NodeOption[];node_keys:string[];probe_set:string;sampling_tier:string;interval_seconds:number;timeout_seconds:number;state:string;resume_on_launch:boolean;blocked_reason?:string;recovery_reason?:string;persistence_error?:string;storage_reason?:string;budget_reason?:string;updated_at:string}
export interface MonitorCreate {name:string;profile_id:string;node_keys:string[];node_contexts:Pick<NodeScope,'node_key'|'node_identity_key'|'config_revision_key'>[];probe_set:string;sampling_tier:string;interval_seconds:number;timeout_seconds:number}
export interface MonitorSample extends NodeScope {metadata?:{tun_bypass_interface?:string;competing_probes?:string[];quality_caution?:string;competition_observation?:string};sample_id:string;run_id?:string;display_name_snapshot:string;timestamp:string;target:string;probe_type:string;success:boolean;latency:number;ttfb:number;error_class?:string;error_detail?:string;sampling_tier:string;trigger_type?:string}
export interface Setup {schema_version?:number;last_backup_at?:string;last_backup_error?:string;state:string;initialized:boolean;data_root:string;profile_dir:string;history_dir:string;settings_file:string;error?:string;sources?:{path:string;label:string;available:boolean;profile_count:number;cache_count:number;error?:string}[];migration:{state:string;error?:string;source_history_dir?:string;target_history_dir:string}}
export interface NotificationSettings {enabled:boolean;failure_percent:number;remaining_percent:number;expiry_days:number}
export interface ClashConnectionSettings {mode:'auto'|'tcp';endpoint:string;secret:string}
export interface Settings {unlock_service_regions?:Record<string,string[]>;skip_by_applicable_regions?:boolean;local_notifications?:NotificationSettings;clash_connection?:ClashConnectionSettings;airport_monthly_prices?:Record<string,number>;subscription_daily_update_enabled?:boolean;auto_discover_credentials?:boolean;preferred_browser:string;monitor_retention_policy:string;monitor_retention_custom_days:number;monitor_storage_warning_bytes?:number;monitor_storage_hard_bytes?:number;monitor_budget_max_concurrent?:number;monitor_budget_response_bytes?:number;favorite_services?:string[];selected_profile_id?:string}
export interface TokenStatus {has_token:boolean;source:string;preview:string}
export interface Plan {nodes:NodeOption[];projects:Exclude<Project,'combined'>[];target:string;samples:number;timeout:number;concurrency:number;downloadMode?:'adaptive'|'fixed';downloadMiB:number;downloadSeconds:number;downloadSource?:string;serviceIds:string[];serviceSamples?:number;repeats:number;includeReputation?:boolean;reputationServiceIds?:string[]}
export interface QueueItem {downloadBytesRead?:number;recovered?:boolean;id:string;node:NodeOption;project:Exclude<Project,'combined'>;serviceId?:string;state:string;error?:string;batchId?:string;itemId?:string;attempt?:Attempt}
export const projectNames:Record<Project,string>={latency:'延迟检测',download:'下载测速',service:'解锁检测',combined:'综合'}
export const targets=activeLatencyTargets
export function key(n:NodeScope){return `${n.profile_id}\u0000${n.node_identity_key}\u0000${n.config_revision_key}`}
export function scope(n:NodeScope):NodeScope{return {profile_id:n.profile_id,node_key:n.node_key,node_identity_key:n.node_identity_key,config_revision_key:n.config_revision_key}}
export function isNotice(n:NodeOption){
  const name=n.display_name.trim().replace(/^[\p{P}\p{S}\s]+/u,'')
  if(/^(?:公告|机场公告|通知|重要提示|订阅地址(?:失效|过期)|使用说明|官网地址|官方网址|官方地址|防失联(?:页|地址|网址)?|电报群|交流群|官方(?:群|频道)|telegram\s*(?:group|channel)|tg\s*(?:群|频道))\s*[:：\s]?/i.test(name))return true
  if(/^\[[^\]\r\n]{1,30}\][✨\s]*(?:永久|官网|网址|备用)[:：]{2,}[^|\s]+\.[a-z]{2,}(?:$|\s)/i.test(n.display_name.trim()))return true
  if(/(?:电报群|交流群|防失联|官网|官方地址|备用网址|使用文档|客户端).*(?:https?:\/\/|t\.me\/)/i.test(name)||/^https?:\/\/(?:t\.me|telegram\.me|github\.com)\//i.test(name))return true
  // Account metadata is a notice even when a unit such as GB resembles a region code.
  if(/^(?:距离下次重置剩余|剩余(?:可用)?(?:流量)?|可用流量|套餐到期|到期时间|订阅到期|套餐有效期|有效期[至:：]|流量重置(?:时间|日期|[：:])|订阅更新(?:时间|日期|[：:]))/.test(name))return true
  if(/^(?:如果只(?:显示|看到)(?:此|一个)?节点|是客户端太旧|更新(?:一下|你的)?客户端|请到(?:官网|网站).*(?:教程|使用说明)|请重新(?:复制)?导入)/.test(name))return true
  // Keep region-bearing route names intact when they include instructions.
  if(/^[A-Z]{2}$/i.test(n.country_code||'')&&!['XX','ZZ'].includes(n.country_code.toUpperCase()))return false
  return /每次使用前.*更新订阅|(?:请|使用前|务必).*(?:重新导入|更新订阅|阅读.*(?:说明|文档)|下载.*客户端)|(?:用不了|无法使用).*(?:客户端|重新导入)|(?:不够|不会使用).*(?:官网|使用文档|客户端)/.test(name)
}
export function monitorGroups(nodes:NodeOption[],name:string,interval:number,timeout:number,probe:string,tier:string):MonitorCreate[]{const groups=new Map<string,NodeOption[]>();for(const n of nodes){if(!n.node_identity_key||!n.config_revision_key)throw new Error('节点配置已变化，请刷新后重新选择');const list=groups.get(n.profile_id)||[];list.push(n);groups.set(n.profile_id,list)}return Array.from(groups,([id,list])=>({name:groups.size>1?`${name} · ${list[0].profile_name}`:name,profile_id:id,node_keys:list.map(n=>n.node_key),node_contexts:list.map(n=>({node_key:n.node_key,node_identity_key:n.node_identity_key,config_revision_key:n.config_revision_key})),probe_set:probe,sampling_tier:tier,interval_seconds:interval,timeout_seconds:timeout}))}
export function median(values:number[]){if(!values.length)return null;const sorted=[...values].sort((a,b)=>a-b),m=Math.floor(sorted.length/2);return sorted.length%2?sorted[m]:(sorted[m-1]+sorted[m])/2}
export function sampleFor(test:LatencyTest,target:string){const t=targets.find(t=>t.id===target);return (test.samples||[]).filter(s=>t?latencyTargetId(s.target)===t.id:true)}
export function latencyFor(test:LatencyTest|undefined,target='cloudflare'){if(!test)return null;return median(sampleFor(test,target).filter(s=>s.success).map(s=>s.latency_ms))}
export function downloadOutcome(a?:Attempt){const r=a?.result;return r?.outcome==='completed'&&a?.rule.maximum_bytes&&r.bytes_read<a.rule.maximum_bytes?'response_too_short':r?.outcome}
export function downloadAverageSpeed(a:Attempt|undefined){const r=a?.result,bodyNS=r?.phase_timings_ns?.response_body;return bodyNS&&bodyNS>0&&r.bytes_read>0&&(r.http_status===undefined||r.http_status<400)&&!['not_executed','cancelled','interrupted'].includes(a!.execution_state)&&['completed','byte_limit','time_limit'].includes(downloadOutcome(a)||'')?r.bytes_read/1048576/(bodyNS/1e9):null}
export function downloadPeakSpeed(a:Attempt|undefined){
  const avg=downloadAverageSpeed(a),samples=a?.result?.samples
  if(avg===null||!samples||samples.length<2)return null
  const pts=[{t:0,b:0},...samples.map(s=>({t:s.elapsed_ns,b:s.cumulative_bytes}))]
  let best:number|null=null
  for(let i=0;i<pts.length;i++)for(let j=i+1;j<pts.length;j++){
    const dt=pts[j].t-pts[i].t,db=pts[j].b-pts[i].b
    if(dt>=8e8&&db>0){const v=db/1048576/(dt/1e9);if(best===null||v>best)best=v}
  }
  return best
}
// Prefer the observed tail when it improves on the body average. Keep the
// label with the reading so a fallback average never looks like a tail sample.
export function downloadReading(a:Attempt|undefined){
  const avg=downloadAverageSpeed(a),r=a?.result,samples=r?.samples,bodyNS=r?.phase_timings_ns?.response_body
  if(avg===null||!r||!bodyNS)return null
  if(a?.rule.mode==='adaptive'){
    const stable=r.stable_speed_mbps
    return r.end_reason==='speed_stable'&&typeof stable==='number'&&Number.isFinite(stable)&&stable>0
      ?{value:stable*1e6/8/1048576,label:'稳定速度'}
      :{value:avg,label:'未稳定均速'}
  }
  if(bodyNS<2e9)return {value:avg,label:'短测均速'}
  if(!samples||samples.length<2)return {value:avg,label:'全程均速'}
  // Samples only advance when bytes arrive. Use the full observed body interval
  // as the tail endpoint, including time spent stalled before a timeout.
  const last={t:Math.max(bodyNS,samples[samples.length-1].elapsed_ns),b:r.bytes_read}
  let best=avg
  for(const sample of samples){
    const dt=last.t-sample.elapsed_ns,db=last.b-sample.cumulative_bytes
    if(dt>=1e9&&db>=r.bytes_read*0.4){const v=db/1048576/(dt/1e9);if(v>best)best=v}
  }
  return {value:best,label:best>avg?'后段估算':'全程均速'}
}
export function downloadSpeed(a:Attempt|undefined){return downloadReading(a)?.value??null}
export function downloadConnectionSeconds(a?:Attempt){const p=a?.result?.phase_timings_ns;if(!p)return null;const values=['dns','address_resolution','connection','socket_verification','proxy_connect_and_handshake','proxy_handshake','tls'].flatMap(k=>typeof p[k]==='number'?[p[k]]:[]);return values.length?values.reduce((sum,n)=>sum+n,0)/1e9:null}
export function downloadTarget(a?:Attempt){return a?.result?.target_url||a?.rule.target_url||''}
export function downloadSourceName(a?:Attempt){const url=downloadTarget(a);return url.includes('cachefly')?'Cachefly':url.includes('cloudflare')?'Cloudflare':url.includes('proof.ovh.net')?'OVH':url?new URL(url).hostname:'测速源未记录'}
// Summary views include persistence warnings; the queue has a separate save column.
export function downloadTone(a:Attempt,includePersistence=true){const r=a.result,o=downloadOutcome(a);if(!r||['cancelled','user_cancelled','interrupted','not_executed','local_path_unverified'].includes(o||''))return 'empty';if(o==='source_rate_limited'||r.http_status===429)return 'warn';if(r.bytes_read>0&&['completed','byte_limit','time_limit'].includes(o||'')&&downloadSpeed(a)===null)return 'empty';if((o==='time_limit'||r.partial_measurement)&&r.bytes_read>0)return 'warn';const tone=r.bytes_read>0&&['completed','byte_limit'].includes(o||'')?'good':'bad';return includePersistence&&tone==='good'&&a.persistence_state==='failed'?'warn':tone}
export function outcomeLabel(v?:string){return ({matched:'通过',reachable:'可访问',unlocked:'已解锁',profiled:'已获取',flapping:'检测结论不一致',verification_required:'需人机验证',challenge:'验证挑战',suspected_challenge:'疑似挑战',rate_limited:'限流',source_rate_limited:'测速源限流（429）',response_too_short:'测速源返回内容过短',originals_only:'仅自制内容',region_limited:'部分地区受限',region_blocked:'地区受限',banned:'封禁',credentials_required:'需要凭据',auth_failed:'凭据无效',permission_denied:'权限不足',timed_out:'超时',failed:'失败',completed:'完成',byte_limit:'达到流量上限',speed_stable:'速度已稳定',source_exhausted:'测速文件已传完',idle_timeout:'传输停滞',time_limit:'达到时间上限',local_path_unverified:'物理出口未确认',connection_failed:'连接失败',connection_reset:'连接被重置',connection_refused:'连接被拒绝',network_unreachable:'网络不可达',unexpected_eof:'连接被关闭',proxy_setup:'代理准备失败',proxy_session:'代理握手失败',unknown_transport:'连接或传输失败',source_rate_limit:'测速源限流',timeout:'超时',dns:'域名解析失败',tls:'TLS 握手失败',none:'无',not_executed:'未执行',transfer_interrupted:'传输中断',transport_error:'连接或读取失败',http_rejected:'HTTP 拒绝',service_rejected:'服务拒绝',criteria_mismatch:'未符合判断条件',redirect:'返回重定向',unknown:'未确认',user_cancelled:'已取消',cancelled:'已取消',interrupted:'已中断'} as Record<string,string>)[v||'']||v||'尚未检测'}
export function outcomeTone(v?:string){if(['cancelled','user_cancelled','interrupted','not_executed'].includes(v||''))return 'empty';return ['matched','reachable','unlocked','profiled','completed'].includes(v||'')?'good':['verification_required','source_rate_limited','suspected_challenge','challenge','rate_limited','originals_only','region_limited','credentials_required','auth_failed','permission_denied','unknown','flapping'].includes(v||'')?'warn':'bad'}
export function stateLabel(v?:string){return ({queued:'排队中',running:'检测中',saving:'保存中',saved:'已保存',completed:'完成',completed_with_issues:'完成 · 部分检测异常',completed_with_save_failures:'完成 · 部分保存失败',failed:'失败',cancelled:'已取消',cancelled_with_issues:'已取消 · 部分检测异常',cancelled_with_save_failures:'已取消 · 部分保存失败',cancelling:'正在取消',interrupted:'已中断',interrupted_with_issues:'已中断 · 部分检测异常',interrupted_with_save_failures:'已中断 · 部分保存失败',not_executed:'未执行',skipped_config:'配置已变化',pending:'待保存',not_started:'待保存',paused:'已暂停',stopped:'未运行',blocked:'受限',not_applicable:'无需保存'} as Record<string,string>)[v||'']||(v?outcomeLabel(v):'—')}
export function bytes(n=0){return n>=1073741824?`${(n/1073741824).toFixed(2)} GiB`:n>=1048576?`${(n/1048576).toFixed(1)} MiB`:n>=1024?`${(n/1024).toFixed(1)} KiB`:`${n} B`}
export function sameHistoryRecords<T>(before:readonly T[]|undefined,after:readonly T[]){return !!before&&(before===after||JSON.stringify(before)===JSON.stringify(after))}
const historyDateFormat=new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})
export function date(v?:string){if(!v||v.startsWith('0001'))return '—';const d=new Date(v);return Number.isFinite(d.getTime())?historyDateFormat.format(d):'—'}

export interface MeasurementRoundItem extends NodeScope {request_id:string;project:'latency'|'download'|'service';service_id?:string;display_name?:string;execution_state:string;execution_error?:string;persistence_state:string;not_executed_reason?:string;download?:Attempt;service?:Attempt;latency?:LatencyTest}
export interface MeasurementRound {round_id:string;trigger_type:'manual'|'scheduled'|'diagnostic'|'auto_pick';started_at:string;state:string;items:MeasurementRoundItem[]}
export interface ManualRoundSummary {round_id:string;started_at:string;state:string;node_count:number;latency_count:number;download_count:number;service_count:number;service_ids?:string[]}
export interface ManualRoundPage {rounds:ManualRoundSummary[];next_before?:string}
export interface ManualRoundDetail extends MeasurementRound {next_offset?:number}

export interface LatencyBatchProgressItem {item_id:string;attempt_id?:string;display_name:string;profile_id:string;node_key?:string;node_identity_key?:string;config_revision_key?:string;node_type?:string;execution_state:string;success_samples:number;total_samples:number;latency_ms?:number;error_message?:string;started_at?:string;finished_at?:string}
export interface LatencyBatchProgress {batch_id:string;state:string;requested_at?:string;total:number;processed:number;running?:number;queued?:number;all_success:number;partial_response:number;no_response:number;save_failed:number;not_executed:number;running_items?:LatencyBatchProgressItem[];recent_items?:LatencyBatchProgressItem[]}
