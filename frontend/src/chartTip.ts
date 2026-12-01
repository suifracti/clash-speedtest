import {shallowRef} from 'vue'
import type {ServiceDriftSummary} from './serviceDrift'

export interface LatencySampleTipRow {
 seq:string
 text:string
 badge?:string
 tone:string
}

export interface OverviewLatencyTipSite {
 name:string
 value:string
 count:string
 badge?:string
 tone:string
}

export interface UnlockTipItem {
 name:string
 label:string
 tone:string
 reason?:string
 serviceId?:string
 sampling?:ServiceDriftSummary
}

export interface UnlockTipGroup {
 name:string
 ratio:string
 items:UnlockTipItem[]
}

export type ChartTipPayload=
 | {kind:'latency-samples';title:string;time?:string;httpNote?:string;samples:LatencySampleTipRow[];x:number;y:number;below:boolean}
 | {kind:'overview-latency';title:string;sub?:string;time?:string;sites:OverviewLatencyTipSite[];compare?:{text:string;tone:string};x:number;y:number;below:boolean}
 | {kind:'unlock-detail';title:string;groups:UnlockTipGroup[];x:number;y:number;below:boolean}

export const activeChartTip=shallowRef<ChartTipPayload|null>(null)
export const unlockChartTipId='cst-unlock-chart-tip'

const dismissCallbacks=new Set<()=>void>()
let scrollBound=false
let unlockAnchor:HTMLElement|null=null
let unlockCloseTimer:ReturnType<typeof setTimeout>|undefined

function unlockPanel(){return document.getElementById(unlockChartTipId)}

function onGlobalScroll(event:Event){
 if(activeChartTip.value?.kind==='unlock-detail'&&event.target instanceof Node&&unlockPanel()?.contains(event.target))return
 hideChartTip()
 if(dismissCallbacks.size){
  for(const fn of [...dismissCallbacks])fn()
 }
 syncScrollListener()
}

function onGlobalKeydown(event:KeyboardEvent){
 if(event.key!=='Escape'||activeChartTip.value?.kind!=='unlock-detail')return
 const anchor=unlockAnchor
 if(anchor?.isConnected&&unlockPanel()?.contains(document.activeElement))anchor.focus({preventScroll:true})
 hideChartTip()
 event.preventDefault()
}

function syncScrollListener(){
 if(typeof window==='undefined')return
 const needed=!!activeChartTip.value||dismissCallbacks.size>0
 if(needed&&!scrollBound){
  window.addEventListener('scroll',onGlobalScroll,{capture:true,passive:true})
  window.addEventListener('keydown',onGlobalKeydown)
  scrollBound=true
 }else if(!needed&&scrollBound){
  window.removeEventListener('scroll',onGlobalScroll,true)
  window.removeEventListener('keydown',onGlobalKeydown)
  scrollBound=false
 }
}

export function computeTipAnchor(el:HTMLElement|null,halfWidth=140,flipThreshold=160){
 if(!el)return null
 const rect=el.getBoundingClientRect()
 const vw=typeof window!=='undefined'?window.innerWidth:1280
 const x=Math.max(halfWidth,Math.min(vw-halfWidth,rect.left+rect.width/2))
 const below=rect.top<flipThreshold
 return {x,y:below?rect.bottom:rect.top,below}
}

export function showChartTip(payload:ChartTipPayload,anchor:HTMLElement|null=null){
 keepUnlockChartTip()
 if(anchor&&anchor===unlockAnchor&&activeChartTip.value?.kind==='unlock-detail')return
 unlockAnchor=payload.kind==='unlock-detail'?anchor:null
 activeChartTip.value=payload
 syncScrollListener()
}

export function hideChartTip(){
 keepUnlockChartTip()
 unlockAnchor=null
 activeChartTip.value=null
 syncScrollListener()
}

export function dismissDetachedUnlockChartTip(){
 if(unlockAnchor&&!unlockAnchor.isConnected)hideChartTip()
}

export function keepUnlockChartTip(){
 clearTimeout(unlockCloseTimer)
 unlockCloseTimer=undefined
}

export function leaveUnlockChartTip(event:MouseEvent|FocusEvent){
 const opened=activeChartTip.value,panel=unlockPanel(),target=event.relatedTarget
 if(opened?.kind!=='unlock-detail'||(event.currentTarget!==unlockAnchor&&event.currentTarget!==panel))return
 const inTip=(node:Node|null)=>!!node&&(unlockAnchor?.contains(node)||panel?.contains(node))
 if(target instanceof Node&&inTip(target))return
 keepUnlockChartTip()
 // The trigger and the teleported panel are separated by a small visual gap.
 unlockCloseTimer=setTimeout(()=>{
  if(activeChartTip.value!==opened||inTip(document.activeElement)||unlockAnchor?.matches(':hover')||panel?.matches(':hover'))return
  hideChartTip()
 },240)
}

export function focusUnlockChartTip(event:KeyboardEvent){
 if(event.currentTarget!==unlockAnchor)return
 const panel=unlockPanel()
 if(!panel)return
 event.preventDefault()
 ;(panel.querySelector('button')||panel).focus({preventScroll:true})
}

export function registerTipDismiss(fn:()=>void){
 dismissCallbacks.add(fn)
 syncScrollListener()
 return ()=>{
  dismissCallbacks.delete(fn)
  syncScrollListener()
 }
}
