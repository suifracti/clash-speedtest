<script setup lang="ts">
import {partialLatencyError} from '../inspectorLatency'
import {nodeDisplayName} from '../nodePresentation'
import UiSelect from './UiSelect.vue'
import {computed,onBeforeUnmount,ref,shallowReactive,watch} from 'vue'
import {api,request,saveFile} from '../api'
import {useWorkspace} from '../workspace'
import {date,stateLabel,type LatencyBatch,type ManualRoundSummary,type MonitorSample,type NodeOption} from '../domain'
import {manualRoundCount,manualRoundLabel,manualRoundState} from '../measurementRounds'
import {shanghaiDay} from '../usageDaily'
import RecordFilters from './RecordFilters.vue'
import LatencyReports from './LatencyReports.vue'
import MeasurementRoundModal from './MeasurementRoundModal.vue'
import HistoryAnalyticsPanel from './HistoryAnalyticsPanel.vue'
import {compareLatencyItem,type LatencyDelta} from '../historyCompare'
import {buildLatencyReport,latencyHttpNoticeDetails} from '../latencyReport'
import {batchEvidence,evidenceNode,monitorEvidence} from '../readingEvidence'
import Icon from './Icon.vue'
import Modal from './Modal.vue'
const w=useWorkspace(),tab=ref('batch'),batch=ref<LatencyBatch|null>(null),loading=ref(false),error=ref(''),nodeId=ref(''),profile=ref(''),target=ref(''),cursor=ref(''),hasMore=ref(false),samples=ref<MonitorSample[]>([]),facets=ref<{nodes:{node_key:string;node_identity_key:string;profile_id:string;display_name:string}[];profiles:string[];targets:string[]}>({nodes:[],profiles:[],targets:[]}),legacy=ref<Record<string,any>[]>([]),legacyDetail=ref<Record<string,any>|null>(null)
const recordSource=ref(''),recordDay=ref(''),issuesOnly=ref(false)
const reportVersion=ref(0)
const manualRounds=ref<ManualRoundSummary[]>([]),manualBefore=ref(''),manualError=ref(''),readingManual=ref(false),manualDetail=ref<ManualRoundSummary>()
let manualGeneration=0
async function loadManualRounds(append=false){
 const before=append?manualBefore.value:''
 if(append&&(!before||readingManual.value))return
 const token=++manualGeneration
 readingManual.value=true;manualError.value=''
 try{
  const page=await api.manualRounds(before)
  if(token!==manualGeneration)return
  manualRounds.value=append?[...new Map([...manualRounds.value,...page.rounds].map(r=>[r.round_id,r])).values()]:page.rounds
  manualBefore.value=page.next_before||''
 }catch(e){if(token===manualGeneration)manualError.value=e instanceof Error?e.message:String(e)}
 finally{if(token===manualGeneration)readingManual.value=false}
}
const monitorNode=ref(''),facetLoading=ref(false),facetsTruncated=ref(false),facetError=ref('')
let facetGeneration=0
async function readFacets(){
 const token=++facetGeneration,from=since.value,to=until.value;facetLoading.value=true;facetError.value='';facetsTruncated.value=false
 try{const result=await api.monitorFacets(from,to);if(token!==facetGeneration||tab.value!=='monitor')return;facets.value=result;facetsTruncated.value=(result as typeof result&{truncated?:boolean}).truncated===true}
 catch(e){if(token===facetGeneration)facetError.value=e instanceof Error?e.message:String(e)}
 finally{if(token===facetGeneration)facetLoading.value=false}
}
function facetNodeValue(n:(typeof facets.value.nodes)[number]){return facets.value.nodes.filter(v=>v.node_identity_key===n.node_identity_key).length===1?n.node_identity_key:JSON.stringify([n.profile_id,n.node_identity_key,n.node_key])}
const historicalNode=computed(()=>facets.value.nodes.find(n=>facetNodeValue(n)===monitorNode.value))
const sampleProfile=computed(()=>historicalNode.value?.profile_id||profile.value)
const labels=computed(()=>Object.fromEntries(facets.value.profiles.map(id=>{const airport=w.airports.value.find(a=>a.subscriptions?.some(sub=>sub.id===id));const subName=airport?.subscriptions?.find(sub=>sub.id===id)?.name;return [id,airport?`${subName&&subName!==airport.name?`${airport.name} / ${subName}`:airport.name}（当前归属）`:w.nodes.value.find(n=>n.profile_id===id)?.profile_name||id]})))
const context=computed(()=>({since:since.value,until:until.value,hasMore:hasMore.value,error:error.value,loading:loading.value,profile:sampleProfile.value,identity:historicalNode.value?.node_identity_key||'',target:target.value}))
const batchTests=computed(()=>batch.value?.items?.flatMap(i=>i.result?[i.result]:[])||[])
const batchContext=computed(()=>{const times=batchTests.value.flatMap(t=>t.samples.map(s=>Date.parse(s.timestamp))).filter(Number.isFinite);return {since:new Date(times.length?Math.min(...times):Date.parse(batch.value?.requested_at||until.value)).toISOString(),until:new Date(times.length?Math.max(...times):Date.parse(batch.value?.requested_at||until.value)).toISOString(),hasMore:false}})
const sampleHours=ref(w.hours.value)
let generation=0;const until=ref(new Date().toISOString()),since=computed(()=>new Date(Date.parse(until.value)-sampleHours.value*3600000).toISOString())
async function refresh(){loading.value=true;error.value='';const gen=++generation,mode=tab.value;try{
  if(mode==='report'){reportVersion.value++;await loadManualRounds()}
  if(mode==='batch')await Promise.all([loadManualRounds(),api.batches().then(result=>{if(gen===generation)w.batches.value=(result||[]).map(b=>({...b,items:b.items||w.batches.value.find(old=>old.batch_id===b.batch_id)?.items}))})])
  if(mode==='monitor'){until.value=new Date().toISOString();await readFacets();if(gen!==generation)return;await readSamples(false)}
  if(mode==='legacy'){const result=await request<Record<string,any>[]>('/api/history','GET',undefined,'ListHistory');if(gen===generation)legacy.value=result||[]}
}catch(e){if(gen===generation)error.value=e instanceof Error?e.message:String(e)}finally{if(gen===generation)loading.value=false}}
async function readSamples(append=false){
 error.value='';loading.value=true;const gen=++generation,previous=cursor.value
 if(!append){samples.value=[];cursor.value='';hasMore.value=false}
 try{
  const node=historicalNode.value
  if(monitorNode.value&&!node?.node_identity_key)throw new Error('历史身份缺失，暂不能检索此节点')
  const result=await api.monitorSamples({since:since.value,until:until.value,profile_id:sampleProfile.value,node_identity_key:node?.node_identity_key||'',target:target.value,cursor:append?previous:undefined,limit:100,order_desc:true})
  if(gen!==generation)return
  const combined=append?[...samples.value,...(result.items||[])]:result.items||[]
  samples.value=[...new Map(combined.map(s=>[s.sample_id,s])).values()]
  hasMore.value=result.has_more
  if(result.has_more&&(!result.next_cursor||(append&&result.next_cursor===previous)))throw new Error('历史游标缺失或停滞；统计不完整，请刷新重读')
  cursor.value=result.next_cursor||''
 }catch(e){if(gen===generation)error.value=e instanceof Error?e.message:String(e)}finally{if(gen===generation)loading.value=false}
}
watch(tab,t=>{if(t==='batch'&&['monitor','auto'].includes(recordSource.value))recordSource.value=''})
function cancelRead(){generation++;facetGeneration++;manualGeneration++;loading.value=false;facetLoading.value=false;readingManual.value=false;error.value=tab.value==='monitor'?'读取已取消；仅保留已读样本，统计不完整':'读取已取消；仅保留已读记录'}
let detailGeneration=0
function closeDetails(){detailGeneration++;batch.value=null;manualDetail.value=undefined;legacyDetail.value=null;olderLoaded.value=[];compareReading.value=false}
function openManualRound(round:ManualRoundSummary){closeDetails();manualDetail.value=round}
async function openBatch(id:string){const token=++detailGeneration;try{const result=await api.batch(id);if(token===detailGeneration){batch.value=result;detailCache.set(result.batch_id,result);void loadPrevious(result,token)}}catch(e){if(token===detailGeneration)w.fail(e)}}
function batchAlertMeta(b:LatencyBatch){
 const full=b.items?.length?b:detailCache.get(b.batch_id)
 if(!full?.items?.length)return {http:'',issues:0}
 const built=buildLatencyReport(full),notices=latencyHttpNoticeDetails(built)
 return {http:notices.length?notices[0]!.label:'',issues:built.issues.length}
}
function batchStateTone(state:string){
 if(state==='completed')return 'good'
 if(state.includes('fail'))return 'bad'
 if(state.includes('issue')||state.includes('cancel')||state.includes('interrupt'))return 'warn'
 return ''
}
// 按天分组的时间线（上海时间）。
const dayKey=(v:string)=>Number.isFinite(Date.parse(v))?shanghaiDay(new Date(v)):'日期未知'
const timeOf=(v:string)=>new Date(v).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit'})
const dayGroups=computed(()=>{
 const rows=[...w.batches.value.map(b=>({id:'latency:'+b.batch_id,at:b.requested_at,batch:b,round:null})),...manualRounds.value.map(r=>({id:'manual:'+r.round_id,at:r.started_at,batch:null,round:r}))]
 const today=dayKey(new Date().toISOString()),yesterday=dayKey(new Date(Date.now()-86400000).toISOString()),groups:{key:string;label:string;rows:typeof rows}[]=[]
 for(const row of rows.sort((x,y)=>Date.parse(y.at)-Date.parse(x.at))){
  const k=dayKey(row.at)
  if(recordDay.value&&recordDay.value!==k||recordSource.value&&recordSource.value!==(row.batch?'batch':'round'))continue
  if(issuesOnly.value&&!(row.batch?batchStateTone(row.batch.state)==='bad'||batchStateTone(row.batch.state)==='warn'||batchAlertMeta(row.batch).issues||batchAlertMeta(row.batch).http:row.round?.state==='interrupted'))continue
  let g=groups.find(x=>x.key===k)
  if(!g)groups.push(g={key:k,label:k===today?'今天':k===yesterday?'昨天':k.slice(5).replace('-','/'),rows:[]})
  g.rows.push(row)
 }
 return groups
})
// 「和上次比」：只读已列出的批次（按需读取详情并缓存），找到每个节点就停。
const detailCache=shallowReactive(new Map<string,LatencyBatch>()),olderLoaded=ref<LatencyBatch[]>([]),compareReading=ref(false),compareReadCount=ref(0),compareError=ref('')
async function loadPrevious(current:LatencyBatch,token:number){
 compareReading.value=true;compareError.value='';compareReadCount.value=0;olderLoaded.value=[]
 const older=[...w.batches.value].filter(b=>b.batch_id!==current.batch_id&&Date.parse(b.requested_at)<Date.parse(current.requested_at)&&(b.target_id||'')===(current.target_id||'')).sort((x,y)=>Date.parse(y.requested_at)-Date.parse(x.requested_at))
 const pending=new Set((current.items||[]).filter(i=>i.result?.total_samples).map(i=>i.profile_id+'\u0000'+i.node_identity_key+'\u0000'+i.config_revision_key))
 try{
  for(const b of older){
   if(!pending.size)break
   let full=detailCache.get(b.batch_id)
   if(!full){full=await api.batch(b.batch_id);detailCache.set(b.batch_id,full)}
   if(token!==detailGeneration)return
   compareReadCount.value++;olderLoaded.value=[...olderLoaded.value,full]
   for(const i of full.items||[])if(i.result?.total_samples)pending.delete(i.profile_id+'\u0000'+i.node_identity_key+'\u0000'+i.config_revision_key)
  }
 }catch(e){if(token===detailGeneration)compareError.value=e instanceof Error?e.message:String(e)}
 finally{if(token===detailGeneration)compareReading.value=false}
}
const deltas=computed<Record<string,LatencyDelta>>(()=>{const b=batch.value;if(!b)return {};return Object.fromEntries((b.items||[]).map(i=>[i.item_id,compareLatencyItem(b,i,olderLoaded.value)]))})
async function retryBatchItem(id:string){if(!batch.value)return;const token=detailGeneration,batchId=batch.value.batch_id;try{const result=await api.retryBatch(batchId,id);if(token!==detailGeneration||batch.value?.batch_id!==batchId)return;batch.value=result;w.absorbBatch(result)}catch(e){if(token===detailGeneration)w.fail(e)}}
function accountLabel(profileId:string){const a=w.airports.value.find(a=>a.subscriptions?.some(s=>s.id===profileId));const subName=a?.subscriptions?.find(s=>s.id===profileId)?.name;return a?(subName&&subName!==a.name?`${a.name} · ${subName}`:a.name):w.nodes.value.find(n=>n.profile_id===profileId)?.profile_name||'历史账户'}
function detailFromItem(item:NonNullable<LatencyBatch['items']>[number]):NodeOption{return {...item,display_name:item.display_name,profile_name:w.nodes.value.find(n=>n.profile_id===item.profile_id)?.profile_name||'历史订阅',type:item.result?.node_type||'',country_code:'',country_flag:''}}
async function openLegacy(id:string){const token=++detailGeneration;try{const result=await request<Record<string,any>>(`/api/history/${encodeURIComponent(id)}`,'GET',undefined,'GetHistory',[id]);if(token===detailGeneration)legacyDetail.value=result}catch(e){if(token===detailGeneration)w.fail(e)}}
function openFullBatchReport(){
 if(!batch.value)return
 w.openLatencyReport(batch.value,false,[batch.value,...olderLoaded.value])
}
function inspectBatchItem(item:NonNullable<LatencyBatch['items']>[number]){
 if(item.result)w.openEvidence(batchEvidence(detailFromItem(item),item.result,item.batch_id,batch.value?.target_id))
 else w.notify('这项没有已保存的观测记录')
}
function openNode(){const n=w.nodes.value.find(n=>n.profile_id+'|'+n.node_key===nodeId.value);if(n)w.inspectNode.value=n}
watch(profile,()=>{monitorNode.value=''},{flush:'sync'});watch(tab,()=>{facetGeneration++;manualGeneration++;readingManual.value=false;closeDetails();void refresh()},{immediate:true});watch([profile,target,monitorNode,sampleHours],(_next,previous)=>{if(tab.value==='monitor'){until.value=new Date().toISOString();if(sampleHours.value!==previous[3])void refresh();else void readSamples(false)}})
onBeforeUnmount(()=>{generation++;facetGeneration++;manualGeneration++;detailGeneration++})
</script>
<template><section class="page-view history-view"><div class="page-header history-top-bar"><div><h1>检测记录</h1><p>按检测轮次找记录，再查看节点与前次的差异。</p></div><div class="history-header-right"><button class="button ghost" :disabled="loading" @click="refresh"><Icon name="refresh"/>刷新</button></div></div><nav class="project-tabs history-sections" aria-label="记录类型"><button v-for="[id,label] in [['report','报告'],['batch','批量检测'],['node','节点记录'],['monitor','持续监测'],['legacy','旧版记录']]" :key="id" :aria-selected="tab===id" @click="tab=id">{{label}}</button></nav><p v-if="error" class="inline-error" role="alert">{{error}} <button class="text-button" :disabled="loading" @click="refresh">重新读取</button></p><p v-if="manualError&&(tab==='batch'||tab==='report')" class="inline-warning" role="alert">手动轮次读取失败：{{manualError}} <button class="text-button" :disabled="readingManual" @click="loadManualRounds()">重新读取轮次</button></p>
<RecordFilters v-if="tab==='batch'||tab==='report'" v-model:source="recordSource" v-model:day="recordDay" v-model:issues="issuesOnly" :reports="tab==='report'"/>
<LatencyReports :source="recordSource" :day="recordDay" :issues-only="issuesOnly" v-if="tab==='report'" :key="reportVersion" :manual-rounds="manualRounds" :manual-loading="readingManual" :manual-error="!!manualError" @open-round="openManualRound"/>
<div v-if="tab==='batch'" class="cst-history" :class="{open:!!batch}">
 <div class="history-batches history-record-list cst-timeline">
  <section v-for="g in dayGroups" :key="g.key" class="cst-day">
   <h3>{{g.label}}<small>{{g.rows.length}} 轮</small></h3>
   <template v-for="row in g.rows" :key="row.id">
    <button v-if="row.batch" class="history-batch-row cst-tl-row" :aria-current="batch?.batch_id===row.batch.batch_id?'true':undefined" @click="openBatch(row.batch.batch_id)">
     <time>{{timeOf(row.at)}}</time><span><strong>{{row.batch.target_id==='all'?'多站延迟检测':'延迟检测'}} · {{row.batch.item_count}} 个节点</strong><small>{{date(row.at)}}<template v-if="row.batch.sample_count"> · 计划每站 {{row.batch.sample_count}} 次</template></small></span><span class="cst-tl-badges"><span class="badge" :class="batchStateTone(row.batch.state)">{{stateLabel(row.batch.state)}}</span><span v-if="batchAlertMeta(row.batch).http" class="cst-tl-alert warn">{{batchAlertMeta(row.batch).http}}</span><span v-if="batchAlertMeta(row.batch).issues" class="cst-tl-alert">{{batchAlertMeta(row.batch).issues}} 项异常</span></span>
    </button>
    <button v-else-if="row.round" class="history-batch-row cst-tl-row" @click="openManualRound(row.round)">
     <time>{{timeOf(row.at)}}</time><span><strong>{{manualRoundLabel(row.round)}} · {{row.round.node_count}} 个节点</strong><small>{{date(row.at)}} · {{manualRoundCount(row.round)}} 项</small></span><span class="badge">{{manualRoundState(row.round.state)}}</span>
    </button>
   </template>
  </section>
  <div v-if="!loading&&!readingManual&&!error&&!manualError&&!dayGroups.length" class="empty-state">{{recordSource||recordDay||issuesOnly?'已读目录中没有符合筛选的轮次。':'还没有批量检测记录。'}}</div>
 </div>
<aside v-if="batch" class="cst-record" aria-label="批次记录单" @keydown.esc="closeDetails"><header class="cst-record-head"><div><h2>批次记录</h2><p class="muted">{{date(batch.requested_at)}} · {{batch.item_count}} 个节点 · {{stateLabel(batch.state)}}</p></div><div class="cst-record-head-actions"><button type="button" class="button primary small-btn" @click="openFullBatchReport">打开完整报告</button><button class="button ghost icon-button" aria-label="关闭记录单" @click="closeDetails"><Icon name="close"/></button></div></header>
<section class="cst-record-compare"><h3>和上次比</h3><p class="muted small">{{compareReading?`正在读取更早的批次（已读 ${compareReadCount}）…`:compareError?'':`对比对象：已读取范围内同一节点、同一检测目标的最近一次记录（已读 ${compareReadCount} 个更早批次）`}}<span v-if="compareError" class="bad">更早批次读取失败：{{compareError}}</span></p><p class="muted small">下载与服务的“和上次比”请在节点记录详情中查看。</p></section>
<div v-for="item in batch.items" :key="item.item_id" class="compact-row cst-record-item"><div class="record-node-label"><button class="text-button" :disabled="!item.result" @click="inspectBatchItem(item)">{{nodeDisplayName(item)}}</button><small title="账户名称按当前订阅显示">{{accountLabel(item.profile_id)}}</small></div><div class="button-group"><span>{{stateLabel(item.execution_state)}} · {{stateLabel(item.persistence_state)}}</span><button v-if="item.persistence_state==='failed'&&item.result" class="text-button" @click="retryBatchItem(item.item_id)">重试保存</button><small v-else-if="item.persistence_state==='failed'" class="warn">原结果无法恢复</small></div><p v-if="item.result" class="small muted">实际采样 {{item.result.total_samples}} 次 · 成功 {{item.result.success_samples}} 次</p><p v-if="deltas[item.item_id]" class="cst-delta" :class="deltas[item.item_id].tone">{{deltas[item.item_id].text}}<small v-if="deltas[item.item_id].previousAt"> · 上次 {{date(deltas[item.item_id].previousAt)}}</small></p><p v-if="partialLatencyError(item.result)" class="muted small">{{partialLatencyError(item.result)}}</p><p v-else-if="item.error_message||item.persistence_error" class="bad small">{{item.error_message||item.persistence_error}}</p></div>
<HistoryAnalyticsPanel :samples="[]" :tests="batchTests" :context="batchContext"/><div class="button-group"><button class="text-button" @click="saveFile(JSON.stringify(batch,null,2),'speedtest-batch-history.json','application/json').catch(w.fail)">导出批次记录</button></div><details><summary>批次原始 JSON</summary><pre class="record-json">{{JSON.stringify(batch,null,2)}}</pre></details></aside><aside v-else-if="dayGroups.length" class="record-placeholder"><Icon name="history"/><h2>选择一轮检测</h2><p>查看实际采样、保存状态，以及同条件的前次记录。</p></aside></div><MeasurementRoundModal v-if="manualDetail" :key="manualDetail.round_id" :summary="manualDetail" @close="closeDetails"/>
<button v-if="manualBefore&&(tab==='report'||tab==='batch'&&!batch)" class="button history-more" :disabled="readingManual" @click="loadManualRounds(true)">{{readingManual?'读取中…':'读取更早的手动轮次'}}</button>
<div v-if="tab==='node'" class="settings-section"><h2>按节点查看三类检测</h2><p class="muted">延迟、下载和服务记录在节点详情中切换。</p><div class="inline-field"><UiSelect v-model="nodeId" aria-label="选择历史节点"><option value="">选择节点</option><option v-for="n in w.nodes.value" :key="n.profile_id+n.node_key" :value="n.profile_id+'|'+n.node_key">{{n.profile_name}} · {{nodeDisplayName(n)}}</option></UiSelect><button class="button primary" :disabled="!nodeId" @click="openNode">查看记录</button></div></div><template v-if="tab==='monitor'"><div class="history-filter-row"><label>历史范围<UiSelect v-model.number="sampleHours" aria-label="监测样本时间范围"><option :value="6">最近 6 小时</option><option :value="24">最近 24 小时</option><option :value="168">最近 7 天</option><option :value="720">最近 30 天</option></UiSelect></label><label>订阅<UiSelect v-model="profile"><option value="">全部订阅</option><option v-for="id in facets.profiles" :key="id" :value="id">{{labels[id]||id}}</option></UiSelect></label><label>节点<UiSelect v-model="monitorNode" aria-label="监测历史节点"><option value="">全部节点</option><option v-for="n in facets.nodes.filter(n=>!profile||n.profile_id===profile)" :key="n.profile_id+n.node_identity_key+n.node_key" :value="facetNodeValue(n)" :disabled="!n.node_identity_key">{{nodeDisplayName(n)}}{{!n.node_identity_key?' · 身份缺失，暂不能检索':!w.nodes.value.some(current=>current.profile_id===n.profile_id&& current.node_identity_key===n.node_identity_key)?' · 历史节点（当前订阅中不存在）':''}}</option></UiSelect></label><label>目标<UiSelect v-model="target"><option value="">全部目标</option><option v-for="t in facets.targets" :key="t" :value="t">{{t}}</option></UiSelect></label><button class="button ghost" @click="saveFile(JSON.stringify(samples,null,2),'speedtest-monitor-samples.json','application/json').then(saved=>{if(saved)w.notify('样本已导出')}).catch(w.fail)">导出已读样本</button></div><p v-if="facetLoading" class="small muted">读取历史筛选项…</p><p v-if="facetError" class="small warn" role="alert">筛选项读取失败：{{facetError}} <button class="text-button" @click="readFacets">重试筛选项</button></p><p v-if="facetsTruncated" class="small warn">筛选项已截断；节点／订阅／目标列表并非全部历史。</p><p class="small muted">机场标签仅为当前订阅归属，历史机场归属未记录；缺少历史身份的已删除节点暂不能检索。</p><HistoryAnalyticsPanel :samples="samples" :context="context" :profile-labels="labels"/><div class="history-sample-records" role="list" aria-label="持续监测样本">
  <article v-for="s in samples" :key="s.sample_id" class="history-sample-record" role="listitem">
    <button class="text-button" @click="w.openEvidence(monitorEvidence(evidenceNode(s,s.display_name_snapshot),s))">查看原始样本</button>
    <header class="history-sample-head">
      <time class="history-sample-time">{{date(s.timestamp)}}</time>
      <div class="history-sample-node"><strong>{{nodeDisplayName({display_name:s.display_name_snapshot})}}</strong><small>配置 {{s.config_revision_key?.slice(-8)||'旧版'}}</small></div>
      <span class="history-sample-outcome" :class="s.error_class==='not_executed'?'empty':s.success?(s.error_detail?'warn':'good'):'bad'">{{s.error_class==='not_executed'?'未执行':s.success?(s.error_detail?'已测得响应时延':'成功'):s.error_class||'失败'}}</span>
    </header>
    <div class="history-sample-fields">
      <div class="history-sample-target"><small>目标</small><strong class="break-text">{{s.target}}</strong></div>
      <div><small>采样类型</small><strong>{{s.sampling_tier==='regular'?'常规':s.sampling_tier==='focus'?'重点':s.sampling_tier==='sparse'?'稀疏':s.sampling_tier==='diagnostic'?'手动诊断':'旧版'}}</strong><small>{{s.probe_type}}</small></div>
      <div><small>响应时延</small><strong class="history-sample-latency">{{s.success?`${(s.latency/1e6).toFixed(0)} ms`:'—'}}</strong></div>
    </div>
    <p v-if="s.error_detail" class="history-sample-detail">{{s.error_detail}}</p>
  </article>
</div><div v-if="!samples.length&&!loading&&!error" class="empty-state">这个范围没有监测样本。</div><button v-if="hasMore" class="button" :disabled="loading" @click="readSamples(true)">{{loading?'读取中…':'读取更早样本'}}</button></template><div v-if="tab==='legacy'" class="history-batches"><button v-for="r in legacy" :key="r.id" class="history-batch-row" @click="openLegacy(r.id)"><span class="history-symbol"><Icon name="history"/></span><span><strong>{{r.airport_name||'旧版测速'}} · {{r.total_nodes||r.node_count||0}} 个节点</strong><small>{{date(r.created_at)}}</small></span><Icon name="chevron"/></button><div v-if="!legacy.length&&!loading" class="empty-state">没有旧版测速记录。</div></div><div v-if="loading" class="loading-state">读取记录中… <button class="text-button" @click="cancelRead">取消读取</button></div><Modal v-if="legacyDetail" title="旧版测速记录" wide @close="closeDetails"><pre class="record-json">{{JSON.stringify(legacyDetail,null,2)}}</pre><template #footer><button class="button" @click="saveFile(JSON.stringify(legacyDetail,null,2),'speedtest-legacy-history.json','application/json').then(saved=>{if(saved)w.notify('记录已导出')}).catch(w.fail)">导出原始记录</button></template></Modal></section></template>
<style src="./secondary-observatory.css" scoped></style>
<style scoped>
.history-top-bar{align-items:center;margin-bottom:18px;padding-bottom:16px;border-bottom:1px solid var(--cst-line)}
.history-header-right{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-left:auto}
.history-top-bar .project-tabs{margin-bottom:0}
.cst-history{display:grid;grid-template-columns:300px minmax(0,1fr);gap:28px;align-items:start;min-height:440px}
.cst-history.open{grid-template-columns:300px minmax(0,1fr)}
.cst-timeline{display:flex;flex-direction:column;gap:22px}
.cst-day{display:flex;flex-direction:column;gap:8px}.cst-day h3{display:flex;align-items:baseline;gap:8px;margin:0 0 2px;font-size:12px;font-weight:700;color:var(--cst-muted)}
.cst-day h3 small{font-weight:400}
.cst-tl-row{display:grid;grid-template-columns:48px minmax(0,1fr);gap:6px 10px;align-items:start;width:100%;padding:12px 14px;border:1px solid var(--cst-line);border-left:3px solid transparent;border-radius:12px;background:var(--cst-panel);color:var(--cst-text);text-align:left;margin:0;box-shadow:0 1px 2px rgba(15,23,42,.03);transition:border-color .14s ease,box-shadow .14s ease}
.cst-tl-row:hover{border-color:color-mix(in srgb,var(--cst-accent) 30%,var(--cst-line))}.cst-tl-row[aria-current=true]{border-color:color-mix(in srgb,var(--cst-accent) 45%,var(--cst-line));border-left-color:var(--cst-accent);background:color-mix(in srgb,var(--cst-accent) 4%,var(--cst-panel));box-shadow:0 4px 12px rgba(15,23,42,.05)}
.cst-tl-row time{font-variant-numeric:tabular-nums;font-weight:600;font-size:14px}.cst-tl-row strong{display:block;font-size:13px;font-weight:500}.cst-tl-row small{display:block;color:var(--cst-muted);font-size:11px;margin-top:6px;line-height:1.6}.cst-tl-row .badge{grid-column:2;justify-self:start;font-weight:500;background:none;padding:0;border:0}.cst-tl-badges{grid-column:2;display:flex;flex-wrap:wrap;align-items:center;gap:6px}.cst-tl-badges .badge.warn{color:var(--cst-warn)}.cst-tl-badges .badge.bad{color:var(--cst-bad)}.cst-tl-alert{display:inline-flex;align-items:center;padding:1px 7px;border-radius:999px;font-size:10.5px;font-weight:700;color:var(--cst-warn);background:var(--cst-warn-bg);border:1px solid color-mix(in srgb,var(--cst-warn) 30%,transparent)}
.cst-record{position:sticky;top:calc(var(--cst-nav-height,56px) + 16px);max-height:calc(100vh - var(--cst-nav-height,56px) - 32px);overflow:auto;background:var(--cst-panel);border:1px solid var(--cst-line);border-top:2.5px solid transparent;background-image:linear-gradient(var(--cst-panel-solid),var(--cst-panel-solid)),var(--cst-aurora-ribbon);background-origin:border-box;background-clip:padding-box,border-box;border-radius:var(--cst-radius);padding:24px;display:flex;flex-direction:column;gap:18px;min-width:0;box-shadow:var(--cst-shadow-xs)}
.cst-record-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;border-bottom:1px solid var(--cst-line);padding-bottom:18px}.cst-record-head-actions{display:inline-flex;align-items:center;gap:8px;flex:none}.cst-record-head h2{margin:0;font-size:23px;font-weight:600}.cst-record-head p{margin-top:6px;font-size:12px;color:var(--cst-muted)}
.record-placeholder{position:sticky;top:calc(var(--cst-nav-height,56px) + 16px);align-self:start;min-height:320px;max-height:calc(100vh - var(--cst-nav-height,56px) - 48px);display:flex;flex-direction:column;justify-content:center;align-items:center;gap:12px;padding:44px 32px;color:var(--cst-muted);background:var(--cst-panel);border:1px dashed var(--cst-line-strong);border-radius:16px;text-align:center;box-shadow:var(--cst-shadow-xs)}.record-placeholder>.icon{width:28px;height:28px;color:var(--cst-accent);opacity:.8}.record-placeholder p{font-size:13px;line-height:1.8;margin:0;max-width:34ch}.record-placeholder h2{font-size:16px;font-weight:650;color:var(--cst-text);margin:0}
.history-sections{margin:0 0 22px;display:inline-flex;gap:4px;padding:4px;background:var(--cst-panel-2);border:1px solid var(--cst-line);border-radius:11px;width:fit-content}.history-sections button{padding:7px 14px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--cst-muted);font-size:12.5px;font-weight:600;transition:all .14s}.history-sections button:hover:not([aria-selected=true]){color:var(--cst-text);background:color-mix(in srgb,var(--cst-panel) 65%,transparent)}.history-sections button[aria-selected=true],.history-sections button.active{background:var(--cst-panel);border-color:color-mix(in srgb,var(--cst-accent) 24%,var(--cst-line));color:var(--cst-accent);box-shadow:var(--cst-shadow-xs)}.history-top-bar{border-bottom:0;padding-bottom:0}
.cst-record-compare h3{margin:0 0 2px;font-size:12px}
.cst-record-compare p{margin:0}
.cst-record-item{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 12px;padding:14px 16px;margin-bottom:8px;border:1px solid var(--cst-line);border-radius:12px;background:var(--cst-panel-2)}.record-node-label{min-width:0;display:grid;gap:4px}.record-node-label>.text-button{text-align:left;justify-content:flex-start;justify-self:start;font-size:14px;font-weight:600;overflow-wrap:anywhere}.record-node-label>small{font-size:11px;color:var(--cst-muted)}.cst-record-item p{grid-column:1/-1;margin:0;line-height:1.7}.cst-record-item .button-group{font-size:11px}
.cst-delta{flex-basis:100%;margin:2px 0 0;font-size:12px;font-weight:500}
.cst-delta small{font-weight:400;color:var(--cst-muted)}
.cst-delta.good{color:var(--cst-good)}.cst-delta.warn{color:var(--cst-warn)}.cst-delta.bad{color:var(--cst-bad)}.cst-delta.empty{color:var(--cst-muted);font-weight:400}
@media(max-width:1050px){.cst-history,.cst-history.open{grid-template-columns:240px minmax(0,1fr);gap:18px}.cst-record{padding:18px}}
@media(max-width:760px){.cst-history,.cst-history.open{grid-template-columns:minmax(0,1fr)}.record-placeholder{display:none}.cst-history.open .cst-timeline{display:none}.cst-record{position:static;max-height:none}.history-sections{overflow:auto;flex-wrap:nowrap;gap:20px}.history-sections button{white-space:nowrap}}
</style>
