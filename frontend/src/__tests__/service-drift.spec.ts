import {mount} from '@vue/test-utils'
import {ref} from 'vue'
import {expect,it,vi} from 'vitest'
import type {Attempt,NodeOption,ServiceRule} from '../domain'
import {serviceSampleRecords,serviceDriftSummary} from '../serviceDrift'
import {unlockGroupDetailFor,unlockResult,unlockShortStatus} from '../unlock'
import {exitLanding} from '../exitLanding'
import type {TrendPoint} from '../presentation'
import {createWorkspace,workspaceKey} from '../workspace'
import UnlockInspector from '../components/home/UnlockInspector.vue'
import {homeModelKey} from '../components/home/homeModel'
import MeasurementResults from '../components/MeasurementResults.vue'
import GlobalChartTip from '../components/GlobalChartTip.vue'
import NodeExitSummary from '../components/NodeExitSummary.vue'
import ServiceSamplingEvidence from '../components/ServiceSamplingEvidence.vue'
import {activeChartTip,hideChartTip} from '../chartTip'

vi.hoisted(()=>Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}}}))

const node:NodeOption={profile_id:'sub',profile_name:'Fixture',node_key:'node',node_identity_key:'identity',config_revision_key:'revision',display_name:'Fixture JP',type:'ss',country_code:'JP',country_flag:''}
const catalog:ServiceRule[]=[{service_id:'antigravity',name:'Google Antigravity',category:'AI',result_kind:'model',description:'fixture',timeout_seconds:30,success_criterion:'fixture'}]
const samples=[
 {index:1,outcome:'matched',status:'passed',google_region:'JP',cf_country:'AU',cf_colo:'SYD',ip:'203.0.113.8',ttfb_ms:420},
 {index:2,outcome:'region_blocked',status:'blocked',google_region:'CN',cf_country:'SG',cf_colo:'SIN',ip:'203.0.113.21',duration_ms:780,http_status:200,reason:'Google 地区接口拒绝'}
]
const details={sample_semantics_version:'2',drift_samples_planned:'8',drift_samples_completed:'2',sample_success:'1',sample_failure:'1',observed_regions:'["JP","CN"]',observed_ips:'203.0.113.8, 203.0.113.21',blocked_ips:'203.0.113.21',blocked_regions:'CN',google_region:'JP',ip_drift_detected:'true',region_drift_detected:'true',sample_records:JSON.stringify(samples)}
const makeAttempt=(id:string,outcome:string,details:Record<string,unknown>,scope=node):Attempt=>({...scope,service_id:'antigravity',attempt_id:id,request_id:id,requested_at:'2026-11-20T09:00:00Z',execution_state:'completed',persistence_state:'saved',rule:{name:'Google Antigravity',target_url:'https://fixture.invalid'},result:{outcome,details,finished_at:'2026-11-20T09:00:01Z',bytes_read:0}})
const point=(attempt:Attempt):TrendPoint=>({id:attempt.attempt_id,time:attempt.requested_at,value:null,tone:'empty',description:'无网络的测试样本',attempts:[attempt]})

it('parses the persisted string array, sorts actual records and does not fabricate missing samples',()=>{
 expect(serviceSampleRecords(JSON.stringify([samples[1],null,samples[0],samples[1],{index:20,outcome:'matched',status:'passed'}]))?.map(a=>a.index)).toEqual([1,2])
 expect(serviceSampleRecords(samples)?.[1]).toMatchObject({index:2,status:'blocked',google_region:'CN',cf_country:'SG',http_status:200})
 expect(serviceSampleRecords(undefined)).toBeNull()
 expect(serviceSampleRecords('{invalid')).toBeNull()
 expect(serviceSampleRecords('[]')).toEqual([])
 const summary=serviceDriftSummary(makeAttempt('partial','flapping',details))!
 expect(summary).toMatchObject({planned:8,completed:2,passed:1,ipDrift:'true',regionDrift:'true',observedRegions:['JP','CN']})
 expect(summary.business).toContain('1/2 次通过 · 1 次地区受限 (CN)')
 expect(summary.business).toContain('实际采样 2/8 次')
 expect(summary.observation).toContain('CF 观察 2 个出口 IP（IP 漂移）（不代表 Google）')
})

it.each([
 ['flapping',{sample_total:'8',sample_planned:'8',sample_success:'1'},'AGY 1/8 漂移','warn'],
 ['flapping',details,'AGY 1/2 漂移','warn'],
 ['flapping',{sample_total:'2',sample_planned:'8',sample_success:'3'},'AGY 业务摇摆','warn'],
 ['flapping',{sample_success:'1'},'AGY 业务摇摆','warn'],
 ['matched',{sample_planned:'8',sample_total:'8',sample_success:'8',google_region:'JP',ip_drift_detected:'false',region_drift_detected:'false'},'AGY 8/8 JP','good'],
 ['matched',{sample_planned:'4',sample_total:'4',sample_success:'4',google_region:'JP',ip_drift_detected:'true'},'AGY 4/4 漂移','warn'],
 ['matched',{sample_planned:'4',sample_total:'4',sample_success:'4',google_region:'JP',region_drift_detected:'true'},'AGY 4/4 漂移','warn'],
 ['region_blocked',{sample_planned:'8',sample_total:'8',sample_success:'0',google_region:'CN'},'AGY 0/8 送中','warn'],
 ['matched',{sample_planned:'1',google_region:'JP'},'AGY 可用 JP','good'],
 ['region_blocked',{sample_planned:'1',google_region:'CN'},'AGY 送中','warn'],
])('uses high signal workbench chips for %s', (outcome,meta,label,tone)=>{
 const a=makeAttempt('chip',outcome,meta)
 const group=unlockGroupDetailFor({id:'ai',name:'AI',ids:['antigravity']},catalog,()=>a)
 const item=group.attemptedItems[0]!
 expect(item.shortName+' '+item.shortStatus).toBe(label)
 expect(item.tone).toBe(tone)
})

it.each([
 {sample_success:'1',sample_total:'0',sample_planned:'8'},
 {sample_success:'3',sample_total:'2',sample_planned:'8'},
 {sample_success:'3',sample_records:JSON.stringify(samples),sample_planned:'8'},
 {sample_success:'1',sample_total:'2',drift_samples_completed:'3',sample_planned:'8'},
 {sample_success:'1',sample_total:'2',sample_planned:'0'},
 {sample_success:'1',sample_total:'4',sample_planned:'2'},
 {sample_success:'1',sample_total:'2',sample_planned:'4',drift_samples_planned:'8'},
 {sample_success:'1',sample_records:JSON.stringify([samples[0],null]),sample_planned:'8'},
])('does not join contradictory counts in shared evidence or the short result',meta=>{
 const a=makeAttempt('conflict','flapping',meta)
 const summary=serviceDriftSummary(a)!
 expect(summary.business).toContain('业务结论摇摆')
 expect(summary.business).toContain('采样计数不一致')
 for(const label of [summary.business,unlockResult(a).reason,unlockShortStatus(unlockResult(a),a)]){
  expect(label).not.toMatch(/\d+\s*\/\s*\d+/)
 }
})

it('shows saved sample positions without making their count the plan',()=>{
 const a=makeAttempt('unknown-plan','flapping',{sample_success:'1',sample_records:JSON.stringify(samples)})
 const wrapper=mount(ServiceSamplingEvidence,{props:{attempt:a}})
 try{
  expect(wrapper.text()).toContain('1/2 次通过')
  expect(wrapper.text()).toContain('实际采样 2 次')
  expect(wrapper.text()).not.toContain('实际采样 2/2')
  expect(wrapper.get('.sample-strip-detail').text()).toContain('第 2 次 · 地区受限')
 }finally{wrapper.unmount()}
})

it('does not use a Cloudflare-only country to describe a Google result',()=>{
 const a=makeAttempt('no-google','matched',{country_code:'CN',cf_country:'CN',sample_planned:'1'})
 const result=unlockResult(a)
 expect(result.region).toBe('')
 expect(unlockShortStatus(result,a)).toBe('可用')
 expect(serviceDriftSummary(a)?.observation).toContain('不代表 Google')
})

it('uses the latest exit-probe record, without aggregating IPs across services or using older results',()=>{
 const old={...makeAttempt('older','profiled',details),service_id:'cloudflare_trace'}
 const freshAttempt=makeAttempt('latest','profiled',{sample_planned:'1',ip_drift_detected:'unknown'})
 const fresh={...freshAttempt,service_id:'cloudflare_trace',result:{...freshAttempt.result!,finished_at:'2026-11-20T09:01:00Z'}}
 expect(exitLanding(node,[old]).ipDriftLabel).toBe('IP 漂移 (2)')
 expect(exitLanding(node,[old,fresh]).ipDriftLabel).toBe('')
 expect(exitLanding(node,[makeAttempt('ag','flapping',details)]).ipDriftLabel).toBe('')
})

it('lets exit history show an older source round without relabeling it as current',async()=>{
 const old={...makeAttempt('old-exit','profiled',{sample_planned:'1',ip:'203.0.113.9'}),service_id:'cloudflare_trace'}
 const latest={...old,attempt_id:'latest-exit',result:{...old.result!,finished_at:'2026-11-20T09:01:00Z',details:{
  sample_planned:'4',sample_total:'1',sample_success:'1',ip:'203.0.113.8',sample_records:JSON.stringify([{index:1,outcome:'profiled',status:'passed',ip:'203.0.113.8',region:'JP'}])
 }}}
 const wrapper=mount(NodeExitSummary,{props:{attempts:[latest,old],nodeScope:'fixture',compact:true}})
 try{
  const row=wrapper.get('.exit-sampling-row')
  expect(row.text()).toContain('历次记录')
  expect(row.findAll('.sample-chip')).toHaveLength(4)
  await row.findAll('.recorded-mark')[0]!.trigger('click')
  expect(row.text()).toContain('单次 · 未查漂移')
  expect(row.find('.sample-chip').exists()).toBe(false)
  await row.get('.text-button').trigger('click')
  expect(row.findAll('.sample-chip')).toHaveLength(4)
 }finally{wrapper.unmount()}
})

it('selects actual sample evidence and history separately, and clears the selected history on scope change',async()=>{
 const w=createWorkspace()
 w.catalog.value=catalog
 const latest=makeAttempt('latest','flapping',details),old=makeAttempt('old','matched',{sample_planned:'1',google_region:'US'})
 const otherNode={...node,node_key:'node-b',node_identity_key:'identity-b'}
 const other=makeAttempt('other','matched',{sample_planned:'1',google_region:'DE'},otherNode)
 const home={qualityData:ref({}),shownService:(n:NodeOption)=>n.node_key===node.node_key?latest:other,servicePoints:(n:NodeOption)=>n.node_key===node.node_key?[point(old),point(latest)]:[point(other)],showService:vi.fn(),showServiceEvidence:vi.fn()}
 const wrapper=mount(UnlockInspector,{props:{node},global:{provide:{[workspaceKey as symbol]:w,[homeModelKey as symbol]:home}}})
 try{
  expect(wrapper.text()).toContain('历次记录')
  expect(wrapper.text()).not.toContain('1/0 次通过')
  expect(wrapper.text()).toContain('本次逐次采样（第 1–8 次）')
  expect(wrapper.get('.sample-strip-detail').text()).toContain('Google 判定 CN')
  expect(wrapper.get('.sample-strip-detail').text()).toContain('CF 观察 SG (SIN) 203.0.113.21（不代表 Google）')
  await wrapper.get('button.sample-chip.passed').trigger('click')
  expect(wrapper.get('.sample-strip-detail').text()).toContain('Google 响应 420ms')
  await wrapper.findAll('.recorded-mark')[0]!.trigger('click')
  expect(wrapper.text()).toContain('查看历史轮次 · 回到最新')
  expect(wrapper.text()).toContain('单次 · 未查漂移')
  expect(wrapper.find('.sample-strip-detail').exists()).toBe(false)
  await wrapper.get('.unlock-sampling button').trigger('click')
  expect(wrapper.get('.sample-strip-detail').text()).toContain('第 2 / 8 次')
  await wrapper.findAll('.recorded-mark')[0]!.trigger('click')
  await wrapper.setProps({node:otherNode})
  expect(wrapper.text()).not.toContain('查看历史轮次')
  expect(wrapper.text()).not.toContain('Google 判定 US')
  expect(wrapper.text()).toContain('Google 判定 DE')
 }finally{wrapper.unmount();w.dispose()}
})

it('keeps saved service rounds available when the current region rules skip new tests',async()=>{
 const w=createWorkspace()
 w.catalog.value=catalog
 w.settings.value={preferred_browser:'',monitor_retention_policy:'default',monitor_retention_custom_days:30,skip_by_applicable_regions:true,unlock_service_regions:{antigravity:['!JP']}}
 const latest=makeAttempt('latest','flapping',details),old=makeAttempt('old','matched',{sample_planned:'1',google_region:'US'})
 const home={qualityData:ref({}),shownService:()=>latest,servicePoints:()=>[point(old),point(latest)],showService:vi.fn(),showServiceEvidence:vi.fn()}
 const wrapper=mount(UnlockInspector,{props:{node},global:{provide:{[workspaceKey as symbol]:w,[homeModelKey as symbol]:home}}})
 try{
  expect(w.allowedUnlockServices(node,['antigravity'])).toEqual([])
  expect(wrapper.text()).toContain('已排除此地区，不检测')
  expect(wrapper.get('.sample-strip-detail').text()).toContain('Google 判定 CN')
  await wrapper.findAll('.recorded-mark')[0]!.trigger('click')
  expect(wrapper.text()).toContain('Google 判定 US')
  expect(wrapper.text()).toContain('已排除此地区，不检测')
  expect(home.showService).not.toHaveBeenCalled()
 }finally{wrapper.unmount();w.dispose()}
})

it('keeps legacy history summaries without inventing sample rows, and can inspect a new round',async()=>{
 const history=makeAttempt('old','flapping',{sample_planned:'8',sample_total:'8',sample_success:'1',sample_failure:'7',blocked_regions:'CN',drift_summary:'合成旧摘要',sample_semantics_version:'2'})
 const wrapper=mount(MeasurementResults,{props:{point:point(history),project:'service'}})
 try{
  expect(wrapper.text()).toContain('旧记录未保存逐次明细，以下为汇总结果')
  expect(wrapper.text()).toContain('合成旧摘要')
  expect(wrapper.findAll('.sample-chip')).toHaveLength(0)
  await wrapper.setProps({point:point(makeAttempt('new','flapping',details))})
  expect(wrapper.findAll('.sample-chip')).toHaveLength(8)
  expect(wrapper.text()).toContain('实际采样 2/8 次')
  expect(wrapper.text()).toContain('地区漂移')
 }finally{wrapper.unmount()}
})

it('shows saved samples and only makes executed samples interactive in the global card',()=>{
 activeChartTip.value={kind:'unlock-detail',title:'Fixture',x:160,y:200,below:false,groups:[{name:'AI',ratio:'待确认',items:[{
  name:'Google Antigravity',label:'业务结论摇摆',tone:'warn',serviceId:'antigravity',sampling:serviceDriftSummary(makeAttempt('hover','flapping',details))
 }]}]}
 const wrapper=mount(GlobalChartTip)
 try{
  const tip=document.body.querySelector('.cst-chart-tip')!
  expect(tip.textContent).toContain('1/2 次通过')
  expect(tip.textContent).toContain('地区漂移')
  expect(tip.querySelectorAll('span.sample-chip.unstarted')).toHaveLength(6)
  expect(tip.querySelectorAll('button.sample-chip')).toHaveLength(2)
  expect(tip.querySelector('.sample-strip-detail')?.textContent).toContain('Google 地区接口拒绝')
 }finally{wrapper.unmount();hideChartTip()}
})
