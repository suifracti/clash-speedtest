<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {serviceSampleConclusion,type ServiceSampleRecord} from '../serviceDrift'

const props=defineProps<{records:ServiceSampleRecord[];planned?:number;serviceId?:string;compact?:boolean}>()
const selected=ref<number>()
watch(()=>props.records,()=>{selected.value=props.records.find(s=>s.status!=='passed')?.index??props.records[0]?.index},{immediate:true})
const ag=computed(()=>props.serviceId==='antigravity')
const plan=computed(()=>props.planned&&props.planned>=(props.records.at(-1)?.index??0)?props.planned:undefined)
const slots=computed(()=>{
 if(!plan.value)return props.records.map(record=>({index:record.index,record}))
 const byIndex=new Map(props.records.map(record=>[record.index,record]))
 return Array.from({length:plan.value},(_,i)=>({index:i+1,record:byIndex.get(i+1)}))
})
const active=computed(()=>props.records.find(record=>record.index===selected.value))
const title=computed(()=>plan.value?`本次逐次采样（第 1–${plan.value} 次）`:'本次逐次采样')
const label=(record?:ServiceSampleRecord)=>{
 if(!record)return '—'
 const region=ag.value?record.google_region:record.region
 if(region)return region
 if(!ag.value&&record.ip){
  if(record.ip.includes('.'))return '.'+record.ip.split('.').at(-1)
  return '…'+(record.ip.split(':').at(-1)||':')
 }
 if(record.outcome==='timed_out')return '超时'
 return ({passed:'通过',blocked:'受限',failed:'失败',unknown:'未知'})[record.status]
}
</script>

<template>
 <div class="service-sample-strip" :class="{compact}" :aria-label="compact?'本次逐次采样':title">
  <strong v-if="!compact" class="sample-strip-title">{{title}}</strong>
  <div class="sample-strip-slots">
   <template v-for="{index,record} in slots" :key="index">
    <button v-if="record" type="button" class="sample-chip" :class="record.status" :aria-label="'第 '+index+' 次 · '+serviceSampleConclusion(record)+(label(record)?' · '+label(record):'')" :aria-pressed="selected===index"
      @mouseenter="compact&&(selected=index)" @focus="compact&&(selected=index)" @click="selected=index"><small>#{{index}}</small> {{label(record)}}</button>
    <span v-else class="sample-chip unstarted" title="未启动" :aria-label="'第 '+index+' 次 · 未启动'"><small>#{{index}}</small> —</span>
   </template>
  </div>
  <div v-if="active" class="sample-strip-detail">
   <strong>第 {{active.index}}{{plan?' / '+plan:''}} 次 · {{serviceSampleConclusion(active)}}</strong>
   <span v-if="ag">Google 判定 {{active.google_region||'未返回'}}</span>
   <span v-if="ag">CF 观察 {{active.cf_country||'国家未记录'}}{{active.cf_colo?' ('+active.cf_colo+')':''}}{{active.ip?' '+active.ip:''}}（不代表 Google）</span>
   <span v-else-if="active.region||active.ip||active.cf_colo">{{[active.region,active.ip,active.cf_colo].filter(Boolean).join(' · ')}}</span>
   <span v-if="active.ttfb_ms!==undefined||active.duration_ms!==undefined||active.http_status">{{[active.ttfb_ms!==undefined?`Google 响应 ${active.ttfb_ms}ms`:'',active.duration_ms!==undefined?`耗时 ${active.duration_ms}ms`:'',active.http_status?`HTTP ${active.http_status}`:''].filter(Boolean).join(' · ')}}</span>
   <span v-if="active.reason">{{active.reason}}</span>
  </div>
 </div>
</template>

<style scoped>
.service-sample-strip{display:grid;gap:6px;min-width:0;font-size:11px;line-height:1.4;color:var(--cst-text);text-align:left}
.sample-strip-title{font-size:11px;font-weight:650}
.sample-strip-slots{display:flex;flex-wrap:wrap;gap:4px;min-width:0}
.sample-chip{--sample-ink:var(--cst-muted);--sample-bg:var(--cst-panel-2);display:inline-flex;align-items:center;gap:3px;min-height:23px;padding:1px 5px;border:1px solid color-mix(in srgb,var(--sample-ink) 28%,var(--cst-line));border-radius:5px;background:var(--sample-bg);color:var(--sample-ink);font:inherit;font-weight:650;white-space:nowrap;font-variant-numeric:tabular-nums}
.sample-chip small{font-size:inherit;font-weight:500;color:inherit}
.sample-chip.passed{--sample-ink:color-mix(in srgb,var(--cst-good) 76%,var(--cst-text));--sample-bg:var(--cst-good-bg)}
.sample-chip.blocked,.sample-chip.failed{--sample-ink:color-mix(in srgb,var(--cst-bad) 80%,var(--cst-text));--sample-bg:var(--cst-bad-bg)}
.sample-chip.unknown{--sample-ink:color-mix(in srgb,var(--cst-warn) 70%,var(--cst-text));--sample-bg:var(--cst-warn-bg)}
.sample-chip.unstarted{border-style:dashed}
button.sample-chip{cursor:pointer}
button.sample-chip:hover,button.sample-chip[aria-pressed=true]{border-color:currentColor}
button.sample-chip[aria-pressed=true]{box-shadow:inset 0 -2px currentColor}
button.sample-chip:focus-visible{outline:2px solid var(--cst-accent);outline-offset:2px}
.sample-strip-detail{display:grid;gap:2px;padding:6px 8px;border:1px solid var(--cst-line);border-radius:6px;background:var(--cst-panel-2);overflow-wrap:anywhere}
.sample-strip-detail span{color:var(--cst-muted)}
.compact .sample-strip-slots{gap:3px}
.compact .sample-chip{min-height:17px;padding:0 4px;font-size:10px}
.compact .sample-strip-detail{font-size:10.5px}
</style>
