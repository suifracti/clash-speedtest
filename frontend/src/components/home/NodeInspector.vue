<script setup lang="ts">
import {computed,inject,ref,watch} from 'vue'
import {useWorkspace} from '../../workspace'
import {date,key,stateLabel,targets,type NodeOption,type Project} from '../../domain'
import {api,type ClashGroupOption,type ClashNodeStatus,type ClashSelectionResult,type ClashUsage} from '../../api'
import {nodeAttrHints,nodeAttrMeaning,nodeDisplayName,nodeDisplayParts,protocolBadgeClass,regionBadgeClass} from '../../nodePresentation'
import {manualLatencyPoint,monitorLatencyPoints,monitorHTTPServices,type TrendPoint} from '../../presentation'
import Icon from '../Icon.vue'
import HealthBars from '../HealthBars.vue'
import UnlockInspector from './UnlockInspector.vue'
import {unlockSummaryFor} from '../../unlock'
import {displayUnlockGroups} from '../../unlockGroupStore'
import AttemptObservation from './AttemptObservation.vue'
import {serviceID,unlockObservation,type AttemptBusiness,type AttemptReading} from './attemptObservation'
import LatencyObservation from './LatencyObservation.vue'
import {canonicalRound,readerIdentity,type ObservationReading,type ReaderTime} from './observationReading'
import InspectorLatency from './InspectorLatency.vue'
import {serviceIsProfile} from '../../sharedResults'
import {exitLanding} from '../../exitLanding'
import {entryCountry,mainlandNotice,pathSteps} from '../../entryPath'
import {stableLatency,inspectorMedian} from '../../inspectorLatency'
import NodeExitSummary from '../NodeExitSummary.vue'
import MeasurementResults from '../MeasurementResults.vue'
import RoundResults from '../RoundResults.vue'
import InlineHistory from '../InlineHistory.vue'
import TrendChart from '../TrendChart.vue'
import Modal from '../Modal.vue'
import {homeModelKey,toneLabel} from './homeModel'
import {attemptObservedAt,downloadEvidence} from '../../nodeQuality'
import {attemptStatus} from '../../measurementRounds'
import {downloadTone,downloadReading,downloadAverageSpeed,downloadPeakSpeed,downloadSourceName,downloadConnectionSeconds} from '../../domain'
const props=defineProps<{reading?:ObservationReading;node:NodeOption;exitOnly?:boolean;clashUsage?:ClashUsage[];readOnly?:boolean;contextNotice?:string;autofocusTitle?:boolean}>()
const emit=defineEmits<{(e:'change-reading',patch:Partial<ObservationReading>):void;(e:'refresh-clash-usage'):void;(e:'collapse'):void}>()
const w=useWorkspace(),m=inject(homeModelKey)!
const selectionAvailable=computed(()=>!props.readOnly&&w.proxyNodes.value.some(n=>key(n)===key(props.node)&&n.node_key===props.node.node_key))
const inspector=ref<HTMLElement>(),comparisonAnchor=ref<HTMLElement>()
function jumpTo(section:string){
 const root=inspector.value,target=root?.querySelector<HTMLElement>('.hd-'+section);if(!root||!target)return
 const scroll=root.closest<HTMLElement>('.modal-body')||root,context=root.querySelector<HTMLElement>('.hd-ins-context')
 const top=target.getBoundingClientRect().top-scroll.getBoundingClientRect().top+scroll.scrollTop-(context?.getBoundingClientRect().height||0)-12
 scroll.scrollTo?.({top:Math.max(0,top),behavior:'smooth'})
}
const isClashUsing=computed(()=>props.clashUsage?.some(usage=>usage.name===props.node.display_name)||false)
const clashStatus=ref<ClashNodeStatus|null>(null),clashStatusLoading=ref(false)
const clashDialog=ref(false),clashGroups=ref<ClashGroupOption[]>([]),selectedClashGroup=ref('')
const clashGroupsLoading=ref(false),clashSelectBusy=ref(false),clashError=ref('')
const clashSelection=ref<ClashSelectionResult|null>(null)
const selectedClashOption=computed(()=>clashGroups.value.find(option=>option.group===selectedClashGroup.value))
async function readClashStatus(){clashStatusLoading.value=true;clashStatus.value=null;try{clashStatus.value=await api.clashNodeStatus(props.node)}catch{clashStatus.value=null}finally{clashStatusLoading.value=false}}
watch(()=>key(props.node),()=>{void readClashStatus()},{immediate:true})
async function openClashDialog(){
 if(props.readOnly)return
 clashDialog.value=true;clashGroups.value=[];selectedClashGroup.value='';clashSelection.value=null;clashError.value='';clashGroupsLoading.value=true
 try{clashGroups.value=await api.clashNodeGroups(props.node)}catch(error){clashError.value=error instanceof Error?error.message:String(error)}finally{clashGroupsLoading.value=false}
}
async function confirmClashSelection(){
 if(props.readOnly||!selectedClashGroup.value||clashSelectBusy.value||clashSelection.value?.verified)return
 clashSelectBusy.value=true;clashError.value=''
 try{clashSelection.value=await api.useClashNode(props.node,selectedClashGroup.value);if(clashSelection.value.verified)emit('refresh-clash-usage')}
 catch(error){clashError.value=error instanceof Error?error.message:String(error)}finally{clashSelectBusy.value=false}
}
const reportFocus=computed(()=>w.latencyReportFocus.value?.nodeKey===key(props.node)?w.latencyReportFocus.value:undefined)
const sites=computed(()=>targets.filter(t=>w.displayTargets.value.includes(t.id)))
// 检查器默认跟随当前工作台项目，也可在右侧抽屉内独立切换（全部/延迟/下载/解锁/出口）而不切走左侧列表。
type InspectorSection='combined'|'latency'|'download'|'service'|'exit'
const fallbackReading=ref<ObservationReading>({section:props.exitOnly?'exit':w.project.value,time:'latest'})
const readingState=computed(()=>props.reading??fallbackReading.value)
function changeAttempts(kind:AttemptBusiness,patch:Partial<AttemptReading>){
 const all=readingState.value.attempts||{}
 changeReading({attempts:{...all,[kind]:{...all[kind],...patch}}})
}
const showTrendHistory=ref(false)
const activeSection=computed(()=>readingState.value.section)
const readingTimes:{id:ReaderTime;label:string}[]=[{id:'latest',label:'最新'},{id:'history',label:'历史对照'},{id:'monitor',label:'持续监测'}]
function changeReading(patch:Partial<ObservationReading>){fallbackReading.value={...readingState.value,...patch};emit('change-reading',patch)}
const readerPoints=computed(()=>m.sitePoints(props.node,'all'))
const nodeJobs=computed(()=>w.jobs.value.filter(job=>job.nodes?.some(n=>readerIdentity({...n,profile_id:n.profile_id||job.profile_id})===readerIdentity(props.node))))
const monitorPoints=computed(()=>readerPoints.value.filter(p=>p.source==='monitor'))
const monitorRead=computed(()=>m.monitorData.value[key(props.node)]!==undefined)
watch([()=>readerIdentity(props.node),activeSection,w.hours],()=>{
 showTrendHistory.value=false
 const kind=activeSection.value==='exit'?'service':activeSection.value
 void w.ensureHistory([props.node],kind==='combined'?['latency','download','service']:[kind])
 void w.loadMeasurementRounds([props.node])
 void m.readQualityNodes([props.node])
},{immediate:true})
const showExit=computed(()=>activeSection.value==='exit'||activeSection.value==='combined')
const shows=(p:Project)=>activeSection.value==='combined'||activeSection.value===p
const landing=computed(()=>exitLanding(props.node,attempts.value))
const nodeEntry=computed(()=>w.entryFor(props.node))
const exitPath=computed(()=>pathSteps(w.localPosition.value||undefined,nodeEntry.value,landing.value.consensusRegion,landing.value.org))
const pathNotice=computed(()=>mainlandNotice(entryCountry(nodeEntry.value),w.localPosition.value?.country_code))
// 打开详情只读入口缓存；解析需要明确点击，不在浏览节点时补发 DNS。
watch(()=>[key(props.node),activeSection.value],()=>{if(activeSection.value==='exit')void w.readEntries([props.node],false)},{immediate:true})
const latencyVerdictValue=computed(()=>m.rowVerdict(props.node,readerPoints.value.at(-1)))
const serviceVerdict=computed(()=>unlockSummaryFor(displayUnlockGroups.value,w.catalog.value,id=>m.shownService(props.node,id),w.nodeUnlockRegion(props.node),w.skipByApplicableRegions.value,w.settings.value?.unlock_service_regions,landing.value.ipKind.type))
const downloadVerdict=computed(()=>({tone:downloadLatest.value?downloadTone(downloadLatest.value):'empty',label:m.downloadMetric(props.node,downloadLatest.value??null),detail:downloadLatest.value?attemptStatus(downloadLatest.value,true):'无下载记录'}))
const exitVerdict=computed(()=>({tone:landing.value.purity.tone!=='empty'?landing.value.purity.tone:landing.value.tone,label:landing.value.label,detail:landing.value.purity.title||landing.value.detail}))
const inspectorTabs=computed(()=>[
 {id:'combined' as const,label:'全部',tone:'empty',title:'同屏查看该节点延迟、下载、解锁与出口'},
 {id:'latency' as const,label:'延迟',tone:latencyVerdictValue.value.tone,title:'延迟：'+latencyVerdictValue.value.label+' · '+latencyVerdictValue.value.detail},
 {id:'download' as const,label:'下载',tone:downloadVerdict.value.tone,title:'下载：'+downloadVerdict.value.label},
 {id:'service' as const,label:'解锁',tone:serviceVerdict.value.tone,title:'解锁：'+serviceVerdict.value.label+' · '+serviceVerdict.value.detail},
 {id:'exit' as const,label:'出口',tone:exitVerdict.value.tone,title:'出口与信誉：'+exitVerdict.value.detail},
])
const verdict=computed(()=>activeSection.value==='exit'?{tone:landing.value.tone,label:landing.value.label,detail:landing.value.detail}:activeSection.value==='download'?downloadVerdict.value:activeSection.value==='service'?serviceVerdict.value:latencyVerdictValue.value)
const savedServiceIds=computed(()=>{
 const ids=new Set<string>()
 for(const a of attempts.value){
  if((activeSection.value==='exit'?serviceIsProfile(a):unlockObservation(a))&&serviceID(a))ids.add(serviceID(a))
 }
 if(activeSection.value==='service')for(const rule of w.catalog.value)ids.add(rule.service_id)
 return [...ids]
})
const exitHistoryServiceId=computed(()=>attempts.value.filter(a=>serviceIsProfile(a)).sort((a,b)=>Date.parse(attemptObservedAt(b))-Date.parse(attemptObservedAt(a))).map(serviceID).find(Boolean))
function selectInspectorTab(id:InspectorSection){changeReading({section:id});if(m.hoverNode.value&&key(m.hoverNode.value)===key(props.node))m.closeHover()}
const others=computed(()=>activeSection.value==='combined'?[]:([
 {id:'latency' as const,name:'延迟',v:latencyVerdictValue.value},
 {id:'download' as const,name:'下载',v:downloadVerdict.value},
 {id:'service' as const,name:'解锁',v:serviceVerdict.value},
 {id:'exit' as const,name:'出口与信誉',v:{tone:landing.value.tone,label:landing.value.label,detail:landing.value.detail}},
]).filter(o=>o.id!==activeSection.value))
const runText=computed(()=>activeSection.value==='exit'?'检测出口与信誉':activeSection.value==='combined'?'检测这个节点':m.runLabel(activeSection.value))
const attempts=computed(()=>[...new Map([...(m.qualityData.value[key(props.node)]?.services||[]),...(w.services.value[key(props.node)]||[])].filter(a=>readerIdentity(a)===readerIdentity(props.node)).map(a=>[a.attempt_id,a])).values()])
const hasExitData=computed(()=>landing.value.exitKnown||landing.value.ipKind.measured||attempts.value.some(a=>serviceIsProfile(a)&&!!a.result))
const readError=computed(()=>m.qualityErrors.value[key(props.node)])
const downloadRecords=computed(()=>[...new Map([...(w.downloads.value[key(props.node)]||[]),...(m.qualityData.value[key(props.node)]?.downloads||[])].filter(a=>readerIdentity(a)===readerIdentity(props.node)).map(a=>[a.attempt_id,a])).values()])
const downloadHistoryContext=computed(()=>{const {latest,valid}=downloadEvidence(downloadRecords.value),reading=downloadReading(valid);return valid&&reading?`${valid.attempt_id===latest?.attempt_id?'最近有效速度':'历史有效速度'} ${reading.value.toFixed(2)} MiB/s · ${reading.label} · ${downloadSourceName(valid)}（${date(attemptObservedAt(valid))}）`:''})
const downloadLatest=computed(()=>downloadEvidence(downloadRecords.value).latest)
const downloadMeasurement=computed(()=>downloadReading(downloadLatest.value))
const downloadValue=computed(()=>downloadMeasurement.value?.value??null)
const downloadAvgValue=computed(()=>downloadAverageSpeed(downloadLatest.value))
const downloadPeakValue=computed(()=>downloadPeakSpeed(downloadLatest.value))
const downloadSource=computed(()=>downloadSourceName(downloadLatest.value))
const largerDownloadCap=computed(()=>{
 const a=downloadLatest.value
 const maximumMiB=(a?.rule.maximum_bytes||0)/1048576
 if(!downloadMeasurement.value||a?.result?.outcome!=='byte_limit'||!['Cloudflare','OVH'].includes(downloadSource.value))return undefined
 return [50,100].find(size=>maximumMiB>0&&size>maximumMiB)
})
const downloadFailure=computed(()=>{
 const a=downloadLatest.value,r=a?.result
 if(readError.value)return '已保存记录读取失败'
 if(!a)return '尚无测速记录'
 if(['cancelled','cancelling','interrupted'].includes(a.execution_state))return attemptStatus(a,true)
 if(r?.error_message?.includes('备用源'))return r.error_message
 if(r?.error_message==='测速源都限流')return '测速源都限流'
 if(r?.http_status===429)return '测速网站限流（429），不是节点问题'
 if(r?.http_status===403)return '测速网站拒绝了请求（403）。不是节点的问题。'
 const status=attemptStatus(a,true),reason=r?.error_message||a.not_executed_reason
 return status+(reason&&!status.includes(reason)?'：'+reason:'')
})
const downloadTrend=computed(()=>m.rowPoints(props.node,'download').filter(p=>!p.id.startsWith('planned:')))
const downloadSpark=computed(()=>{
 const points=downloadTrend.value,values=points.flatMap(p=>p.value===null?[]:[p.value]),max=Math.max(1,...values)
 let condition:string|undefined
 return points.map((p,i)=>{
  if(p.value===null){condition=undefined;return ''}
  const cmd=condition&&condition===p.conditionKey?'L':'M'
  condition=p.conditionKey
  return `${cmd}${4+i*344/Math.max(1,points.length-1)},${30-p.value/max*26}`
 }).join(' ')
})
function retryDownload(maximumMiB?:number){
 if(props.readOnly)return
 w.openPlan([props.node])
 const plan=w.plan.value
 if(!plan)return
 plan.projects=['download']
 plan.includeReputation=false
 plan.reputationServiceIds=[]
 if(maximumMiB){
  plan.downloadMode='fixed'
  plan.downloadSource=downloadSource.value==='OVH'?'ovh':'cloudflare'
  plan.downloadMiB=maximumMiB
  const seconds=(downloadLatest.value?.rule.maximum_duration_ns||0)/1e9
  if([5,10,15,20,30].includes(seconds))plan.downloadSeconds=seconds
 }else{
  plan.downloadMode=downloadLatest.value?.rule.mode==='adaptive'?'adaptive':'fixed'
  plan.downloadSource=downloadSource.value==='OVH'?'cloudflare':'ovh'
 }
}
function windowText(id:string){
 if(readError.value)return '已保存记录读取失败'
 const s=m.siteSummaries.value[key(props.node)]?.find(x=>x.targetId===id)
 if(!s?.total)return ''
 const range=({6:'6 小时',24:'24 小时',168:'7 天',720:'30 天'} as Record<number,string>)[w.hours.value]||w.hours.value+' 小时'
 const e=m.qualityData.value[key(props.node)],points=[...(e?.tests||[]).map(t=>manualLatencyPoint(t,id)),...monitorLatencyPoints(e?.monitor||[],id)],stable=inspectorMedian(points.flatMap(p=>{const v=stableLatency([{id,points:[p]}]);return v===null?[]:[v]}));return `${range}内 ${s.success}/${s.total} 次响应`+(stable!==null?` · 稳定中位 ${Math.round(stable)} ms`:'')
}
const latencySeries=computed(()=>sites.value.map(s=>({...s,points:m.sitePoints(props.node,s.id),context:(windowText(s.id)||m.siteContext(props.node,s.id))+(m.siteReason(props.node,s.id)?' · '+m.siteReason(props.node,s.id):'')})))
const mine=computed(()=>!!m.hoverNode.value&&key(m.hoverNode.value)===key(props.node))
const showRound=computed(()=>mine.value&&m.inlineTab.value==='round'&&!!m.activeRound.value)
const showHistory=computed(()=>mine.value&&m.inlineTab.value==='history')
const historyRequest=ref(0)
const historyService=computed(()=>{
 const id=m.hoverMode.value==='service'?m.hoverService.value:''
 if(!id)return undefined
 const name=w.catalog.value.find(s=>s.service_id===id)?.name||monitorHTTPServices.find(s=>s.id===id)?.name||attempts.value.find(a=>(a.service_id||a.rule.service_id)===id)?.rule.name||id
 return {service_id:id,name,request:historyRequest.value}
})
const detailTitle=computed(()=>m.hoverMode.value==='latency'?(targets.find(t=>t.id===m.hoverTarget.value)?.name||'延迟')+' · 历史':m.hoverMode.value==='download'?'下载 · 历史':(historyService.value?.name||'服务')+' · 历史')
function openHistory(project:Exclude<Project,'combined'>,target='all',serviceId=''){
 historyRequest.value++
 m.closeHover();m.hoverNode.value=props.node;m.hoverMode.value=project;m.hoverTarget.value=target;m.hoverService.value=serviceId;m.activeRound.value=null;m.keepOpen.value=true;m.inlineTab.value='history'
}
function inspect(p:Project,point:TrendPoint,target?:string,serviceId?:string){m.inspectRound(props.node,p,point,target,serviceId)}
function open(p:Project,point:TrendPoint,target?:string,serviceId?:string){m.openRound(props.node,p,point,target,serviceId)}
const httpError=computed(()=>monitorHTTPServices.some(s=>m.monitorHTTPErrors.value[key(props.node)+':'+s.probeType]))
const hasHTTP=computed(()=>m.httpPoints(props.node).length>0||httpError.value)
function httpMetric(id:string){const p=m.httpPoints(props.node,id).at(-1);return p?p.tone==='good'?'HTTP 可达':'失败':'未测'}
function run(){if(props.readOnly)return;m.closeHover();activeSection.value==='exit'?w.openReputationPlan([props.node]):w.openPlan([props.node],activeSection.value)}
</script>
<template>
  <section ref="inspector" class="hd-inspector" :data-project="activeSection" :aria-label="nodeDisplayName(node)+' 详情'">
    <div class="hd-ins-context">
    <slot name="navigation"/>
    <header class="hd-ins-head">
      <div class="hd-ins-name" :class="regionBadgeClass(node.country_code)">
        <span class="hd-flag" :class="regionBadgeClass(node.country_code)">{{node.country_code||'—'}}</span>
        <div><h2 :tabindex="autofocusTitle?-1:undefined" :autofocus="autofocusTitle||undefined"><span class="hd-node-region">{{nodeDisplayParts(node).region}}</span><template v-for="(part,idx) in nodeDisplayParts(node).parts" :key="idx"><span class="hd-node-sep"> · </span><span class="hd-node-part" :class="part.kind" :title="nodeAttrMeaning(part.text)?.detail">{{part.text}}</span></template></h2><p>{{m.sourceLabel(node)}} · <b class="hd-proto-tag" :class="protocolBadgeClass(node.type)">{{node.type}}</b></p><div v-if="nodeAttrHints(node).length" class="hd-ins-hints"><span v-for="hint in nodeAttrHints(node)" :key="hint.term" class="hd-ins-hint" :title="hint.detail"><b>{{hint.term}}</b>{{hint.short}}</span></div><span v-if="isClashUsing" class="hd-ins-clash-active"><i aria-hidden="true"></i>正在使用</span></div>
      </div>
      <div class="hd-ins-actions">
        <label class="hd-reader-select" :title="selectionAvailable?'加入已选节点，之后可以比较或检测':'请先在当前机场范围中找到这条节点再勾选'"><input type="checkbox" aria-label="选择这个节点" :checked="w.selectedNodes.value.some(n=>key(n)===key(node)&&n.node_key===node.node_key)" :disabled="!selectionAvailable" @change="selectionAvailable&&w.toggleNode(node)">选中</label>
        <button class="hd-btn primary" :disabled="readOnly||w.busy.value" :title="runText+' · 仅此节点'" @click="run"><Icon name="play"/>{{runText}}</button>
        <button class="hd-btn hd-use-clash" :disabled="readOnly||clashStatusLoading||!clashStatus?.loaded" :title="clashStatusLoading?'正在读取 Clash 状态…':clashStatus?.loaded?'选择 Clash 代理组路径':'Clash 当前没有加载这个节点'" @click="openClashDialog">{{clashStatusLoading?'读取 Clash…':'在 Clash 中使用'}}</button>
        <button class="hd-btn ghost icon hd-ins-collapse" title="收起详情，切换全宽列表" aria-label="收起详情面板" @click="emit('collapse')"><Icon name="close"/></button>
      </div>
    </header>
    <nav class="hd-ins-tabs" role="tablist" aria-label="详情模块切换">
      <button v-for="tab in inspectorTabs" :key="tab.id" type="button" role="tab" :aria-selected="activeSection===tab.id" :class="{active:activeSection===tab.id}" :title="tab.title" @click="selectInspectorTab(tab.id)">
        <i v-if="tab.id!=='combined'" class="hd-ins-tab-dot" :class="tab.tone" aria-hidden="true"/>
        <span>{{tab.label}}</span>
      </button>
    </nav>
    <nav class="hd-reader-times" aria-label="阅读时间"><button v-for="item in readingTimes" :key="item.id" :aria-pressed="readingState.time===item.id" @click="changeReading({time:item.id})">{{item.label}}</button></nav>
    <div ref="comparisonAnchor"></div>
    </div>
    <p v-if="contextNotice" class="hd-reader-notice" :class="{warn:readOnly}" role="status">{{contextNotice}}</p>
    <div v-if="activeSection!=='exit'" class="hd-ins-verdict" :class="verdict.tone"><strong>{{verdict.label}}</strong><span>{{verdict.detail}}</span></div>
    <LatencyObservation :context-target="comparisonAnchor" v-if="shows('latency')" :points="readerPoints" :reading="readingState" :target-ids="w.displayTargets.value" :pending="m.historyPlaceholder(node,'latency')" @change="changeReading"/>
    <section v-if="readingState.time==='monitor'" class="hd-ins-block hd-monitor-reading">
      <h3>持续监测</h3>
      <p v-if="w.jobsRead.value!=='ready'">任务状态尚未确认</p>
      <p v-else-if="!nodeJobs.length">{{w.jobs.value.length?'没有匹配此节点配置的任务':'持续监测未启用'}}</p>
      <p v-for="j in nodeJobs" :key="j.id"><strong>{{j.name}}</strong> · {{stateLabel(j.state)}}<template v-if="j.next_run_at"> · 下次 {{date(j.next_run_at)}}</template> {{j.blocked_reason||j.budget_reason||j.persistence_error}}</p>
      <p v-if="m.monitorErrors.value[key(node)]">监测记录读取失败</p>
      <p v-else-if="monitorPoints.length">已保存延迟监测 {{monitorPoints.length}} 轮 · {{date(monitorPoints[0].time)}} 至 {{date(monitorPoints.at(-1)?.time)}}</p>
      <p v-else>{{monitorRead?'当前窗口没有已保存延迟监测样本':'延迟监测记录尚未读全'}}</p>
      <button v-for="p in monitorPoints.slice(-6).reverse()" :key="p.id" class="hd-link" @click="changeReading({section:'latency',time:'history',b:p})">{{date(p.time)}} · {{p.monitorSamples?.length??'未知'}} 条样本</button>
      <button class="hd-link" @click="w.page.value='monitor'">查看监测任务</button>
      <button class="hd-link" :disabled="!selectionAvailable" @click="w.monitorNodes.value=[{...node}]">为此节点预填监测</button>
    </section>
    <template v-if="readingState.time==='history'&&activeSection!=='latency'&&activeSection!=='combined'">
     <AttemptObservation @open-evidence="w.openEvidence" :key="activeSection" :kind="activeSection" :until="Date.parse(m.qualityCutoff.value)" :since="Date.parse(m.qualityCutoff.value)-w.hours.value*3600000" :node="node" :context-target="comparisonAnchor" :records="activeSection==='download'?downloadRecords:attempts" :rounds="w.measurementRounds.value[key(node)]||[]" :reading="readingState.attempts?.[activeSection]||{}" @change="changeAttempts(activeSection as AttemptBusiness,$event)"/>
     <details class="hd-ins-block" :key="activeSection" @toggle="showTrendHistory=($event.target as HTMLDetailsElement).open"><summary>历史走势与多节点对照</summary>
     <InlineHistory v-if="showTrendHistory" :node="node" :nodes="m.visibleNodes.value" :project="activeSection==='download'?'download':'service'" source="manual" :target-ids="w.displayTargets.value" :service-ids="savedServiceIds"/>
     </details>
    </template>
    <template v-if="readingState.time==='latest'">
    <nav v-if="activeSection==='combined'" class="hd-ins-quick-grid" aria-label="跳到节点检测记录">
      <button class="hd-ins-quick-cell" :class="latencyVerdictValue.tone" @click="jumpTo('latency')"><span>延迟</span><strong>{{latencyVerdictValue.label}}</strong></button>
      <button class="hd-ins-quick-cell" :class="downloadVerdict.tone" @click="jumpTo('download')"><span>下载</span><strong>{{downloadVerdict.label}}</strong></button>
      <button class="hd-ins-quick-cell" :class="serviceVerdict.tone" @click="jumpTo('services-block')"><span>解锁</span><strong>{{serviceVerdict.label}}</strong></button>
      <button class="hd-ins-quick-cell" :class="landing.purity.tone" @click="jumpTo('exit')"><span>多源信誉</span><strong>{{landing.purity.sourceCount?`${landing.purity.sourceCount} 站已测`:'—'}}</strong></button>
    </nav>

    <div v-if="showExit" class="hd-ins-block hd-exit">
      <p v-if="activeSection==='exit'" class="hd-entry-read"><span>入口{{nodeEntry?.addresses?.length?'已有缓存':'尚未解析'}}<small>解析入口不经过节点</small></span><button class="hd-btn" :disabled="readOnly||w.entryPending.value[key(node)]" @click="!readOnly&&w.resolveEntries([node])">{{w.entryPending.value[key(node)]?'读取中…':'解析入口'}}</button></p>
      <p v-if="activeSection==='exit'&&w.entryErrors.value[key(node)]" class="bad" role="alert">{{w.entryErrors.value[key(node)]}}</p>
      <p v-if="!hasExitData" class="exit-unqueried">出口与信誉：未查询 <button class="hd-btn" :disabled="readOnly" @click="!readOnly&&w.openReputationPlan([node])">查询</button></p>
      <template v-else>
      <p class="exit-purity" :title="landing.purity.title"><span class="exit-purity-main"><span v-if="landing.reputationSources.length||landing.reputationIssues.length" class="hd-rep-grid"><span v-for="src in landing.reputationSources.filter(s=>s.risk!==null)" :key="src.id" class="hd-rep-chip" :class="src.tone" :title="src.detail"><b>{{src.name}}</b><i>{{src.risk}}</i></span><span v-for="iss in landing.reputationIssues" :key="iss" class="hd-rep-chip issue">{{iss}}</span></span><span class="exit-purity-summary">{{landing.purity.summary}}</span></span><span class="exit-purity-ops"><button v-if="exitHistoryServiceId" class="hd-link" type="button" title="查看出口与信誉历次检测记录" @click="openHistory('service',w.displayTarget.value,exitHistoryServiceId)">历史</button><button class="hd-btn" :disabled="readOnly" @click="!readOnly&&w.openReputationPlan([node])">查询</button></span></p>
      <ol v-if="activeSection==='exit'||nodeEntry" class="exit-path" aria-label="线路路径">
        <li v-for="(step,index) in exitPath" :key="step.id"><small>{{step.label}}</small><span :title="step.id==='exit'&&!landing.exitKnown?'出口还没检测，这里按节点名称推断':''">{{step.value}}</span><i v-if="index<exitPath.length-1" aria-hidden="true">→</i></li>
      </ol>
      <p v-if="pathNotice" class="exit-path-notice">{{pathNotice}}</p>
      <p class="landing-result" :class="landing.tone">{{landing.label}}</p><div class="landing-sources"><span v-for="tag in landing.tags" :key="tag">{{tag}}</span></div><NodeExitSummary :selection="readingState.exitFocus" @update:selection="changeReading({exitFocus:$event})" compact :attempts="attempts" :node-scope="key(node)+'|'+node.node_key"/>
      </template>
    </div>

    <details v-if="shows('latency')&&!(m.hoverMode.value==='latency'&&(showRound||showHistory))" :open="!!reportFocus" class="hd-ins-block hd-latency"><summary>历史走势、配置与 Clash 对照</summary>
      <InspectorLatency :series="latencySeries" :node="node" :focus="reportFocus" :read-only="readOnly" :shared-clash-status="clashStatus" :shared-clash-loading="clashStatusLoading" use-shared-clash @select-round="p=>changeReading({b:canonicalRound(readerPoints,p),time:'history'})" @return-latest="w.latencyReportFocus.value=null"/>
      <small v-if="m.monitorErrors.value[key(node)]" class="bad">监测记录读取失败</small>
    </details>

    <div v-if="shows('download')" class="hd-ins-block hd-download">
      <h3>下载 <button class="hd-link" @click="openHistory('download',w.displayTarget.value)">记录</button></h3>
      <div v-if="downloadValue!==null&&!readError" class="download-success"><strong>{{downloadValue.toFixed(2)}} <small>MiB/s</small></strong><small>{{downloadMeasurement?.label}}</small><button v-if="largerDownloadCap" class="hd-btn" :disabled="readOnly||w.busy.value" @click="retryDownload(largerDownloadCap)">同源加量重测</button></div>
      <div v-else class="download-failure" :class="{empty:!downloadLatest}"><span>{{downloadFailure}}</span><button v-if="downloadLatest&&!readError" class="hd-btn" :disabled="readOnly||w.busy.value" @click="retryDownload()">换源重测</button></div>
      <small v-if="downloadLatest" class="hd-saved-download" :title="downloadHistoryContext">{{downloadSource}} · {{date(attemptObservedAt(downloadLatest))}}<template v-if="downloadLatest.result?.fallback_from_http_status"> · 首选源 HTTP {{downloadLatest.result.fallback_from_http_status}}</template><template v-if="downloadPeakValue!==null"> · 峰值 {{downloadPeakValue.toFixed(2)}} MiB/s</template><template v-if="downloadAvgValue!==null&&downloadValue!==null&&Math.abs(downloadAvgValue-downloadValue)>=0.05"> · 全程均速 {{downloadAvgValue.toFixed(2)}} MiB/s</template><template v-if="downloadConnectionSeconds(downloadLatest)!==null"> · 连接 {{downloadConnectionSeconds(downloadLatest)?.toFixed(2)}} 秒</template></small>
      <small v-if="downloadHistoryContext" class="hd-saved-download">{{downloadHistoryContext}}</small>
      <svg v-if="downloadTrend.length>=3" class="download-spark" viewBox="0 0 352 34" role="img" aria-label="已有下载测速走势"><path :d="downloadSpark" fill="none" stroke="var(--hd-accent)" stroke-width="1.8"/><g v-for="(p,i) in downloadTrend" :key="p.id"><title>{{date(p.time)}} · {{p.value===null?'未取得速度':p.value.toFixed(2)+' MiB/s'}}</title><circle v-if="p.value!==null" :cx="4+i*344/Math.max(1,downloadTrend.length-1)" :cy="30-p.value/Math.max(1,...downloadTrend.map(p=>p.value||0))*26" r="2" fill="var(--hd-accent)"/></g></svg>
    </div>

    <div v-if="hasHTTP&&shows('service')" class="hd-ins-block hd-http">
      <h3>基础 HTTP 监测 <small>持续监测保存的端点结果，不代表服务目录检测通过</small></h3>
      <p v-if="httpError" class="hd-muted bad" role="alert">监测 HTTP 记录读取失败</p>
      <div v-for="s in monitorHTTPServices" :key="s.id" class="hd-site">
        <span class="hd-site-name">{{s.name}}</span>
        <span class="hd-site-value" :class="m.httpPoints(node,s.id).at(-1)?.tone||'empty'" :title="date(m.httpPoints(node,s.id).at(-1)?.time)">{{httpMetric(s.id)}}</span>
        <HealthBars :points="m.httpPoints(node,s.id)" :label="s.name" @inspect="inspect('service',$event,w.displayTarget.value,s.id)" @leave="m.leaveRound" @open="open('service',$event,w.displayTarget.value,s.id)"/>
      </div>
    </div>

    <div v-if="shows('service')" class="hd-ins-block hd-services-block">
      <h3>解锁检测</h3><UnlockInspector :selection="readingState.serviceFocus" @update:selection="changeReading({serviceFocus:$event})" :node="node" :ip-type="landing.ipKind.type" @history="openHistory('service',w.displayTarget.value,$event)"/>
    </div>

    <div v-if="showRound||showHistory" class="hd-ins-detail" @mouseenter="m.keepRound" @mouseleave="m.leaveRound" @keydown.esc.stop="m.closeHover">
      <header><strong>{{showRound?'这一轮的数据':detailTitle}}</strong>
        <span>
          <button v-if="showRound" class="hd-link" @click="m.expandHistory">看完整走势</button>
          <button v-if="showHistory" class="hd-link" :disabled="!m.activeRound.value" @click="m.keepOpen.value=true;m.inlineTab.value='round';m.keepRound()">本轮数据</button>
          <button v-if="showRound" class="hd-link" :aria-pressed="m.keepOpen.value" @click="m.keepRound();m.keepOpen.value=!m.keepOpen.value">{{m.keepOpen.value?'已固定 · 取消':'固定这一轮'}}</button>
          <button class="hd-link" @click="m.closeHover">收起</button>
        </span>
      </header>
      <template v-if="showRound&&m.activeRound.value">
        <RoundResults v-if="m.hoverMode.value==='latency'" :point="m.activeRound.value"/>
        <MeasurementResults v-else :point="m.activeRound.value" :project="m.hoverMode.value"/>
        <TrendChart :points="m.hoverPoints.value" :unit="m.hoverMode.value==='download'?'MiB/s':m.hoverMode.value==='service'?'通过':'ms'" label="节点近期走势"/>
      </template>
      <InlineHistory v-else :node="node" :nodes="m.visibleNodes.value" :project="m.hoverMode.value" :source="m.inlineHistorySource.value" :monitor-service-id="m.inlineHistorySource.value==='monitor'?m.hoverService.value:undefined" :anchor-service="m.inlineHistorySource.value==='manual'?historyService:undefined" :anchor-points="m.hoverPoints.value" :target-ids="w.displayTargets.value" :service-ids="m.displayServices.value.map(s=>s.service_id)"/>
    </div>
    </template>
    <nav v-if="others.length" class="hd-ins-others" aria-label="其他项目摘要"><span>其他项目</span><button v-for="o in others" :key="o.id" type="button" :title="'切到'+o.name+'：'+o.v.detail" @click="selectInspectorTab(o.id)"><small>{{o.name}}</small><strong :class="o.v.tone">{{o.v.label}}</strong></button></nav>
    <p class="hd-legend"><span class="good">{{toneLabel('good')}}</span><span class="warn">{{toneLabel('warn')}}</span><span class="bad">{{toneLabel('bad')}}</span><span class="empty">{{toneLabel('empty')}}</span></p>
    <Modal v-if="clashDialog" title="在 Clash 中使用这个节点" wide @close="clashDialog=false">
      <p class="clash-modal-note">切换只影响新连接；现有连接会继续使用原线路。</p>
      <p v-if="clashGroupsLoading" class="hd-muted">正在读取可选路径…</p>
      <p v-else-if="clashError" class="inline-error" role="alert">{{clashError}}</p>
      <p v-else-if="!clashGroups.length" class="hd-muted">没有找到包含这个节点的可选代理组路径。</p>
      <div v-else class="clash-options" role="radiogroup" aria-label="选择 Clash 代理组路径">
        <label v-for="option in clashGroups" :key="option.path.join(' → ')+'|'+option.group" class="clash-option">
          <input v-model="selectedClashGroup" type="radio" name="clash-group" :value="option.group" :disabled="clashSelectBusy||!!clashSelection?.verified">
          <span>{{option.path.join(' → ')}}</span>
        </label>
      </div>
      <div v-if="selectedClashOption&&!clashSelection?.verified" class="clash-steps" aria-label="选择将影响的代理组">
        <strong>将改变的选择</strong>
        <div v-for="step in selectedClashOption.steps" :key="step.group" class="clash-step"><span>{{step.group}}</span><b>{{step.before||'（未选择）'}} → {{step.after}}</b></div>
      </div>
      <p v-if="clashSelection?.verified" class="clash-select-result good" role="status">已在 Clash 中确认切换。</p>
      <p v-else-if="clashSelection" class="clash-select-result warn" role="status">Clash 尚未确认所有代理组选择，请在 Clash 中查看。</p>
      <div v-if="clashSelection?.verified" class="clash-steps" aria-label="Clash 已确认的选择">
        <strong>Clash 已确认</strong>
        <div v-for="step in clashSelection.steps" :key="step.group" class="clash-step"><span>{{step.group}}</span><b>{{step.before||'（未选择）'}} → {{step.after}}</b></div>
      </div>
      <template #footer>
        <button v-if="clashSelection?.verified" class="button primary" @click="clashDialog=false">关闭</button>
        <button v-if="!clashSelection?.verified" class="button" :disabled="clashSelectBusy" @click="clashDialog=false">取消</button>
        <button v-if="!clashSelection?.verified" class="button primary" :disabled="readOnly||!selectedClashOption||clashGroupsLoading||clashSelectBusy" @click="confirmClashSelection">{{clashSelectBusy?'切换中…':'确认使用'}}</button>
      </template>
    </Modal>
  </section>
</template>

<style scoped>
.hd-latency>summary{cursor:pointer;font-size:12px}.hd-latency[open]>summary{margin-bottom:10px}
.hd-reader-times{display:flex;gap:12px;border-bottom:1px solid var(--hd-line);margin-top:6px}.hd-reader-times button{background:none;border:0;border-bottom:2px solid transparent;color:var(--hd-muted);padding:5px 2px;cursor:pointer;font-size:12px}.hd-reader-times button[aria-pressed=true]{border-color:var(--hd-accent);color:var(--hd-accent);font-weight:650}
.hd-monitor-reading p{font-size:12px;overflow-wrap:anywhere}.latency-reading{order:-1}

.hd-ins-tabs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;padding:3px;margin-top:8px;border:1px solid var(--hd-line);border-radius:10px;background:var(--hd-panel-2)}
.hd-ins-tabs button{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:28px;padding:0 6px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--hd-muted);font-size:11.5px;font-weight:550;cursor:pointer;white-space:nowrap;transition:background .12s,color .12s,border-color .12s}
.hd-ins-tabs button:hover{color:var(--hd-text);background:var(--cst-hover)}
.hd-ins-tabs button.active{background:var(--hd-panel);border-color:color-mix(in srgb,var(--hd-accent) 32%,var(--hd-line));color:var(--hd-accent);font-weight:650;box-shadow:var(--cst-shadow-xs)}
.hd-ins-tab-dot{width:6px;height:6px;border-radius:50%;flex:none;background:var(--hd-line)}
.hd-ins-tab-dot.good{background:var(--hd-good)}.hd-ins-tab-dot.warn{background:var(--hd-warn)}.hd-ins-tab-dot.bad{background:var(--hd-bad)}
.exit-purity{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;font-size:12px}.exit-purity-main{display:flex;flex-direction:column;gap:5px;min-width:0;flex:1}.exit-purity-summary{color:var(--hd-muted);font-size:11px;line-height:1.45;overflow-wrap:anywhere}.exit-purity-ops{display:inline-flex;align-items:center;gap:8px;flex:none}
.exit-unqueried{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--hd-muted);font-size:12px}
.hd-inspector[data-project="exit"] .hd-ins-verdict{display:block}.hd-inspector[data-project="exit"] .hd-ins-verdict strong{font-size:14px}.landing-sources{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-top:6px}.landing-sources span{font-size:10px;line-height:1.5;padding:2px 5px;border:1px solid var(--hd-line);border-radius:4px;color:var(--hd-muted);background:var(--hd-panel);white-space:nowrap}
.exit-path{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin:2px 0 8px;padding:0;list-style:none}
.exit-path li{display:inline-flex;align-items:center;gap:4px;min-width:0;font-size:11px;line-height:1.5}
.exit-path small{color:var(--hd-muted);font-size:10px}
.exit-path span{color:var(--hd-text,inherit);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:128px}
.exit-path i{font-style:normal;color:var(--hd-muted);margin:0 2px}
.exit-path-notice{margin:0 0 8px;padding:6px 8px;border-radius:6px;background:var(--hd-warn-bg);border:1px solid color-mix(in srgb,var(--hd-warn) 35%,var(--hd-line));color:var(--hd-warn);font-size:10px;line-height:1.55}
.exit-ipkind{margin:0 0 8px;font-size:11px;line-height:1.6;color:var(--hd-text)}.exit-ipkind.empty{color:var(--hd-muted)}
.hd-ins-head{order:-4}.hd-ins-verdict{order:-2}.hd-inspector[data-project="latency"] .hd-latency,.hd-inspector[data-project="download"] .hd-download,.hd-inspector[data-project="service"] .hd-services-block{order:-1}
.hd-ins-clash-active{display:inline-flex;align-items:center;gap:5px;margin-top:4px;padding:2px 8px;border-radius:999px;background:var(--hd-good-bg);border:1px solid color-mix(in srgb,var(--hd-good) 32%,transparent);color:var(--hd-good);font-size:11px;font-weight:650}.hd-ins-clash-active i{width:6px;height:6px;border-radius:50%;background:var(--hd-good)}.clash-modal-note{margin:0 0 12px;color:var(--hd-muted);font-size:12px}.clash-options{display:grid;gap:6px;max-height:36vh;overflow:auto}.clash-option{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border:1px solid var(--hd-line);border-radius:7px;cursor:pointer}.clash-option:has(input:checked){border-color:var(--hd-accent);background:var(--hd-panel)}.clash-option input{margin-top:3px;flex:none}.clash-option span{min-width:0;overflow-wrap:anywhere;font-size:12px}.clash-steps{display:grid;gap:6px;margin-top:14px;padding-top:12px;border-top:1px solid var(--hd-line);font-size:12px}.clash-step{display:flex;justify-content:space-between;gap:12px}.clash-step span{color:var(--hd-muted)}.clash-step b{text-align:right;font-weight:500;overflow-wrap:anywhere}.clash-select-result{margin:12px 0 0;font-size:12px}.clash-select-result.good{color:var(--hd-good)}.clash-select-result.warn{color:var(--hd-warn)}

.hd-inspector[data-project="service"] .hd-ins-verdict{display:block}.hd-inspector[data-project="service"] .hd-ins-verdict strong{display:block;font-size:13px;line-height:1.5}.hd-inspector[data-project="service"] .hd-ins-verdict span{display:block;margin-top:4px;font-size:11px}.download-success{display:flex;align-items:baseline;flex-wrap:wrap;gap:8px}.download-success strong{font-size:25px;font-weight:600;font-variant-numeric:tabular-nums}.download-success small{font-size:12px;font-weight:400;color:var(--hd-muted)}.download-submetrics{font-size:11px;color:var(--hd-muted);font-variant-numeric:tabular-nums}.download-failure{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:10px 12px;background:var(--hd-warn-bg);color:var(--hd-warn);border:1px solid color-mix(in srgb,var(--hd-warn) 30%,transparent);border-radius:8px;font-size:12px;line-height:1.55}.download-failure span{white-space:nowrap;font-size:11px}.download-failure .hd-btn{margin-left:auto;flex-shrink:0;background:transparent;border-color:color-mix(in srgb,var(--hd-warn) 40%,transparent);color:inherit}.download-failure.empty{padding:0;background:none;color:var(--hd-muted)}.hd-saved-download{display:block;margin-top:7px;color:var(--hd-muted);font-size:10px}.download-spark{display:block;width:100%;height:34px;margin-top:8px}
</style>
