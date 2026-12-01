<script setup lang="ts">
import {date} from '../domain'
import {unlockResult} from '../unlock'
import {serviceExecuted,serviceIsProfile} from '../sharedResults'
import {hideHoverTip,shortReason,showHoverTip} from '../hoverTip'
import type {TrendPoint} from '../presentation'
const props=defineProps<{points:TrendPoint[];label:string;serviceId:string;selected?:string}>(),emit=defineEmits<{(e:'open',point:TrendPoint):void}>()
const at=(point:TrendPoint)=>point.attempts?.find(a=>(a.service_id||a.rule.service_id)===props.serviceId)
const profiled=(point:TrendPoint)=>{const a=at(point);return serviceIsProfile(a)&&serviceExecuted(a)&&a?.result?.outcome==='profiled'}
const value=(point:TrendPoint)=>{const state=unlockResult(at(point)).state;return profiled(point)||state==='available'?1:state==='unavailable'?0:state==='partial'?2:state==='verification'?3:null}
const conclusion=(point:TrendPoint)=>{const result=unlockResult(at(point));return profiled(point)?'已取得观察':result.state==='available'?'可用':result.label}
// The service verdict carries the real cause; the round summary only adds telemetry.
const reason=(point:TrendPoint)=>shortReason((profiled(point)?at(point)?.result?.summary:unlockResult(at(point)).reason)||point.description||'')
const tip=(point:TrendPoint)=>date(point.time)+' · '+conclusion(point)+(reason(point)?' · '+reason(point):'')
</script>
<template>
 <span class="recorded-bars" :aria-label="label"><button v-for="point in points" :key="point.id" type="button" class="recorded-mark" :class="value(point)===1?'good':value(point)===0?'bad':value(point)===2||value(point)===3?'partial':'unknown'" :aria-label="tip(point)" :aria-pressed="selected===undefined?undefined:selected===point.id" @mouseenter="showHoverTip($event,tip(point))" @mouseleave="hideHoverTip" @click="hideHoverTip();emit('open',point)"/></span>
</template>
<style scoped>
.recorded-mark[aria-pressed=true]{box-shadow:0 0 0 2px var(--cst-panel),0 0 0 3px var(--cst-accent)}
.recorded-bars{display:flex;align-items:center;justify-content:flex-end;gap:3px;flex-wrap:wrap;min-width:0;max-width:177px}.recorded-mark{display:block;flex:0 0 11px;width:11px;height:11px;padding:0;border:0;border-radius:3px;background:#89919c;cursor:pointer;transition:transform .12s,box-shadow .12s}.recorded-mark:hover{transform:scale(1.18);box-shadow:0 0 0 2px color-mix(in srgb,var(--cst-accent,#2563eb) 32%,transparent)}.recorded-mark.good{background:var(--cst-good,#16864c)}.recorded-mark.bad{background:var(--cst-bad,#ce3d43)}.recorded-mark.partial{background:var(--cst-warn,#bd811c)}.recorded-mark:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
</style>
