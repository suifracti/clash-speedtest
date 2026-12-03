<script setup lang="ts">
import {computed} from 'vue'
import type {Attempt} from '../../domain'
const props=defineProps<{attempt:Attempt}>()
const curve=computed(()=>{
 const samples=props.attempt.result?.samples||[]
 const points=samples.map(s=>({t:s.elapsed_ns/1e9,v:s.speed_mbps===undefined?null:s.speed_mbps*1e6/8/1048576}))
 const end=Math.max(0,...points.map(s=>s.t)),peak=Math.max(0,...points.map(s=>s.v??0))
 if(!end||!peak)return
 let move=true
 const path=points.map(p=>{
  if(p.v===null||!Number.isFinite(p.t)||!Number.isFinite(p.v)){move=true;return ''}
  const command=move?'M':'L';move=false
  return command+(4+232*p.t/end).toFixed(2)+','+(48-44*p.v/peak).toFixed(2)
 }).join(' ')
 return {end,peak,path}
})
</script>
<template>
 <figure v-if="curve" class="attempt-curve" :aria-label="'下载采样曲线 '+attempt.attempt_id">
  <figcaption>瞬时速度 · 0–{{curve.peak.toFixed(2)}} MiB/s</figcaption>
  <svg viewBox="0 0 240 52" role="img" aria-label="按实际经过时间排列的采样速度"><path d="M4 4 V48 H236" fill="none" stroke="var(--hd-line)"/><path :d="curve.path" fill="none" stroke="var(--hd-accent)" stroke-width="1.6"/></svg>
  <small>0 至 {{curve.end.toFixed(2)}} 秒</small>
 </figure>
</template>
<style scoped>
.attempt-curve{margin:8px 0;color:var(--hd-muted);font-size:11px}.attempt-curve svg{display:block;max-width:100%;width:240px}.attempt-curve small{font-variant-numeric:tabular-nums}
</style>
