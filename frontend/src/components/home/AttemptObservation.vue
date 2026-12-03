<script setup lang="ts">
import {computed,ref,shallowRef,watch} from 'vue'
import {api} from '../../api'
import {bytes,date,downloadAverageSpeed,downloadPeakSpeed,downloadReading,downloadSourceName,type Attempt,type MeasurementRound,type NodeOption} from '../../domain'
import {attemptObservedAt} from '../../nodeQuality'
import {attemptStatus,triggerLabel} from '../../measurementRounds'
import {attemptEvidence,type ReadingEvidence} from '../../readingEvidence'
import {downloadGroup} from '../../sharedResults'
import {toExitRecord,formattedRisk} from '../../exitSummaryPresentation'
import {unlockResult} from '../../unlock'
import {readerIdentity} from './observationReading'
import {attemptRounds,downloadComparison,observedPoint,roundCaption,sameServiceRound,selectedAttempt,serviceID,type AttemptBusiness,type AttemptReading,type AttemptRound} from './attemptObservation'
import MeasurementResults from '../MeasurementResults.vue'
import NodeExitSummary from '../NodeExitSummary.vue'

const props=defineProps<{kind:AttemptBusiness;node:NodeOption;records:Attempt[];rounds:MeasurementRound[];reading:AttemptReading;since?:number;until?:number;contextTarget?:HTMLElement}>()
const emit=defineEmits<{change:[patch:Partial<AttemptReading>];openEvidence:[evidence:ReadingEvidence]}>()
const allRounds=computed(()=>attemptRounds(props.node,props.kind,props.records,props.rounds))
function inWindow(r:AttemptRound){const t=Date.parse(r.time);return (props.since===undefined||t>=props.since)&&(props.until===undefined||t<=props.until)}
const catalog=computed(()=>allRounds.value.filter(inWindow))
const caption=(r:AttemptRound)=>roundCaption(r)+(inWindow(r)?'':' · 窗口外')
const latest=computed(()=>catalog.value[0])
const a=computed(()=>props.reading.a??latest.value)
const aItem=computed(()=>selectedAttempt(a.value,props.reading.pairA))
const predecessor=shallowRef<Attempt|null>(null),lookupState=ref<'ready'|'loading'|'failed'>('ready')
watch([aItem,()=>props.kind,()=>props.reading.b===undefined],async([item,kind,automatic],_,onCleanup)=>{
 let active=true;onCleanup(()=>{active=false})
 predecessor.value=null;lookupState.value='ready'
 if(kind!=='download'||!automatic||!item||!downloadGroup(item).comparable||item.attempt_id.startsWith('planned:'))return
 lookupState.value='loading'
 try{
  const found=await api.previousAttempt('download',item.attempt_id,item)
  if(active&&found&&readerIdentity(found)===readerIdentity(item)&&found.attempt_id!==item.attempt_id&&Date.parse(attemptObservedAt(found))<Date.parse(attemptObservedAt(item)))predecessor.value=found
 }catch{if(active)lookupState.value='failed'}
 finally{if(active&&lookupState.value==='loading')lookupState.value='ready'}
},{immediate:true})
const autoB=computed(()=>{
 if(!a.value)return
 if(props.kind!=='download')return catalog.value.find(r=>Date.parse(r.time)<Date.parse(a.value!.time)&&sameServiceRound(a.value!,r))
 const item=predecessor.value
 if(!item||!aItem.value||downloadComparison(aItem.value,item).reason)return
 const known=allRounds.value.find(r=>r.attempts.some(t=>t.attempt_id===item.attempt_id))
 // An older attempt can belong to A itself. Never label A as a previous round.
 if(known?.id===a.value.id||item.round_id&&a.value.id==='round:'+item.round_id)return
 return known??{id:item.round_id?'round:'+item.round_id:'attempt:'+item.attempt_id,linked:!!item.round_id,partial:!!item.round_id,time:attemptObservedAt(item),trigger:item.trigger_type,attempts:[item]}
})
const b=computed(()=>props.reading.b===undefined?autoB.value:props.reading.b??undefined)
const bItem=computed(()=>selectedAttempt(b.value,props.reading.b===undefined?predecessor.value?.attempt_id:props.reading.pairB))
const difference=computed(()=>downloadComparison(aItem.value,bItem.value))
const sides=['a','b'] as const
function round(side:'a'|'b'){return side==='a'?a.value:b.value}
const choices=computed(()=>{
 const all=new Map(catalog.value.map(r=>[r.id,r]))
 for(const r of [a.value,b.value,props.reading.focus?.round])if(r&&!all.has(r.id))all.set(r.id,r)
 return [...all.values()]
})
const curveRecords=computed(()=>props.kind==='download'?choices.value.flatMap(r=>r.attempts):undefined)
function choose(side:'a'|'b',id:string){
 const picked=id==='none'?null:choices.value.find(r=>r.id===id)
 emit('change',side==='a'?{a:picked??undefined,pairA:undefined}:{b:picked,pairB:undefined})
}
const unselectedB=computed(()=>props.reading.b===null?'已清除':lookupState.value==='failed'?'前次读取失败':lookupState.value==='loading'?'正在查找前次':'无已确认的同条件前次')
function status(item:Attempt){
 if(props.kind==='download')return attemptStatus(item,true)
 if(!item.result)return attemptStatus(item)
 return props.kind==='service'?unlockResult(item).label:exitValue(item)
}
function exitValue(item:Attempt){
 const r=toExitRecord(item,attemptObservedAt(item))
 return [r.family,r.ip,r.region,r.risk?'风险 '+formattedRisk(r):'',r.status].filter(Boolean).join(' · ')
}
const rowKey=(t:Attempt)=>props.kind==='exit'?JSON.stringify([serviceID(t),toExitRecord(t,attemptObservedAt(t)).family]):serviceID(t)
const slots=computed(()=>[...new Set([...(a.value?.attempts||[]),...(b.value?.attempts||[])].map(rowKey))])
function items(r:AttemptRound|undefined,id:string){return r?.attempts.filter(t=>rowKey(t)===id)||[]}
function name(id:string){
 const item=[...(a.value?.attempts||[]),...(b.value?.attempts||[])].find(t=>rowKey(t)===id)
 if(!item)return id
 return (item.rule.name||serviceID(item))+(props.kind==='exit'?' · '+toExitRecord(item,attemptObservedAt(item)).family:'')
}
function observe(item:Attempt,r:AttemptRound){emit('change',{focus:{attempt:item,round:r}})}
const focus= computed(()=>props.reading.focus)
const focusHistory=computed(()=>{
 if(!focus.value)return []
 const id=rowKey(focus.value.attempt)
 return choices.value.flatMap(r=>r.attempts.filter(t=>props.kind==='download'||rowKey(t)===id).map(attempt=>({attempt,round:r})))
})
function chooseFocus(id:string){const picked=focusHistory.value.find(option=>option.attempt.attempt_id===id);if(picked)emit('change',{focus:picked})}
const speed=(v:number|null)=>v===null?'—':v.toFixed(2)+' MiB/s'
</script>
<template>
 <section class="attempt-observation" :aria-label="({download:'下载',service:'解锁',exit:'出口与信誉'})[kind]+'整轮对照'">
  <Teleport :to="contextTarget||'body'" :disabled="!contextTarget"><div class="attempt-context"><span><b>A</b> {{a?caption(a):'无记录'}}</span><span><b>B</b> {{b?caption(b):unselectedB}}</span></div></Teleport>
  <header><strong>整轮对照</strong><small>最新 {{latest?roundCaption(latest):'窗口内无记录'}}</small></header>
  <div class="round-pair">
   <div v-for="side in sides" :key="side"><label>{{side.toUpperCase()}} 轮次
    <select :aria-label="'选择业务整轮 '+side.toUpperCase()" :value="reading[side]?.id||(side==='b'&&reading.b===null?'none':'')" @change="choose(side,($event.target as HTMLSelectElement).value)">
     <option value="">{{side==='a'?'跟随最新':'同条件前次'}}</option><option v-if="side==='b'" value="none">清除 B</option>
     <option v-for="r in choices" :key="r.id" :value="r.id">{{caption(r)}} · {{r.id.slice(-8)}}</option>
    </select></label>
    <template v-if="kind==='download'&&round(side)"><label v-if="round(side)!.attempts.length>1">具体下载
      <select :aria-label="'选择 '+side.toUpperCase()+' 下载尝试'" :value="(side==='a'?aItem:bItem)?.attempt_id||''" @change="emit('change',side==='a'?{pairA:($event.target as HTMLSelectElement).value}:{b:round(side),pairB:($event.target as HTMLSelectElement).value})">
       <option value="">选择一次下载</option><option v-for="item in round(side)!.attempts" :key="item.attempt_id" :value="item.attempt_id">{{downloadSourceName(item)}} · {{date(attemptObservedAt(item))}} · {{item.attempt_id.slice(-8)}}</option>
      </select></label>
      <article v-for="item in round(side)!.attempts" :key="item.attempt_id" class="attempt-download">
       <strong>{{speed(downloadReading(item)?.value??null)}}</strong>
       <span>{{status(item)}} · {{downloadReading(item)?.label||downloadGroup(item).label}}</span>
       <small>{{downloadSourceName(item)}} · {{date(attemptObservedAt(item))}} · 配置 {{item.config_revision_key}}</small>
       <small>全程 {{speed(downloadAverageSpeed(item))}} · 峰值 {{speed(downloadPeakSpeed(item))}} · {{bytes(item.result?.bytes_read)}}</small>
       <button type="button" class="hd-link" @click="observe(item,round(side)!)">查看这次下载</button>
      </article>
    </template>
   </div>
  </div>
  <p v-if="kind==='download'">A − B <strong>{{difference.value}}</strong> <small>{{difference.reason}}</small></p>
  <table v-else><thead><tr><th>{{kind==='exit'?'来源':'服务'}}</th><th>A</th><th>B</th></tr></thead><tbody>
   <tr v-for="id in slots" :key="id"><th>{{name(id)}}</th><td v-for="side in sides" :key="side">
    <button v-for="item in items(round(side),id)" :key="item.attempt_id" @click="observe(item,round(side)!)">{{status(item)}}<small>{{date(attemptObservedAt(item))}} · {{triggerLabel(item.trigger_type||round(side)?.trigger)}} · 规则 {{item.rule.rule_version??'未知'}}</small></button>
    <small v-if="!items(round(side),id).length">{{round(side)?'该轮未测':'—'}}</small>
   </td></tr>
  </tbody></table>
  <section v-if="focus" class="attempt-evidence" aria-label="单项原始证据">
   <header><strong>{{kind==='download'?'下载尝试':focus.attempt.rule.name||serviceID(focus.attempt)}} · 单项记录</strong><button class="hd-link" @click="emit('change',{focus:undefined})">清除单项观察</button></header>
   <button v-if="focus.attempt.attempt_id&&!focus.attempt.attempt_id.startsWith('planned:')" class="hd-link" @click="emit('openEvidence',{...attemptEvidence(node,kind==='download'?'download':'service',focus.attempt,focus.round.linked?focus.round.id.slice(6):undefined),serviceView:kind==='download'?undefined:kind})">查看原始记录</button>
   <select aria-label="单项历史记录" :value="focus.attempt.attempt_id" @change="chooseFocus(($event.target as HTMLSelectElement).value)"><option v-for="entry in focusHistory" :value="entry.attempt.attempt_id" :key="entry.attempt.attempt_id">{{date(attemptObservedAt(entry.attempt))}} · {{status(entry.attempt)}} · {{entry.attempt.attempt_id.slice(-8)}}</option></select>
   <NodeExitSummary v-if="kind==='exit'" compact :attempts="[focus.attempt]" :node-scope="readerIdentity(node)"/>
   <details v-if="kind==='exit'"><summary>原始来源记录</summary><pre>{{JSON.stringify(focus.attempt,null,2)}}</pre></details>
   <MeasurementResults v-else :curve-records="curveRecords" :point="observedPoint(focus.attempt,focus.round,kind)" :project="kind==='download'?'download':'service'" embedded/>
   <button class="hd-link" @click="emit('change',{b:focus.round,pairB:focus.attempt.attempt_id})">按此轮对照全部项目</button>
  </section>
 </section>
</template>
<style scoped>
.attempt-observation{order:-1;display:grid;gap:10px;min-width:0;color:var(--hd-text);font-size:12px}.attempt-observation header{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:5px}
.attempt-context,.round-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.attempt-context{font-size:11px;padding:5px 12px;border-block:1px solid var(--hd-line);background:var(--hd-panel)}.attempt-context b{color:var(--hd-accent)}
.round-pair label,.attempt-download{display:grid;gap:4px}.attempt-download{border-block-start:1px solid var(--hd-line);margin-top:6px;padding-top:6px}.attempt-download strong{font-size:15px}.attempt-observation small{color:var(--hd-muted);overflow-wrap:anywhere}.attempt-observation select{padding:4px;min-width:0;max-width:100%;background:var(--hd-panel);color:var(--hd-text);border:1px solid var(--hd-line);border-radius:4px}
.attempt-observation table{width:100%;border-collapse:collapse;table-layout:fixed}.attempt-observation :is(th,td){text-align:left;padding:5px 3px;border-block-end:1px solid var(--hd-line);vertical-align:top;overflow-wrap:anywhere}.attempt-observation th:first-child{width:24%}.attempt-observation td button{display:block;width:100%;padding:5px;border:0;text-align:left;border-radius:4px;background:var(--hd-soft);color:var(--hd-text);cursor:pointer;overflow-wrap:anywhere}.attempt-observation td small{display:block}.attempt-evidence{border-block-start:1px solid var(--hd-line);padding-top:8px}.attempt-evidence select{margin:5px 0}.attempt-evidence pre{white-space:pre-wrap;overflow-wrap:anywhere}.attempt-observation p{margin:0}.attempt-observation .hd-link{justify-self:start}
</style>
