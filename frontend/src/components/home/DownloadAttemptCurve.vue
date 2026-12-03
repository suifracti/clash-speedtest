<script setup lang="ts">
import {computed} from 'vue'
import type {Attempt} from '../../domain'
import {mibPerSecond,type DownloadCurveScale} from './downloadCurveScale'
const props=defineProps<{attempt:Attempt;scale:DownloadCurveScale}>()
const curve=computed(()=>{
 const path:string[]=[],isolated:{x:number;y:number}[]=[]
 let segment:{x:number;y:number}[]=[]
 function finish(){
  if(segment.length===1)isolated.push(segment[0])
  else segment.forEach((p,i)=>path.push((i===0?'M':'L')+p.x.toFixed(2)+','+p.y.toFixed(2)))
  segment=[]
 }
 for(const s of props.attempt.result?.samples||[]){
  const elapsed=s.elapsed_ns/1e9
  if(!Number.isFinite(elapsed)||elapsed<0||s.speed_mbps===undefined||!Number.isFinite(s.speed_mbps)||s.speed_mbps<0){finish();continue}
  segment.push({x:4+232*elapsed/props.scale.seconds,y:48-44*mibPerSecond(s.speed_mbps)/props.scale.mibPerSecond})
 }
 finish()
 return path.length||isolated.length?{path:path.join(' '),isolated}:undefined
})
</script>
<template>
 <figure v-if="curve" class="attempt-curve" :aria-label="'下载采样曲线 '+attempt.attempt_id">
  <figcaption>瞬时速度 · 统一刻度 0–{{scale.mibPerSecond}} MiB/s</figcaption>
  <svg viewBox="0 0 240 52" role="img" aria-label="按实际经过时间排列的采样速度"><path d="M4 4 V48 H236" fill="none" stroke="var(--hd-line)"/><path :d="curve.path" fill="none" stroke="var(--hd-accent)" stroke-width="1.6"/><circle v-for="(p,i) in curve.isolated" :key="i" :cx="p.x" :cy="p.y" r="1.8" fill="var(--hd-accent)"/></svg>
  <small>经过时间 · 0 至 {{scale.seconds}} 秒</small>
 </figure>
</template>
<style scoped>
.attempt-curve{margin:8px 0;color:var(--hd-muted);font-size:11px}.attempt-curve svg{display:block;max-width:100%;width:240px}.attempt-curve small{font-variant-numeric:tabular-nums}
</style>
