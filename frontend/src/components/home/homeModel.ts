import {activeLatencyTargets,partialLatencySites,partialLatencyLabel} from '../../latencyTargets'
import {latencyResponseUnstable,latencySlowThresholdMs} from '../../latencyReport'
import {inspectorMedian,mainLatencyFailure} from '../../inspectorLatency'
import type {LatencyHistorySplit,LatencyHistoryStats} from '../../latencyHistory'
import type {ComputedRef,InjectionKey,Ref} from 'vue'
import type {Attempt,MonitorSample,NodeOption,Project} from '../../domain'
import type {QualityEvidence,SiteQualitySummary} from '../../nodeQuality'
import type {Airport} from '../../domain'
import type {HealthTone,TrendPoint} from '../../presentation'
import {key} from '../../domain'

type WeeklyMetrics=Pick<LatencyHistoryStats,'total'|'responseRate'|'volatility'>
export type WeeklySummary={all:WeeklyMetrics;current:WeeklyMetrics;old:WeeklyMetrics;allOld:boolean}
export function weeklySummary({all,current,old,allOld}:LatencyHistorySplit):WeeklySummary{
 const metrics=({total,responseRate,volatility}:LatencyHistoryStats)=>({total,responseRate,volatility})
 return {all:metrics(all),current:metrics(current),old:metrics(old),allOld}
}
export function weeklyHistoryKey(node:NodeOption){return JSON.stringify([key(node),node.node_key,node.display_name])}

// HomeView keeps all state, loading and history logic; the redesigned layers
// only read it through this model so behaviour stays identical across designs.
export interface HomeModel {
 pinnedNode:Ref<NodeOption|null>
 scopeActive:Ref<boolean>
 retryScope:()=>void
 scopeBusiness:Ref<import('./observationScope').Business>
 scopeSegment:Ref<import('./observationScope').Segment|null>
 scopeSummaries:ComputedRef<{counts:Record<import('./observationScope').Segment,number>;latest:string;total:number;errors:number;anomaly?:{at:string;name:string;segment:import('./observationScope').Segment}}>
 refreshWeekly:()=>void
 weeklyStats:Ref<Record<string,WeeklySummary>>
 weeklyErrors:Ref<Record<string,string>>
 weeklyProgress:ComputedRef<{full:boolean;total:number;processed:number;failed:number;until:string}>
 weeklyReady:ComputedRef<boolean>
 headerSort:Ref<string>
 headerSortReady:ComputedRef<boolean>
 headerSortNote:ComputedRef<string>
 sortHeader:(column:string)=>void
 hiddenSelectedCount:ComputedRef<number>
 qualityFiltersPending:ComputedRef<boolean>
 monitorData:Ref<Record<string,MonitorSample[]>>
 monitorErrors:Ref<Record<string,string>>
 monitorHTTPErrors:Ref<Record<string,string>>
 httpPoints:(n:NodeOption,id?:string)=>TrendPoint[]
 servicePoints:(n:NodeOption,id:string)=>TrendPoint[]
 visibleServices:ComputedRef<{service_id:string;name:string}[]>
 servicePage:Ref<number>
 servicePages:ComputedRef<number>
 servicesPerPage:ComputedRef<number>
 chosen:ComputedRef<Airport[]>
 filterProfiles:ComputedRef<[string,string][]>
 protocolChoices:ComputedRef<string[]>
 protocolFilter:Ref<string>
 qualityGate:Ref<string>
 qualitySort:Ref<string>
 qualityLoading:Ref<boolean>
 qualityErrors:Ref<Record<string,string>>
 qualityCutoff:Ref<string>
 allQualityReady:ComputedRef<boolean>
 readQualityNodes:(nodes:NodeOption[],refresh?:boolean)=>Promise<void>
 siteSummaries:ComputedRef<Record<string,SiteQualitySummary[]>>
 pageSize:Ref<number>
 setPageSize:(size:number)=>void
 refreshQuality:()=>Promise<void>
 historyPlaceholder:(node:NodeOption,kind:Exclude<Project,'combined'>)=>string
 rowWindow:ReturnType<typeof import('./workbenchWindow').useWorkbenchWindow>
 pageNodes:ComputedRef<NodeOption[]>
 visibleNodes:ComputedRef<NodeOption[]>
 runNodes:ComputedRef<NodeOption[]>
 currentPage:Ref<number>
 totalPages:ComputedRef<number>
 picker:Ref<boolean>
 filterRegions:ComputedRef<string[]>
 qualityData:Ref<Record<string,QualityEvidence>>
 nodeActivities:ComputedRef<Record<string,{state:string;label:string}>>
 displayServices:ComputedRef<{service_id:string;name:string}[]>
 sourceLabel:(n:NodeOption)=>string
 metricPoint:(n:NodeOption,target:string)=>TrendPoint|undefined
 latestLatencyRound:(n:NodeOption)=>TrendPoint|undefined
 latencyRowPoint:(n:NodeOption,target:string,review?:TrendPoint)=>TrendPoint|undefined
 rowVerdict:(n:NodeOption,review?:TrendPoint)=>Verdict
 siteMetric:(n:NodeOption,target:string)=>string
 siteContext:(n:NodeOption,target:string)=>string
 siteReason:(n:NodeOption,target:string)=>string
 sitePoints:(n:NodeOption,target:string)=>TrendPoint[]
 rowPoints:(n:NodeOption,p:Project)=>TrendPoint[]
 downloadMetric:(n:NodeOption,saved?:Attempt|null)=>string
 downloadMetricTone:(n:NodeOption)=>string
 downloadMetricContext:(n:NodeOption)=>string
 serviceMetric:(n:NodeOption,id:string)=>string
 serviceTone:(n:NodeOption,id:string)=>string
 shownService:(n:NodeOption,id:string)=>Attempt|undefined
 showService:(n:NodeOption,id:string)=>void
 showServiceEvidence:(attempt:Attempt)=>void
 hoverNode:Ref<NodeOption|null>
 hoverMode:Ref<Exclude<Project,'combined'>>
 hoverTarget:Ref<string>
 hoverService:Ref<string>
 hoverPoints:ComputedRef<TrendPoint[]>
 activeRound:Ref<TrendPoint|null>
 inlineTab:Ref<'round'|'history'>
 inlineHistorySource:ComputedRef<'manual'|'monitor'>
 keepOpen:Ref<boolean>
 inspectRound:(n:NodeOption,p:Project,point:TrendPoint,target?:string,serviceId?:string)=>void
 openRound:(n:NodeOption,p:Project,point:TrendPoint,target?:string,serviceId?:string)=>void
 leaveRound:()=>void
 keepRound:()=>void
 closeHover:()=>void
 expandHistory:()=>void
 openComparison:()=>Promise<void>
 compareOpen:Ref<boolean>
 compareTarget:Ref<string>
 compareNodes:ComputedRef<NodeOption[]>
 compareCompatible:ComputedRef<boolean>
 comparisonDownloadStatus:ComputedRef<string>
 closeComparison:()=>void
 openCombinedPlan:()=>void
 runLabel:(p:Project)=>string
}

export const homeModelKey:InjectionKey<HomeModel>=Symbol('homeModel')

export interface Verdict {tone:HealthTone;label:string;detail:string}

// Plain-language summary of the latest latency round across the shown sites.
// A failed latest round is distinguished from sustained failure by its 7-day response rate.
export function latencyVerdict(points:(TrendPoint|undefined)[],stableMs?:number|null,weeklyResponseRate?:number|null,siteNames:string[]=activeLatencyTargets.map(s=>s.name)):Verdict{
 const measured=points.filter((p):p is TrendPoint=>!!p&&p.tone!=='empty')
 if(!measured.length)return {tone:'empty',label:'还没测',detail:'这个时间范围内没有延迟记录'}
 const ok=measured.filter(p=>p.tone==='good'||p.tone==='warn')
 const raw=stableMs===undefined?inspectorMedian(ok.flatMap(p=>{const v=inspectorMedian((p.samples||[]).slice(1).flatMap(s=>s.value===null?[]:[s.value]));return v===null?[]:[v]})):stableMs??null
 const mid=raw===null?null:Math.round(raw)
 if(!ok.length)return {tone:weeklyResponseRate!=null&&weeklyResponseRate>=90?'warn':'bad',label:weeklyResponseRate!=null&&weeklyResponseRate>=90?'刚失败一次':'连不上',detail:`${measured.length} 个站点全部${mainLatencyFailure(measured.flatMap(p=>(p.samples||[]).flatMap(s=>s.error?[s.error]:[])))||'失败'}`}
 const partialSites=partialLatencySites(points.map((p,i)=>({name:siteNames[i]||'未知站点',total:(p?.samples||[]).filter(s=>s.tone!=='empty').length,success:(p?.samples||[]).filter(s=>s.value!==null).length})))
 if(partialSites.length)return {tone:'warn',label:partialLatencyLabel(partialSites),detail:`其余站点正常${mid!==null?` · 约 ${mid} ms`:''}`}
 const samples=measured.flatMap(p=>p.samples||[]),responses=samples.filter(s=>s.value!==null).length
 if(latencyResponseUnstable(responses,samples.length))return {tone:'warn',label:'不稳定',detail:`响应 ${responses}/${samples.length}，部分采样失败${mid!==null?` · 约 ${mid} ms`:''}`}
 if(raw!==null&&raw>latencySlowThresholdMs)return {tone:'warn',label:'偏慢',detail:`稳定延迟约 ${mid} ms，超过 ${latencySlowThresholdMs} ms${responses<samples.length?' · 部分采样失败':''}`}
 if(responses<samples.length||ok.some(p=>p.tone==='warn'))return {tone:'warn',label:'偶有失败',detail:`${ok.length} 个站点能连上，部分样本失败${mid!==null?` · 约 ${mid} ms`:''}`}
 return {tone:'good',label:'能用',detail:`${ok.length} 个站点${ok.length===1?'':'都'}能连上${mid!==null?` · 约 ${mid} ms`:''}`}
}

export function toneLabel(tone:string){return ({good:'正常',warn:'部分',bad:'失败',reachable:'可达',empty:'未测'} as Record<string,string>)[tone]||tone}
