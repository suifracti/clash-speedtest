<script setup lang="ts">
import {computed} from 'vue'
import type {Attempt} from '../domain'
import {serviceDriftSummary} from '../serviceDrift'
import ServiceSampleStrip from './ServiceSampleStrip.vue'

const props=defineProps<{attempt?:Attempt;serviceId?:string}>()
const service=computed(()=>props.attempt?.service_id||props.attempt?.rule.service_id||props.serviceId)
const summary=computed(()=>serviceDriftSummary(props.attempt,props.serviceId))
const multi=computed(()=>(summary.value?.planned??0)>1)
</script>

<template>
 <div v-if="summary&&(summary.business||summary.observation||multi)" class="service-sampling-evidence">
  <div v-if="multi&&summary.records===null">旧记录未保存逐次明细，以下为汇总结果</div>
  <div v-if="summary.business" :class="{warn:summary.flapping}">{{summary.business}}</div>
  <div v-if="summary.observation" :class="{warn:summary.ipDrift==='true'||summary.regionDrift==='true'}">{{summary.observation}}</div>
  <ServiceSampleStrip v-if="multi&&summary.records!==null&&summary.planned" :key="attempt?.attempt_id" :records="summary.records" :planned="summary.planned" :service-id="service"/>
 </div>
</template>

<style scoped>
.service-sampling-evidence{display:grid;gap:4px;min-width:0;color:var(--cst-muted);font-size:11px;line-height:1.5;overflow-wrap:anywhere}
.service-sampling-evidence .warn{color:color-mix(in srgb,var(--cst-warn) 70%,var(--cst-text))}
</style>
