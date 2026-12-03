<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,ref,watch} from 'vue'
import {ascending} from '../columnSort'
import {api} from '../api'
import {useWorkspace} from '../workspace'
import {bytes,date,isNotice,key} from '../domain'
import {nodeDisplayName,nodeRegionLabel} from '../nodePresentation'
import {latencyEvidence,monitorEvidence,type ReadingEvidence} from '../readingEvidence'
import {latencyTargetId} from '../latencyTargets'
import {airportAccounts} from '../airportViewing'
import {airportBeats,airportFaults,beatTone,type AirportBeat,type AirportFault} from '../airportPulse'
import type {QualityEvidence} from '../nodeQuality'
import {readQualityBatch} from '../qualityBatch'
import {airportFailureKind,excludedFailure,airportReport,airportNodeStats,airportExitSummary,filterAirportNodes} from '../airportReport'
import {exitLanding} from '../exitLanding'
import {readUsage,shanghaiDay,shiftDay,type UsageReport} from '../usageDaily'
import {hideHoverTip,showHoverTip} from '../hoverTip'
import TrendChart from './TrendChart.vue'
import UiSelect from './UiSelect.vue'
const props=defineProps<{initialAirportId?:string;initialAccountId?:string}>(),emit=defineEmits<{'airport-change':[id:string]}>()
const w=useWorkspace(),airport=ref(props.initialAirportId||w.airports.value[0]?.id||''),data=ref<Record<string,QualityEvidence>>({}),usage=ref<UsageReport|null>(null),price=ref<number|null>(null),savingPrice=ref(false),busy=ref(false),selectedBeat=ref<AirportBeat|null>(null)
const readLabels={history:'检测历史',usage:'用量',settings:'月费设置'}
type ReportSource=keyof typeof readLabels
const readErrors=ref<Partial<Record<ReportSource,{message:string;kept:boolean}>>>({})
const visibleReadErrors=computed(()=>(Object.keys(readLabels) as ReportSource[]).flatMap(source=>{
 const failure=readErrors.value[source]
 return failure?[{source,...failure}]:[]
}))
const account=ref(props.initialAccountId||'all')
const accounts=computed(()=>airportAccounts(w.airports.value.filter(a=>a.id===airport.value)))
const accountLedger=computed(()=>accounts.value.filter(a=>account.value==='all'||a.subscription.id===account.value).map(({subscription:s})=>{
 const saved=usage.value?.accounts.find(a=>a.airport_id===airport.value&&a.subscription_id===s.id)
 const u=s.usage
 const remaining=saved?.remaining??(u?.total!=null&&u.upload!=null&&u.download!=null?Math.max(0,u.total-u.upload-u.download):null)
 return {id:s.id,name:s.name,remaining,expires:u?.expire?new Date(u.expire*1000).toISOString():'',updated:saved?.remaining!=null?saved.captured_at:u?.updated_at}
}))
const evidenceList=ref<{label:string;records:ReadingEvidence[]}|null>(null)
const region=ref('all'),line=ref('all'),protocol=ref('all')
const airportNodes=computed(()=>w.nodes.value.filter(n=>!isNotice(n)&&w.nodeAirportId(n)===airport.value))
const nodes=computed(()=>filterAirportNodes(airportNodes.value.filter(n=>account.value==='all'||n.profile_id===account.value),region.value,line.value,protocol.value))
const latencyCoverage=computed(()=>nodes.value.filter(n=>{
 const reads=data.value[key(n)]?.reads
 return reads?.latency.complete&&reads.monitor.complete
}).length)
const recordsPanel=ref<HTMLElement>(),recordLimit=ref(30)
watch(evidenceList,list=>{recordLimit.value=30;if(list)void nextTick(()=>recordsPanel.value?.focus())})
const filtered=computed(()=>region.value!=='all'||line.value!=='all'||protocol.value!=='all')
const regions=computed(()=>[...new Set(airportNodes.value.map(n=>n.country_code).filter(Boolean))].sort())
const protocols=computed(()=>[...new Set(airportNodes.value.map(n=>n.type))].sort())
const report=computed(()=>airportReport(nodes.value,data.value))
const exitSummary=computed(()=>airportExitSummary(nodes.value,data.value))
const hasExitSummary=computed(()=>!!(exitSummary.value.purityCount||exitSummary.value.purityIssueNodes||exitSummary.value.cfCount))
const hasReportSummary=computed(()=>!!report.value.total||hasExitSummary.value||(!filtered.value&&usage.value?.accounts.some(a=>a.airport_id===airport.value)))
const rankSearch=ref(''),onlyProblems=ref(false)
type RankField='name'|'responseRate'|'total'|'median'|'volatility'|'purity'|'lastFailure'
const rankField=ref<RankField>()
const rankColumns:{id:RankField;label:string}[]=[{id:'name',label:'节点'},{id:'responseRate',label:'响应率'},{id:'total',label:'轮数'},{id:'median',label:'稳定延迟中位数'},{id:'volatility',label:'波动（P90−P10）'},{id:'purity',label:'多源信誉'},{id:'lastFailure',label:'最近一次失败'}]
function sortRank(field:RankField){rankField.value=rankField.value===field?undefined:field}
const ranks=computed(()=>{
 const query=rankSearch.value.trim().toLowerCase()
 return nodes.value.map(node=>{
  const ev=data.value[key(node)]
  const landing=exitLanding(node,ev?.services||[])
  const historyIncomplete=!ev||!ev.reads.latency.complete||!ev.reads.monitor.complete
  return {node,...airportNodeStats(ev),historyIncomplete,purity:landing.purity,reputationSources:landing.reputationSources.filter(s=>s.risk!==null&&s.id!=='cf_risk'),reputationIssues:landing.reputationIssues,cfChallenge:landing.cfChallenge}
 }).filter(row=>{
  if(onlyProblems.value&&!((row.responseRate!==null&&row.responseRate<90)||!!row.lastFailure||(row.purity.score!==null&&row.purity.score<50)||row.purity.divergent||row.purity.singleFallback||(row.purity.score===null&&row.reputationIssues.length>0)||row.cfChallenge.tone==='bad'))return false
  if(!query)return true
  const hay=[nodeDisplayName(row.node),row.node.display_name,w.nodeSubscriptionName(row.node),row.node.country_code,nodeRegionLabel(row.node.country_code)].join(' ').toLowerCase()
  return hay.includes(query)
 }).sort((a,b)=>{
  const field=rankField.value
  if(!field)return Number(a.historyIncomplete)-Number(b.historyIncomplete)||Number(a.total<3)-Number(b.total<3)||ascending(a.responseRate===null?null:-a.responseRate,b.responseRate===null?null:-b.responseRate)||ascending(a.median,b.median)
  const value=(r:typeof a)=>field==='name'?nodeDisplayName(r.node):field==='lastFailure'?(r.lastFailure?Date.parse(r.lastFailure.time):null):field==='purity'?r.purity.score:r.historyIncomplete?null:r[field]
  return ascending(value(a),value(b))
 })
})
async function inspectNode(node:typeof nodes.value[number]){w.page.value='home';await nextTick();w.viewRequest.value=node}
const ms=(value:number|null)=>value===null?'—':Math.round(value)+' ms'
const responseTone=(value:number|null)=>value===null?'':value<80?'bad':value<=95?'warn':'good'
watch([airport,account,region,line,protocol],()=>{evidenceList.value=null;selectedBeat.value=null;hideHoverTip()})
// 相邻已保存测试按时段聚合，打开时保留每份原记录。
const pulse=computed(()=>{
 const beats=airportBeats(nodes.value.map(n=>({key:key(n),name:nodeDisplayName(n),tests:data.value[key(n)]?.tests||[]})))
 return {beats:beats.slice(-60),all:beats,faults:airportFaults(beats)}
})
function beatTitle(b:AirportBeat){const failed=b.nodes.filter(n=>!n.responded).map(n=>n.name),shown=failed.slice(0,8).join('、')+(failed.length>8?` 等 ${failed.length} 个`:'');return date(b.start)+' · '+b.responded+'/'+b.total+' 个节点有响应 · '+(failed.length?'失败：'+shown:'全部节点有响应')}
function periodRecords(beats:AirportBeat[],fault?:AirportFault){
 const byKey=new Map(nodes.value.map(n=>[key(n),n]))
 return beats.flatMap(b=>b.nodes.flatMap(item=>{
  const node=byKey.get(item.key)
  if(!node||fault&&(item.responded||fault.nodeKey&&fault.nodeKey!==item.key))return []
  return (item.tests||[]).map(t=>latencyEvidence(node,t))
 }))
}
function selectBeat(b:AirportBeat){
 selectedBeat.value=b;evidenceList.value={label:beatTitle(b),records:periodRecords([b])};hideHoverTip()
}
function selectFault(f:AirportFault){
 selectedBeat.value=null
 const beats=pulse.value.all.filter(b=>b.start>=f.start&&(!f.end||(f.kind==='node'?b.start<f.end:b.start<=f.end)))
 evidenceList.value={label:f.detail,records:periodRecords(beats,f)}
}
function selectFailureKind(kind:string){
 selectedBeat.value=null
 const records:ReadingEvidence[]=[]
 for(const n of nodes.value){
  const e=data.value[key(n)]
  for(const t of e?.tests||[]){
   for(const target of new Set((t.samples||[]).filter(s=>!s.success&&!excludedFailure(s.error||'')&&airportFailureKind(s.error||'')===kind).map(s=>latencyTargetId(s.target)||'all')))records.push(latencyEvidence(n,t,target))
  }
  for(const s of e?.monitor||[])if(s.probe_type==='rtt'&&!s.success&&!excludedFailure(s.error_class||'')&&airportFailureKind(s.error_class||'')===kind)records.push(monitorEvidence(n,s))
 }
 evidenceList.value={label:kind+' · 原始记录',records}
}
function inspectLastFailure(row:typeof ranks.value[number]){
 const latest=row.rounds.filter(r=>r.responses<r.total).at(-1)
 if(!latest)return
 const records=new Map<string,ReadingEvidence>()
 for(const site of latest.series)for(const point of site.points){
  for(const test of point.latencyTests||[])if(test.samples?.some(s=>!s.success&&!excludedFailure(s.error||'')))records.set('test:'+test.attempt_id,latencyEvidence(row.node,test))
  for(const sample of point.monitorSamples||[])if(!sample.success&&!excludedFailure(sample.error_class||''))records.set('sample:'+sample.sample_id,monitorEvidence(row.node,sample))
 }
 const [only]=records.values()
 if(only&&records.size===1){w.openEvidence(only);return}
 evidenceList.value={label:row.node.display_name+' · 最近一次失败',records:[...records.values()]}
}

const traffic=computed(()=>{const accounts=new Set(usage.value?.accounts.filter(a=>a.airport_id===airport.value&&(account.value==='all'||a.subscription_id===account.value)).map(a=>a.account_key));const values=usage.value?.intervals.filter(i=>accounts.has(i.account_key)&&i.bytes!==null).map(i=>i.bytes!)||[];return values.length?values.reduce((a,b)=>a+b,0):null})
const cost=computed(()=>price.value!==null&&price.value>0&&traffic.value!==null&&traffic.value>0?price.value/(traffic.value/1e9):null)
watch(airport,()=>{account.value='all';emit('airport-change',airport.value);region.value='all';line.value='all';protocol.value='all';void refresh()})
let generation=0,readAirport=''
async function refresh(){
 const token=++generation,selectedAirport=airport.value,requestedNodes=airportNodes.value.slice()
 busy.value=true;readErrors.value={};selectedBeat.value=null;evidenceList.value=null
 if(readAirport!==selectedAirport){readAirport=selectedAirport;data.value={};usage.value=null;price.value=null}
 const until=new Date().toISOString(),since=new Date(Date.parse(until)-30*86400000).toISOString(),today=shanghaiDay()
 async function read<T>(source:ReportSource,kept:boolean,load:()=>Promise<T>,apply:(value:T)=>void){
  try{
   const value=await load()
   if(token===generation)apply(value)
  }catch(e){
   if(token===generation)readErrors.value[source]={message:e instanceof Error?e.message:String(e),kept}
  }
 }
 try{
  await Promise.all([
   read('history',Object.keys(data.value).length>0,()=>readQualityBatch(requestedNodes,since,until),evidence=>data.value=evidence),
   read('usage',usage.value!==null,()=>readUsage({from:shiftDay(today,-29),until:today,period:'day'},0),report=>usage.value=report),
   read('settings',price.value!==null,()=>api.settings(),current=>price.value=current.airport_monthly_prices?.[selectedAirport]??0),
  ])
 }
 finally{if(token===generation)busy.value=false}
}
async function savePrice(){
 const selectedAirport=airport.value,monthlyPrice=price.value,name=w.airports.value.find(a=>a.id===selectedAirport)?.name||'该机场'
 if(savingPrice.value||!selectedAirport)return
 if(monthlyPrice===null||!Number.isFinite(monthlyPrice)||monthlyPrice<0){w.fail(new Error('月费须为不小于 0 的数字'));return}
 savingPrice.value=true
 try{
  const current=await api.settings(),next={...current,airport_monthly_prices:{...current.airport_monthly_prices,[selectedAirport]:monthlyPrice}}
  await api.saveSettings(next)
  if(airport.value===selectedAirport)delete readErrors.value.settings
  w.notify(name+'的月费已保存到本机设置')
 }catch(e){w.fail(e)}finally{savingPrice.value=false}
}
onMounted(()=>void refresh())
onBeforeUnmount(()=>{generation++;hideHoverTip()})
</script>
<template>
 <section class="settings-section airport-health">
  <div class="section-heading"><div><h2>机场体检 · 近 30 天</h2><p class="muted small">同一订阅节点含历史配置的已保存记录。</p></div><div class="button-group"><UiSelect v-model="airport" aria-label="体检机场"><option v-for="a in w.airports.value" :key="a.id" :value="a.id">{{a.name}}</option></UiSelect><button class="button" :disabled="busy" @click="refresh">{{busy?'读取中…':'刷新报告'}}</button></div></div>
  <div class="report-filters">
   <label>账户<UiSelect v-model="account" aria-label="体检账户"><option value="all">机场全部账户</option><option v-for="a in accounts" :key="a.key" :value="a.subscription.id">{{a.subscription.name}}</option></UiSelect></label>
   <label>地区<UiSelect v-model="region" aria-label="体检地区"><option value="all">全部地区</option><option v-for="code in regions" :key="code" :value="code">{{nodeRegionLabel(code)}}</option></UiSelect></label>
   <label>线路<UiSelect v-model="line" aria-label="体检线路"><option value="all">全部线路</option><option v-for="name in ['专线','高速','流媒体']" :key="name" :value="name">{{name}}</option></UiSelect></label>
   <label>协议<UiSelect v-model="protocol" aria-label="体检协议"><option value="all">全部协议</option><option v-for="name in protocols" :key="name" :value="name">{{name}}</option></UiSelect></label>
   <span class="muted small">{{nodes.length}} / {{airportNodes.length}} 个节点 · 延迟与监测历史已读全 {{latencyCoverage}} / {{nodes.length}}</span>
  </div>
  <div v-if="accountLedger.length" class="health-account-ledger" aria-label="订阅账户余额与到期"><div v-for="a in accountLedger" :key="a.id"><strong>{{a.name||a.id}}</strong><span>剩余 {{a.remaining===null?'未知':bytes(a.remaining)}}</span><span>到期 {{a.expires?date(a.expires):'未知'}}</span><small v-if="a.updated">用量记录 {{date(a.updated)}}</small></div></div>
  <p v-if="filtered" class="muted small">账户用量无法按节点筛选拆分；清除筛选后查看用量和成本。</p>
  <p v-for="failure in visibleReadErrors" :key="failure.source" class="inline-error" role="alert">{{readLabels[failure.source]}}读取失败 · {{failure.message}}<template v-if="failure.kept">（保留上次读到的值）</template></p>
  <p v-if="!busy&&report.incomplete&&report.total" class="muted small">部分节点历史未读完整，以下仅统计已读取记录。</p>
  <p v-if="busy" class="muted" role="status">正在读取历史…</p>
  <template v-else>
   <p v-if="!report.total&&!hasExitSummary" class="report-empty muted">{{readErrors.history||report.incomplete?'暂不能确认近 30 天是否有检测记录':filtered?'当前范围近 30 天没有检测记录':'这个机场近 30 天没有检测记录'}}</p>
   <template v-if="hasReportSummary">
   <div class="health-analysis">
   <aside class="report-metrics" aria-label="体检摘要与成本">
    <div v-if="report.total"><small>响应率</small><strong>{{report.rate===null?'—':report.rate.toFixed(0)+'%'}} <small>（{{report.responses}}/{{report.samples}} 次）</small></strong><small>{{report.total}} 轮中 {{report.failedRounds}} 轮有失败</small></div>
    <div v-if="!filtered"><small>{{account==='all'?'全机场':'本账户'}}近 30 日已观测用量</small><strong>{{traffic===null?'未知':bytes(traffic)}}</strong><small>缺失时段未补零</small></div>
    <div v-if="!filtered&&account==='all'"><small>每 GB 成本估算</small><strong>{{cost===null?'—':'¥'+cost.toFixed(2)}}</strong><small>月费 ÷ 已观测 GB，记录不足时会偏高</small><div class="report-price"><label>月费（元）<input v-model.number="price" type="number" min="0" step="0.01" aria-label="机场月费"></label><button class="button" :disabled="!airport||savingPrice" @click="savePrice">{{savingPrice?'保存中…':'保存月费'}}</button></div></div>
    <div v-if="exitSummary.purityCount||exitSummary.purityIssueNodes||exitSummary.cfCount"><small>出口多源信誉与 CF 盾（已保存）</small><strong v-if="exitSummary.purityAvg!==null" class="report-purity-strong"><span class="report-purity-badge" :class="exitSummary.purityTone">{{exitSummary.purityGrade}}</span><span>均分 {{exitSummary.purityAvg}}</span><small>{{exitSummary.purityClean}} 干净 / {{exitSummary.purityCount}} 已测</small></strong><strong v-else-if="exitSummary.cfCount">CF {{exitSummary.cfGood}}/{{exitSummary.cfCount}} 直通</strong><strong v-else class="report-purity-strong"><span class="report-purity-badge warn">查询异常</span><small>{{exitSummary.purityIssueNodes}} 个节点无有效评分</small></strong><span v-if="exitSummary.purityAvg!==null" class="report-purity-bar" aria-hidden="true"><i :class="exitSummary.purityTone" :style="{width:Math.max(8,exitSummary.purityAvg)+'%'}"/></span><small v-if="exitSummary.purityDivergent||exitSummary.purityFallback||exitSummary.purityIssueNodes" class="report-purity-warn">{{[exitSummary.purityDivergent?`分歧大 ${exitSummary.purityDivergent}`:'',exitSummary.purityFallback?`单源回退 ${exitSummary.purityFallback}`:'',exitSummary.purityIssueNodes?`查询异常 ${exitSummary.purityIssueNodes}`:''].filter(Boolean).join(' · ')}}</small><small v-if="exitSummary.cfCount">CF 盾：{{exitSummary.cfGood}} 直通 · {{exitSummary.cfWarn}} 部分 · {{exitSummary.cfBad}} 易弹</small><small v-else>尚未保存 Cloudflare 人机验证记录</small></div>
   </aside>
   <div v-if="report.total" class="health-observations">
   <h3>平均响应延迟走势</h3><p class="muted small">按天汇总有响应样本，站点和检测条件可能不同。</p><TrendChart :points="report.trend" unit="ms" label="近30日平均响应延迟"/>
   <h3>节点心跳</h3><p class="muted small">每格聚合至少两个节点相邻保存的检测，间隔不超过 10 分钟。选择时段可查各节点的原始检测。</p>
   <template v-if="pulse.beats.length">
    <div class="airport-beats" role="group" :aria-label="'近 30 天 '+pulse.beats.length+' 个观察时段的节点响应比例'"><button v-for="b in pulse.beats" :key="b.id" type="button" class="beat-cell" :class="[beatTone(b),{selected:selectedBeat?.id===b.id}]" :aria-label="beatTitle(b)" @mouseenter="showHoverTip($event,beatTitle(b))" @mouseleave="hideHoverTip" @click="selectBeat(b)"/></div>
    <p class="beat-legend">绿＝≥90% 节点有响应 · 橙＝50%–90% · 红＝<50%</p>

   </template>
   <p v-else class="muted small">近 30 天没有符合聚合条件的观察时段。</p>
   <h3>故障记录</h3><p class="muted small">列出过半节点无响应的观察时段，以及连续三个观察时段无响应的节点。</p>
   <p v-if="!pulse.faults.length" class="muted">已读取的记录里没有这两类故障。</p>
   <div v-else class="fault-list"><div v-for="(f,index) in pulse.faults" :key="index" class="fault-row"><button class="text-button fault-kind" :class="f.kind" @click="selectFault(f)">{{f.kind==='round'?'时段异常':'连续无响应'}}</button><span class="fault-time">{{date(f.start)}} – {{f.end?date(f.end):'之后无恢复记录'}}</span><strong>{{f.nodes}} 个节点</strong><small>{{f.detail}}<template v-if="f.names.length"> · {{f.names.slice(0,3).join('、')}}{{f.names.length>3?' 等':''}}</template></small></div></div>
   <h3>失败类型</h3><p v-if="!report.failures.length" class="muted">已读取记录没有失败样本</p><div v-for="[kind,count] in report.failures" :key="kind" class="compact-row"><button type="button" class="text-button" @click="selectFailureKind(kind)">{{kind}}</button><strong>{{count}} 次</strong></div>
   </div>
   </div>
   </template>
  </template>
  <section v-if="evidenceList" ref="recordsPanel" tabindex="-1" class="health-records" aria-label="体检原始记录"><header><h3>{{evidenceList.label}} · {{evidenceList.records.length}} 份记录</h3><button class="text-button" @click="evidenceList=null;selectedBeat=null">收起</button></header>
   <button v-for="(e,i) in evidenceList.records.slice(0,recordLimit)" :key="i" class="text-button" @click="w.openEvidence(e)"><time>{{date(e.observedAt)}}</time><strong>{{e.node.display_name}}</strong><span>{{e.source==='monitor'?'监测':'检测'}} · {{e.sampleId||e.attemptId||'编号未知'}}</span></button>
   <button v-if="evidenceList.records.length>recordLimit" class="text-button" @click="recordLimit+=30">显示更多原始记录 · 已显示 {{recordLimit}} / {{evidenceList.records.length}}</button>
   <p v-if="!evidenceList.records.length" class="small muted">已读范围没有可定位的原始记录。</p></section>
  <section v-if="!busy&&(!readErrors.history||Object.keys(data).length)" class="report-rank">
   <div class="rank-head">
    <h3>节点排行</h3>
    <div class="rank-controls">
     <input v-model="rankSearch" type="search" class="rank-search" placeholder="筛选节点名、地区或订阅" aria-label="筛选排行节点">
     <button type="button" class="rank-filter-pill" :aria-pressed="onlyProblems" @click="onlyProblems=!onlyProblems">仅看有问题</button>
    </div>
   </div>
   <div class="rank-table-wrap"><table><thead><tr><th v-for="col in rankColumns" :key="col.id" :aria-sort="rankField===col.id?'ascending':'none'"><button type="button" class="text-button" @click="sortRank(col.id)">{{col.label}}{{rankField===col.id?' ↑':''}}</button></th></tr></thead>
    <tbody><tr v-for="row in ranks" :key="key(row.node)"><td><button class="text-button rank-node" @click="inspectNode(row.node)">{{nodeDisplayName(row.node)}}</button><small v-if="w.nodeSubscriptionName(row.node)" class="rank-account">{{w.nodeSubscriptionName(row.node)}}</small></td><td :class="responseTone(row.responseRate)" :title="row.historyIncomplete&&!row.samples?'没有已读取的采样':`${row.responses}/${row.samples} 次响应`">{{row.responseRate===null?'—':row.responseRate.toFixed(0)+'%'}}<small v-if="row.historyIncomplete" class="rank-low">历史未读完整</small><small v-else-if="row.total<3" class="rank-low">轮数少</small></td><td>{{row.historyIncomplete?(row.total?'已读 '+row.total:'—'):row.total}}</td><td>{{ms(row.median)}}</td><td title="慢的时候比快的时候多多少（P90−P10）；至少5轮有稳定延迟后显示">{{ms(row.volatility)}}</td><td class="rank-purity-cell" :title="row.purity.title"><template v-if="row.reputationSources.length>=2"><div class="rank-rep-chips"><span v-for="src in row.reputationSources" :key="src.id" class="rank-rep-chip" :class="src.tone" :title="src.detail"><b>{{src.name}}</b><i>{{src.risk}}</i></span><span v-if="row.purity.divergent" class="report-purity-badge compact warn">分歧</span></div></template><template v-else-if="row.purity.score!==null"><span class="report-purity-badge compact" :class="row.purity.tone">{{row.purity.singleFallback?`单源 ${row.purity.score}`:`${row.purity.grade} ${row.purity.score}`}}</span></template><span v-else-if="row.reputationIssues.length" class="report-purity-badge compact warn">查询异常</span><span v-else class="muted">—</span></td><td :title="row.lastFailure?.detail"><button v-if="row.lastFailure" class="text-button" @click="inspectLastFailure(row)">{{date(row.lastFailure.time)}}</button><span v-else>—</span></td></tr></tbody>
   </table></div>
   <p v-if="!ranks.length" class="muted small">当前筛选范围没有节点。</p>
  </section>
 </section>
</template>
<style scoped>
.report-rank :is(th,td):first-child{min-inline-size:8rem}
.rank-low{margin-left:6px;color:var(--cst-muted);font-size:11px;font-weight:500;padding:1px 5px;border-radius:4px;background:var(--cst-panel-2)}
.report-filters{display:flex;align-items:end;gap:12px;flex-wrap:wrap;margin:14px 0;padding:12px 14px;background:var(--cst-panel-2);border:1px solid var(--cst-line);border-radius:var(--cst-radius-sm)}.report-filters label{display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:550;color:var(--cst-muted)}.report-filters .small{margin-bottom:8px;margin-left:auto;font-weight:550}.report-rank{margin-top:22px;padding-top:18px;border-top:1px solid var(--cst-line)}.rank-table-wrap{overflow:auto;border:1px solid var(--cst-line);border-radius:var(--cst-radius-sm);background:var(--cst-panel);margin-top:10px}.report-rank table{width:100%;border-collapse:collapse;font-size:12.5px}.report-rank th,.report-rank td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--cst-line)}.report-rank th{white-space:nowrap;background:var(--cst-panel-2);font-weight:650;color:var(--cst-muted)}.report-rank tbody tr:hover{background:color-mix(in srgb,var(--cst-panel-2) 65%,var(--cst-panel))}.report-rank td:not(:first-child){white-space:nowrap;font-variant-numeric:tabular-nums}.rank-node{white-space:normal;text-align:left;font-weight:600}
.report-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin:16px 0}.report-metrics>div{display:flex;flex-direction:column;gap:6px;padding:14px 16px;background:var(--cst-panel-2);border:1px solid var(--cst-line);border-radius:var(--cst-radius-sm)}.report-metrics strong{font-size:22px;font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums}.report-metrics strong small{font-size:12px;font-weight:450;color:var(--cst-muted)}.report-metrics small{color:var(--cst-muted);font-size:11.5px}.report-price{display:flex;align-items:end;gap:8px;margin-top:8px;padding-top:8px;border-top:1px dashed var(--cst-line)}.report-price label{font-size:12px;color:var(--cst-muted)}.report-price input{width:100px;display:block;margin-top:4px;min-height:32px;padding:4px 8px;border:1px solid var(--cst-line-strong);border-radius:7px;background:var(--cst-panel);color:var(--cst-text)}.report-empty{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;margin:16px 0;padding:18px;border:1px dashed var(--cst-line-strong);border-radius:var(--cst-radius-sm);background:var(--cst-panel-2)}.airport-beats{display:flex;gap:3px;height:22px;margin:10px 0 8px;padding:3px;border-radius:7px;background:var(--cst-panel-2);border:1px solid var(--cst-line)}.beat-legend{margin:0 0 14px;font-size:11px;line-height:1.5;color:var(--cst-muted)}.beat-cell{flex:1 1 0;min-width:3px;padding:0;border:0;border-radius:3px;background:var(--cst-empty-bg);cursor:pointer;transition:transform .12s}.beat-cell:hover{transform:scaleY(1.12)}.beat-cell.good{background:var(--cst-good)}.beat-cell.warn{background:var(--cst-warn)}.beat-cell.bad{background:var(--cst-bad)}.beat-cell.selected{outline:2px solid var(--cst-accent);outline-offset:2px}.beat-detail{margin:0 0 14px;padding:8px 12px;border-radius:7px;background:var(--cst-accent-soft);color:var(--cst-accent);font-size:12px;font-weight:550;line-height:1.5}.fault-list{display:flex;flex-direction:column;margin:8px 0 16px;border:1px solid var(--cst-line);border-radius:var(--cst-radius-sm);overflow:hidden}.fault-row{display:grid;grid-template-columns:88px 164px 70px minmax(0,1fr);gap:10px;align-items:center;padding:9px 12px;border-top:1px solid var(--cst-line);font-size:12px;background:var(--cst-panel)}.fault-row:first-child{border-top:0}.fault-kind{display:inline-block;padding:2px 7px;border-radius:5px;font-size:11px;font-weight:600;text-align:center;white-space:nowrap}.fault-kind.round{background:var(--cst-bad-bg);color:var(--cst-bad)}.fault-kind.node{background:var(--cst-warn-bg);color:var(--cst-warn)}.fault-time{color:var(--cst-muted);white-space:nowrap;font-variant-numeric:tabular-nums}.fault-row strong{font-weight:650;font-variant-numeric:tabular-nums}.fault-row small{color:var(--cst-muted);line-height:1.5}@media(max-width:800px){.report-metrics{grid-template-columns:1fr}.fault-row{grid-template-columns:76px minmax(0,1fr) 56px}.fault-row small{grid-column:1/-1}}
.airport-health.settings-section{padding:20px 22px;border:1px solid var(--cst-line);border-radius:14px;background:var(--cst-panel);box-shadow:var(--cst-shadow)}
.airport-health>.section-heading{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}.airport-health>.section-heading h2{font-size:20px}.airport-health>.section-heading p{margin:6px 0 0}
.airport-health .report-filters{background:var(--cst-panel-2);border:1px solid var(--cst-line);border-radius:12px;padding:12px 14px;margin:14px 0 20px}
.health-analysis{display:grid;grid-template-columns:256px minmax(0,1fr);gap:22px;align-items:start}
.health-analysis .report-metrics{display:flex;flex-direction:column;gap:12px;margin:0;border-right:0;padding-right:0;position:sticky;top:calc(var(--cst-nav-height,58px) + 20px)}
.health-analysis .report-metrics>div{padding:14px 16px;border:1px solid var(--cst-line);border-radius:12px;background:var(--cst-panel-2);gap:6px}
.health-analysis .report-metrics strong{font-size:24px;font-weight:650}
.health-analysis .report-metrics strong small{display:block;margin-top:4px}.health-analysis .report-price{flex-wrap:wrap;gap:8px;border-top:1px dashed var(--cst-line);padding-top:8px}
.health-observations{min-width:0;padding:16px 18px;border:1px solid var(--cst-line);border-radius:12px;background:var(--cst-panel-2)}.health-observations h3{margin:20px 0 7px;font-size:14px}.health-observations h3:first-child{margin-top:0}.health-observations p{line-height:1.7}
.health-observations .airport-beats{padding:4px;border:1px solid var(--cst-line);border-radius:8px;background:var(--cst-panel);height:28px}.health-observations .beat-cell{max-width:36px;border-radius:3px}
.airport-health .report-rank{margin-top:24px;padding-top:18px}.report-purity-strong{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.report-purity-badge{display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;font-size:13px;font-weight:750;line-height:1.35;border:1px solid transparent;white-space:nowrap}.report-purity-badge.compact{font-size:11px;padding:1px 7px}.report-purity-badge.good{color:var(--cst-good);background:var(--cst-good-bg);border-color:color-mix(in srgb,var(--cst-good) 28%,transparent)}.report-purity-badge.warn{color:var(--cst-warn);background:var(--cst-warn-bg);border-color:color-mix(in srgb,var(--cst-warn) 32%,transparent)}.report-purity-badge.bad{color:var(--cst-bad);background:var(--cst-bad-bg);border-color:color-mix(in srgb,var(--cst-bad) 28%,transparent)}.report-purity-bar{display:block;width:100%;height:5px;border-radius:999px;overflow:hidden;background:var(--cst-aurora-track,var(--cst-line))}.report-purity-bar i{display:block;height:100%;border-radius:inherit}.report-purity-bar i.good{background:var(--cst-aurora-good,var(--cst-good))}.report-purity-bar i.warn{background:var(--cst-aurora-warn,var(--cst-warn))}.report-purity-bar i.bad{background:linear-gradient(90deg,#e11d48 0%,#fb7185 100%)}.report-purity-warn{color:var(--cst-warn)!important;font-weight:600}.rank-purity-cell{white-space:normal!important;min-width:168px}.rank-rep-chips{display:flex;flex-wrap:wrap;align-items:center;gap:4px}.rank-rep-chip{display:inline-flex;align-items:center;gap:3px;padding:1px 6px;border-radius:6px;border:1px solid var(--cst-line);background:var(--cst-panel-2);font-size:10.5px;line-height:1.45;font-variant-numeric:tabular-nums}.rank-rep-chip b{font-weight:600;color:var(--cst-muted)}.rank-rep-chip i{font-style:normal;font-weight:750}.rank-rep-chip.good i{color:var(--cst-good)}.rank-rep-chip.good{border-color:color-mix(in srgb,var(--cst-good) 24%,var(--cst-line))}.rank-rep-chip.warn i{color:var(--cst-warn)}.rank-rep-chip.warn{border-color:color-mix(in srgb,var(--cst-warn) 28%,var(--cst-line))}.rank-rep-chip.bad i{color:var(--cst-bad)}.rank-rep-chip.bad{border-color:color-mix(in srgb,var(--cst-bad) 26%,var(--cst-line))}.rank-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.rank-head h3{margin:0}.rank-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.rank-search{min-width:190px;min-height:32px;padding:4px 10px;border:1px solid var(--cst-line-strong);border-radius:9px;background:var(--cst-panel-2);color:var(--cst-text);font-size:12.5px}.rank-filter-pill{min-height:32px;padding:0 12px;border:1px solid var(--cst-line-strong);border-radius:999px;background:var(--cst-panel-2);color:var(--cst-muted);font-size:12px;font-weight:600;cursor:pointer}.rank-filter-pill[aria-pressed=true]{background:color-mix(in srgb,var(--cst-warn,#b45309) 12%,var(--cst-panel));border-color:color-mix(in srgb,var(--cst-warn,#b45309) 45%,transparent);color:var(--cst-warn,#b45309)}.airport-health .rank-table-wrap{border-radius:12px}.rank-account{display:block;font-size:11px;color:var(--cst-muted);margin-top:5px}.airport-health .rank-node{justify-content:flex-start}
@media(max-width:1000px){.health-analysis{grid-template-columns:minmax(0,1fr);gap:18px}.health-analysis .report-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;position:static}.health-analysis .report-metrics strong{font-size:22px}}
@media(max-width:680px){.health-analysis .report-metrics{grid-template-columns:minmax(0,1fr)}.health-analysis .report-price{flex-wrap:nowrap}}
</style>

<style scoped>
.health-account-ledger>div{display:flex;flex-wrap:wrap;gap:6px 18px;align-items:baseline;padding:6px 0;border-bottom:1px solid var(--cst-line);font-size:12px}.health-account-ledger small{color:var(--cst-muted)}
.health-records{margin:16px 0;padding:12px;border:1px solid var(--cst-line);border-radius:10px}.health-records header,.health-records>button{display:flex;align-items:baseline;flex-wrap:wrap;gap:10px}.health-records header{justify-content:space-between}.health-records>button{width:100%;text-align:start;overflow-wrap:anywhere;border-top:1px solid var(--cst-line);padding:6px 0}.health-records time{font-variant-numeric:tabular-nums}
</style>
