<script setup lang="ts">
import {activeChartTip,keepUnlockChartTip,leaveUnlockChartTip,unlockChartTipId} from '../chartTip'
import ServiceSampleStrip from './ServiceSampleStrip.vue'
</script>

<template>
  <Teleport to="body">
    <div v-if="activeChartTip" class="cst-chart-tip" :class="[`tip-${activeChartTip.kind}`,{below:activeChartTip.below}]"
      :id="activeChartTip.kind==='unlock-detail'?unlockChartTipId:undefined"
      :role="activeChartTip.kind==='unlock-detail'?'dialog':'tooltip'"
      :aria-labelledby="activeChartTip.kind==='unlock-detail'?'cst-unlock-tip-title':undefined"
      :tabindex="activeChartTip.kind==='unlock-detail'?-1:undefined"
      :style="{left:activeChartTip.x+'px',top:activeChartTip.y+'px'}"
      @mouseenter="keepUnlockChartTip" @mouseleave="leaveUnlockChartTip" @focusin="keepUnlockChartTip" @focusout="leaveUnlockChartTip">
      <template v-if="activeChartTip.kind==='latency-samples'">
        <div class="cst-chart-tip-head"><span>{{activeChartTip.title}}</span><span v-if="activeChartTip.time">{{activeChartTip.time}}</span></div>
        <div v-if="activeChartTip.httpNote" class="response-tip-http">{{activeChartTip.httpNote}}</div>
        <ol class="response-tip-list">
          <li v-for="(sample,index) in activeChartTip.samples" :key="index">
            <span class="tip-seq">{{sample.seq}}</span>
            <span class="tip-val" :class="sample.tone">{{sample.text}}</span>
            <b v-if="sample.badge" class="tip-http">{{sample.badge}}</b>
          </li>
        </ol>
      </template>
      <template v-else-if="activeChartTip.kind==='overview-latency'">
        <div class="cst-chart-tip-head"><span>{{activeChartTip.title}}</span><span v-if="activeChartTip.time||activeChartTip.sub">{{[activeChartTip.time,activeChartTip.sub].filter(Boolean).join(' · ')}}</span></div>
        <ul class="ov-tip-list">
          <li v-for="s in activeChartTip.sites" :key="s.name">
            <span class="ov-tip-name">{{s.name}}</span>
            <span class="ov-tip-val" :class="s.tone">{{s.value}}</span>
            <span class="ov-tip-count">{{s.count}}</span>
            <b v-if="s.badge" class="tip-http" :class="s.tone">{{s.badge}}</b>
          </li>
        </ul>
        <div v-if="activeChartTip.compare" class="ov-tip-compare" :class="activeChartTip.compare.tone">{{activeChartTip.compare.text}}</div>
      </template>
      <div v-else-if="activeChartTip.kind==='unlock-detail'" class="unlock-tip-content"
        :style="{maxHeight:activeChartTip.below?`max(0px, calc(100dvh - ${activeChartTip.y+20}px))`:`max(0px, ${activeChartTip.y-20}px)`}">
        <div class="cst-chart-tip-head"><span id="cst-unlock-tip-title">{{activeChartTip.title}}</span><span>已保存解锁明细</span></div>
        <div v-for="g in activeChartTip.groups" :key="g.name" class="unlock-tip-group">
          <div class="unlock-tip-ghead"><strong>{{g.name}}</strong><span>{{g.ratio}}</span></div>
          <ul class="unlock-tip-items">
            <li v-for="item in g.items" :key="item.name">
              <div class="unlock-tip-row">
                <span class="unlock-tip-name">{{item.name}}</span>
                <b class="unlock-tip-state" :class="item.tone">{{item.label}}</b>
              </div>
              <small v-if="item.reason" class="unlock-tip-reason">{{item.reason}}</small>
              <small v-if="item.sampling?.business" class="unlock-tip-reason" :class="{warn:item.sampling.flapping}">{{item.sampling.business}}</small>
              <small v-if="item.sampling?.observation" class="unlock-tip-reason" :class="{warn:item.sampling.ipDrift==='true'||item.sampling.regionDrift==='true'}">{{item.sampling.observation}}</small>
              <ServiceSampleStrip v-if="item.sampling?.records?.length&&item.sampling.planned&&item.sampling.planned>1" compact :records="item.sampling.records" :planned="item.sampling.counts.planned" :service-id="item.serviceId"/>
            </li>
          </ul>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style>
.tip-latency-samples{min-width:196px;max-width:276px;gap:5px}
.tip-overview-latency{min-width:228px;max-width:308px;gap:6px}
.cst-chart-tip.tip-unlock-detail{width:min(320px,calc(100vw - 20px));min-width:0;max-width:none;padding:0;pointer-events:auto}
.tip-unlock-detail::before{content:"";position:absolute;inset:100% 0 auto;height:11px}
.tip-unlock-detail.below::before{inset:auto 0 100%}
.unlock-tip-content{display:grid;gap:7px;padding:8px 11px;overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere}
.response-tip-http{padding:3px 7px;border-radius:6px;background:var(--cst-warn-bg);color:var(--cst-warn);font-size:10.5px;font-weight:600;line-height:1.4}
.response-tip-list,.ov-tip-list,.unlock-tip-items{list-style:none;margin:0;padding:0;display:grid;gap:3px}
.response-tip-list li,.ov-tip-list li{display:flex;align-items:center;gap:6px;font-size:11px;font-variant-numeric:tabular-nums}
.response-tip-list .tip-seq{color:var(--cst-muted);min-width:44px}
.response-tip-list .tip-val,.ov-tip-val{font-weight:650;color:var(--cst-text)}
.response-tip-list .tip-val.good,.ov-tip-val.good,.unlock-tip-state.good{color:var(--cst-good)}
.response-tip-list .tip-val.warn,.ov-tip-val.warn,.unlock-tip-state.warn{color:var(--cst-warn)}
.response-tip-list .tip-val.bad,.ov-tip-val.bad,.unlock-tip-state.bad{color:var(--cst-bad)}
.response-tip-list .tip-val.empty,.ov-tip-val.empty,.unlock-tip-state.empty{color:var(--cst-muted)}
.tip-http{margin-left:auto;padding:0 5px;border-radius:999px;background:var(--cst-warn-bg);color:var(--cst-warn);font-size:9.5px;font-weight:700;white-space:nowrap}
.tip-http.bad{background:var(--cst-bad-bg);color:var(--cst-bad)}
.ov-tip-name{color:var(--cst-muted);min-width:66px;font-weight:500}
.ov-tip-count{color:var(--cst-muted);font-size:10.5px}
.ov-tip-compare{margin-top:2px;padding-top:5px;border-top:1px solid color-mix(in srgb,var(--cst-line) 75%,transparent);font-size:10.5px;font-weight:600;line-height:1.4;font-variant-numeric:tabular-nums;color:var(--cst-muted)}
.ov-tip-compare.good{color:var(--cst-good)}
.ov-tip-compare.warn{color:var(--cst-warn)}
.ov-tip-compare.bad{color:var(--cst-bad)}
.unlock-tip-group{display:grid;gap:4px;padding-top:4px;border-top:1px solid color-mix(in srgb,var(--cst-line) 75%,transparent)}
.unlock-tip-group:first-of-type{padding-top:0;border-top:0}
.unlock-tip-ghead{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:10.5px;color:var(--cst-muted)}
.unlock-tip-ghead strong{color:var(--cst-text);font-weight:700}
.unlock-tip-items li{display:grid;gap:1px}
.unlock-tip-row{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px}
.unlock-tip-name{font-weight:600;color:var(--cst-text)}
.unlock-tip-state{font-size:10.5px;font-weight:650;white-space:nowrap}
.unlock-tip-reason{font-size:10px;line-height:1.4;color:var(--cst-muted);white-space:normal;overflow-wrap:anywhere}
.unlock-tip-reason.warn,.unlock-tip-state.warn{color:color-mix(in srgb,var(--cst-warn) 70%,var(--cst-text))}
</style>
