<script setup lang="ts">
import {downloadCurveScale} from './home/downloadCurveScale'
import DownloadAttemptCurve from './home/DownloadAttemptCurve.vue'
import {unlockResult} from '../unlock'
import {displayUnlockGroups} from '../unlockGroupStore'
import UiSelect from './UiSelect.vue'
import ServiceSamplingEvidence from './ServiceSamplingEvidence.vue'
import {computed,ref,watch} from 'vue'
import {bytes,date,downloadTarget,downloadReading,downloadAverageSpeed,downloadPeakSpeed,downloadTone,downloadOutcome,downloadConnectionSeconds,downloadSourceName,outcomeLabel,outcomeTone,stateLabel,type Attempt} from '../domain'
import {attemptStatus,attemptTone,triggerLabel,downloadConditionLabel} from '../measurementRounds'
import {monitorHTTPServices,type TrendPoint} from '../presentation'
const phaseLabels:Record<string,string>={request_setup:'请求准备',address_resolution:'地址解析（可含缓存）',dns:'DNS 查询',connection:'到节点的连接',proxy_connect_and_handshake:'代理建连／握手（组合观测）',proxy_handshake:'代理协议握手',tls:'目标 TLS',response_headers:'等待响应头',response_status:'HTTP 状态',response_body:'读取响应体',cancelled:'已取消',time_limit:'达到时间上限',local_egress:'本机出口',proxy_setup:'代理准备',application_exit:'应用退出',queue_wait_ns:'调度队列投递等待',download_exclusion_wait_ns:'下载／服务带宽互斥等待',admission_wait_ns:'启动资源等待',start_setup_ns:'启动与身份登记',network_ns:'测量总时长（不与阶段重复相加）',stage_save_lock_wait_ns:'暂存写锁等待',commit_save_lock_wait_ns:'保存写锁等待'}
const props=defineProps<{point:TrendPoint;project:'download'|'service';embedded?:boolean;curveRecords?:Attempt[]}>()
const search=ref(''),status=ref('all'),page=ref(1),pageSize=12
const attempts=computed(()=>props.point.attempts||[])
const curveScale=computed(()=>downloadCurveScale(props.curveRecords??attempts.value))
const counts=computed(()=>({verification:attempts.value.filter(a=>unlockResult(a).state==='verification').length,partial:attempts.value.filter(a=>unlockResult(a).state==='partial').length,good:attempts.value.filter(a=>unlockResult(a).state==='available').length,warn:attempts.value.filter(a=>unlockResult(a).state==='unavailable').length,empty:attempts.value.filter(a=>unlockResult(a).state==='unknown').length}))
const filtered=computed(()=>attempts.value.filter(a=>(status.value==='all'||unlockResult(a).state===({good:'available',warn:'unavailable',empty:'unknown',partial:'partial',verification:'verification'} as Record<string,string>)[status.value])&&(!search.value||(a.rule.name+' '+a.service_id+' '+(a.result?.summary||'')+' '+(a.result?.error_message||'')).toLowerCase().includes(search.value.trim().toLowerCase()))))
const pageCount=computed(()=>Math.max(1,Math.ceil(filtered.value.length/pageSize))),visible=computed(()=>filtered.value.slice((page.value-1)*pageSize,page.value*pageSize))
const resultGroups=computed(()=>{
 if(props.project==='download')return [{id:'download',name:'',items:visible.value}]
 const assigned=new Set<string>()
 const primary=displayUnlockGroups.value.map(g=>{
  const idSet=new Set(g.ids)
  const items=visible.value.filter(a=>idSet.has(a.service_id||a.rule.service_id||'')).sort((a,b)=>Number(unlockResult(b).state==='unavailable')-Number(unlockResult(a).state==='unavailable'))
  for(const a of items)assigned.add(a.attempt_id)
  return {...g,items}
 }).filter(g=>g.items.length)
 const legacy=visible.value.filter(a=>!assigned.has(a.attempt_id)).sort((a,b)=>Number(unlockResult(b).state==='unavailable')-Number(unlockResult(a).state==='unavailable'))
 return legacy.length?[...primary,{id:'legacy',name:'其他（旧检测项）',items:legacy}]:primary
})
watch([search,status],()=>page.value=1)
watch(()=>props.point.id,()=>{search.value='';status.value='all';page.value=1})
watch(pageCount,count=>page.value=Math.min(page.value,count))
</script>
<template>
<section class="measurement-results" :aria-label="project==='service'?'本轮服务结果':'本次测速数据'">
  <header v-if="!embedded"><strong>{{project==='service'?'本轮服务结果':'本次测速数据'}}</strong><small>{{date(point.time)}} · {{triggerLabel(point.trigger)}} · {{point.trigger==='unknown'||!point.trigger?'轮次关联未知':point.id}}</small></header>
  <template v-if="point.source==='monitor'&&point.monitorSamples?.length"><p class="small muted">持续监测 · 基础 HTTP：响应 2xx／3xx 记为成功，不代表解锁或工作台的严格服务规则通过。</p><details v-for="s in point.monitorSamples" :key="s.sample_id" class="measurement-result" open><summary><strong>{{monitorHTTPServices.find(p=>p.probeType===s.probe_type)?.name||s.probe_type}}</strong><span :class="s.success?'good':'bad'">{{s.success?'HTTP 可达':'失败'}}</span></summary><p v-if="!s.success" class="bad">{{s.error_detail||s.error_class||'失败'}}</p><p class="small muted">{{date(s.timestamp)}} · 持续监测</p><p class="small muted break-text">目标：{{s.target}}</p><p v-if="s.metadata?.tun_bypass_interface" class="small muted">已绕开本机 TUN（{{s.metadata.tun_bypass_interface}}）</p></details></template>
  <p class="small muted">{{point.description}}</p><template v-if="project==='service'&&point.source!=='monitor'"><p class="service-round-counts"><span class="good">可用 {{counts.good}}</span><span class="warn">不可用 {{counts.warn}}</span><span v-if="counts.partial" class="warn">部分 {{counts.partial}}</span><span v-if="counts.verification" class="warn">需人机验证 {{counts.verification}}</span><span v-if="counts.empty" class="muted">无法判断 {{counts.empty}}</span><span class="muted">共 {{attempts.length}} 项</span></p><div v-if="attempts.length>8" class="service-result-tools"><input v-model="search" type="search" aria-label="搜索本轮服务结果" placeholder="搜索服务或失败原因"><UiSelect v-model="status" aria-label="筛选本轮服务状态"><option value="all">全部结果</option><option value="good">只看可用</option><option value="warn">只看不可用</option><option v-if="counts.verification" value="verification">需人机验证</option><option value="empty">无法判断</option><option v-if="counts.partial" value="partial">部分解锁</option></UiSelect></div></template>
  <component :is="project==='download'?'div':'details'" v-for="group in resultGroups" :key="group.id" :open="group.id!=='legacy'||attempts.length===1" class="unlock-history-group"><summary v-if="group.name">{{group.name}} · {{group.items.length}} 项</summary>
  <details v-for="a in group.items" :key="a.attempt_id" class="measurement-result" :open="project==='download'||attempts.length<=8">
    <summary><strong>{{project==='service'?a.rule.name||a.service_id:'下载测速'}}</strong><span :class="project==='download'?downloadTone(a):unlockResult(a).tone">{{project==='download'?attemptStatus(a,true):unlockResult(a).label}}</span></summary>
    <p v-if="project==='service'" class="small muted"><template v-if="a.result?.outcome!=='flapping'">{{unlockResult(a).reason}} · </template>{{date(a.finished_at||point.time)}}</p>
    <ServiceSamplingEvidence v-if="project==='service'&&a.result" :attempt="a"/>
    <dl v-if="project==='download'">
      <div><dt>{{downloadReading(a)?.label||'下载速度'}}</dt><dd>{{downloadReading(a)?downloadReading(a)?.value.toFixed(2)+' MiB/s':'—'}}</dd></div>
      <div v-if="downloadPeakSpeed(a)!==null"><dt>峰值速度</dt><dd>{{downloadPeakSpeed(a)?.toFixed(2)+' MiB/s'}}</dd></div>
      <div v-if="['后段估算','稳定速度'].includes(downloadReading(a)?.label||'')"><dt>全程均速</dt><dd>{{downloadAverageSpeed(a)?.toFixed(2)}} MiB/s</dd></div>
      <div><dt>读取数据</dt><dd>{{bytes(a.result?.bytes_read)}}</dd></div>
      <div><dt>传输耗时</dt><dd>{{a.result?.phase_timings_ns?.response_body?(a.result.phase_timings_ns.response_body/1e9).toFixed(2)+' 秒':'—'}}</dd></div>
      <div><dt>连接耗时</dt><dd>{{downloadConnectionSeconds(a)===null?'—':downloadConnectionSeconds(a)?.toFixed(2)+' 秒'}}</dd></div>
    </dl>
    <p v-if="project==='download'&&downloadReading(a)?.label==='短测均速'&&a.result?.outcome==='byte_limit'" class="small muted">达到流量上限时，正文传输不足 2 秒。</p>
    <p v-if="project==='download'&&a.result?.fallback_from_http_status" class="small muted">首选源返回 HTTP {{a.result.fallback_from_http_status}} · 实际由 {{downloadSourceName(a)}} 测速</p>
    <p v-if="project==='download'&&a.result?.response_summary" class="small muted">返回内容：{{a.result.response_summary}} · {{a.result.content_type||'类型未提供'}}</p>
    <p v-if="a.result?.network_path?.socket_bind_verified&&(a.result.network_path.dns_bind_verified||a.result.network_path.dns_mode==='node_literal_no_dns')" class="small muted">已绕开本机 TUN（{{a.result.network_path.interface}}）</p>
    <p v-if="project==='download'&&a.result?.network_path" class="small muted">物理出口：{{a.result.network_path.interface||'未知'}} · 节点 socket {{a.result.network_path.socket_bind_verified?'绑定已核验':'未确认'}}（TCP {{a.result.network_path.tcp_bindings}}／UDP {{a.result.network_path.udp_bindings}}） · DNS {{a.result.network_path.dns_bind_verified?'物理网卡绑定已核验':'无已核验的查询'}} · 出口准备 {{((a.result.network_path.preparation_duration_ns||0)/1e9).toFixed(2)}} 秒（不计入下载时间）。</p>
    <p v-else-if="project==='download'" class="small muted">旧记录未核验物理出口，不能据此认定已经绕过本机 VPN；与新出口条件分段显示。</p>
    <p v-if="a.result?.competing_probes?.length" class="warn">同时有其他探测：{{a.result.competing_probes.join('、')}}。本次延迟／速度可能受资源竞争影响，不宜单独作为节点质量依据。</p>
    <p v-if="a.not_executed_reason" class="small muted">未执行原因：{{a.not_executed_reason}}</p>
    <p v-if="a.persistence_state==='failed'" class="warn">保存失败：{{a.persistence_error||'原始测量与执行状态独立；可重试保存'}}（重试保存不新增测试格）</p>
    <p v-if="project==='download'" class="small muted break-text">条件：{{downloadConditionLabel(a)}} · 结束：{{a.result?outcomeLabel(downloadOutcome(a)==='response_too_short'?'response_too_short':a.result.end_reason||downloadOutcome(a)):'尚未结束'}} · 阶段：{{phaseLabels[a.result?.phase||a.result?.failure_phase||'']||(a.attempt_id.startsWith('planned:')?'尚未执行':'未记录')}} · 错误分类：{{a.result?.error_class?outcomeLabel(a.result.error_class):(a.rule.rule_version&&a.rule.rule_version>=2?'无':'旧记录未知')}}</p>
    <p v-if="project==='download'&&a.result?.outcome==='time_limit'&&a.result.bytes_read>0" class="warn">部分测量：已读取实际响应体后达到时限，速度仅对应上述读取量及条件；不同源／方法／读取上限不连成同一趋势。</p>
    <p v-if="project==='download'&&(a.result?.http_status===429||a.result?.outcome==='source_rate_limited')" class="warn">{{a.result?.error_message?.includes('备用源')?a.result.error_message:a.result?.error_message==='测速源都限流'?'测速源都限流，请稍后重测。':'测速网站限流，不是节点问题。'}}</p>
    <p v-if="project==='service'" class="small muted">执行：{{a.result?(a.result.details?.execution_status==='not_executed'||a.result.outcome==='credentials_required'?'未执行':'已执行／已结束（旧原始状态 '+a.execution_state+'）'):stateLabel(a.execution_state)}} · HTTP 成功只证明此端点响应；验证挑战、拒绝、超时或未确认均不等于节点不可用。</p>
    <details v-if="project==='download'&&(a.result?.phase_timings_ns||a.result?.timing_ns)"><summary>本轮各阶段实测</summary><p v-for="(ns,stage) in a.result?.phase_timings_ns" :key="stage" class="small muted">{{phaseLabels[stage]||stage}}：{{(ns/1e6).toFixed(2)}} ms</p><p v-for="(ns,stage) in a.result?.timing_ns" :key="stage" class="small muted">{{phaseLabels[stage]||stage}}：{{(ns/1e6).toFixed(2)}} ms</p><p class="small muted">未出现的阶段为未观测；代理内部组合阶段不强行拆分。保存锁计时仅包含本进程写锁，SQLite 事务等待未单独测量。</p></details>
    <section v-if="project==='service'&&a.result?.details?.provider" class="ip-reputation-evidence"><p><a v-if="a.result.details.provider==='IPOK'" href="https://ipok.io/" target="_blank" rel="noopener noreferrer">IPOK</a><span v-else>{{a.result.details.provider}}</span> · {{a.result.details.ip_family||'地址族未知'}} · {{a.result.details.ip||'出口未确认'}}</p><p>厂商独立风险：{{a.result.details.risk_score??a.result.details.fraud_score??'未提供'}} · ASN {{a.result.details.asn||'未提供'}} · {{a.result.details.ip_type||'类型未知'}}</p><p>查询 {{date(String(a.result.details.query_at||''))}} · 本次出口观察 {{date(String(a.result.details.exit_observed_at||a.result.details.query_at||''))}} · {{a.result.details.cache_status==='hit'?'复用本地厂商结果缓存':'本次查询'}}</p><p class="small muted">{{a.result.details.data_freshness}} · {{a.result.details.exit_scope}}；信誉不等于实际业务可用。</p><p v-if="a.result.details.cache_save_error" class="warn">{{a.result.details.cache_save_error}}</p></section>
    <p v-if="a.result?.details?.drift_summary" :class="a.result.outcome==='flapping'?'warn':'small muted'">采样稳定性：{{a.result.details.sample_semantics_version==='2'?a.result.details.drift_summary:'旧版多次采样摘要；稳定性与出口变化尚未复核，原始摘要保留在详细返回中'}}<template v-if="a.result.details.observed_ips"> · 出口 IP：{{a.result.details.observed_ips}}</template><template v-if="a.result.details.observed_colos"> · 目标边缘机房：{{a.result.details.observed_colos}}</template></p>
    <p v-if="a.result?.summary">{{a.result.summary}}</p><p v-if="a.result?.error_message" :class="project==='download'?downloadTone(a):attemptTone(a)">{{a.result.error_message}}</p><p v-if="a.result?.http_status" class="small muted">HTTP {{a.result.http_status}}</p><p v-if="a.rule.success_criterion" class="small muted">判断依据：{{a.rule.success_criterion}}</p><p v-if="a.rule.target_url" class="small muted break-text">目标：{{project==='download'?downloadTarget(a):a.rule.target_url}}</p>
    <details v-if="a.result?.samples?.length"><summary>下载采样 · {{a.result.samples.length}} 次</summary><DownloadAttemptCurve :attempt="a" :scale="curveScale"/><div class="table-scroll"><table><thead><tr><th>已持续</th><th>瞬时速度</th><th>累计数据</th></tr></thead><tbody><tr v-for="(s,i) in a.result.samples" :key="i"><td>{{(s.elapsed_ns/1e9).toFixed(1)}} 秒</td><td>{{s.speed_mbps===undefined?'—':(s.speed_mbps/8).toFixed(2)+' MB/s'}}</td><td>{{bytes(s.cumulative_bytes)}}</td></tr></tbody></table></div></details>
    <details v-if="a.result?.details"><summary>服务详细返回</summary><pre>{{JSON.stringify(a.result.details,null,2)}}</pre></details>
  </details>
  </component>
  <p v-if="!point.monitorSamples?.length&&!filtered.length" class="small muted">没有匹配的结果。</p><footer v-if="pageCount>1" class="result-pagination"><span>{{filtered.length}} 项 · 每页 {{pageSize}} 项</span><button class="button ghost" :disabled="page===1" @click="page--">上一页</button><span>{{page}} / {{pageCount}}</span><button class="button ghost" :disabled="page===pageCount" @click="page++">下一页</button></footer>
</section>
</template>
