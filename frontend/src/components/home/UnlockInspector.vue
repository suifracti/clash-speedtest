<script setup lang="ts">
import {computed,inject,watch} from 'vue'
import {useWorkspace} from '../../workspace'
import {date,isReputationRule,key,type Attempt,type NodeOption} from '../../domain'
import {attemptObservedAt} from '../../nodeQuality'
import {unlockResult,unlockMeasured,unlockServiceSkipReason} from '../../unlock'
import {serviceDriftSummary} from '../../serviceDrift'
import {displayUnlockGroups} from '../../unlockGroupStore'
import {readerIdentity} from './observationReading'
import {homeModelKey} from './homeModel'
import type {IpType} from '../../ipKind'
import RecordedBars from '../RecordedBars.vue'
import ServiceSamplingEvidence from '../ServiceSamplingEvidence.vue'
import type {TrendPoint} from '../../presentation'
const props=defineProps<{node:NodeOption;ipType?:IpType}>(),emit=defineEmits<{(e:'history',serviceId:string):void}>(),w=useWorkspace(),m=inject(homeModelKey)!
const selected=defineModel<Record<string,{round:string;attempt:Attempt}>>('selection',{default:()=>({})})
watch(()=>[key(props.node),props.node.node_key],()=>{selected.value={}},{flush:'sync'})
function review(id:string,point:TrendPoint){
 const attempt=point.attempts?.find(a=>(a.service_id||a.rule.service_id)===id&&!!a.result&&key(a)===key(props.node)&&a.node_key===props.node.node_key)
 if(attempt)selected.value={...selected.value,[id]:{round:point.id,attempt}}
}
function clearReview(id:string){const next={...selected.value};delete next[id];selected.value=next}
function reviewed(id:string){
 const entry=selected.value[id]
 return entry?.attempt.attempt_id!==m.shownService(props.node,id)?.attempt_id?entry:undefined
}
const items=computed(()=>{
 const records=[...(m.qualityData.value[key(props.node)]?.services||[]),...(w.services.value[key(props.node)]||[])].filter(a=>readerIdentity(a)===readerIdentity(props.node)),names=new Map(w.catalog.value.filter(s=>!isReputationRule(s)).map(s=>[s.service_id,s.name]))
 for(const a of records)if(a.service_id&&!isReputationRule({service_id:a.service_id})&&!names.has(a.service_id))names.set(a.service_id,a.rule.name||a.service_id)
 return [...names].map(([id,name])=>{
  const history=reviewed(id),attempt=history?.attempt||m.shownService(props.node,id)
  const result=unlockResult(attempt,id,props.ipType),sampling=serviceDriftSummary(attempt,id)
  const showReason=sampling?.flapping?!sampling.business:result.state!=='available'||id==='antigravity'&&(sampling?.planned??1)===1
  const hasRecord=!!attempt?.result||records.some(a=>(a.service_id||a.rule.service_id)===id&&!!a.result)
  return {id,name,attempt,history,result,showReason,hasRecord,at:attempt?date(attemptObservedAt(attempt)):''}
 }).sort((a,b)=>(a.result.state==='unavailable'?0:1)-(b.result.state==='unavailable'?0:1))
})
const groups=computed(()=>{
 const assigned=new Set<string>()
 const region=w.nodeUnlockRegion(props.node),enabled=w.skipByApplicableRegions.value,rules=w.settings.value?.unlock_service_regions
 const withSkip=(s:typeof items.value[number])=>{
  const skip=unlockServiceSkipReason(s.id,region,enabled,rules)
  return {...s,skip,hideEvidence:!!skip&&!s.hasRecord}
 }
 const primary=displayUnlockGroups.value.map(g=>{
  const idSet=new Set(g.ids)
  const list=items.value.filter(s=>idSet.has(s.id)).map(s=>{
   assigned.add(s.id)
   return withSkip(s)
  })
  return {...g,skip:list.length&&list.every(s=>s.hideEvidence)?list[0]!.skip:'',items:list}
 }).filter(g=>g.items.length)
 const legacyItems=items.value.filter(s=>!assigned.has(s.id)).map(withSkip)
 return legacyItems.length?[...primary,{id:'legacy',name:'其他（旧检测项）',skip:'',items:legacyItems}]:primary
})
function records(id:string){return m.servicePoints(props.node,id).filter(p=>!p.id.startsWith('planned:')&&p.attempts?.some(a=>(a.service_id||a.rule.service_id)===id&&!!a.result)).slice(-12)}
</script>
<template><div class="unlock-inspector" aria-label="解锁检测明细">
 <template v-for="group in groups" :key="group.id"><p v-if="group.skip" class="unlock-skipped">{{group.name}} · {{group.skip}}</p><component v-else :is="group.id==='legacy'?'details':'section'" class="unlock-group" :class="{legacy:group.id==='legacy'}">
  <component :is="group.id==='legacy'?'summary':'h4'">{{group.name}}<small>{{group.items.some(s=>!s.skip&&unlockMeasured(s.result.state))?group.items.filter(s=>!s.skip&&s.result.state==='available').length+'/'+group.items.filter(s=>!s.skip&&unlockMeasured(s.result.state)).length+' 可用':group.items.some(s=>s.hasRecord)?'有已保存记录':'未测'}}</small></component>
  <div v-for="s in group.items" :key="s.id" class="hd-service-row unlock-row">
   <button class="hd-site-name unlock-name" @click="s.history?m.showServiceEvidence(s.history.attempt):m.showService(node,s.id)">{{s.name}}</button>
   <button class="hd-site-value unlock-state" :class="s.result.tone" :title="s.result.reason" @click="s.history?m.showServiceEvidence(s.history.attempt):m.showService(node,s.id)">{{s.hideEvidence?'—':s.result.label}}<small v-if="s.attempt?.result&&(s.id==='netflix_unlock'||s.id==='netflix_unlock_ipv4')">未验证账号播放</small></button>
   <p v-if="s.skip" class="unlock-reason">{{s.skip}}<template v-if="s.hasRecord"> · 仍可查看已保存记录</template></p>
   <p v-if="!s.hideEvidence&&s.showReason&&s.result.reason&&s.result.reason!=='未验证账号播放'" class="unlock-reason" :class="[{issue:s.result.state==='unknown'||s.result.tone==='warn'||s.result.tone==='bad'},s.skip?'unlock-reason-after-skip':'']">{{s.result.reason}}</p>
   <div v-if="!s.hideEvidence" class="unlock-meta"><span class="unlock-meta-head"><time v-if="s.at">{{s.at}}</time><button v-if="s.attempt||s.hasRecord" type="button" class="hd-link unlock-history-btn" :title="'查看 '+s.name+' 历次检测记录'" @click="emit('history',s.id)">历次记录</button></span><RecordedBars :service-id="s.id" :points="records(s.id)" :selected="selected[s.id]?.round||''" :label="s.name+' 历次记录'" @open="review(s.id,$event)"/></div>
   <div v-if="!s.hideEvidence&&s.attempt?.result" class="unlock-sampling">
    <button v-if="s.history" type="button" class="hd-link unlock-history-btn" @click="clearReview(s.id)">查看历史轮次 · 回到最新</button>
    <ServiceSamplingEvidence :attempt="s.attempt" :service-id="s.id"/>
   </div>
  </div>
 </component></template><p v-if="!groups.length" class="hd-muted">还没有解锁检测记录。</p>
</div></template>
<style scoped>
.unlock-sampling{grid-column:1/-1;min-width:0;display:grid;gap:4px}
.unlock-sampling button{justify-self:start}
.unlock-meta-head{flex-wrap:wrap;justify-content:flex-end}
.unlock-row .unlock-reason-after-skip{grid-row:3}
.unlock-skipped{margin:12px 0;color:var(--hd-muted);font-size:12px}.unlock-state small{display:block;font-size:9px;color:var(--hd-muted);font-weight:400;margin-top:2px}.unlock-state.bad{color:var(--hd-bad)}
.unlock-group+ .unlock-group{margin-top:14px}.unlock-group h4,.unlock-group summary{margin:0 0 6px;font-size:12px;font-weight:600}.unlock-group summary{cursor:pointer}.unlock-group h4 small,.unlock-group summary small{margin-left:8px;font-size:10px;color:var(--hd-muted);font-weight:400}.unlock-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(70px,auto) minmax(55px,115px);align-items:center;gap:5px 8px;padding:9px 0;border-top:1px solid var(--hd-line)}.unlock-name.hd-site-name{font-size:12px;font-weight:500;line-height:1.5;white-space:normal;overflow:visible;text-overflow:clip}.unlock-state.hd-site-value{font-size:11px;font-weight:500;text-align:left;white-space:normal;line-height:1.4;padding:3px 6px;border-radius:4px;background:var(--hd-bg)}.unlock-reason{grid-row:2;grid-column:1/-1;font-size:11px;line-height:1.5;margin:0;color:var(--hd-muted);overflow-wrap:anywhere}.unlock-reason.issue{color:var(--hd-warn)}.unlock-state.good{color:var(--hd-good)}.unlock-state.warn{color:var(--hd-warn)}.unlock-state.empty{color:var(--hd-muted)}.unlock-meta{grid-column:3;grid-row:1;font-size:9px;color:var(--hd-muted);display:flex;flex-direction:column;align-items:flex-end;gap:4px;min-width:0}.unlock-meta-head{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}.unlock-history-btn{font-size:10.5px;padding:0}.unlock-meta :deep(.recorded-bars){max-width:115px}.legacy{color:var(--hd-muted)}
</style>
