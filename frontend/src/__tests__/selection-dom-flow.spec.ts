import type {NodeScope} from '../domain'
import {afterEach,beforeEach,describe,expect,it,onTestFinished,vi} from 'vitest'
import {DOMWrapper,flushPromises,mount,type VueWrapper} from '@vue/test-utils'
import HomeView from '../components/HomeView.vue'
import {createWorkspace,workspaceKey} from '../workspace'
import {api} from '../api'
import {key,type Attempt,type LatencyTest,type MonitorSample,type NodeOption,type Plan} from '../domain'
import {attemptEvidence} from '../readingEvidence'
import {oldService} from './fixtures/quality-evidence'
import {nodeDisplayName} from '../nodePresentation'
import {activeChartTip,hideChartTip} from '../chartTip'
import GlobalChartTip from '../components/GlobalChartTip.vue'

vi.hoisted(()=>{const items=new Map<string,string>();Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:(k:string)=>items.get(k)||null,setItem:(k:string,v:string)=>items.set(k,v),clear:()=>items.clear()}})})
vi.mock('../api',async importOriginal=>{const actual=await importOriginal<typeof import('../api')>();return {...actual,api:{...actual.api,observationScope:vi.fn(async(nodes:NodeScope[])=>nodes),latencyHistoryScopes:vi.fn(async()=>[]),batches:vi.fn(async()=>[]),revisions:vi.fn(async()=>[]),refreshJobs:vi.fn(async()=>[]),latencyHistory:vi.fn(async()=>({tests:[],has_more:false,complete:true})),measurementRounds:vi.fn(async()=>[]),createRound:vi.fn(async()=>undefined),finishRound:vi.fn(async()=>undefined),latencySummaries:vi.fn(async(nodes:NodeOption[])=>nodes.map(()=>({tests:[],complete:true,has_more:false}))),attemptHistory:vi.fn(async()=>({attempts:[],complete:true,has_more:false})),monitorSamples:vi.fn(async()=>({items:[],has_more:false,next_cursor:''})),startLatency:vi.fn(),startAttempt:vi.fn(),createJob:vi.fn()}}})
vi.mock('../usageDaily',async importOriginal=>({...await importOriginal<typeof import('../usageDaily')>(),accountDailyUsage:vi.fn(async()=>({account:undefined,report:undefined,days:[]}))}))

const a:NodeOption={profile_id:'sub-a-one',node_key:'shared-key',node_identity_key:'identity-a',config_revision_key:'revision-a',profile_name:'Airport A / One',display_name:'Node A One',type:'trojan',country_code:'HK',country_flag:''}
const aTwo:NodeOption={...a,profile_id:'sub-a-two',node_key:'node-two',node_identity_key:'identity-a-two',config_revision_key:'revision-a-two',profile_name:'Airport A / Two',display_name:'Node A Two',country_code:'JP'}
const b:NodeOption={...a,profile_id:'sub-b',node_identity_key:'identity-b',config_revision_key:'revision-b',profile_name:'Airport B',display_name:'Node B',country_code:'US'}
let wrapper:VueWrapper|undefined,w:ReturnType<typeof createWorkspace>|undefined

function attach(nodes:NodeOption[]=[a,aTwo,b],selected:string[]=[]){
  w=createWorkspace();w.project.value='latency';w.airports.value=[{id:'airport-a',name:'Airport A',node_count:2,has_cache:true,url_display:'',subscriptions:['sub-a-one','sub-a-two'].map((id,i)=>({id,airport_id:'airport-a',name:i?'Two':'One',url_display:'',url_configured:true,node_count:1,has_cache:true}))},{id:'airport-b',name:'Airport B',node_count:1,has_cache:true,url_display:'',subscriptions:[{id:'sub-b',airport_id:'airport-b',name:'Default',url_display:'',url_configured:true,node_count:1,has_cache:true}]}]
  w.nodes.value=nodes;w.selectedAirportIds.value=selected;w.catalog.value=[{service_id:'netflix_unlock',name:'Netflix',category:'Video',description:'',result_kind:'unlock',success_criterion:'',timeout_seconds:15}];w.serviceIds.value=['netflix_unlock']
  wrapper=mount(HomeView,{attachTo:document.body,global:{provide:{[workspaceKey as symbol]:w}}});return {w,wrapper}
}
async function button(container:Pick<DOMWrapper<Element>,'findAll'>|VueWrapper,selector:string,label:string){const found=container.findAll(selector).find(b=>b.text()===label);expect(found,`button ${label}`).toBeDefined();await found!.trigger('click')}
function dialog(){return new DOMWrapper(document.querySelector('dialog')!)}
function airportInput(name:string){const label=Array.from(document.querySelectorAll('.airport-pick-list label')).find(e=>e.querySelector('strong')?.textContent===name)!;return new DOMWrapper(label.querySelector('input')!)}
function nodeInput(view:VueWrapper,name:string){return view.get(`.hd-tr input[aria-label="选择 ${name}"]`)}
const rows='.hd-tr:not(.hd-th)'
function cells(view:VueWrapper){return view.findAll(`${rows} .hd-num:not(.hd-history-cell), ${rows} .response-stop strong`).map(m=>m.text())}

beforeEach(()=>{window.localStorage.clear();window.sessionStorage.clear();vi.clearAllMocks();HTMLDialogElement.prototype.showModal=vi.fn();HTMLDialogElement.prototype.close=vi.fn();vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new Error('Unexpected network request in isolated DOM selection test')))})
afterEach(()=>{expect(vi.mocked(fetch).mock.calls.filter(([url,options])=>!((String(url)==='/api/clash/node-status'&&options?.method==='POST')||(String(url)==='/api/clash/usage'&&options?.method==='GET')))).toEqual([]);wrapper?.unmount();w?.dispose();wrapper=undefined;w=undefined;document.body.innerHTML='';vi.unstubAllGlobals()})

describe('node selection through DOM controls',()=>{
  it.each(['combined','service'] as const)('keeps %s unlock details open during pointer transfer and reveals saved sample reasons',async project=>{
    const {w,wrapper}=attach([a],['airport-a'])
    const finished_at=new Date().toISOString()
    const reason='Google 模型请求未得到回复'
    const attempt:Attempt={...a,service_id:'antigravity',attempt_id:'unknown-samples',request_id:'probe',requested_at:finished_at,execution_state:'failed',persistence_state:'saved',rule:{target_url:'https://fixture.invalid',service_id:'antigravity'},result:{outcome:'transport_error',error_message:reason,finished_at,bytes_read:0,details:{sample_planned:'4',sample_total:'4',sample_success:'0',sample_records:JSON.stringify([{index:1,outcome:'transport_error',status:'failed',reason:'第一个样本已记录连接失败'},{index:2,outcome:'timed_out',status:'failed',reason:'第二个样本已记录超时'}])}}}
    w.catalog.value=[{service_id:'antigravity',name:'Google Antigravity',category:'AI',description:'',result_kind:'model',success_criterion:'',timeout_seconds:30}]
    w.displayServiceIds.value=['antigravity'];w.project.value=project
    await flushPromises()
    w.services.value[key(a)]=[attempt]
    await flushPromises()
    const tipView=mount(GlobalChartTip)
    if(project==='combined')await button(wrapper,'.density-switch button','详细')
    const trigger=wrapper.get(project==='combined'?'.hd-ov-svc-chip':'.hd-svc-item')
    const tip=()=>document.querySelector<HTMLElement>('.tip-unlock-detail')
    vi.useFakeTimers()
    try{
      await trigger.trigger('mouseenter')
      expect(tip()?.textContent).toContain('无法判断')
      const panel=new DOMWrapper(tip()!)
      await trigger.trigger('mouseleave',{relatedTarget:document.body})
      expect(tip()).not.toBeNull()
      await panel.trigger('mouseenter')
      await vi.advanceTimersByTimeAsync(300)
      expect(tip()?.textContent).toContain(reason)
      await panel.findAll('button.sample-chip')[1]!.trigger('mouseenter')
      expect(panel.get('.sample-strip-detail').text()).toContain('第二个样本已记录超时')
      expect(panel.get('.sample-strip-detail').text()).not.toContain('第一个样本')
      await panel.trigger('mouseleave',{relatedTarget:document.body})
      await vi.advanceTimersByTimeAsync(300)
      expect(tip()).toBeNull()
      ;(trigger.element as HTMLElement).focus()
      await flushPromises()
      await trigger.trigger('keydown',{key:'ArrowDown'})
      expect(document.activeElement).toBe(tip()?.querySelector('button'))
      // Pointer transfer must not dismiss evidence while its sample has focus.
      const focusedSample=document.activeElement
      const focusedPanel=new DOMWrapper(tip()!)
      await focusedPanel.trigger('mouseenter')
      await focusedPanel.trigger('mouseleave',{relatedTarget:document.body})
      await vi.advanceTimersByTimeAsync(300)
      expect(tip()).not.toBeNull()
      expect(document.activeElement).toBe(focusedSample)
      ;(focusedSample as HTMLElement).blur()
      await vi.advanceTimersByTimeAsync(300)
      expect(tip()).toBeNull()
      ;(trigger.element as HTMLElement).focus()
      await flushPromises()
      await trigger.trigger('keydown',{key:'ArrowDown'})
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
      await flushPromises()
      expect(tip()).toBeNull()
      expect(document.activeElement).toBe(trigger.element)
      await trigger.trigger('mouseenter')
      expect(tip()).not.toBeNull()
      w.search.value='no matching node'
      await flushPromises()
      expect(trigger.element.isConnected).toBe(false)
      expect(tip()).toBeNull()
      expect(api.startAttempt).not.toHaveBeenCalled()
    }finally{vi.useRealTimers();hideChartTip();tipView.unmount()}
  })

  it('reveals a recommended node from another airport in all airports filtered to its region',async()=>{
    const duplicate={...b,profile_id:'sub-a-one',node_key:'other-node',node_identity_key:'other-identity',country_code:'US'}
    const {w,wrapper}=attach([a,aTwo,b,duplicate],['airport-a'])
    w.airportFilter.value='airport-a';w.search.value='Node A';w.region.value='JP'
    w.selectedKeys.value=[key(a)]
    await flushPromises()
    w.viewRequest.value={...b,revealRegion:true};await flushPromises()
    expect(w.airportFilter.value).toBe('all')
    expect(w.region.value).toBe('US')
    expect(wrapper.findAll(`${rows} .hd-node-open`)).toHaveLength(2)
    expect(wrapper.get('.hd-tr.focus').attributes('data-node-key')).toBe(key(b))
    expect(w.inspectNode.value).toBeNull()
    expect(w.selectedKeys.value).toEqual([key(a)])
  })

  it('opens the exact archived service in B while preserving the working scope and sharing the display density',async()=>{
    const {w,wrapper}=attach([a,b],['airport-a'])
    w.search.value='Node A';w.selectedKeys.value=[key(a)]
    const old={...b,config_revision_key:'archived'}
    const attempt={...oldService,...old,service_id:'gemini',attempt_id:'original',round_id:undefined}
    const evidence=attemptEvidence(old,'service',attempt)
    const hours=w.hours.value
    await flushPromises()
    w.detailedReading.value=true
    w.viewRequest.value={...old,evidence}
    await flushPromises()
    expect(wrapper.get('.hd-inspector').attributes('data-project')).toBe('service')
    expect(wrapper.get('[aria-label="选择业务整轮 B"]').element).toHaveProperty('value','attempt:original')
    expect(wrapper.get('[aria-label="单项历史记录"]').element).toHaveProperty('value','original')
    expect(wrapper.get('.hd-ins-actions .primary').attributes('disabled')).toBeDefined()
    expect(wrapper.get('.density-switch button[aria-pressed=true]').text()).toBe('详细')
    await button(wrapper,'.density-switch button','紧凑')
    expect(w.detailedReading.value).toBe(false)
    await button(wrapper,'.attempt-evidence button','查看原始记录')
    expect(w.inspectNode.value?.historyEvidence).toMatchObject({attemptId:'original',node:{config_revision_key:'archived'}})
    expect([w.project.value,w.hours.value,w.search.value]).toEqual(['latency',hours,'Node A'])
    expect(w.selectedAirportIds.value).toEqual(['airport-a']);expect(w.selectedKeys.value).toEqual([key(a)])
    expect(api.startAttempt).not.toHaveBeenCalled()
  })

  it('keeps reading outside the airport scope without adding an invisible selection or expanding that scope',async()=>{
    const {w,wrapper}=attach([a,aTwo,b],['airport-a','airport-b']);await flushPromises()
    await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
    w.setAirports(['airport-b']);await flushPromises()
    expect(wrapper.get('.hd-inspector h2').text()).toBe(nodeDisplayName(a))
    expect(wrapper.get('input[aria-label="选择这个节点"]').attributes('disabled')).toBeDefined()
    await wrapper.get('input[aria-label="选择这个节点"]').trigger('change');await flushPromises()
    expect(w.selectedKeys.value).toEqual([]);expect(w.selectedAirportIds.value).toEqual(['airport-b'])
    await wrapper.get('.hd-ins-actions .primary').trigger('click');await flushPromises()
    expect(w.plan.value?.nodes).toEqual([a]);expect(w.selectedAirportIds.value).toEqual(['airport-b'])
    expect(api.startLatency).not.toHaveBeenCalled();expect(api.startAttempt).not.toHaveBeenCalled()
  })

  it('selects nodes while reading, compares that selection, and configures only the explicitly viewed node',async()=>{
    vi.stubGlobal('matchMedia',vi.fn(()=>({matches:true,addEventListener:vi.fn(),removeEventListener:vi.fn()})))
    const {w,wrapper}=attach([a,aTwo,b],['airport-a','airport-b']);await flushPromises()
    ;(wrapper.get('.hd-node-open').element as HTMLElement).focus()
    await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
    await dialog().get('input[aria-label="选择这个节点"]').setValue(true)
    await dialog().get('button[aria-label="查看下一条节点"]').trigger('click');await flushPromises()
    await dialog().get('input[aria-label="选择这个节点"]').setValue(true);await flushPromises()
    expect(w.selectedKeys.value).toEqual([key(a),key(aTwo)])
    await button(dialog(),'.hd-reader-nav button','比较已选 2');await flushPromises()
    expect(dialog().find('.hd-compare').exists()).toBe(true)
    expect(dialog().get('.modal-header h2').text()).toBe('比较所选节点')
    await dialog().get('.modal-header button[aria-label="关闭"]').trigger('click');await flushPromises()
    expect(dialog().get('.hd-inspector h2').text()).toBe(nodeDisplayName(aTwo))
    expect(wrapper.get('.hd-tr.focus .hd-node-open').text()).toBe(nodeDisplayName(aTwo))
    expect(dialog().get('input[aria-label="选择这个节点"]').element).toHaveProperty('checked',true)
    await dialog().get('.hd-ins-actions .primary').trigger('click');await flushPromises()
    expect(w.plan.value?.nodes).toEqual([aTwo]);expect(w.selectedKeys.value).toEqual([key(a),key(aTwo)])
    expect(api.startLatency).not.toHaveBeenCalled();expect(api.startAttempt).not.toHaveBeenCalled()
  })

  it('opens exit details from cached entry data and resolves only after an explicit action',async()=>{
    const entries=vi.spyOn(api,'entries').mockResolvedValue({nodes:[]});onTestFinished(()=>entries.mockRestore())
    const {wrapper}=attach([a],['airport-a']);await flushPromises()
    await button(wrapper,'.hd-seg button','出口与信誉');await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
    expect(entries).toHaveBeenCalled();expect(entries.mock.calls.every(([,refresh])=>refresh===false)).toBe(true)
    expect(wrapper.get('.hd-entry-read').text()).toContain('入口尚未解析')
    await wrapper.get('.hd-entry-read button').trigger('click');await flushPromises()
    expect(entries).toHaveBeenLastCalledWith([a],true)
    expect(api.startLatency).not.toHaveBeenCalled();expect(api.startAttempt).not.toHaveBeenCalled()
  })

  it('keeps the open node identity when filters hide it or its current configuration changes',async()=>{
    vi.stubGlobal('matchMedia',vi.fn(()=>({matches:true,addEventListener:vi.fn(),removeEventListener:vi.fn()})))
    const {w,wrapper}=attach([a,aTwo,b],['airport-a','airport-b']);w.selectedKeys.value=[key(a)];await flushPromises()
    await wrapper.findAll('.hd-node-open').find(button=>button.text()===nodeDisplayName(b))!.trigger('click');await flushPromises()
    w.search.value='Node A One';await flushPromises()
    expect(dialog().get('.hd-inspector h2').text()).toBe(nodeDisplayName(b))
    expect(dialog().text()).toContain('当前筛选之外')
    w.nodes.value=[a,aTwo,{...b,node_key:'replacement-key',display_name:'Changed B'}];await flushPromises()
    expect(dialog().get('.hd-inspector h2').text()).toBe(nodeDisplayName(b))
    expect(dialog().text()).toContain('配置已变化')
    expect(dialog().get('.hd-ins-actions .primary').attributes('disabled')).toBeDefined()
    expect(w.selectedKeys.value).toEqual([key(a)])
    expect(w.plan.value).toBeNull();expect(api.startLatency).not.toHaveBeenCalled();expect(api.startAttempt).not.toHaveBeenCalled()
  })

  it('restores the exact row on Escape after navigating the inline reader and lets an open dialog close first',async()=>{
    const {wrapper}=attach([a,aTwo],['airport-a']);await flushPromises()
    const first=wrapper.get('.hd-node-open')
    await first.trigger('click');await flushPromises()
    await wrapper.get('button[aria-label="查看下一条节点"]').trigger('click');await flushPromises()
    await wrapper.get('button[aria-label="查看上一条节点"]').trigger('click');await flushPromises()
    const nested=document.createElement('dialog');nested.open=true;document.body.append(nested)
    nested.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
    expect(wrapper.find('.hd-inspector').exists()).toBe(true)
    nested.remove()
    document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))
    await flushPromises()
    expect(wrapper.find('.hd-inspector').exists()).toBe(false)
    expect(document.activeElement).toBe(first.element)
  })

  it('reads adjacent nodes across pages in the opening order without changing the selected detection scope',async()=>{
    vi.stubGlobal('matchMedia',vi.fn(()=>({matches:true,addEventListener:vi.fn(),removeEventListener:vi.fn()})))
    window.localStorage.setItem('speedtest-page-size','10')
    const nodes=Array.from({length:11},(_,i)=>({...a,node_key:'node-'+i,node_identity_key:'identity-'+i,display_name:'Node '+String(i+1).padStart(2,'0')}))
    const {w,wrapper}=attach(nodes,['airport-a']);w.selectedKeys.value=[key(nodes[0]!)];await flushPromises()
    await wrapper.findAll('.hd-node-open').at(-1)!.trigger('click');await flushPromises()
    expect(dialog().get('.hd-inspector h2').text()).toBe(nodeDisplayName(nodes[9]!))
    w.nodes.value=[{...nodes[0]!,node_key:'new',node_identity_key:'new',display_name:'Node 00'},...nodes];await flushPromises()
    await dialog().get('button[aria-label="查看下一条节点"]').trigger('click');await flushPromises()
    expect(dialog().get('.hd-inspector h2').text()).toBe(nodeDisplayName(nodes[10]!))
    expect(dialog().get('.hd-reader-nav').text()).toContain('11 / 11')
    expect(dialog().get('button[aria-label="查看下一条节点"]').attributes('disabled')).toBeDefined()
    await dialog().get('button[aria-label="查看上一条节点"]').trigger('click');await flushPromises()
    expect(dialog().get('.hd-inspector h2').text()).toBe(nodeDisplayName(nodes[9]!))
    expect(w.selectedKeys.value).toEqual([key(nodes[0]!)])
    expect(w.plan.value).toBeNull();expect(api.startLatency).not.toHaveBeenCalled();expect(api.startAttempt).not.toHaveBeenCalled()
    await dialog().get('.modal-header button[aria-label="关闭"]').trigger('click');await flushPromises()
    expect((document.activeElement as HTMLElement).getAttribute('aria-label')).toContain('查看 '+nodeDisplayName(nodes[9]!))
  })

  it('browses rows with arrow keys without opening a sheet or changing the selected detection scope',async()=>{
    vi.stubGlobal('matchMedia',vi.fn(()=>({matches:true,addEventListener:vi.fn(),removeEventListener:vi.fn()})))
    const {w,wrapper}=attach([a,aTwo,b],['airport-a','airport-b']);w.selectedKeys.value=[key(b)];await flushPromises()
    const first=wrapper.findAll('.hd-node-open')[0]!,second=wrapper.findAll('.hd-node-open')[1]!
    ;(first.element as HTMLElement).focus();await first.trigger('keydown',{key:'ArrowDown'});await flushPromises()
    expect(document.querySelector('dialog')).toBeNull()
    expect(document.activeElement).toBe(second.element)
    expect(w.selectedKeys.value).toEqual([key(b)])
    expect(w.plan.value).toBeNull();expect(api.startLatency).not.toHaveBeenCalled();expect(api.startAttempt).not.toHaveBeenCalled()
    await second.trigger('click');await flushPromises()
    expect(document.querySelector('dialog')?.textContent).toContain(aTwo.display_name)
  })

  it('leaves selection inputs to their native keys and keeps row browsing within the current page',async()=>{
    const {w,wrapper}=attach([a,aTwo,b],['airport-a','airport-b']);await flushPromises()
    const check=wrapper.get('.hd-tr:not(.hd-th) input[type=checkbox]')
    ;(check.element as HTMLElement).focus();await check.trigger('keydown',{key:'ArrowDown'});await flushPromises()
    expect(wrapper.find('.hd-inspector').exists()).toBe(false)
    expect(document.activeElement).toBe(check.element)
    const first=wrapper.findAll('.hd-node-open')[0]!,last=wrapper.findAll('.hd-node-open').at(-1)!
    ;(first.element as HTMLElement).focus();await first.trigger('keydown',{key:'End'});await flushPromises()
    expect(document.activeElement).toBe(last.element)
    await last.trigger('keydown',{key:'Home'});await flushPromises()
    expect(document.activeElement).toBe(first.element)
    expect(w.selectedKeys.value).toEqual([])
  })

  it('opens the Clash active node after clearing the workbench scope and keeps unqueried exit compact',async()=>{
    const usage=vi.spyOn(api,'clashUsage').mockResolvedValue([{name:b.display_name,bytes:100,chains:['AI','Airport B']}])
    const {w,wrapper}=attach([a,aTwo,b],['airport-a']);w.search.value='missing';w.region.value='JP';w.airportFilter.value='airport-a';w.subscription.value='sub-a-one';w.project.value='combined'
    await flushPromises();await wrapper.get('button.hd-clash-usage').trigger('click');await flushPromises()
    expect([w.search.value,w.region.value,w.airportFilter.value,w.subscription.value]).toEqual(['','all','all','all'])
    expect(wrapper.get('.hd-inspector h2').text()).toContain(b.display_name)
    expect(wrapper.get('.exit-unqueried').text()).toBe('出口与信誉：未查询 查询')
    expect(wrapper.find('.exit-ipkind').exists()).toBe(false);expect(wrapper.find('.landing-sources').exists()).toBe(false)
    w.services.value[key(b)]=[{...b,attempt_id:'purity',service_id:'ippure_ip_quality',persistence_state:'saved',execution_state:'completed',rule:{service_id:'ippure_ip_quality'},result:{outcome:'profiled',finished_at:'2026-10-24T10:00:00Z',details:{risk_score:'18',risk_scale_max:'100',risk_direction:'lower_is_better',ip_type:'机房 IDC',origin_type:'原生 IP',country_code:'SG'}}} as never]
    await flushPromises();expect(wrapper.get('.exit-purity').text()).toContain('纯净度 82 · 机房 IP · 原生 SG')
    await wrapper.findAll('[role="columnheader"] button').find(button=>button.text().startsWith('出口画像'))!.trigger('click');await flushPromises()
    expect(wrapper.findAll('.hd-tr:not(.hd-th) .hd-node')[0]!.text()).toContain(b.display_name)
    expect(api.startLatency).not.toHaveBeenCalled();expect(api.startAttempt).not.toHaveBeenCalled();usage.mockRestore()
  })
  it('retains stopped monitor history in metrics, bars and node trends without mixing sites or revisions',async()=>{
    const sample:MonitorSample={...a,sample_id:'monitor-ok',run_id:'run-ok',display_name_snapshot:a.display_name,timestamp:'2026-10-03T06:30:00Z',probe_type:'rtt',target:'https://cp.cloudflare.com/generate_204',success:true,latency:80000000,ttfb:0,sampling_tier:'regular'}
    vi.mocked(api.monitorSamples).mockImplementation(async q=>({items:q.node_identity_key==='identity-a'&&q.config_revision_key==='revision-a'?[{...sample,sample_id:'monitor-fail',run_id:'run-fail',timestamp:'2026-10-03T06:35:00Z',success:false,error_class:'timeout'},sample]:[],has_more:false,next_cursor:''}))
    const {w,wrapper}=attach([a],['airport-a']);w.displayTargets.value=['cloudflare','google'];await flushPromises()
    expect(w.jobs.value).toEqual([])
    expect(api.monitorSamples).toHaveBeenCalledWith(expect.objectContaining({profile_id:'sub-a-one',node_identity_key:'identity-a',config_revision_key:'revision-a',probe_type:'rtt',target:undefined,limit:480}))
    await button(wrapper,'.density-switch button','详细');expect(cells(wrapper)).toEqual(['—','超时','未测'])
    expect(wrapper.find('.latency-combined').exists()).toBe(false)
    await wrapper.get('.hd-node').trigger('click');await flushPromises()
    expect(wrapper.findAll('.hd-latency .health-cell')).toHaveLength(0)
    expect(wrapper.find('.latency-spark').exists()).toBe(false)
    expect(wrapper.get('.latency-combined').attributes('aria-label')).toContain('本轮实际采样')
    expect(wrapper.findAll('.latency-combined .failed')).toHaveLength(1)
    w.latency.value={[key(a)]:[{...a,attempt_id:'new-manual',node_type:'trojan',requested_at:'2026-10-03T07:00:00Z',finished_at:'2026-10-03T07:00:01Z',status:'completed',latency_ms:55,total_samples:1,success_samples:1,failure_samples:0,persistence_state:'saved',samples:[{seq:1,target:'https://speed.cloudflare.com/__down?bytes=1',timestamp:'2026-10-03T07:00:01Z',latency_ms:55,success:true}]}]}
    await flushPromises();expect(cells(wrapper)).toEqual(['—','55 ms','未测'])
    w.nodes.value=[{...a,config_revision_key:'revision-new'}];await flushPromises()
    expect(api.monitorSamples).toHaveBeenLastCalledWith(expect.objectContaining({config_revision_key:'revision-new'}))
    expect(cells(wrapper)).toEqual(['—','未测','未测'])
    expect(wrapper.findAll('.health-cell.has-record')).toHaveLength(0)
  })
  it('pins A, B and independent station evidence without changing latest or task scope',async()=>{
    const {w,wrapper}=attach([a],['airport-a']);w.displayTargets.value=['cloudflare','google'];await flushPromises()
    const at='2026-11-19T01:10:00Z',cloudflare='https://speed.cloudflare.com/__down?bytes=1',google='https://www.gstatic.com/generate_204'
    const latency:LatencyTest={...a,node_type:a.type,attempt_id:'saved-test',requested_at:at,finished_at:at,latency_ms:70,status:'completed',total_samples:4,success_samples:3,failure_samples:1,persistence_state:'saved',samples:[
      {seq:2,target:cloudflare,timestamp:at,latency_ms:0,success:false,error:'timeout'},
      {seq:1,target:cloudflare,timestamp:at,latency_ms:70,success:true},
      {seq:3,target:google,timestamp:at,latency_ms:100,success:true},
      {seq:4,target:google,timestamp:at,latency_ms:35,success:true},
    ]}
    const earlier='2026-11-19T00:50:00Z',single='2026-11-19T00:30:00Z'
    const replayRound=(id:string,time:string,readings:[string,number][])=>{
      const samples=readings.map(([target,latency_ms],index)=>({seq:index+1,target,latency_ms,timestamp:time,success:true}))
      const test={...latency,attempt_id:id+'-test',requested_at:time,finished_at:time,total_samples:samples.length,success_samples:samples.length,failure_samples:0,samples}
      return {round_id:id,trigger_type:'manual' as const,state:'finished',started_at:time,items:[
        {...a,request_id:id,project:'latency' as const,execution_state:'completed',persistence_state:'saved',latency:test},
      ]}
    }
    w.measurementRounds.value[key(a)]=[replayRound('cloudflare-only',single,[[cloudflare,19]]),replayRound('older',earlier,[[cloudflare,22],[google,32]]),{round_id:'saved-round',trigger_type:'manual',state:'finished',started_at:at,items:[
      {...a,request_id:'req',project:'latency',execution_state:'completed',persistence_state:'saved',latency},
    ]}]
    await flushPromises()
    expect(wrapper.find('.response-stop').exists()).toBe(false)
    await button(wrapper,'.density-switch button','详细')
    const station=wrapper.findAll('.response-stop')
    const values=()=>wrapper.findAll('.response-stop strong').map(s=>s.text())
    expect(values()).toEqual(['70 ms','35 ms'])
    const whole=wrapper.findAll('.hd-round-history .response-history button')
    await whole[0].trigger('click');await flushPromises()
    const compare=wrapper.get('.latency-reading')
    expect(compare.get('.current-sites').text()).toContain('35 ms')
    expect(compare.get('tbody').text()).toContain('该轮未测')
    const bSelect=compare.get<HTMLSelectElement>('[aria-label="选择整轮 B"]')
    const bValue=bSelect.element.value
    expect(bValue).toContain('cloudflare-only')
    await station[1].findAll('.response-history button')[0].trigger('click');await flushPromises()
    expect(compare.get('.site-evidence').text()).toContain('32 ms')
    expect(bSelect.element.value).toBe(bValue)
    expect(values()).toEqual(['70 ms','35 ms'])
    await button(compare,'.site-evidence button','按此轮对照所有站点')
    expect(bSelect.element.value).toContain('older')
    expect(compare.get('tbody').text()).toContain('不可比')
    const aSelect=compare.get<HTMLSelectElement>('[aria-label="选择整轮 A"]')
    await aSelect.setValue(bValue)
    expect(compare.get('.current-sites').text()).toContain('35 ms')
    w.project.value='combined';w.search.value='outside the scope';await flushPromises()
    expect(wrapper.get('.hd-reader-notice').text()).toContain('筛选之外')
    expect(aSelect.element.value).toBe(bValue)
    expect(bSelect.element.value).toContain('older')
    expect(compare.get('.site-evidence').text()).toContain('32 ms')
    await button(compare,'.round-choices button','恢复 A 为最新')
    await button(compare,'.round-choices button','清除 B')
    expect(aSelect.element.value).toBe('')
    expect(bSelect.element.value).toBe('none')
    await button(compare,'.site-evidence button','清除单站观察')
    expect(compare.find('.site-evidence').exists()).toBe(false)
    expect(api.startLatency).not.toHaveBeenCalled()
    expect(api.createJob).not.toHaveBeenCalled()
  })
  it('shows stopped HTTP monitoring in service and combined views without claiming catalog checks passed',async()=>{
    const google:MonitorSample={...a,sample_id:'http-google-1',run_id:'http-run-1',display_name_snapshot:a.display_name,timestamp:'2026-10-03T06:30:00Z',probe_type:'service_google',target:'https://www.google.com/generate_204',success:true,latency:80000000,ttfb:0,sampling_tier:'regular'}
    const github:MonitorSample={...google,sample_id:'http-github-1',probe_type:'service_github',target:'https://api.github.com'}
    vi.mocked(api.monitorSamples).mockImplementation(async q=>({items:q.config_revision_key!=='revision-a'?[]:q.probe_type==='service_google'?[{...google,sample_id:'http-google-2',run_id:'http-run-2',timestamp:'2026-10-03T06:35:00Z',success:false,error_class:'timeout',error_detail:'network timeout'},google]:q.probe_type==='service_github'?[github]:[],has_more:false,next_cursor:''}))
    const {w,wrapper}=attach([a],['airport-a']);w.catalog.value=[{service_id:'google_204',name:'Google 204 连通性',category:'基础网络',description:'',result_kind:'connectivity',success_criterion:'exact 204',timeout_seconds:10}];w.displayServiceIds.value=['google_204'];w.project.value='service';await flushPromises()
    await wrapper.get('.hd-node').trigger('click');await flushPromises()
    expect(w.jobs.value).toEqual([])
    expect(wrapper.findAll('.hd-http .hd-site-value').map(m=>m.text())).toEqual(['失败','HTTP 可达'])
    expect(wrapper.findAll('.hd-svc-cell').map(m=>m.text())).toEqual(['未测','未测','—'])
    expect(wrapper.findAll('.health-cell.has-record')).toHaveLength(3)
    const googleBars=wrapper.get('.health-bars[aria-label="Google 基础 HTTP历史状态，悬停查看本轮数据"]')
    await googleBars.findAll('.has-record').at(-1)!.trigger('click');await flushPromises()
    expect(wrapper.get('.measurement-results').text()).toContain('network timeout')
    expect(wrapper.get('.measurement-results').text()).toContain('响应 2xx／3xx')
    expect(wrapper.get('.measurement-results').text()).not.toContain('没有匹配的结果')
    await button(wrapper,'.hd-ins-detail header button','看完整走势');await flushPromises()
    expect(wrapper.get('.inline-full-history').text()).toContain('持续监测 · Google 基础 HTTP')
    expect(wrapper.findAll('.overview-series circle')).toHaveLength(1)
    expect(wrapper.find('select[aria-label="走势对比服务"]').exists()).toBe(false)
    await button(wrapper,'.hd-ins-detail header button','收起');w.project.value='combined';await flushPromises()
    expect(wrapper.findAll('.hd-http .hd-site-value').map(m=>m.text())).toEqual(['失败','HTTP 可达'])
    expect(wrapper.findAll('.health-cell.has-record')).toHaveLength(3)
    vi.mocked(api.monitorSamples).mockRejectedValue(new Error('HTTP history unavailable'));w.hours.value=6;await flushPromises()
    expect(wrapper.findAll('.hd-http .hd-site-value').map(m=>m.text())).toEqual(['未测','未测'])
    expect(wrapper.findAll('.health-cell.has-record')).toHaveLength(0)
    expect(wrapper.findAll('[role=alert]').some(alert=>alert.text().includes('监测 HTTP 记录读取失败'))).toBe(true)
    vi.mocked(api.monitorSamples).mockResolvedValue({items:[],has_more:false,next_cursor:''})
    w.nodes.value=[{...a,config_revision_key:'revision-new'}];await flushPromises()
    expect(wrapper.get('.hd-reader-notice').text()).toContain('配置已变化')
    await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
    expect(wrapper.find('.hd-http').exists()).toBe(false)
    expect(wrapper.findAll('.health-cell.has-record')).toHaveLength(0)
  })
  it.each(['selected','hidden','retired'] as const)('opens the requested %s service history instead of retaining the previous service',async scope=>{
    const {w,wrapper}=attach([a],['airport-a'])
    const netflix=w.catalog.value[0]!,youtube={...netflix,service_id:'youtube_premium',name:'YouTube Premium'}
    if(scope!=='retired')w.catalog.value.push(youtube)
    const attempts=[netflix,youtube].map((rule,i):Attempt=>{
      const at=new Date(Date.now()-1000*(i+1)).toISOString()
      return {...a,service_id:rule.service_id,attempt_id:'saved-service-'+i,request_id:'fixture-'+i,requested_at:at,finished_at:at,execution_state:'completed',persistence_state:'saved',rule:{service_id:rule.service_id,name:rule.name,target_url:'https://service.fixture.invalid'},result:{outcome:'transport_error',bytes_read:0,finished_at:at,details:{sample_planned:'2',sample_total:'1',sample_records:JSON.stringify([{index:1,outcome:'transport_error',status:'failed',reason:rule.name+' 已记录的失败原因'}])}}}
    })
    vi.mocked(api.attemptHistory).mockResolvedValue({attempts,complete:true,has_more:false})
    onTestFinished(()=>{vi.mocked(api.attemptHistory).mockResolvedValue({attempts:[],complete:true,has_more:false})})
    w.serviceIds.value=scope==='selected'?[netflix.service_id,youtube.service_id]:[netflix.service_id];w.displayServiceIds.value=w.serviceIds.value.slice();w.project.value='service'
    await flushPromises()
    w.services.value[key(a)]=attempts
    await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
    const historyButton=(name:string)=>wrapper.get(`button[title="查看 ${name} 历次检测记录"]`)
    await historyButton(netflix.name).trigger('click');await flushPromises()
    const compare=()=>wrapper.get('select[aria-label="走势对比服务"]')
    await compare().setValue(netflix.service_id)
    await wrapper.get('.inline-service-row .health-cell.has-record').trigger('click')
    expect(wrapper.get('.measurement-results').text()).toContain('Netflix 已记录的失败原因')
    await historyButton(youtube.name).trigger('click');await flushPromises()
    expect(wrapper.get('.hd-ins-detail header strong').text()).toBe('YouTube Premium · 历史')
    expect((compare().element as HTMLSelectElement).value).toBe(youtube.service_id)
    expect(wrapper.findAll('.overview-series').map(series=>series.attributes('aria-label'))).toEqual([expect.stringContaining(youtube.name)])
    expect(wrapper.find('.measurement-results').exists()).toBe(false)
    const row=wrapper.findAll('.inline-service-row').find(row=>row.text().includes(youtube.name))!
    await row.get('.health-cell.has-record').trigger('click')
    expect(wrapper.get('.measurement-results').text()).toContain('YouTube Premium 已记录的失败原因')
    await compare().setValue(netflix.service_id)
    await historyButton(youtube.name).trigger('click');await flushPromises()
    expect((compare().element as HTMLSelectElement).value).toBe(youtube.service_id)
    expect(w.serviceIds.value).toEqual(scope==='selected'?[netflix.service_id,youtube.service_id]:[netflix.service_id])
  })
  it('does not substitute HTTP monitor history for an explicitly requested saved unlock service',async()=>{
    const at=new Date().toISOString(),id='youtube_premium'
    const sample:MonitorSample={...a,sample_id:'http-monitor-fixture',display_name_snapshot:a.display_name,timestamp:at,probe_type:'service_google',target:'https://www.google.com/generate_204',success:true,latency:80000000,ttfb:0,sampling_tier:'regular'}
    vi.mocked(api.monitorSamples).mockImplementation(async q=>({items:q.probe_type===sample.probe_type?[sample]:[],has_more:false,next_cursor:''}))
    onTestFinished(()=>{vi.mocked(api.monitorSamples).mockResolvedValue({items:[],has_more:false,next_cursor:''})})
    const {w,wrapper}=attach([a],['airport-a'])
    const rule={...w.catalog.value[0]!,service_id:id,name:'YouTube Premium'}
    w.catalog.value.push(rule);w.displayServiceIds.value=['netflix_unlock'];w.project.value='service'
    await flushPromises()
    w.services.value[key(a)]=[{...a,service_id:id,attempt_id:'manual-service',request_id:'fixture',requested_at:at,finished_at:at,execution_state:'completed',persistence_state:'saved',rule:{service_id:id,name:rule.name,target_url:'https://service.fixture.invalid'},result:{outcome:'unlocked',bytes_read:0,finished_at:at}}]
    await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
    expect(wrapper.get('.hd-http').text()).toContain('HTTP 可达')
    await wrapper.get(`button[title="查看 ${rule.name} 历次检测记录"]`).trigger('click');await flushPromises()
    expect(wrapper.get('.inline-history-caption').text()).toContain('已保存的检测历史')
    expect((wrapper.get('select[aria-label="走势对比服务"]').element as HTMLSelectElement).value).toBe(id)
  })
  it('uses the airport picker, subscription filter and node checkboxes as one scope for every project and monitor entry',async()=>{
    const {w,wrapper}=attach();await flushPromises()
    await wrapper.get('.hd-title .hd-link').trigger('click')
    await airportInput('Airport A').setValue(true);await airportInput('Airport B').setValue(true)
    expect(w.selectedAirportIds.value).toHaveLength(2)
    await button(dialog(),'.modal-footer button','完成')
    expect(document.querySelector('dialog')).toBeNull()
    await nodeInput(wrapper,'日本 · Node A Two').setValue(true);await nodeInput(wrapper,'美国 · Node B').setValue(true)
    await wrapper.get('select[aria-label="订阅筛选"]').setValue('sub-a-two')
    expect(wrapper.findAll(rows)).toHaveLength(1)
    expect(wrapper.get('.hd-node strong').text()).toBe('日本 · Node A Two')
    expect(wrapper.get('.hd-selection strong').text()).toBe('已选 2 个节点')

    for(const [label,projects] of [['延迟检测',['latency']],['下载测速',['download']],['解锁检测',['service']],['综合',['latency','download','service']]] as const){
      await button(wrapper,'.hd-seg button',label)
      expect(nodeInput(wrapper,'日本 · Node A Two').element).toHaveProperty('checked',true)
      await wrapper.get('.hd-selection .primary').trigger('click')
      expect(w.plan.value?.projects).toEqual(projects)
      expect(w.plan.value?.nodes).toEqual([aTwo,b])
      w.plan.value=null
      await wrapper.get('.hd-run').trigger('click')
      expect((w.plan.value as Plan|null)?.nodes).toEqual([aTwo,b])
      expect((w.plan.value as Plan|null)?.projects).toEqual(projects)
      w.plan.value=null
      await button(wrapper,'.hd-selection button','持续监测延迟')
      expect(w.monitorNodes.value).toEqual([aTwo,b])
      w.monitorNodes.value=null
    }

    await wrapper.get('.hd-title .hd-link').trigger('click');await airportInput('Airport A').setValue(false)
    await button(dialog(),'.modal-footer button','完成')
    expect(w.subscription.value).toBe('all')
    expect(wrapper.find('select[aria-label="订阅筛选"]').exists()).toBe(false)
    expect(wrapper.findAll(rows)).toHaveLength(1)
    expect(wrapper.get('.hd-selection strong').text()).toBe('已选 1 个节点')
    await wrapper.get('.hd-selection .primary').trigger('click');expect(w.plan.value?.nodes).toEqual([b]);w.plan.value=null
    await button(wrapper,'.hd-selection button','持续监测延迟');expect(w.monitorNodes.value).toEqual([b]);w.monitorNodes.value=null
    await nodeInput(wrapper,'美国 · Node B').setValue(false)
    expect(w.selectedNodes.value).toEqual([])
    expect(wrapper.find('.hd-selection').exists()).toBe(false)
  })

  it('selects and cancels page or filtered ranges without removing a selected node in another subscription',async()=>{
    const many=Array.from({length:25},(_,i)=>({...a,node_key:`node-${i+1}`,node_identity_key:`identity-${i+1}`,display_name:`Node ${String(i+1).padStart(2,'0')}`}))
    const {w,wrapper}=attach([...many,b],['airport-a','airport-b']);await flushPromises()
    await wrapper.get('select[aria-label="订阅筛选"]').setValue('sub-b');await nodeInput(wrapper,'美国 · Node B').setValue(true)
    await wrapper.get('select[aria-label="订阅筛选"]').setValue('sub-a-one')
    await wrapper.get('input[aria-label="选择本页全部节点"]').setValue(true)
    expect(w.selectedNodes.value).toEqual([...many.slice(0,20),b])
    await wrapper.get('button[aria-label="下一页"]').trigger('click')
    expect(wrapper.findAll(rows)).toHaveLength(5)
    await wrapper.get('input[aria-label="选择本页全部节点"]').setValue(true)
    expect(w.selectedNodes.value).toEqual([...many,b])
    await wrapper.get('input[aria-label="选择本页全部节点"]').setValue(false)
    expect(w.selectedNodes.value).toEqual([...many.slice(0,20),b])
    await button(wrapper,'.hd-selection button','全选筛选范围')
    expect(w.selectedNodes.value).toEqual([...many,b])
    await button(wrapper,'.hd-selection button','取消范围选择')
    expect(w.selectedNodes.value).toEqual([b])
    expect(wrapper.get('.hd-selection strong').text()).toBe('已选 1 个节点')
    await wrapper.get('select[aria-label="订阅筛选"]').setValue('sub-b')
    expect(nodeInput(wrapper,'美国 · Node B').element).toHaveProperty('checked',true)
    await button(wrapper,'.hd-selection button','清空已选')
    expect(w.selectedNodes.value).toEqual([])
    expect(nodeInput(wrapper,'美国 · Node B').element).toHaveProperty('checked',false)
  })

  it('dates a durable manual round by the observed result and keeps a newer unexecuted round above an old successful site',async()=>{
    const {wrapper,w}=attach([a],['airport-a'])
    const start='2026-11-20T09:00:00Z',first='2026-11-20T10:00:00Z',finished='2026-11-20T12:00:00Z'
    const google='https://www.gstatic.com/generate_204'
    const old:LatencyTest={...a,node_type:a.type,attempt_id:'old',requested_at:start,finished_at:first,status:'completed',total_samples:1,success_samples:1,failure_samples:0,latency_ms:40,persistence_state:'saved',samples:[{seq:1,target:google,timestamp:first,latency_ms:40,success:true}]}
    const recent={...old,attempt_id:'unexecuted',status:'not_executed',finished_at:finished,success_samples:0,total_samples:0,samples:[],error_message:'预检未通过'}
    await flushPromises()
    w.latency.value[key(a)]=[recent,old]
    w.measurementRounds.value[key(a)]=[{round_id:'original-round',state:'finished',trigger_type:'manual',started_at:start,items:[{...a,project:'latency',request_id:'rq',execution_state:'not_executed',persistence_state:'saved',latency:recent}]}]
    w.project.value='combined';await flushPromises()
    expect(wrapper.get('.hd-ov-cell .hd-pill').text()).toBe('未执行')
    expect(wrapper.get('.hd-ov-cell').text()).not.toContain('40 ms')
    await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
    expect(wrapper.get('.current-sites').text()).toContain('未执行')
    expect(wrapper.get('.current-sites').text()).not.toContain('40 ms')
    w.project.value='latency';await flushPromises()
    await button(wrapper,'.density-switch button','详细')
    expect(wrapper.findAll('.response-stop strong').map(v=>v.text())).toEqual(w.displayTargets.value.map(()=>'未执行'))
  })
  it('reads the pinned RTT scope after changing hours outside the list, and shows the saved sample count',async()=>{
    const {wrapper,w}=attach([a,aTwo],['airport-a'])
    const at=new Date().toISOString()
    const sample:MonitorSample={...a,display_name_snapshot:a.display_name,sample_id:'s',run_id:'r',timestamp:at,target:'https://www.gstatic.com/generate_204',probe_type:'rtt',success:true,latency:30e6,ttfb:0,sampling_tier:'normal',trigger_type:'scheduled'}
    vi.mocked(api.monitorSamples).mockImplementation(async q=>({items:q.probe_type==='rtt'&&q.node_identity_key===a.node_identity_key?[sample]:[],has_more:false,next_cursor:''}))
    await flushPromises();await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
    w.search.value='missing';await flushPromises()
    vi.mocked(api.monitorSamples).mockClear()
    w.hours.value=720;await flushPromises()
    await button(wrapper,'.hd-reader-times button','持续监测');await flushPromises()
    expect(api.monitorSamples).toHaveBeenCalledWith(expect.objectContaining({node_identity_key:a.node_identity_key,config_revision_key:a.config_revision_key,probe_type:'rtt'}))
    expect(wrapper.get('.hd-monitor-reading').text()).toContain('1 条样本')
    expect(api.createJob).not.toHaveBeenCalled()
    vi.mocked(api.monitorSamples).mockResolvedValue({items:[],has_more:false,next_cursor:''})
  })

  it('compares verified like-for-like site latency in the combined list without replacing its latest observation',async()=>{
    const prevAt='2026-11-20T10:00:00Z',latestAt='2026-11-20T14:00:00Z',cf='https://speed.cloudflare.com/__down?bytes=1'
    const mkRound=(id:string,at:string,ms:number):LatencyTest=>({
      ...a,method:'https',method_version:3,source:'workbench_latency',target:cf,network_path:{method:'physical',node_server_ip:'192.0.2.7',interface:'fixture',dns_mode:'bound',dns_bind_verified:true,socket_bind_verified:true,tcp_bindings:1,udp_bindings:0,address_family:'ipv4',address_source:'A'},attempt_id:id,display_name:a.display_name,node_type:a.type,requested_at:at,finished_at:at,status:'completed',
      latency_ms:ms,total_samples:6,success_samples:6,failure_samples:0,persistence_state:'saved',
      samples:Array.from({length:6},(_,i)=>({seq:i+1,target:cf,timestamp:at,latency_ms:ms,success:true})),
    })
    const {w,wrapper}=attach([a],['airport-a'])
    w.project.value='combined'
    w.latency.value={[key(a)]:[mkRound('round-latest',latestAt,1157),mkRound('round-prev',prevAt,469)]}
    w.batches.value=w.latency.value[key(a)].map(t=>({batch_id:t.attempt_id,request_id:t.attempt_id,target_id:'all',sample_count:6,timeout_seconds:5,requested_at:t.requested_at,state:'completed',item_count:1,items:[{...a,batch_id:t.attempt_id,item_id:t.attempt_id,execution_state:'completed',persistence_state:'saved',result:t}]}))
    await flushPromises()
    expect(wrapper.find('.hd-round-history').exists()).toBe(false)
    expect(wrapper.get('.hd-ov-delta').text()).toContain('+688 ms')
    await button(wrapper,'.density-switch button','详细')
    const marks=wrapper.findAll('.hd-round-marks button')
    expect(marks).toHaveLength(2)
    await marks[0].trigger('click');await flushPromises()
    expect(wrapper.get('.hd-ov-val').text()).toBe('1157 ms')
    const reader=wrapper.get('.latency-reading')
    expect(reader.get('.current-sites').text()).toContain('1157 ms')
    expect(reader.get('tbody').text()).toContain('469 ms')
    expect(reader.get('tbody').text()).toContain('+688 ms')
  })
})
