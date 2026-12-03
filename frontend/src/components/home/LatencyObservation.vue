<script setup lang="ts">
import {computed,ref} from 'vue'
import {date,targets} from '../../domain'
import type {TrendPoint} from '../../presentation'
import {latencySiteSamples} from '../../inspectorLatency'
import {previousRound,roundKey,roundLabel,roundMethods,roundRevision,siteComparison,siteObservation,type ObservationReading} from './observationReading'
const props=defineProps<{points:TrendPoint[];reading:ObservationReading;targetIds:string[];pending:string;contextTarget?:HTMLElement}>()
const emit=defineEmits<{change:[patch:Partial<ObservationReading>]}>()
const source=ref('all')
const latest=computed(()=>props.points.at(-1))
const a=computed(()=>props.reading.a??latest.value)
const b=computed(()=>props.reading.b===undefined?previousRound(props.points,a.value,props.targetIds):props.reading.b??undefined)
const catalog=computed(()=>{
 const merged=new Map(props.points.map(p=>[roundKey(p),p]))
 for(const p of [props.reading.a,props.reading.b,props.reading.site?.point])if(p)merged.set(roundKey(p),p)
 return [...merged.values()].sort((x,y)=>Date.parse(y.time)-Date.parse(x.time))
})
const options=computed(()=>catalog.value.filter(p=>source.value==='all'||p.source===source.value))
function selectRound(slot:'a'|'b',value:string){
 if(!value){emit('change',{[slot]:undefined});return}
 if(value==='none'){emit('change',{b:null});return}
 const p=catalog.value.find(p=>roundKey(p)===value)
 if(p)emit('change',{[slot]:p})
}
const pickers=['a','b'] as const
const selected=(slot:'a'|'b')=>props.reading[slot]?roundKey(props.reading[slot]!):slot==='b'&&props.reading.b===null?'none':''
function pickerOptions(slot:'a'|'b'){
 const fixed=props.reading[slot]
 return fixed&&!options.value.some(p=>roundKey(p)===roundKey(fixed))?[fixed,...options.value]:options.value
}
const currentSites=computed(()=>targets.filter(t=>props.targetIds.includes(t.id)||latencySiteSamples(latest.value,t.id).length).map(t=>({
 ...t,latest:siteObservation(latest.value,t.id)
})))
const rows=computed(()=>targets.filter(t=>props.targetIds.includes(t.id)||[a.value,b.value].some(p=>p&&latencySiteSamples(p,t.id).length)).map(t=>({
 ...t,a:siteObservation(a.value,t.id),b:siteObservation(b.value,t.id),delta:siteComparison(a.value,b.value,t.id)
})))
const evidence=computed(()=>props.reading.site?siteObservation(props.reading.site.point,props.reading.site.target):undefined)
function observe(target:string,point:TrendPoint|undefined){if(point)emit('change',{site:{target,point}})}
function selectSite(event:Event,target:string){
 const key=(event.target as HTMLSelectElement).value
 if(!key){emit('change',{site:undefined});return}
 observe(target,catalog.value.find(p=>roundKey(p)===key))
}
const siteName=(id:string)=>targets.find(t=>t.id===id)?.name||id
</script>
<template>
 <section class="latency-reading" aria-label="延迟轮次阅读">
  <header><h3>最新已保存观测</h3><span>{{latest?roundLabel(latest):pending||'窗口内没有记录'}}</span></header>
  <div v-if="latest" class="current-sites"><button v-for="row in currentSites" :key="row.id" @click="observe(row.id,latest)"><span>{{row.name}}</span><strong>{{row.latest.label}}</strong><small v-if="row.latest.samples.length">{{row.latest.responses}}/{{row.latest.samples.length}} 响应</small></button></div>
  <small v-if="latest" class="metadata">{{roundMethods(latest)}} · 配置 {{roundRevision(latest)}}<template v-if="latest.persistenceState==='failed'||latest.latencyTests?.some(t=>t.persistence_state==='failed')"> · 保存失败</template></small>
  <Teleport :to="contextTarget||'body'" :disabled="!contextTarget"><div class="comparison-context" aria-label="当前整轮对照">
   <span><b>A</b>{{a?roundLabel(a):'无记录'}}</span>
   <span><b>B</b>{{b?roundLabel(b):reading.b===null?'已清除':'无同条件前次'}}</span>
  </div></Teleport>
  <template v-if="reading.time==='history'">
   <header class="comparison-title"><h3>整轮对照</h3><label>目录来源 <select v-model="source"><option value="all">全部</option><option value="manual">检测记录</option><option value="monitor">持续监测</option></select></label></header>
   <div class="round-choices">
    <div v-for="slot in pickers" :key="slot"><label><b>{{slot.toUpperCase()}}</b><select :aria-label="'选择整轮 '+slot.toUpperCase()" :value="selected(slot)" @change="selectRound(slot,($event.target as HTMLSelectElement).value)">
     <option value="">{{slot==='a'?'最新一轮':'同条件前次'}}</option><option v-if="slot==='b'" value="none">不对照</option>
     <option v-for="p in pickerOptions(slot)" :key="roundKey(p)" :value="roundKey(p)">{{roundLabel(p)}}{{p.oldConfig?' · 旧配置':''}} · {{p.id.slice(-8)}}</option>
    </select></label>
    <small v-if="slot==='b'&&!b&&reading.b!==null">可选历史轮次查看原值</small>
    <small v-if="(slot==='a'?a:b)">{{roundMethods((slot==='a'?a:b)!)}} · {{(slot==='a'?a:b)?.latencyPlan?.count?'计划每站 '+(slot==='a'?a:b)?.latencyPlan?.count+' 次':'每站计划未知'}} · 配置 {{roundRevision((slot==='a'?a:b)!)}}</small>
    <button class="hd-link" v-if="slot==='a'&&reading.a" @click="emit('change',{a:undefined})">恢复 A 为最新</button>
    <button class="hd-link" v-if="slot==='b'&&reading.b!==null" @click="emit('change',{b:null})">清除 B</button>
    </div>
   </div>
   <table><thead><tr><th>站点</th><th>A</th><th>B</th><th>A − B</th></tr></thead>
    <tbody><tr v-for="row in rows" :key="row.id"><th>{{row.name}}</th>
     <td v-for="slot in pickers" :key="slot"><button :disabled="!(slot==='a'?a:b)" :aria-label="row.name+' '+slot.toUpperCase()+' 逐次记录'" @click="observe(row.id,slot==='a'?a:b)">{{(slot==='a'?a:b)?row[slot].label:'—'}}<small v-if="row[slot].samples.length">{{row[slot].responses}}/{{row[slot].samples.length}} 响应 · {{row[slot].basis}}</small></button></td>
     <td class="difference"><strong>{{row.delta.value}}</strong><small v-if="row.delta.reason">{{row.delta.reason}}</small></td>
    </tr></tbody>
   </table>
   <details class="directory"><summary>轮次目录 · {{options.length}} 轮</summary><button v-for="p in options" :key="roundKey(p)" :aria-pressed="!!b&&roundKey(b)===roundKey(p)" @click="emit('change',{b:p})">{{roundLabel(p)}} <small>设为 B</small></button></details>
  </template>
  <section v-if="reading.site&&evidence" class="site-evidence" aria-label="单站逐次证据">
   <header><h3>{{siteName(reading.site.target)}} · 单站观察</h3><button class="hd-link" @click="emit('change',{site:undefined})">清除单站观察</button></header>
   <select :aria-label="siteName(reading.site.target)+' 单站轮次'" :value="roundKey(reading.site.point)" @change="selectSite($event,reading.site.target)"><option v-for="p in catalog.filter(p=>roundKey(p)===roundKey(reading.site!.point)||latencySiteSamples(p,reading.site!.target).length)" :key="roundKey(p)" :value="roundKey(p)">{{roundLabel(p)}} · {{p.id.slice(-8)}}</option></select>
   <p>{{evidence.label}} · {{evidence.responses}}/{{evidence.samples.length}} 响应</p>
   <ol><li v-for="(s,i) in evidence.samples" :key="s.id"><b>#{{i+1}}{{i===0?' 首次':''}}</b><span>{{s.value===null?s.executionState==='cancelled'?'已取消':s.executionState==='not_executed'?'未执行':s.error||'无响应':Math.round(s.value)+' ms'}} {{s.note}}</span><time>{{date(s.time)}}</time></li></ol>
   <button class="hd-link" @click="emit('change',{b:reading.site.point,time:'history'})">按此轮对照所有站点</button>
  </section>
 </section>
</template>
<style scoped>
.latency-reading{padding:12px;color:var(--hd-text);min-width:0}.latency-reading header{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:5px}.latency-reading h3,.site-evidence p{margin:0;font-size:13px}.latency-reading header span,small,time,label{font-size:11px;color:var(--hd-muted)}.current-sites{display:grid;grid-template-columns:repeat(auto-fit,minmax(68px,1fr));margin:8px 0;gap:3px}
.current-sites button,.latency-reading td button,.directory button{border:0;background:var(--hd-soft);color:var(--hd-text);border-radius:4px;padding:5px;text-align:start;cursor:pointer}.current-sites span,.current-sites strong,.latency-reading small{display:block}.current-sites span{font-size:11px;color:var(--hd-muted)}.current-sites strong{font-size:14px}
.metadata,.round-choices small{overflow-wrap:anywhere}.comparison-title,.site-evidence{border-block-start:1px solid var(--hd-line);margin-top:12px;padding-top:10px}.round-choices{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-block:8px}.round-choices>div{min-width:0}.round-choices label{display:flex;align-items:center;gap:4px}.round-choices b{color:var(--hd-accent)}select{min-width:0;max-width:100%;padding:3px;background:var(--hd-panel);color:var(--hd-text);border:1px solid var(--hd-line);border-radius:4px}table{width:100%;border-collapse:collapse;font-size:11px;font-variant-numeric:tabular-nums}th,td{text-align:start;border-bottom:1px solid var(--hd-line);padding:5px 2px}td button{width:100%}.directory{margin-top:8px}.directory button{display:flex;justify-content:space-between;width:100%;margin-top:2px}.directory summary{cursor:pointer;font-size:12px}.site-evidence ol{padding:0;list-style:none}.site-evidence li{display:flex;gap:8px;justify-content:space-between;padding-block:4px;border-bottom:1px solid var(--hd-line);font-size:12px;overflow-wrap:anywhere}.site-evidence select{margin:6px 0}

.comparison-context{display:grid;grid-template-columns:1fr 1fr;gap:4px 8px;margin:0;padding:5px 12px;background:var(--hd-panel);border-block:1px solid var(--hd-line);font-size:11px;font-variant-numeric:tabular-nums;color:var(--hd-text)}
.comparison-context span{display:flex;align-items:baseline;gap:5px;overflow-wrap:anywhere}
.comparison-context b,.round-choices b{color:var(--hd-accent);font-size:13px}.comparison-context span+span b{color:var(--hd-text)}
.latency-reading thead th{color:var(--hd-muted);font-weight:550}.latency-reading td button{font-size:13px;font-variant-numeric:tabular-nums}
.difference{width:24%}.difference strong{font-size:13px;color:var(--hd-accent)}.difference:has(small) strong{color:var(--hd-muted);font-weight:500}.difference small{line-height:1.35}
.latency-reading button:focus-visible,.latency-reading select:focus-visible{outline:2px solid var(--hd-accent);outline-offset:1px}
</style>
