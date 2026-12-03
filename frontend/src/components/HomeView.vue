<script setup lang="ts">
import {readerIdentity} from './home/observationReading'
import {useObservationScope} from './home/useObservationScope'
import {type Business,type Segment} from './home/observationScope'
import {exitLanding} from '../exitLanding'
import {entryCountry,isAnycast,routeKind} from '../entryPath'
import {ascending} from '../columnSort'
import {inspectorMedian,inspectorSamples,latencySiteSamples,latencyCellValue,stableLatency} from '../inspectorLatency'
import {readLatencyHistoryWithConfig,latencyHistorySplit} from '../latencyHistory'
import {sortSiteRows} from '../siteQualityView'
import {latestServices,readQuality,multiSiteQuality,qualityGroups,downloadEvidence,latencyReadComplete,qualityMatchesGate,type QualityEvidence,type SiteQualityMetric} from '../nodeQuality'
import {mapLimited} from '../api'
import {latencyTargetId} from '../latencyTargets'
import {serviceAvailability,downloadGroup,servicePassed} from '../sharedResults'
import {attemptTone} from '../measurementRounds'
import {computed,nextTick,onBeforeUnmount,onMounted,provide,ref,shallowReactive,shallowRef,watch} from 'vue'
import {useWorkbenchWindow} from './home/workbenchWindow'
import HomeWorkbench from './home/HomeWorkbench.vue'
import {homeModelKey,latencyVerdict,weeklyHistoryKey,weeklySummary,type WeeklySummary} from './home/homeModel'
import {useWorkspace} from '../workspace'
import {api} from '../api'
import {date,isReputationRule,sameHistoryRecords,downloadReading,downloadPeakSpeed,downloadAverageSpeed,downloadTone,downloadOutcome,downloadConnectionSeconds,downloadSourceName,key,outcomeLabel,sampleFor,targets,type NodeOption,type Project,type Attempt} from '../domain'
import {airportNodeCount as countAirportNodes} from '../airportViewing'
import {attemptStatus,downloadNoDataReason,triggerLabel} from '../measurementRounds'
import {unobservedState,latencyPointLabel,createPresentationCache,manualLatencyPoint,monitorLatencyPoints,monitorHTTPServices,type TrendPoint} from '../presentation'
import {unlockGroupDetailFor} from '../unlock'
import {displayUnlockGroups} from '../unlockGroupStore'
import Modal from './Modal.vue'
import MeasurementResults from './MeasurementResults.vue'
import {nodeDisplayName,nodeRegion} from '../nodePresentation'
const w=useWorkspace(),inlineTab=ref<'round'|'history'>('round'),keepOpen=ref(false),picker=ref(false),currentPage=ref(1),hoverNode=ref<NodeOption|null>(null),activeRound=ref<TrendPoint|null>(null),hoverMode=ref<Exclude<Project,'combined'>>('latency'),monitorErrors=ref<Record<string,string>>({}),monitorData=ref<Record<string,import('../domain').MonitorSample[]>>({}),monitorHTTPData=ref<Record<string,import('../domain').MonitorSample[]>>({}),monitorHTTPErrors=ref<Record<string,string>>({})
const serviceDetail=ref<Attempt|null>(null)
const serviceDetailPoint=computed<TrendPoint|null>(()=>serviceDetail.value?{id:serviceDetail.value.attempt_id,time:serviceDetail.value.finished_at||serviceDetail.value.requested_at,value:null,tone:attemptTone(serviceDetail.value),description:'已保存服务证据 · 端点响应不代表登录、播放或聊天可用',attempts:[serviceDetail.value],source:'manual',trigger:serviceDetail.value.trigger_type as TrendPoint['trigger']}:null)
const latestServiceCache=new Map<string,{q?:Attempt[];w?:Attempt[];map:Map<string,Attempt>}>()
function latestServiceMap(n:NodeOption){
 const k=key(n),q=qualityData.value[k]?.services,ws=w.services.value[k],cached=latestServiceCache.get(k)
 if(cached&&cached.q===q&&cached.w===ws)return cached.map
 const map=new Map<string,Attempt>()
 for(const a of latestServices([...(q||[]),...(ws||[])])){const id=a.service_id||a.rule.service_id;if(id)map.set(id,a)}
 latestServiceCache.set(k,{q,w:ws,map})
 return map
}
function shownService(n:NodeOption,id:string){const saved=latestServiceMap(n).get(id);return w.sort.value==='service'?w.summaryService(n,id)||saved:saved}
function showServiceEvidence(attempt:Attempt){serviceDetail.value=attempt}
function showService(n:NodeOption,id:string){const a=shownService(n,id);if(a)serviceDetail.value=a;else w.inspectNode.value=n}
const nodeActivities=computed(()=>{const result:Record<string,{state:string;label:string}>={};for(const q of w.queue.value){const k=key(q.node),state=w.pendingStart.value&&(q.id===w.pendingStart.value.requestId||w.pendingStart.value.kind==='latency'&&q.project==='latency'&&q.state==='running'&&!q.batchId)?'unknown':q.attempt?.persistence_state==='saving'?'saving':q.attempt?.persistence_state==='failed'?'save_failed':q.state;const rank=(s:string)=>({running:6,cancelling:7,saving:5,queued:4,save_failed:3,failed:2,completed:1}[s]||0);if(!result[k]||rank(state)>rank(result[k].state))result[k]={state,label:({unknown:'启动待确认',running:'检测中',cancelling:'正在取消',saving:'结果已到 · 保存中',queued:'等待检测',save_failed:'保存失败 · 结果保留',failed:'检测已结束 · 查看结果',completed:'检测已结束',cancelled:'已取消',not_executed:'未执行'} as Record<string,string>)[state]||state}}return result})
const qualityView=ref(true),compareOpen=ref(false),compareTarget=ref(w.displayTarget.value),qualityGate=ref('all'),qualitySort=ref('existing'),protocolFilter=ref('all')
const qualityData=ref<Record<string,QualityEvidence>>({}),qualityErrors=ref<Record<string,string>>({}),qualityLoading=ref(false),qualityCutoff=ref(new Date().toISOString())
const qualityGeneration=ref(0),scopeRevision=ref(0)
const siteTarget=ref('cloudflare'),siteSort=ref<SiteQualityMetric|'existing'>('existing'),siteGate=ref('all')
const siteSummaries=computed(()=>Object.fromEntries(w.proxyNodes.value.flatMap(n=>{const e=qualityData.value[key(n)];return e?[[key(n),multiSiteQuality(n,e)]]:[]})))
const selectedSite=(n:NodeOption)=>siteSummaries.value[key(n)]?.find(s=>s.targetId===siteTarget.value)
const qualityInflight=new Map<string,Promise<void>>()
const qualityCompareNodes=computed(()=>w.selectedNodes.value)
let pendingQualityData:Record<string,QualityEvidence>={}
let pendingQualityErrors:Record<string,string>={}
let pendingQualityCount=0
let qualityFlushTimer:ReturnType<typeof setTimeout>|undefined
function clearQualityBuffer(){if(qualityFlushTimer){clearTimeout(qualityFlushTimer);qualityFlushTimer=undefined}pendingQualityData={};pendingQualityErrors={};pendingQualityCount=0}
function flushQualityBuffer(active:number){
 if(active!==qualityGeneration.value)return
 if(qualityFlushTimer){clearTimeout(qualityFlushTimer);qualityFlushTimer=undefined}
 if(!pendingQualityCount)return
 const data=pendingQualityData,errs=pendingQualityErrors
 pendingQualityData={};pendingQualityErrors={};pendingQualityCount=0
 for(const [k,e] of Object.entries(data)){qualityData.value[k]=e;w.landingEvidence.value[k]=e.services;delete qualityErrors.value[k]}
 for(const [k,err] of Object.entries(errs)){qualityErrors.value[k]=err}
}
function resetQualityState(){qualityGeneration.value++;clearQualityBuffer();latestServiceCache.clear();qualityData.value={};qualityErrors.value={}}
let qualityReaders=0
async function readQualityNodes(nodes:NodeOption[],refresh=false,needed?:()=>boolean){
 if(refresh){scopeRevision.value++;resetQualityState();qualityCutoff.value=new Date().toISOString()}
 const active=qualityGeneration.value,until=qualityCutoff.value
 const since=new Date(Date.parse(until)-w.hours.value*3600000).toISOString()
 const missing=(k:string)=>!qualityData.value[k]&&!pendingQualityData[k]
 const targetNodes=nodes.filter(n=>missing(key(n)))
 if(!targetNodes.length)return
 const batch=targetNodes.length>20
 qualityReaders++;qualityLoading.value=true
 try{
  await mapLimited(targetNodes,targetNodes.length>40?2:4,async n=>{
   const k=key(n),id=active+'|'+k
   // Another viewport, a sort or an explicit refresh may own this node.
   // Recheck at dispatch, including data buffered for the next Vue update.
   while(active===qualityGeneration.value&&(!needed||needed())&&missing(k)){
    const existing=qualityInflight.get(id)
    if(existing)return existing
    if(qualityInflight.size>=4){await Promise.race(qualityInflight.values());continue}
    const request=(async()=>{
     try{
      const evidence=await readQuality(n,since,until)
      if(active!==qualityGeneration.value)return
      if(batch){pendingQualityData[k]=evidence;delete pendingQualityErrors[k]}
      else{qualityData.value[k]=evidence;w.landingEvidence.value[k]=evidence.services;delete qualityErrors.value[k]}
     }catch(error){
      if(active!==qualityGeneration.value)return
      const message=error instanceof Error?error.message:String(error)
      if(batch)pendingQualityErrors[k]=message
      else qualityErrors.value[k]=message
     }
     if(batch){
      pendingQualityCount++
      if(pendingQualityCount>=20)flushQualityBuffer(active)
      else if(!qualityFlushTimer)qualityFlushTimer=setTimeout(()=>flushQualityBuffer(active),120)
     }
    })().finally(()=>qualityInflight.delete(id))
    qualityInflight.set(id,request)
    return request
   }
  })
 }finally{
  flushQualityBuffer(active)
  qualityReaders--
  qualityLoading.value=qualityReaders>0
 }
}
// Only persisted terminal results invalidate the saved-history snapshot. Defer
// while a plan/recovered task is active so its frozen comparison window stays put.
const savedQualityVersion=w.savedHistoryVersion
let appliedQualityVersion=savedQualityVersion.value
watch([savedQualityVersion,()=>w.busy.value],([version,busy])=>{
 if(busy||version===appliedQualityVersion)return
 appliedQualityVersion=version
 scopeRevision.value++
 resetQualityState();qualityLoading.value=false;qualityCutoff.value=new Date().toISOString()
 if(w.page.value!=='home')return
 if(qualityView.value||modeQualityNeedsAll()||metricHeader.value||compareOpen.value)void readCurrentQuality(compareOpen.value?qualityCompareNodes.value:[])
})
const compareCompatible=computed(()=>{const g=qualityCompareNodes.value.map(n=>{const e=qualityData.value[key(n)];const g=e?qualityGroups(e.tests,e.monitor,compareTarget.value)[0]:undefined;return e&&latencyReadComplete(e,g)?g:undefined});return g.length>1&&g.every(v=>v?.comparable&&!v.insufficient&&v.key===g[0]?.key)})
const comparisonDownloadStatus=computed(()=>{
 const evidence=qualityCompareNodes.value.map(n=>qualityData.value[key(n)])
 if(evidence.some(e=>!e||!e.reads.download.complete))return '下载不可比较：读取尚未完整。'
 const attempts=evidence.map(e=>downloadEvidence(e.downloads).valid)
 if(attempts.some(a=>!a))return '下载不可比较：未测或无有效速度。'
 const groups=attempts.map(a=>downloadGroup(a))
 if(groups.some(g=>g.key!==groups[0]?.key))return '下载不可比较：条件或结束类型不同。'
 if(attempts.some(a=>!a!.rule.method||a!.rule.rule_version===undefined||a!.rule.maximum_bytes===undefined||a!.rule.maximum_duration_ns===undefined||!a!.rule.network_path_method||!a!.rule.physical_interface||!a!.rule.dns_mode||!a!.node_type||a!.result?.network_path?.method!==a!.rule.network_path_method||a!.result?.network_path?.interface!==a!.rule.physical_interface||a!.result?.network_path?.dns_mode!==a!.rule.dns_mode||!a!.result?.network_path?.socket_bind_verified||!a!.result?.network_path?.dns_bind_verified||!a!.result?.network_path?.address_family||!a!.result?.network_path?.address_source))return '下载不可比较：方法、上限或出口证据不足。'
 return '历史有效速度条件一致；最近检测状态仍单独核对。'
})
// 比较使用独立对照表；退出时恢复原来的滚动位置，查看中的节点不受影响。
let compareScroll=0
async function openComparison(){compareTarget.value=w.displayTarget.value;compareScroll=window.scrollY;compareOpen.value=true;await readQualityNodes(qualityCompareNodes.value)}
function closeComparison(){if(!compareOpen.value)return;compareOpen.value=false;void nextTick(()=>window.scrollTo({top:compareScroll}))}
watch(()=>qualityCompareNodes.value.length,n=>{if(n<2)closeComparison()})
const presentation=createPresentationCache(w,monitorData,monitorHTTPData)
function savedFollowControls(){try{return window.localStorage.getItem('speedtest-follow-controls')==='true'}catch{return false}}
const followControls=ref(savedFollowControls())
watch(followControls,value=>{try{window.localStorage.setItem('speedtest-follow-controls',String(value))}catch{}})
let monitorGeneration=0,hoverTimer:ReturnType<typeof setTimeout>|undefined,monitorTimer:ReturnType<typeof setInterval>|undefined
const qualitySummaries=computed(()=>Object.fromEntries(Object.entries(qualityData.value).map(([id,e])=>[id,qualityGroups(e.tests,e.monitor,w.displayTarget.value)[0]])))
const allQualityReady=computed(()=>w.proxyNodes.value.every(n=>qualityData.value[key(n)]||qualityErrors.value[key(n)]))
const qualityScopeKey=computed(()=>JSON.stringify(w.proxyNodes.value.map(key).sort()))
const siteRows=computed(()=>{
 let list=w.filteredNodes.value
 if(allQualityReady.value&&siteGate.value!=='all')list=list.filter(n=>{const s=selectedSite(n);return !!s&&(siteGate.value==='rankable'?s.rankable[siteSort.value==='existing'?'p50':siteSort.value]:siteGate.value==='fresh'?s.gates.fresh:siteGate.value==='response'?s.gates.response:s.gates.samples)})
 return list.map(node=>({node,summary:selectedSite(node)}))
})
const siteSortResult=computed(()=>sortSiteRows(siteRows.value,siteSort.value==='existing'?'p50':siteSort.value))
const weeklyStats=ref<Record<string,WeeklySummary>>({}),weeklyErrors=ref<Record<string,string>>({})
const headerSort=ref(''),weeklyUntil=ref(new Date().toISOString())
const weeklyColumn=computed(()=>['responseRate','volatility'].includes(headerSort.value))
const metricHeader=computed(()=>!!headerSort.value&&headerSort.value!=='name'&&!weeklyColumn.value)
const usesWeeklyHistory=computed(()=>['latency','combined'].includes(w.project.value)||qualityGate.value==='response')
const verdictWeekly=computed(()=>headerSort.value==='verdict'&&w.project.value==='latency')
const weeklyFullScope=computed(()=>qualityGate.value==='response'||weeklyColumn.value||verdictWeekly.value)
function weeklyRead(id:string){return !!(weeklyStats.value[id]||weeklyErrors.value[id])}
const weeklyReady=computed(()=>w.proxyNodes.value.every(n=>weeklyRead(weeklyHistoryKey(n))))
const headerSortReady=computed(()=>headerSort.value==='name'||baseVisibleNodes.value.every(n=>weeklyColumn.value?weeklyRead(weeklyHistoryKey(n)):!!(qualityData.value[key(n)]||qualityErrors.value[key(n)])&&(!verdictWeekly.value||weeklyRead(weeklyHistoryKey(n)))))
function sortHeader(column:string){
 headerSort.value=headerSort.value===column?'':column
 currentPage.value=1;closeHover()
 if(headerSort.value==='route')void w.readEntries(baseVisibleNodes.value,false).catch(()=>{})
}
watch([()=>w.sort.value,()=>w.project.value],()=>headerSort.value='')
watch(()=>w.displayTargets.value,ids=>{if(headerSort.value.startsWith('site:')&&!ids.includes(headerSort.value.slice(5)))headerSort.value=''})
const scopeNodes=computed(()=>{let list=w.filteredNodes.value;if(!qualityView.value)return (siteSort.value!=='existing'&&allQualityReady.value?siteSortResult.value.rows:siteRows.value).map(r=>r.node);list=list.filter(n=>protocolFilter.value==='all'||n.type===protocolFilter.value)
 if(qualityGate.value==='response'&&weeklyReady.value)list=list.filter(n=>(weeklyStats.value[weeklyHistoryKey(n)]?.all.responseRate??-1)>=90)
 else if(qualityGate.value!=='all'&&qualityGate.value!=='response'&&allQualityReady.value)list=list.filter(n=>qualityMatchesGate(qualityData.value[key(n)],qualitySummaries.value[key(n)],qualityGate.value,qualityCutoff.value))
 if(qualitySort.value!=='existing'&&allQualityReady.value)list=[...list].sort((a,b)=>{const ga=qualitySummaries.value[key(a)],gb=qualitySummaries.value[key(b)],ea=qualityData.value[key(a)],eb=qualityData.value[key(b)];const valid=(g:typeof ga,e:QualityEvidence|undefined)=>!!g&&!!e&&latencyReadComplete(e,g)&&g.comparable&&(qualitySort.value==='observed'?g.success>=1:!g.insufficient)&&(qualitySort.value!=='p95'||g.success>=20);const av=valid(ga,ea),bv=valid(gb,eb);if(av!==bv)return av?-1:1;if(!av)return 0;const group=ga.key.localeCompare(gb.key);if(group)return group;return qualitySort.value==='rate'?(gb.successRate||0)-(ga.successRate||0):(qualitySort.value==='p95'?ga.p95! -gb.p95!:ga.p50! -gb.p50!)})
 return list})
const scopeBusiness=ref<Business>('latency'),scopeSegment=ref<Segment|null>(null)
const scopePriority=shallowRef<NodeOption[]>([])
const observations=useObservationScope(scopeNodes,scopeBusiness,w.hours,qualityCutoff,scopeRevision,()=>scopePriority.value)
const scopeSummaries=computed(()=>{
 const nodes=scopeNodes.value,counts={good:0,warn:0,bad:0,empty:0,unread:0}
 const segments=new Map<NodeOption,Segment>()
 let latest='',anomaly: {at:string;name:string;segment:Segment}|undefined,errors=0
 for(const node of nodes){
  const reading=observations.reading(node)??{segment:'unread' as const,at:''}
  if(observations.failed(node))errors++
  if((reading.segment==='bad'||reading.segment==='warn')&&reading.at&&(!anomaly||Date.parse(reading.at)>Date.parse(anomaly.at))){
   anomaly={at:reading.at,name:nodeDisplayName(node),segment:reading.segment}
  }
  counts[reading.segment]++
  segments.set(node,reading.segment)
  if(reading.at&&(!latest||Date.parse(reading.at)>Date.parse(latest)))latest=reading.at
 }
 return {counts,segments,latest,anomaly,errors,total:nodes.length}
})
const baseVisibleNodes=computed(()=>scopeSegment.value?scopeNodes.value.filter(n=>scopeSummaries.value.segments.get(n)===scopeSegment.value):scopeNodes.value)
watch(scopeSegment,()=>{currentPage.value=1})
const scopeReadPending=computed(()=>!!scopeSegment.value&&observations.pending.value)
const headerReadScope=computed(()=>metricHeader.value?JSON.stringify(baseVisibleNodes.value.map(key).sort()):'')
watch(headerReadScope,scope=>{if(scope&&w.page.value==='home')void readCurrentQuality()})
function modeQualityNeedsAll(){
 return qualityView.value?qualityGate.value!=='all'&&qualityGate.value!=='response'||qualitySort.value!=='existing':siteSort.value!=='existing'||siteGate.value!=='all'
}
const pinnedNode=shallowRef<NodeOption|null>(null)
function readCurrentQuality(extra:NodeOption[]=[],refresh=false){
 const full=modeQualityNeedsAll(),sortScope=headerReadScope.value
 const nodes=full?w.proxyNodes.value:sortScope?baseVisibleNodes.value:refresh?pageNodes.value:rowWindow.rendered.value
 if(pinnedNode.value)extra=[...extra,pinnedNode.value]
 const unique=extra.length?[...new Map([...nodes,...extra].map(node=>[key(node),node])).values()]:nodes
 return readQualityNodes(unique,refresh,()=>atHome.value&&(full?modeQualityNeedsAll():!sortScope||headerReadScope.value===sortScope))
}
const headerValues=computed(()=>{
 const field=headerSort.value
 return new Map(field?baseVisibleNodes.value.map(node=>[node,field==='name'?nodeDisplayName(node):headerValue(node,field)] as const):[])
})
const visibleNodes=computed<NodeOption[]>(previous=>{
 const list=baseVisibleNodes.value
 if(!headerSort.value)return list
 const values=headerValues.value
 const sorted=[...list].sort((a,b)=>ascending(values.get(a)??null,values.get(b)??null))
 // Evidence can refresh without changing the ordered rows. Keep the page's
 // existing history work alive when both the nodes and their order are equal.
 return previous?.length===sorted.length&&sorted.every((node,index)=>node===previous[index])?previous:sorted
})
const headerSortNote=computed(()=>{
 if(!headerSort.value||!headerSortReady.value)return ''
 const all=[...headerValues.value.values()]
 if(all.length<2)return ''
 const known=all.filter(value=>typeof value==='string'||Number.isFinite(value))
 if(!known.length)return '当前范围这一列没有可排序的读数'
 return known.length===all.length&&new Set(known).size===1?'当前范围这一列的值相同，保留原顺序':''
})
function headerValue(node:NodeOption,field:string):number|string|null{
 const evidence=qualityData.value[key(node)]
 if(field==='responseRate'||field==='volatility')return weeklyStats.value[weeklyHistoryKey(node)]?.all[field]??null
 if(field.startsWith('site:')||field==='verdict'){
  if(field==='verdict'&&w.project.value==='combined'){
   const values=targets.filter(site=>w.displayTargets.value.includes(site.id)).flatMap(site=>{
    const point=latencyRowPoint(node,site.id),value=latencyCellValue(point,site.id)??point?.value
    return value!=null?[value]:[]
   })
   return inspectorMedian(values)
  }
  if(field==='verdict'){
   const verdict=rowVerdict(node)
   if(verdict.tone==='empty')return null
   if(verdict.label.startsWith('部分站点不通'))return 2
   return ({'连不上':0,'刚失败一次':1,'不稳定':3,'偶有失败':4,'偏慢':5,'能用':6} as Record<string,number>)[verdict.label]??null
  }
  const target=field.slice(5),detailed=w.project.value==='latency'
  return latencyCellValue(detailed?latestLatencyRound(node):metricPoint(node,target),target,detailed)
 }
 if(field==='download'||field==='downloadTime'||field==='downloadPeak'){
  const attempt=tableDownload(node)
  if(field==='download')return downloadReading(attempt)?.value??null
  if(field==='downloadPeak')return downloadPeakSpeed(attempt)??downloadAverageSpeed(attempt)
  return Date.parse(attempt?.finished_at||attempt?.result?.finished_at||'')||null
 }
 const landing=exitLanding(node,[...(evidence?.services||[]),...(w.services.value[key(node)]||[])])
 if(field==='purity')return landing.purity.score
 if(field==='cfChallenge')return landing.cfChallenge.rank
 if(field==='exitIp')return landing.ip&&landing.ip!=='—'?landing.ip:null
 if(field==='landing')return ({bad:0,warn:1,good:2,empty:null} as const)[landing.tone]??null
 if(field==='ipKind'){
  const kind=landing.ipKind
  if(!kind.measured)return null
  if(kind.origin==='broadcast')return 1
  if(kind.type==='residential'&&kind.origin==='native')return 6
  if(kind.type==='residential')return 5
  if(kind.type==='mobile')return 4
  if(kind.type==='unknown'&&kind.origin==='native')return 3
  if(kind.type==='idc')return 2
  return 2
 }
 if(field==='route'){
  const entry=w.entryFor(node)
  const kind=routeKind(entryCountry(entry),landing.consensusRegion,isAnycast(entry),w.localPosition.value?.country_code)
  if(!kind||(!landing.exitKnown&&kind!=='anycast'))return null
  return ({direct:4,cross:4,anycast:3,transit:2,domestic:1} as const)[kind]
 }
 const groups=field==='service'?displayUnlockGroups.value:displayUnlockGroups.value.filter(g=>g.id===field.slice(7))
 const catalog=w.catalog.value.filter(rule=>!isReputationRule(rule))
 const results=groups.map(g=>unlockGroupDetailFor(g,catalog,id=>shownService(node,id),w.nodeUnlockRegion(node),w.skipByApplicableRegions.value,w.settings.value?.unlock_service_regions,landing.ipKind.type))
 const total=results.reduce((sum,r)=>sum+r.total,0)
 return total?results.reduce((sum,r)=>sum+r.available,0)/total:null
}
watch([qualityGate,qualitySort],()=>{currentPage.value=1;if(qualityGate.value==='download'&&w.project.value!=='combined')w.project.value='download';else if(qualityGate.value==='service'&&w.project.value!=='combined')w.project.value='service';if(qualityGate.value!=='all'&&qualityGate.value!=='response'||qualitySort.value!=='existing')void readCurrentQuality()})
watch(protocolFilter,()=>currentPage.value=1)
watch([siteTarget,siteSort,siteGate],()=>{currentPage.value=1;closeHover();if(siteSort.value!=='existing'||siteGate.value!=='all')void readCurrentQuality()})
watch(()=>w.region.value,r=>{if(r==='all')w.excludeRegion.value=false;currentPage.value=1})
watch(()=>w.excludeRegion.value,()=>currentPage.value=1)
const pageSize=ref(20)
function setPageSize(size:number){pageSize.value=size;currentPage.value=1;try{window.localStorage.setItem('speedtest-page-size',String(size))}catch{}}
try{const raw=window.localStorage?.getItem('speedtest-page-size');if(raw!==null&&raw!==''){const s=Number(raw);if([10,20,50,100,0].includes(s))pageSize.value=s}}catch{}
const chosen=computed(()=>w.airports.value.filter(a=>w.selectedAirportIds.value?.includes(a.id))),totalPages=computed(()=>pageSize.value<=0?1:Math.max(1,Math.ceil(visibleNodes.value.length/pageSize.value))),pageNodes=computed(()=>pageSize.value<=0?visibleNodes.value.slice():visibleNodes.value.slice((currentPage.value-1)*pageSize.value,currentPage.value*pageSize.value))

const atHome=computed(()=>w.page.value==='home')
const rowWindow=useWorkbenchWindow(pageNodes,atHome)
watch(rowWindow.rendered,nodes=>scopePriority.value=nodes,{immediate:true,flush:'sync'})
const weeklyRefreshPage=shallowRef<NodeOption[]>()
const weeklyDemand=computed(()=>{
 const nodes=w.page.value!=='home'||!usesWeeklyHistory.value?[]:qualityGate.value==='response'?w.proxyNodes.value:weeklyFullScope.value?baseVisibleNodes.value:weeklyRefreshPage.value===pageNodes.value?pageNodes.value:rowWindow.rendered.value
 const ordered=(weeklyFullScope.value||nodes===weeklyRefreshPage.value)&&nodes.length?[...rowWindow.rendered.value.filter(n=>nodes.includes(n)),...nodes]:nodes
 return new Map(ordered.map(node=>[weeklyHistoryKey(node),node]))
})
const weeklyProgress=computed(()=>{
 let processed=0,failed=0
 for(const id of weeklyDemand.value.keys()){
  if(weeklyRead(id))processed++
  if(weeklyErrors.value[id])failed++
 }
 return {full:weeklyFullScope.value||weeklyRefreshPage.value===pageNodes.value,total:weeklyDemand.value.size,processed,failed,until:weeklyUntil.value}
})
let weeklyGeneration=0
let weeklyWaiting=new Map<string,NodeOption>()
const weeklyInFlight=new Map<string,number>()
let pendingWeeklyStats:Record<string,WeeklySummary>={}
let pendingWeeklyErrors:Record<string,string>={}
let pendingWeeklyCount=0
let weeklyFlushTimer:ReturnType<typeof setTimeout>|undefined
function clearWeeklyBuffer(){if(weeklyFlushTimer){clearTimeout(weeklyFlushTimer);weeklyFlushTimer=undefined}pendingWeeklyStats={};pendingWeeklyErrors={};pendingWeeklyCount=0}
function flushWeeklyBuffer(generation:number){
 if(generation!==weeklyGeneration)return
 if(weeklyFlushTimer){clearTimeout(weeklyFlushTimer);weeklyFlushTimer=undefined}
 if(!pendingWeeklyCount)return
 const stats=pendingWeeklyStats,errs=pendingWeeklyErrors
 pendingWeeklyStats={};pendingWeeklyErrors={};pendingWeeklyCount=0
 for(const [id,summary] of Object.entries(stats))weeklyStats.value[id]=summary
 for(const [id,err] of Object.entries(errs))weeklyErrors.value[id]=err
}
function fillWeeklySlots(){
 const limit=weeklyDemand.value.size>40?3:6
 for(const [id,node] of weeklyWaiting){
  if(weeklyInFlight.size>=limit)break
  if(!weeklyDemand.value.has(id)){weeklyWaiting.delete(id);continue}
  if(weeklyInFlight.has(id))continue
  weeklyWaiting.delete(id)
  const generation=weeklyGeneration
  weeklyInFlight.set(id,generation)
  void readLatencyHistoryWithConfig(node,168,weeklyUntil.value).then(history=>{
   if(generation!==weeklyGeneration)return
   const summary=weeklySummary(latencyHistorySplit(history.series))
   if(weeklyWaiting.size>0){pendingWeeklyStats[id]=summary;pendingWeeklyCount++}
   else weeklyStats.value[id]=summary
  }).catch(error=>{
   if(generation!==weeklyGeneration)return
   const msg=(error instanceof Error?error.message:String(error??''))||'读取失败'
   if(weeklyWaiting.size>0){pendingWeeklyErrors[id]=msg;pendingWeeklyCount++}
   else weeklyErrors.value[id]=msg
  }).finally(()=>{
   weeklyInFlight.delete(id)
   fillWeeklySlots()
   if(generation===weeklyGeneration&&pendingWeeklyCount>0){
    if(weeklyInFlight.size===0&&weeklyWaiting.size===0||pendingWeeklyCount>=20)flushWeeklyBuffer(generation)
    else if(!weeklyFlushTimer)weeklyFlushTimer=setTimeout(()=>flushWeeklyBuffer(generation),120)
   }
  })
 }
}
function scheduleWeeklyReads(demand:Map<string,NodeOption>){
 weeklyWaiting=new Map([...demand].filter(([id])=>!weeklyRead(id)&&!pendingWeeklyStats[id]&&!pendingWeeklyErrors[id]&&weeklyInFlight.get(id)!==weeklyGeneration))
 fillWeeklySlots()
}
function refreshWeekly(fullPage=true){
 weeklyRefreshPage.value=fullPage?pageNodes.value:undefined
 weeklyGeneration++
 clearWeeklyBuffer()
 weeklyUntil.value=new Date().toISOString()
 weeklyStats.value={}
 weeklyErrors.value={}
 scheduleWeeklyReads(weeklyDemand.value)
}
watch(weeklyDemand,scheduleWeeklyReads,{immediate:true,flush:'post'})
let lastReadSave=savedQualityVersion.value
watch([()=>w.busy.value,savedQualityVersion],([busy,version],[previous])=>{
 if(busy||!previous&&version===lastReadSave)return
 lastReadSave=version
 monitorGeneration++;monitorFetchedAt.clear();refreshWeekly(false);readMonitor()
})

const hoverTarget=ref(w.displayTarget.value),hoverService=ref(''),servicePage=ref(1),servicesPerPage=computed(()=>w.project.value==='service'?12:3)
const inlineHistorySource=computed(()=>{
 if(activeRound.value?.source)return activeRound.value.source
 if(hoverMode.value==='service'&&hoverService.value)return monitorHTTPServices.some(s=>s.id===hoverService.value)?'monitor':'manual'
 const node=hoverNode.value
 if(!node)return 'manual'
 const monitored=hoverMode.value==='latency'&&presentation.monitor(node,hoverTarget.value).length&&!presentation.points(node,'latency',hoverTarget.value).some(p=>p.tone!=='empty')||hoverMode.value==='service'&&httpPoints(node).length&&!presentation.services(node,visibleServiceIds.value).length
 return monitored?'monitor':'manual'
})
const hoverPoints=computed(()=>hoverNode.value?inlineHistorySource.value==='monitor'?(hoverMode.value==='service'?httpPoints(hoverNode.value,hoverService.value):monitorPoints(hoverNode.value)):hoverMode.value==='service'&&!hoverService.value?presentation.services(hoverNode.value):presentation.points(hoverNode.value,hoverMode.value,hoverTarget.value,hoverService.value):[])
const runNodes=computed(()=>w.selectedNodes.value.length?w.selectedNodes.value:visibleNodes.value)
const airportNodes=computed(()=>w.proxyNodes.value.filter(n=>w.airportFilter.value==='all'||w.nodeAirportId(n)===w.airportFilter.value))
const hiddenSelectedCount=computed(()=>w.selectedNodes.value.filter(n=>!visibleNodes.value.some(v=>key(v)===key(n))).length)
const qualityFiltersPending=computed(()=>scopeReadPending.value||(qualityGate.value==='response'?!weeklyReady.value:(qualityGate.value!=='all'&&qualityGate.value!=='response'||qualitySort.value!=='existing')&&!allQualityReady.value))
const filterRegions=computed(()=>[...new Set(airportNodes.value.map(nodeRegion))].sort())
const filterProfiles=computed(()=>[...new Map(airportNodes.value.map(n=>[n.profile_id,sourceLabel(n)])).entries()])
const protocolChoices=computed(()=>[...new Set(w.proxyNodes.value.map(n=>n.type))].sort())
const displayServices=computed(()=>w.serviceIds.value.map(id=>w.catalog.value.find(s=>s.service_id===id&&!s.superseded_by&&!isReputationRule(s))).filter((s):s is NonNullable<typeof s>=>!!s))
const servicePages=computed(()=>Math.max(1,Math.ceil(displayServices.value.length/servicesPerPage.value)))
const visibleServices=computed(()=>displayServices.value.slice((servicePage.value-1)*servicesPerPage.value,servicePage.value*servicesPerPage.value))
const visibleServiceIds=computed(()=>visibleServices.value.map(s=>s.service_id))
function sourceLabel(n:NodeOption){const airport=w.nodeAirportName(n),sub=w.nodeSubscriptionName(n);return sub&&sub!==airport?`${airport} · ${sub}`:airport}
function airportNodeCount(id:string){return countAirportNodes(w.airports.value.find(a=>a.id===id),w.nodes.value)}
function serviceMetric(n:NodeOption,id:string){const a=shownService(n,id);if(!a)return '未测';if(!a.result)return attemptStatus(a);const o=a.result.outcome;if(o==='flapping')return serviceAvailability(a)===0?'检测结论不一致':'未确认';if(['matched','unlocked'].includes(o)&&!servicePassed(a))return '未确认';return outcomeLabel(o)}
function serviceTone(n:NodeOption,id:string){const a=shownService(n,id);return a?.result?.outcome==='reachable'?'reachable':a?attemptTone(a):'empty'}
function hoveredDownloadPoint(n:NodeOption){return hoverMode.value==='download'&&hoverNode.value&&key(hoverNode.value)===key(n)?activeRound.value:null}
function tableDownload(n:NodeOption){
 const displayed=w.summaryDownload(n)
 if(!['download','downloadTime','downloadPeak'].includes(headerSort.value))return displayed
 return downloadEvidence([...(qualityData.value[key(n)]?.downloads||[]),...(displayed?[displayed]:[])]).latest
}
function downloadMetric(n:NodeOption,saved?:Attempt|null){
 const point=saved===undefined?hoveredDownloadPoint(n):null,a=saved===undefined?(point?.attempts?.[0]||tableDownload(n)):saved??undefined
 const reading=downloadReading(a),value=point?point.value:reading?.value??null
 if(a?.result?.error_message?.includes('备用源'))return a.result.error_message
 if(a?.result?.http_status===429)return '测速源限流（429）'
 const noData=downloadNoDataReason(a)
 if(noData)return noData
 if(a?.result&&downloadTone(a)==='bad'){
  if(a.result.outcome==='time_limit')return '时限内未读取数据'
  if((a.result.phase||a.result.failure_phase||'').includes('handshake'))return '代理握手失败'
  return outcomeLabel(downloadOutcome(a))
 }
 if(value!==null)return `${value<.01?'<0.01':value.toFixed(value<1?2:1)} MiB/s${reading?.label==='短测均速'?' · 短测':reading?.label==='未稳定均速'?' · 未稳定':''}`
 return a?attemptStatus(a,true):'未测'
}
function downloadMetricTone(n:NodeOption){const point=hoveredDownloadPoint(n),a=point?.attempts?.[0]||tableDownload(n);return point?point.tone:a?downloadTone(a):'empty'}
function downloadMetricContext(n:NodeOption){const point=hoveredDownloadPoint(n),attempt=point?.attempts?.[0]||tableDownload(n),peak=downloadPeakSpeed(attempt),connection=downloadConnectionSeconds(attempt),suffix=(peak!==null?` · 峰值 ${peak.toFixed(2)} MiB/s`:'')+(attempt?` · ${downloadSourceName(attempt)}`:'')+(connection===null?'':` · 连接 ${connection.toFixed(2)} 秒`);if(point)return `${date(point.time)} · ${triggerLabel(point.trigger)} · ${attempt?attemptStatus(attempt,true).replace(' · 达到时限',''):point.description}${suffix}`;return attempt?`${date(attempt.finished_at||attempt.requested_at)} · ${triggerLabel(attempt.trigger_type)} · ${attemptStatus(attempt,true).replace(' · 达到时限','')}${suffix}`:'没有下载记录'}
function openCombinedPlan(){const nodes=[...runNodes.value];closeHover();w.project.value='combined';w.openPlan(nodes)}
function runLabel(p:Project){return p==='latency'?'测延迟':p==='download'?'测速':p==='service'?'解锁检测':'组合检测'}
function toggleAirport(id:string){const selected=w.selectedAirportIds.value||[];w.setAirports(selected.includes(id)?selected.filter(s=>s!==id):[...selected,id])}
function qualityLatencyPoint(n:NodeOption,target:string){
 const evidence=qualityData.value[key(n)]
 const test=evidence?.tests.filter(t=>target==='all'||sampleFor(t,target).length).reduce<import('../domain').LatencyTest|undefined>((recent,t)=>!recent||Date.parse(t.finished_at)>Date.parse(recent.finished_at)?t:recent,undefined)
 return test?manualLatencyPoint(test,target):undefined
}
function newestPoint(first?:TrendPoint,second?:TrendPoint){return !first||second&&Date.parse(second.time)>Date.parse(first.time)?second:first}
function metricPoint(n:NodeOption,target:string){
 return latencyRowPoint(n,target)
}
function latestLatencyRound(n:NodeOption){
 const saved=presentation.points(n,'latency','all').at(-1)
 const sorting=headerSort.value==='verdict'||headerSort.value.startsWith('site:')
 const fallback=sorting?qualityLatencyPoint(n,'all'):undefined
 const manual=newestPoint(saved,saved?.latencyTests?.some(t=>t.attempt_id===fallback?.id)?undefined:fallback)
 return newestPoint(manual,newestPoint(presentation.monitor(n).at(-1),sorting?monitorLatencyPoints(qualityData.value[key(n)]?.monitor||[]).at(-1):undefined))
}
function latencyRowPoint(n:NodeOption,target:string,review?:TrendPoint){
 const round=review??latestLatencyRound(n),samples=latencySiteSamples(round,target)
 if(!round)return
 if(!samples.length)return unobservedState(round)?{...round,value:null,samples:[],tone:'empty' as const}:undefined
 const responses=samples.filter(s=>s.value!==null).length
 const tone=samples.every(s=>s.tone==='empty')?'empty':!responses?'bad':responses<samples.length?'warn':'good'
 return {...round,samples,tone,value:latencyCellValue(round,target,true)} satisfies TrendPoint
}
function rowVerdict(n:NodeOption,review?:TrendPoint){
 const sites=targets.filter(s=>w.displayTargets.value.includes(s.id))
 const round=review??latestLatencyRound(n),state=unobservedState(round)
 if(state)return {tone:'empty' as const,label:state,detail:round?.latencyTests?.map(t=>t.error_message).filter(Boolean).join(' · ')||round?.description||state}
 const array=sites.map(s=>latencyRowPoint(n,s.id,round))
 const stable=stableLatency(sites.map((s,i)=>({id:s.id,points:array[i]?[array[i]!]:[]})))
 const weekly=weeklyStats.value[weeklyHistoryKey(n)]
 return latencyVerdict(array,stable,review||weekly?.allOld?null:weekly?.all.responseRate,sites.map(s=>s.name))
}
function siteMetric(n:NodeOption,target:string){const point=metricPoint(n,target);const stable=stableLatency([{id:target,points:point?[point]:[]}]);return stable===null?(point?.value!=null?'—':latencyPointLabel(point,target)):Math.round(stable)+' ms'}
function siteContext(n:NodeOption,target:string){const p=metricPoint(n,target);const first=p?inspectorSamples(p,target)[0]?.value:null;return p?date(p.time)+(p.source==='monitor'?' · 监测':' · 手动')+(first!=null?' · 首次连接 '+Math.round(first)+' ms':''):'未测'}
function siteReason(n:NodeOption,target:string){return [...new Set(metricPoint(n,target)?.sampleGroups?.find(g=>latencyTargetId(g.target)===target)?.samples.map(s=>s.note||s.error).filter(Boolean)||[])].join('；')}
function expanded(n:NodeOption){return !!hoverNode.value&&key(hoverNode.value)===key(n)&&!!(activeRound.value||inlineTab.value==='history')}
function httpPoints(n:NodeOption,id=''){return presentation.http(n,id)}
function monitorPoints(n:NodeOption){return presentation.monitor(n)}
function rowPoints(n:NodeOption,p:Project){return p==='latency'?sitePoints(n,w.displayTarget.value):p==='service'?presentation.services(n):presentation.points(n,p,w.displayTarget.value)}
const latencyPlans=computed(()=>{
 const byAttempt=new Map<string,NonNullable<TrendPoint['latencyPlan']>>(),byRequest=new Map<string,NonNullable<TrendPoint['latencyPlan']>>()
 for(const batch of w.batches.value){
  if(!batch.target_id||!batch.sample_count||!batch.timeout_seconds)continue
  const plan={target:batch.target_id,count:batch.sample_count,timeout:batch.timeout_seconds}
  byRequest.set(batch.request_id,plan)
  for(const item of batch.items||[])if(item.result)byAttempt.set(readerIdentity(item)+'|'+item.result.attempt_id,plan)
 }
 return {byAttempt,byRequest}
})
function sitePoints(n:NodeOption,target:string){
 const points=presentation.site(n,target)
 if(target!=='all')return points
 const plans=latencyPlans.value
 if(!plans.byRequest.size)return points
 const byRound=new Map((w.measurementRounds.value[key(n)]||[]).map(r=>[r.round_id,r]))
 return points.map(p=>{
  if(p.source!=='manual')return p
  const round=byRound.get(p.id)
  const conditions=round?round.items.filter(i=>i.project==='latency'&&readerIdentity(i)===readerIdentity(n)).map(i=>plans.byRequest.get(i.request_id)):p.latencyTests?.map(t=>plans.byAttempt.get(readerIdentity(t)+'|'+t.attempt_id))
  const plan=conditions?.[0]
  return plan&&conditions?.every(v=>v?.target===plan.target&&v.count===plan.count&&v.timeout===plan.timeout)?{...p,latencyPlan:plan}:p
 })
}
watch([rowWindow.rendered,hoverNode],([nodes,hover])=>presentation.retain(hover?[...nodes,hover]:nodes),{immediate:true,flush:'sync'})
watch(hoverPoints,list=>{const old=activeRound.value;if(!old||inlineTab.value!=='round')return;const updated=list.find(p=>p.id===old.id&&p.source===old.source);if(updated)activeRound.value=updated;else if(!keepOpen.value)closeHover()},{flush:'post'})
const monitorFetchedAt=shallowReactive(new Map<string,number>())
const MONITOR_CACHE_MS=20_000
type MonitorQuery={probeType:string;target:string|undefined}
type MonitorJob={n:NodeOption;q:MonitorQuery;cacheKey:string;generation:number;since:string;until:string}
let monitorQueue:MonitorJob[]=[]
let monitoring=false,activeMonitor=''
async function drainMonitor(){
 if(monitoring)return
 monitoring=true
 try{
  while(atHome.value&&monitorQueue.length){
   const {n,q,cacheKey,generation,since,until}=monitorQueue.shift()!
   activeMonitor=cacheKey
   const id=key(n)
   try{
    const result=await api.monitorSamples({profile_id:n.profile_id,node_identity_key:n.node_identity_key,config_revision_key:n.config_revision_key,probe_type:q.probeType,target:q.target,since,until,limit:q.probeType==='rtt'?480:80,order_desc:true})
    if(generation!==monitorGeneration)continue
    monitorFetchedAt.set(cacheKey,Date.now())
    const rows=result.items||[]
    if(q.probeType==='rtt'){
     if(!sameHistoryRecords(monitorData.value[id],rows))monitorData.value[id]=rows
     delete monitorErrors.value[id]
    }else{
     const previous=monitorHTTPData.value[id]||[]
     if(!sameHistoryRecords(previous.filter(s=>s.probe_type===q.probeType),rows))monitorHTTPData.value[id]=[...previous.filter(s=>s.probe_type!==q.probeType),...rows]
     delete monitorHTTPErrors.value[id+':'+q.probeType]
    }
   }catch(e){
    if(generation!==monitorGeneration)continue
    monitorFetchedAt.delete(cacheKey)
    const message=e instanceof Error?e.message:'监测记录读取失败'
    if(q.probeType==='rtt')monitorErrors.value[id]=message
    else monitorHTTPErrors.value[id+':'+q.probeType]=message
   }
  }
 }finally{activeMonitor='';monitoring=false}
}
function monitorKey(n:NodeOption,q:MonitorQuery){return JSON.stringify([monitorGeneration,w.hours.value,key(n),q.probeType,q.target])}
function historyPlaceholder(n:NodeOption,kind:Exclude<Project,'combined'>){
 const error=w.historyReadError(n,kind)
 if(error||qualityErrors.value[key(n)]||kind==='latency'&&monitorErrors.value[key(n)])return '读取失败'
 if(!w.historyReadStarted(n,kind)||!qualityData.value[key(n)])return '读取中'
 if(kind==='latency'&&!monitorFetchedAt.has(monitorKey(n,{probeType:'rtt',target:undefined})))return '读取中'
 if(!qualityData.value[key(n)]!.reads[kind].complete)return '记录未读全'
 return ''
}
function readMonitor(force=false){
 monitorQueue=[]
 if(!atHome.value)return
 const now=Date.now(),until=new Date(now).toISOString(),since=new Date(now-w.hours.value*3600000).toISOString()
 const project=w.project.value
 const queries:MonitorQuery[]=[...(project==='latency'||project==='combined'?[{probeType:'rtt',target:undefined}]:[]),...(project==='service'||project==='combined'?monitorHTTPServices:[])]
 const pinned=pinnedNode.value
 const requests=rowWindow.rendered.value.filter(n=>!pinned||readerIdentity(n)!==readerIdentity(pinned)).map(n=>({n,queries}))
 if(pinned)requests.unshift({n:pinned,queries:[{probeType:'rtt',target:undefined},...monitorHTTPServices]})
 for(const {n,queries:nodeQueries} of requests)for(const q of nodeQueries){
  const cacheKey=monitorKey(n,q)
  if(cacheKey===activeMonitor||!force&&monitorFetchedAt.has(cacheKey)&&now-monitorFetchedAt.get(cacheKey)!<MONITOR_CACHE_MS)continue
  monitorQueue.push({n,q,cacheKey,generation:monitorGeneration,since,until})
 }
 void drainMonitor()
}

function keepRound(){clearTimeout(hoverTimer)}
function closeHover(){clearTimeout(hoverTimer);hoverNode.value=null;activeRound.value=null;inlineTab.value='round';keepOpen.value=false}
function leaveRound(){clearTimeout(hoverTimer);if(!keepOpen.value)hoverTimer=setTimeout(()=>{if(!keepOpen.value)closeHover()},140)}
function inspectRound(n:NodeOption,p:Project,point:TrendPoint,target=w.displayTarget.value,serviceId=''){keepRound();if(keepOpen.value)return;hoverNode.value=n;hoverMode.value=p==='combined'?'latency':p;hoverTarget.value=target;hoverService.value=serviceId||(p==='service'&&point.attempts?.length===1?point.attempts[0].service_id||'':'');activeRound.value=point;inlineTab.value='round'}
function openRound(n:NodeOption,p:Project,point:TrendPoint,target=w.displayTarget.value,serviceId=''){keepOpen.value=false;inspectRound(n,p,point,target,serviceId);keepOpen.value=true}
function expandHistory(){keepRound();keepOpen.value=true;inlineTab.value='history'}
watch([()=>w.search.value,()=>w.region.value,()=>w.subscription.value,()=>w.airportFilter.value,()=>w.sort.value,()=>w.priorityAirportId.value,()=>w.selectedAirportIds.value],()=>{currentPage.value=1;closeHover()},{deep:true})
watch(()=>w.hours.value,()=>{presentation.clear();monitorGeneration++;monitorFetchedAt.clear();monitorData.value={};monitorErrors.value={};monitorHTTPData.value={};monitorHTTPErrors.value={}});watch(totalPages,count=>currentPage.value=Math.min(currentPage.value,count))
watch([rowWindow.rendered,qualityView,qualityScopeKey,atHome],([nodes,quick,scope,home],[,,previousScope])=>{
 if(previousScope!==undefined&&scope!==previousScope){resetQualityState();qualityLoading.value=false}
 if(!home)return
 if(modeQualityNeedsAll()||metricHeader.value){void readCurrentQuality();return}
 if(quick)void readQualityNodes(nodes,false,()=>atHome.value&&rowWindow.rendered.value===nodes)
},{immediate:true})
watch(()=>w.hours.value,()=>{if(atHome.value&&(qualityView.value||modeQualityNeedsAll()||metricHeader.value))void readCurrentQuality([],true);else{resetQualityState();qualityCutoff.value=new Date().toISOString()}})
// Share the workspace's batch and revision caches. On a fast scroll only the
// current small batch finishes before the newest window takes over.
let historyDemand:NodeOption[]=[]
let historyProject=w.project.value,readingWindow=false
async function readWindowHistory(nodes:NodeOption[]){
 historyDemand=[...nodes]
 historyProject=w.project.value
 if(readingWindow)return
 readingWindow=true
 try{
  while(atHome.value&&historyDemand.length){
   const batch=historyDemand.splice(0,8)
   await Promise.all([w.ensureHistory(batch,[historyProject]),w.loadMeasurementRounds(batch)])
  }
 }finally{readingWindow=false}
}
watch(pinnedNode,()=>readMonitor())
watch([rowWindow.rendered,()=>w.project.value,()=>w.hours.value,atHome],([nodes,,,home])=>{
 if(!home){historyDemand=[];monitorQueue=[];closeHover();return}
 void readWindowHistory(nodes)
 readMonitor()
},{immediate:true})
watch(()=>w.serviceIds.value,closeHover,{deep:true})
watch(()=>w.displayServiceIds.value,()=>{servicePage.value=1;closeHover()},{deep:true})
watch(servicePage,closeHover)
watch(servicePages,count=>servicePage.value=Math.min(servicePage.value,count))
watch([()=>w.project.value,()=>w.hours.value,currentPage],closeHover)
watch(()=>w.displayTarget.value,()=>{if(keepOpen.value&&hoverNode.value){activeRound.value=null;inlineTab.value='history'}else closeHover()})
provide(homeModelKey,{scopeActive:observations.active,retryScope:observations.retry,pinnedNode,scopeBusiness,scopeSegment,scopeSummaries,refreshQuality:()=>readCurrentQuality([],true),historyPlaceholder,rowWindow,refreshWeekly,weeklyStats,weeklyErrors,weeklyProgress,weeklyReady,headerSort,headerSortReady,headerSortNote,sortHeader,compareOpen,compareTarget,compareNodes:qualityCompareNodes,compareCompatible,comparisonDownloadStatus,closeComparison,servicePoints:(n:NodeOption,id:string)=>presentation.points(n,'service',w.displayTarget.value,id),hiddenSelectedCount,qualityFiltersPending,monitorData,monitorErrors,monitorHTTPErrors,httpPoints,visibleServices,servicePage,servicePages,servicesPerPage,chosen,filterProfiles,protocolChoices,protocolFilter,qualityGate,qualitySort,qualityLoading,qualityErrors,qualityCutoff,allQualityReady,readQualityNodes,siteSummaries,pageSize,setPageSize,pageNodes,visibleNodes,runNodes,currentPage,totalPages,picker,filterRegions,qualityData,nodeActivities,displayServices,sourceLabel,metricPoint,latestLatencyRound,latencyRowPoint,rowVerdict,siteMetric,siteContext,siteReason,sitePoints,rowPoints,downloadMetric,downloadMetricTone,downloadMetricContext,serviceMetric,serviceTone,shownService,showService,showServiceEvidence,hoverNode,hoverMode,hoverTarget,hoverService,hoverPoints,activeRound,inlineTab,inlineHistorySource,keepOpen,inspectRound,openRound,leaveRound,keepRound,closeHover,expandHistory,openComparison,openCombinedPlan,runLabel})
onMounted(()=>monitorTimer=setInterval(()=>{if(w.page.value==='home'&&document.visibilityState==='visible'){readMonitor(true);void readWindowHistory(rowWindow.rendered.value)}},30000));onBeforeUnmount(()=>{weeklyGeneration++;weeklyWaiting.clear();clearWeeklyBuffer();qualityGeneration.value++;clearQualityBuffer();latestServiceCache.clear();historyDemand=[];monitorQueue=[];monitorFetchedAt.clear();presentation.clear();monitorGeneration++;clearTimeout(hoverTimer);clearInterval(monitorTimer)})
</script>
<template>
  <section class="home-view">
    <HomeWorkbench/>
    <Modal v-if="serviceDetailPoint" title="服务结果与依据" wide @close="serviceDetail=null"><MeasurementResults :point="serviceDetailPoint" project="service"/></Modal>
    <Modal v-if="picker" title="选择机场" @close="picker=false"><p class="muted">选择会同步更新节点范围，已选节点保留在这个范围内。</p><div class="airport-pick-list"><label v-for="airport in w.airports.value" :key="airport.id" :class="{selected:w.selectedAirportIds.value?.includes(airport.id)}"><input type="checkbox" :checked="w.selectedAirportIds.value?.includes(airport.id)" @change="toggleAirport(airport.id)"><span class="airport-logo">{{airport.name.slice(0,1)}}</span><span><strong>{{airport.name}}</strong><small>{{airport.subscriptions?.length||1}} 个订阅</small></span><span class="muted">{{airportNodeCount(airport.id)}} 个节点</span></label></div><div v-if="!w.airports.value.length" class="empty-state">还没有机场订阅<button class="button" @click="picker=false;w.page.value='airports'">添加机场</button></div><template #footer><button class="button ghost" @click="w.setAirports([])">取消全部</button><button class="button" @click="w.setAirports(w.airports.value.map(a=>a.id))">全选机场</button><button class="button primary" @click="picker=false">完成</button></template></Modal>
  </section>
</template>

<style scoped>
.six-site-controls{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:12px 0}.six-site-controls label{display:flex;align-items:center;gap:8px;font-size:13px}.six-site-controls p{flex-basis:100%;margin:0;font-size:13px;color:var(--muted)}
</style>
