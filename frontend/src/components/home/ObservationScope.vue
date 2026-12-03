<script setup lang="ts">
import {computed,inject} from 'vue'
import {date} from '../../domain'
import {useWorkspace} from '../../workspace'
import {homeModelKey} from './homeModel'
import {businesses,segmentLabels,type Business,type Segment} from './observationScope'
const props=defineProps<{combined:boolean;scope:string}>()
const w=useWorkspace(),m=inject(homeModelKey)!
const summary=m.scopeSummaries
const segments=Object.keys(segmentLabels) as Segment[]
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
  <header><strong>范围概况</strong><span>{{props.scope}} · {{summary.total}} 个节点</span><span>近 {{w.hours.value}} 小时 · 已保存检测记录</span><span>已读 {{summary.total-summary.counts.unread}} / {{summary.total}}</span></header>
  <div class="scope-data">
   <nav v-if="combined" class="scope-business" aria-label="概况业务"><button v-for="(name,id) in businesses" :key="id" type="button" :aria-pressed="m.scopeBusiness.value===id" @click="business(id)">{{name}}</button></nav>
   <div class="scope-states" :aria-label="businesses[m.scopeBusiness.value]+'状态分布'">
    <button v-for="id in segments" :key="id" type="button" :class="id" :aria-pressed="m.scopeSegment.value===id" :disabled="!summary.counts[id]&&m.scopeSegment.value!==id" @click="select(id)"><i aria-hidden="true"/>{{segmentLabels[id]}} <b>{{summary.counts[id]}}</b></button>
   </div>
   <button v-if="m.scopeSegment.value" type="button" class="hd-link" @click="m.scopeSegment.value=null">清除状态筛选</button>
  </div>
  <footer :title="'数据窗口截止 '+date(m.qualityCutoff.value)"><span>{{summary.latest?'最近观测 '+date(summary.latest):'已读范围暂无观测时间'}}</span><span>{{w.busy.value?'检测任务进行中':'当前无检测任务'}}</span><button class="hd-link" @click="w.page.value='monitor'">{{monitorLabel}}</button></footer>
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
</style>
