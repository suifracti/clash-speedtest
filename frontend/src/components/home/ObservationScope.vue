<script setup lang="ts">
import {computed,inject,watch,onBeforeUnmount} from 'vue'
import {date} from '../../domain'
import {useWorkspace} from '../../workspace'
import {homeModelKey} from './homeModel'
import {businesses,segmentLabels,type Business,type Segment} from './observationScope'
const props=defineProps<{combined:boolean;scope:string}>()
const w=useWorkspace(),m=inject(homeModelKey)!
watch(w.page,page=>{m.scopeActive.value=page==='home'},{immediate:true})
onBeforeUnmount(()=>{m.scopeActive.value=false})
const summary=m.scopeSummaries
const segments=Object.keys(segmentLabels) as Segment[]
const populated=computed(()=>segments.filter(id=>summary.value.counts[id]))
const since=computed(()=>date(new Date(Date.parse(m.qualityCutoff.value)-w.hours.value*3600000).toISOString()))
const monitorLabel=computed(()=>{
 if(w.jobsRead.value!=='ready')return '监测状态未知'
 if(!w.jobs.value.length)return '持续监测未启用'
 return '全局监测运行 '+w.jobs.value.filter(j=>j.state==='running').length+' / '+w.jobs.value.length
})
function business(id:Business){m.scopeBusiness.value=id;m.scopeSegment.value=null}
function select(id:Segment){m.scopeSegment.value=m.scopeSegment.value===id?null:id}
</script>
<template>
 <section class="observation-scope" aria-label="范围概况">
  <header><strong>{{combined?'范围概况':businesses[m.scopeBusiness.value]+' · 范围概况'}}</strong><span>{{props.scope}} · {{summary.total}} 个节点</span><span>近 {{w.hours.value}} 小时 · 已保存检测记录</span><span>已读 {{summary.total-summary.counts.unread}} / {{summary.total}}</span></header>
  <div class="scope-data">
   <nav v-if="combined" class="scope-business" aria-label="概况业务"><button v-for="(name,id) in businesses" :key="id" type="button" :aria-pressed="m.scopeBusiness.value===id" @click="business(id)">{{name}}</button></nav>
   <div class="scope-proportions" role="group" :aria-label="businesses[m.scopeBusiness.value]+'节点占比'">
    <button v-for="id in populated" :key="id" type="button" :class="id" :style="{flexGrow:summary.counts[id]}" :title="segmentLabels[id]+' '+summary.counts[id]+' / '+summary.total" :aria-label="segmentLabels[id]+' '+summary.counts[id]+' / '+summary.total" :aria-pressed="m.scopeSegment.value===id" @click="select(id)"></button>
   </div>
   <div class="scope-states" :aria-label="businesses[m.scopeBusiness.value]+'状态分布'">
    <button v-for="id in segments" :key="id" type="button" :class="id" :aria-pressed="m.scopeSegment.value===id" :disabled="!summary.counts[id]&&m.scopeSegment.value!==id" @click="select(id)"><i aria-hidden="true"/>{{segmentLabels[id]}} <b>{{summary.counts[id]}}</b></button>
   </div>
   <button v-if="m.scopeSegment.value" type="button" class="hd-link" @click="m.scopeSegment.value=null">清除状态筛选</button>
  </div>
  <footer><span>{{since}} 至 {{date(m.qualityCutoff.value)}}</span><span v-if="summary.anomaly" class="scope-anomaly">异常节点最近观测 · {{summary.anomaly.name}} · {{segmentLabels[summary.anomaly.segment]}} · {{date(summary.anomaly.at)}}</span><span v-else>{{summary.counts.unread?'已读部分暂无异常':'窗口内暂无异常'}}</span><button v-if="summary.errors" class="hd-link" @click="m.retryScope()">重读 {{summary.errors}} 个读取失败节点</button><span>{{summary.latest?'最近观测 '+date(summary.latest):'已读范围暂无观测时间'}}</span><span>{{w.busy.value?'检测任务进行中':'当前无检测任务'}}</span><button class="hd-link" @click="w.page.value='monitor'">{{monitorLabel}}</button><button class="hd-link" :disabled="m.qualityFiltersPending.value||!m.visibleNodes.value.length" @click="w.monitorNodes.value=m.visibleNodes.value.map(n=>({...n}))">按筛选范围预填监测（{{m.visibleNodes.value.length}}）</button></footer>
 </section>
</template>
<style scoped>
.observation-scope{background:var(--hd-panel);border-block:1px solid var(--hd-line);padding:9px 14px;color:var(--hd-text);display:grid;gap:7px}
header,footer,.scope-data,.scope-business,.scope-states{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px}
header,footer{font-size:11px;color:var(--hd-muted)}header strong{font-size:13px;color:var(--hd-text)}
.scope-business,.scope-states{gap:3px}.scope-business{border-inline-end:1px solid var(--hd-line);padding-inline-end:9px}
.scope-data button:not(.hd-link){font:inherit;font-size:12px;border:1px solid transparent;color:var(--hd-text);border-radius:5px;background:transparent;padding:3px 7px;cursor:pointer}
.scope-data button[aria-pressed=true]{background:var(--hd-soft);border-color:var(--hd-accent);color:var(--hd-accent)}
.scope-data button:disabled{color:var(--hd-muted);cursor:default}.scope-states b{font-variant-numeric:tabular-nums}
.scope-states i{display:inline-block;width:8px;height:8px;margin-right:5px;border-radius:2px;background:var(--hd-line)}.good i{background:var(--hd-good)}.warn i{background:var(--hd-warn)}.bad i{background:var(--hd-bad)}.unread i{background:transparent;border:1px dashed var(--hd-muted)}

.scope-data{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:3px 10px}
.scope-business,.scope-proportions{grid-column:1/-1}.scope-business{border:0;padding:0;margin-bottom:2px}
.scope-proportions{display:flex;height:18px;align-items:stretch}
.scope-data .scope-proportions button{flex-basis:0;min-width:0;border:0;padding:0;border-radius:0;position:relative;background:transparent}
.scope-proportions button::after{content:"";display:block;height:10px;background:var(--segment);border-inline-end:1px solid var(--hd-panel);box-sizing:border-box}
.scope-proportions button:first-child::after{border-radius:3px 0 0 3px}.scope-proportions button:last-child::after{border-radius:0 3px 3px 0}
.good{--segment:var(--hd-good)}.warn{--segment:var(--hd-warn)}.bad{--segment:var(--hd-bad)}.empty{--segment:var(--hd-muted)}.unread{--segment:var(--hd-soft)}
.scope-proportions .unread::after{background:repeating-linear-gradient(135deg,var(--hd-line) 0 2px,var(--hd-soft) 2px 5px)}
.scope-proportions button:hover::after,.scope-proportions button[aria-pressed=true]::after{height:15px}
.observation-scope button:focus-visible{outline:2px solid var(--hd-accent);outline-offset:1px;z-index:1}
.scope-states .empty i{background:var(--hd-muted)}.scope-anomaly{color:var(--hd-text);overflow-wrap:anywhere}
@media(max-width:680px){.scope-data{grid-template-columns:1fr}.scope-states{gap:0}.scope-states button{min-height:28px}.scope-data>.hd-link{justify-self:start}}
</style>
