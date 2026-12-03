import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import {flushPromises,mount,type VueWrapper} from '@vue/test-utils'
import HomeView from '../components/HomeView.vue'
import MonitorCreateModal from '../components/MonitorCreateModal.vue'
import TrendChart from '../components/TrendChart.vue'
import {createWorkspace,workspaceKey} from '../workspace'
import {api} from '../api'
import {key,targets,type Attempt,type LatencyTest,type MonitorJob,type MonitorSample,type NodeOption,type Plan} from '../domain'
import {nodeDisplayName} from '../nodePresentation'
vi.hoisted(()=>{const items=new Map<string,string>();Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:(k:string)=>items.get(k)||null,setItem:(k:string,v:string)=>items.set(k,v),removeItem:(k:string)=>items.delete(k),clear:()=>items.clear()}})})
vi.mock('../api',async importOriginal=>{const actual=await importOriginal<typeof import('../api')>();return {...actual,api:{...actual.api,refreshJobs:vi.fn(async()=>[]),latencyHistory:vi.fn(async()=>({tests:[],has_more:false,complete:true})),measurementRounds:vi.fn(async()=>[]),createRound:vi.fn(async()=>undefined),finishRound:vi.fn(async()=>undefined),monitorSamples:vi.fn(async()=>({items:[] as MonitorSample[],has_more:false,next_cursor:''})),latencySummaries:vi.fn(async()=>[]),attemptHistory:vi.fn(async()=>({attempts:[],has_more:false,complete:true})),jobs:vi.fn(async()=>[]),createJob:vi.fn(),jobAction:vi.fn(async()=>{}),startLatency:vi.fn(),startAttempt:vi.fn(),attempt:vi.fn(),attemptAction:vi.fn()}}})
const a:NodeOption={profile_id:'sub-a',node_key:'node-a',node_identity_key:'identity-a',config_revision_key:'revision-a',profile_name:'机场 A',display_name:'香港 01',type:'trojan',country_code:'HK',country_flag:''}
const b:NodeOption={profile_id:'sub-b',node_key:'node-b',node_identity_key:'identity-b',config_revision_key:'revision-b',profile_name:'机场 B',display_name:'新加坡 01',type:'ss',country_code:'SG',country_flag:''}
let wrappers:VueWrapper[]=[]
function workspace(){const w=createWorkspace();w.airports.value=[{id:'airport-a',name:'机场 A',node_count:1,has_cache:true,url_display:'',subscriptions:[{id:'sub-a',airport_id:'airport-a',name:'默认',url_display:'',url_configured:true,node_count:1,has_cache:true}]},{id:'airport-b',name:'机场 B',node_count:1,has_cache:true,url_display:'',subscriptions:[{id:'sub-b',airport_id:'airport-b',name:'默认',url_display:'',url_configured:true,node_count:1,has_cache:true}]}];w.nodes.value=[a,b];w.setAirports(['airport-a','airport-b']);w.catalog.value=[{service_id:'netflix_unlock',name:'Netflix',category:'影音',description:'',result_kind:'unlock',success_criterion:'',timeout_seconds:15}];w.serviceIds.value=['netflix_unlock'];return w}
function attach(component:any,w:ReturnType<typeof workspace>){const wrapper=mount(component,{attachTo:document.body,global:{provide:{[workspaceKey as symbol]:w}}});wrappers.push(wrapper);return wrapper}
beforeEach(()=>{window.localStorage.clear();vi.clearAllMocks();HTMLDialogElement.prototype.showModal=vi.fn();HTMLDialogElement.prototype.close=vi.fn();vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}})})
afterEach(()=>{wrappers.forEach(w=>w.unmount());wrappers=[];document.body.innerHTML='';vi.useRealTimers();vi.unstubAllGlobals()})
describe('shared node selection',()=>{
  it('collapses the same airport node across subscriptions only in the combined view',()=>{
    const w=workspace(),duplicate={...a,profile_id:'sub-a-2',profile_name:'机场 A · 备用',node_key:'node-a-2',config_revision_key:'revision-a-2'},alias={...duplicate,node_key:'node-a-alias',config_revision_key:'revision-a-alias',display_name:'香港 01 · 备用线路'},otherEndpoint={...duplicate,node_key:'node-a-other',node_identity_key:'identity-other',config_revision_key:'revision-other'},otherAirport={...a,profile_id:'sub-b',profile_name:'机场 B',node_key:'node-other-airport',config_revision_key:'revision-other-airport'}
    w.airports.value[0].subscriptions!.push({id:'sub-a-2',airport_id:'airport-a',name:'备用',url_display:'',url_configured:true,node_count:1,has_cache:true})
    w.nodes.value=[a,duplicate,alias,otherEndpoint,otherAirport,b]

    expect(w.filteredNodes.value.map(n=>n.node_key)).toHaveLength(5)
    expect(w.filteredNodes.value.map(n=>n.node_key)).toContain('node-a')
    expect(w.filteredNodes.value.map(n=>n.node_key)).not.toContain('node-a-2')
    expect(w.filteredNodes.value.map(n=>n.node_key)).toContain('node-a-alias')
    expect(w.filteredNodes.value.map(n=>n.node_key)).toContain('node-a-other')
    expect(w.filteredNodes.value.map(n=>n.node_key)).toContain('node-other-airport')

    w.subscription.value='sub-a-2'
    expect(w.filteredNodes.value.map(n=>n.node_key)).toEqual(expect.arrayContaining(['node-a-2','node-a-alias','node-a-other']))
    expect(w.filteredNodes.value).toHaveLength(3)
    w.dispose()
  })
  it('uses uniform node labels without changing subscription names or identity',async()=>{
    const samples=[
      ['🇦🇷 [IPLC-移动优化 -阿根廷] ✨ 5x','阿根廷 · IPLC · 移动优化 · 5×'],
      ['🇨🇦加拿大01|流媒体解锁|AI|移动优化','加拿大 · 01 · 流媒体解锁 · AI · 移动优化'],
      ['🇿🇦ZA²_1|5.3MB/s|0%|GPT⁺|YT-CN','南非 · 01（²） · 5.3MB/s · 0% · GPT⁺ · YT-CN'],
      ['加拿大-优化2','加拿大 · 02 · 优化'],
      ['CA-01 专线 2x','加拿大 · 01 · 专线 · 2×'],
      ['线路🇨🇦入口','未识别地区 · 线路🇨🇦入口'],
      ['🇨🇦','加拿大'],
      ['hy2台湾01','台湾 · 01 · HY2'],
      ['🇭🇰【亚洲】香港01丨V6【1x】','香港 · 01 · V6 · 1×'],
      ['🇨🇳台湾专线01|BGP|住宅IP','台湾 · 01 · 专线 · BGP · 住宅IP'],
      ['加拿大-优化2-GPT','加拿大 · 02 · 优化 · GPT'],
      ['🇻🇳VN²_3|3.1MB/s|YT-US','越南 · 03（²） · 3.1MB/s · YT-US'],
    ]
    for(const [raw,expected] of samples)expect(nodeDisplayName({display_name:raw})).toBe(expected)
    const w=workspace(),node={...a,country_code:'CA',display_name:samples[1][0]},originalKey=key(node)
    w.nodes.value=[node]
    vi.mocked(api.latencySummaries).mockResolvedValueOnce([{tests:[],has_more:false,complete:true}])
    const wrapper=attach(HomeView,w);await flushPromises();await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
    expect(wrapper.find('.hd-flag').text()).toBe('CA')
    expect(wrapper.find('.hd-node strong').text()).toBe('加拿大 · 01 · 流媒体解锁 · AI · 移动优化')
    expect(wrapper.find('.hd-node').attributes('title')).toContain('🇨🇦加拿大01|流媒体解锁|AI|移动优化')
    expect(wrapper.find('.hd-inspector h2').text()).toBe('加拿大 · 01 · 流媒体解锁 · AI · 移动优化')
    expect(wrapper.find('.latency-combined').exists()).toBe(false)
    expect(w.nodes.value[0].display_name).toBe('🇨🇦加拿大01|流媒体解锁|AI|移动优化')
    expect(key(w.nodes.value[0])).toBe(originalKey)
    w.nodes.value=[{...node,country_code:'VN',display_name:'🇻🇳VN²_3|3.1MB/s|YT-US'}]
    w.search.value='越南';expect(w.filteredNodes.value).toHaveLength(1)
    w.search.value='VN²';expect(w.filteredNodes.value).toHaveLength(1)
    w.dispose()
  })
  it('separates explicit subscription notices while retaining real region nodes, unknown routes and saved history',()=>{
    const w=workspace(),names=['电报群https://t.me/airport-c','防失联页https://github.com/airport-c','每次使用前更新订阅到最新，用不了，换个客户端，重新导入','有超过20多个节点，不够请官网使用文档，下载最新的客户端','剩余流量：200 GB','❗如果只显示此节点|0.1x','❗是客户端太旧导致|0.1x','❗更新一下客户端|0.1x','❗请到网站使用教程|0.1x','请重新复制导入','[机场C]✨永久:::airport-c.example','[重要提示]若节点超时，请到网站，使用机场C代理软件即可！EjZ','订阅地址失效'],notices=names.map((display_name,i)=>({...a,node_key:'notice-'+i,node_identity_key:'notice-'+i,display_name,country_code:'OTHER'})),regional={...a,display_name:'香港 02 · 3倍率 · 剩余流量 100 GB · 有效期至 10 月'},unknown={...a,node_key:'unknown-route',node_identity_key:'unknown-route',display_name:'海外中转 2 · 3倍率',country_code:'OTHER'}
    notices[4].country_code='UK'
    w.nodes.value=[regional,unknown,...notices]
    const saved={...notices[0],attempt_id:'old-notice-history',node_type:'trojan',requested_at:'2026-10-01T00:00:00Z',finished_at:'2026-10-01T00:00:01Z',status:'completed',latency_ms:20,total_samples:1,success_samples:1,failure_samples:0,samples:[],persistence_state:'saved'} as LatencyTest
    w.mergeLatency(saved)
    expect(w.notices.value.map(n=>n.display_name)).toEqual(names)
    expect(w.proxyNodes.value).toEqual([regional,unknown])
    expect(w.nodes.value).toHaveLength(15)
    expect(w.latency.value[key(notices[0])]).toEqual([saved])
    w.dispose()
  })
  it('groups region sorting by airport and subscription, uses natural node numbers and puts unknown regions last',()=>{
    const w=workspace(),a10={...a,display_name:'香港 10'},a2={...a,node_key:'a2',node_identity_key:'a2',display_name:'香港 2'},aSecond={...a,node_key:'a-second',node_identity_key:'a-second',profile_id:'sub-a-2',display_name:'香港 1'},b2={...b,display_name:'香港 2',country_code:'HK'},japan={...b,node_key:'japan',node_identity_key:'japan',display_name:'日本 01',country_code:'JP'},unknown={...a,node_key:'unknown',node_identity_key:'unknown',display_name:'海外中转',country_code:'OTHER'}
    w.airports.value[0].subscriptions!.push({id:'sub-a-2',airport_id:'airport-a',name:'备用',url_display:'',url_configured:true,node_count:1,has_cache:true})
    w.nodes.value=[unknown,japan,b2,a10,aSecond,a2]
    expect(w.filteredNodes.value.map(n=>n.node_key)).toEqual(['a-second','a2','node-a','node-b','japan','unknown'])
    expect(w.proxyNodes.value.filter(n=>n.display_name==='香港 2')).toHaveLength(2)
    w.sort.value='airport';w.priorityAirportId.value='airport-b'
    expect(w.filteredNodes.value.slice(0,2).map(n=>n.node_key)).toEqual(['node-b','japan'])
    w.sort.value='name'
    expect(w.filteredNodes.value.findIndex(n=>n.node_key==='a2')).toBeLessThan(w.filteredNodes.value.findIndex(n=>n.node_key==='node-a'))
    w.nodes.value=[a2,b2,unknown]
    const attempt=(node:NodeOption,id:string,second:number,result?:Attempt['result'],service_id?:string):Attempt=>({...node,node_type:node.type,attempt_id:id,request_id:id,service_id,requested_at:`2026-10-01T00:00:0${second}Z`,execution_state:result?'completed':'queued',persistence_state:result?'saved':'pending',rule:{target_url:'',method:'GET',rule_version:1,maximum_bytes:20971520,maximum_duration_ns:10000000000,network_path_method:'physical_socket_v1',physical_interface:'en1',dns_mode:'physical_interface_dns_v1'},result})
    const download=(bytes_read:number):NonNullable<Attempt['result']>=>({outcome:'byte_limit',bytes_read,duration_ns:2000000000,phase_timings_ns:{response_body:2000000000},finished_at:'2026-10-01T00:00:01Z',network_path:{method:'physical_socket_v1',interface:'en1',dns_mode:'physical_interface_dns_v1',dns_bind_verified:true,socket_bind_verified:true,tcp_bindings:1,udp_bindings:0,address_family:'IPv4',address_source:'A'}})
    w.mergeAttempt('download',attempt(a2,'download-slow',1,download(10485760)))
    w.mergeAttempt('download',attempt(b2,'download-fast',1,download(20971520)))
    w.sort.value='latency';w.project.value='download'
    expect(w.sort.value).toBe('download');expect(w.filteredNodes.value.map(n=>n.node_key)).toEqual(['node-b','a2','unknown'])
    w.mergeAttempt('download',attempt(b2,'download-new-failure',2,{outcome:'transfer_interrupted',bytes_read:20971520,duration_ns:1000000000,phase_timings_ns:{response_body:1000000000},finished_at:'2026-10-01T00:00:03Z'}))
    expect(w.filteredNodes.value.map(n=>n.node_key)).toEqual(['a2','node-b','unknown'])
    w.catalog.value=[...w.catalog.value,{service_id:'youtube',name:'YouTube',category:'服务',description:'',result_kind:'availability',success_criterion:'',timeout_seconds:15}];w.displayServiceIds.value=['netflix_unlock','youtube']
    const service=(outcome:string):NonNullable<Attempt['result']>=>({outcome,bytes_read:0,finished_at:'2026-10-01T00:00:01Z'})
    w.mergeAttempt('service',attempt(a2,'service-old-good',1,service('unlocked'),'netflix_unlock'))
    w.mergeAttempt('service',attempt(a2,'service-new-failure',2,service('transport_error'),'netflix_unlock'))
    w.mergeAttempt('service',attempt(b2,'service-good',1,service('unlocked'),'netflix_unlock'))
    w.mergeAttempt('service',attempt(b2,'service-other-pending',2,undefined,'youtube'))
    w.mergeAttempt('service',attempt(unknown,'service-unknown-old-good',1,service('unlocked'),'netflix_unlock'))
    w.mergeAttempt('service',attempt(unknown,'service-unknown-pending',2,undefined,'netflix_unlock'))
    w.project.value='service'
    expect(w.sort.value).toBe('service');expect(w.filteredNodes.value.map(n=>n.node_key)).toEqual(['node-b','a2','unknown'])
    w.project.value='combined';expect(w.sort.value).toBe('service')
    w.sort.value='download';w.project.value='latency';expect(w.sort.value).toBe('latency')
    for(const sort of ['region','airport','name']){w.sort.value=sort;w.project.value=w.project.value==='service'?'download':'service';expect(w.sort.value).toBe(sort)}
    w.dispose()
  })
  it('filters one airport without losing cross-airport selections or changing the frozen test and monitoring scopes',async()=>{
    const w=workspace();w.toggleNode(a);w.toggleNode(b);w.subscription.value='sub-b';w.airportFilter.value='airport-a'
    expect(w.subscription.value).toBe('all')
    expect(w.filteredNodes.value).toEqual([a])
    expect(w.selectedNodes.value).toEqual([a,b])
    w.openPlan();expect(w.plan.value?.nodes).toEqual([a,b]);expect(w.plan.value?.target).toBe('all')
    expect(w.monitorGroups(w.selectedNodes.value,'监测',60,5,'latency','light').map(g=>[g.profile_id,g.node_keys])).toEqual([['sub-a',['node-a']],['sub-b',['node-b']]])
    w.openPlan(w.filteredNodes.value);expect(w.plan.value?.nodes).toEqual([a])
    w.region.value='HK';w.airportFilter.value='all'
    expect(w.region.value).toBe('HK')
    w.airportFilter.value='airport-b'
    expect(w.region.value).toBe('all');expect(w.filteredNodes.value).toEqual([b])
    w.region.value='SG';w.airportFilter.value='all'
    expect(w.region.value).toBe('SG');expect(w.filteredNodes.value).toEqual([b])
    w.priorityAirportId.value='airport-a';w.setAirports(['airport-b']);await flushPromises()
    expect(w.airportFilter.value).toBe('all');expect(w.priorityAirportId.value).toBe('all');expect(w.selectedNodes.value).toEqual([b])
    w.dispose()
  })
  it('shows all six saved latency sites by default without changing the independent ranking site',()=>{
    const w=workspace();expect(w.displayTargets.value).toEqual(targets.map(site=>site.id))
    w.displayTargets.value=['github','google','github','invalid']
    expect(w.displayTargets.value).toEqual(['github','google']);expect(w.displayTarget.value).toBe('cloudflare')
    w.displayTarget.value='google'
    expect(w.displayTargets.value).toEqual(['github','google'])
    w.displayTargets.value=[];expect(w.displayTargets.value).toEqual(['cloudflare']);expect(w.displayTarget.value).toBe('google')
    w.displayTarget.value='apple';expect(w.displayTargets.value).toEqual(['cloudflare'])
    const test=(node:NodeOption,id:string,second:number,target:string,latency:number,success=true):LatencyTest=>{
      const time=`2026-10-01T00:00:0${second}Z`
      return {...node,attempt_id:id,node_type:node.type,requested_at:time,finished_at:time,status:success?'completed':'failed',latency_ms:latency,total_samples:1,success_samples:success?1:0,failure_samples:success?0:1,samples:[{seq:1,target,timestamp:time,latency_ms:latency,success,error:success?undefined:'timeout'}],persistence_state:'saved',source:'workbench',method:'http_get_via_proxy_first_byte',method_version:1,network_path:{method:'physical_socket_v1',interface:'en1',dns_mode:'physical_interface_dns_v1',dns_bind_verified:true,socket_bind_verified:true,tcp_bindings:1,udp_bindings:0,address_family:'IPv4',address_source:'A'}}
    }
    w.mergeLatency(test(a,'a-google-old',1,'https://www.gstatic.com/generate_204',90))
    w.mergeLatency(test(b,'b-google-old',2,'https://www.gstatic.com/generate_204',60))
    w.mergeLatency(test(a,'a-cloudflare-new',4,'https://speed.cloudflare.com',20))
    w.mergeLatency(test(b,'b-cloudflare-new',4,'https://speed.cloudflare.com',40))
    expect(w.latest(a)?.attempt_id).toBe('a-cloudflare-new')
    expect(w.latestForTarget(a,'google')?.attempt_id).toBe('a-google-old')
    expect(w.latestForTarget(a,'apple')).toBeUndefined()
    w.displayTarget.value='google';w.sort.value='latency'
    expect(w.filteredNodes.value.map(n=>n.node_key)).toEqual(['node-b','node-a'])
    w.mergeLatency(test(a,'a-google-failed',3,'https://www.gstatic.com/generate_204',0,false))
    expect(w.latest(a)?.attempt_id).toBe('a-cloudflare-new')
    expect(w.latestForTarget(a,'google')?.attempt_id).toBe('a-google-failed')
    expect(w.latestForTarget(a,'google')?.samples[0].success).toBe(false)
    expect(w.filteredNodes.value.map(n=>n.node_key)).toEqual(['node-b','node-a'])
    w.openPlan([a]);expect(w.plan.value?.target).toBe('all')
    w.dispose()
  })
  it('extends the focused node to full history and comparison without replacing the list or changing test selection',async()=>{
    vi.useFakeTimers()
    const w=workspace(),at=new Date().toISOString(),more=Array.from({length:23},(_,i)=>({...b,node_key:'extra-'+i,node_identity_key:'identity-extra-'+i,display_name:'Extra '+i}));w.nodes.value=[a,b,...more];w.project.value='download';w.toggleNode(b)
    w.downloads.value[key(a)]=[{...a,attempt_id:'download-a',request_id:'req-a',requested_at:at,finished_at:at,execution_state:'byte_limit',persistence_state:'saved',rule:{target_url:''},result:{outcome:'byte_limit',bytes_read:20971520,duration_ns:2000000000,phase_timings_ns:{response_body:2000000000},finished_at:at}}]
    const wrapper=attach(HomeView,w);await flushPromises();await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
    const panel=()=>wrapper.find('.hd-ins-detail')
    await wrapper.get('.hd-download h3 .hd-link').trigger('click');await flushPromises()
    expect(wrapper.findAll('.hd-tr:not(.hd-th)')).toHaveLength(20)
    expect(panel().findAll('.overview-series')).toHaveLength(1)
    expect(panel().find('h3').text()).toContain('香港 · 01')
    await panel().findAll('.inline-history-tools button').find(b=>b.text().startsWith('已选节点'))!.trigger('click');await flushPromises()
    expect(panel().findAll('.overview-series').map(s=>s.attributes('aria-label'))).toEqual(['香港 · 01 · 机场 A · 默认','新加坡 · 01 · 机场 B · 默认'])
    await panel().findAll('.inline-history-tools button').find(b=>b.text().startsWith('当前筛选'))!.trigger('click');await flushPromises()
    expect(panel().findAll('.overview-series')).toHaveLength(25)
    expect(vi.mocked(api.attemptHistory).mock.calls.map(call=>call[1].node_identity_key)).toContain('identity-extra-22')
    await panel().trigger('mouseleave');await vi.advanceTimersByTimeAsync(150)
    expect(panel().exists()).toBe(true)
    expect(w.selectedKeys.value).toEqual([key(b)])
    expect(w.inspectNode.value).toBe(null)
    await panel().findAll('button').find(b=>b.text()==='收起')!.trigger('click')
    expect(panel().exists()).toBe(false)
    await wrapper.findAll('.hd-tr:not(.hd-th)')[1].trigger('click');await flushPromises()
    expect(wrapper.get('.hd-inspector h2').text()).toBe('新加坡 · 01')
    await wrapper.get('.hd-download h3 .hd-link').trigger('click');await flushPromises()
    expect(panel().find('.inline-full-history').exists()).toBe(true)
    expect(panel().find('.chart-empty').text()).toContain('暂无已读取的检测记录')
    expect(panel().findAll('header button').find(b=>b.text()==='本轮数据')!.attributes('disabled')).toBeDefined()
    expect(w.inspectNode.value).toBe(null)
    await panel().trigger('keydown',{key:'Escape'});await flushPromises()
    expect(panel().exists()).toBe(false)
  })
  it('keeps per-service health history and exact round data inside the focused node',async()=>{
    const w=workspace(),at=new Date().toISOString();w.project.value='service'
    w.catalog.value.push({...w.catalog.value[0],service_id:'youtube',name:'YouTube'});w.serviceIds.value=['netflix_unlock','youtube'];w.displayServiceIds.value=['netflix_unlock','youtube']
    w.services.value[key(a)]=['netflix_unlock','youtube'].map((id,i)=>({...a,attempt_id:'service-'+id,request_id:'round:r:'+id,service_id:id,display_name:a.display_name,requested_at:at,finished_at:at,execution_state:'completed',persistence_state:'saved',rule:{name:i?'YouTube':'Netflix',target_url:''},result:{outcome:i?'transport_error':'unlocked',bytes_read:0,finished_at:at,error_message:i?'connection refused':undefined}}))
    const wrapper=attach(HomeView,w);await flushPromises();await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
    const rows=wrapper.findAll('.hd-service-row')
    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('Netflix')
    expect(rows[1].find('.recorded-mark').attributes('aria-label')).toContain('无法判断')
    await rows[1].find('.hd-site-name').trigger('click');await flushPromises()
    const panel={find:(selector:string)=>({text:()=>document.body.querySelector(selector)?.textContent||''})}
    expect(panel.find('.measurement-results').text()).toContain('YouTube')
    expect(panel.find('.measurement-results').text()).toContain('connection refused')
    expect(panel.find('.measurement-results').text()).not.toContain('Netflix')
    expect(w.serviceIds.value).toEqual(['netflix_unlock','youtube'])
    expect(w.inspectNode.value).toBe(null)
  })
  it('shows only actual service squares and opens the selected service evidence',async()=>{
    const w=workspace(),at=new Date().toISOString();w.project.value='combined'
    w.services.value[key(a)]=[{...a,attempt_id:'netflix-a',request_id:'netflix-round',service_id:'netflix_unlock',requested_at:at,finished_at:at,execution_state:'completed',persistence_state:'saved',rule:{name:'Netflix',target_url:''},result:{outcome:'matched',bytes_read:0,finished_at:at}}]
    const wrapper=attach(HomeView,w);await flushPromises();await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
    expect(wrapper.findAll('.recorded-mark')).toHaveLength(1)
    expect(wrapper.get('.recorded-mark').attributes('aria-label')).toContain('可用')
    await wrapper.get('.hd-service-row .hd-site-name').trigger('click');await flushPromises()
    expect(document.body.querySelector('.measurement-results')?.textContent).toContain('Netflix')
    expect(w.serviceIds.value).toEqual(['netflix_unlock'])
  })
  it('makes both individual and filtered-range test entry points use the displayed project',async()=>{
    const w=workspace(),wrapper=attach(HomeView,w);await flushPromises();await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
    await wrapper.findAll('.hd-tr:not(.hd-th)')[1].trigger('click');await flushPromises()
    await wrapper.get('.hd-ins-actions .primary').trigger('click')
    expect(w.plan.value?.projects).toEqual(['latency','download','service']);expect(w.plan.value?.nodes.map(n=>n.node_key)).toEqual(['node-b'])
    w.plan.value=null;await wrapper.findAll('.hd-seg button').find(b=>b.text()==='下载测速')!.trigger('click')
    expect(wrapper.find('.hd-run').text()).toContain('测速')
    await wrapper.find('.hd-run').trigger('click')
    expect((w.plan.value as Plan|null)?.projects).toEqual(['download']);expect((w.plan.value as Plan|null)?.nodes.map(n=>n.node_key)).toEqual(['node-a','node-b'])
  })
  it('shows a human download failure and selects another source without starting a measurement',async()=>{
    const w=workspace(),at=new Date().toISOString();w.project.value='download'
    w.downloads.value[key(a)]=[{...a,attempt_id:'limited',request_id:'limited',requested_at:at,finished_at:at,execution_state:'completed',persistence_state:'saved',rule:{target_url:'https://speed.cloudflare.com/__down'},result:{outcome:'http_error',http_status:429,bytes_read:0,finished_at:at}}]
    const wrapper=attach(HomeView,w);await flushPromises();await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
    expect(wrapper.get('.download-failure').text()).toContain('不是节点问题')
    await wrapper.get('.download-failure button').trigger('click')
    expect(w.plan.value?.downloadSource).toBe('ovh')
    expect(w.plan.value?.projects).toEqual(['download']);expect(w.plan.value?.includeReputation).toBe(false)
    expect(w.plan.value?.nodes.map(n=>n.node_key)).toEqual(['node-a'])
    expect(api.startAttempt).not.toHaveBeenCalled()
  })
  it('updates the saved download summary and clears it when switching nodes',async()=>{
    const w=workspace(),at=new Date().toISOString();w.project.value='download'
    w.downloads.value[key(a)]=[{...a,attempt_id:'latest',request_id:'latest',requested_at:at,finished_at:at,execution_state:'completed',persistence_state:'saved',rule:{target_url:'https://download.example'},result:{outcome:'byte_limit',bytes_read:10485760,duration_ns:1000000000,phase_timings_ns:{response_body:1000000000},finished_at:at}}]
    const wrapper=attach(HomeView,w);await flushPromises();await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
    expect(wrapper.get('.download-success strong').text()).toBe('10.00 MiB/s')
    expect(wrapper.find('.download-spark').exists()).toBe(false)
    w.downloads.value[key(a)][0].result!.phase_timings_ns!.response_body=2000000000;await flushPromises()
    expect(wrapper.get('.download-success strong').text()).toBe('5.00 MiB/s')
    w.search.value='新加坡';await flushPromises()
    expect(wrapper.get('.download-success strong').text()).toBe('5.00 MiB/s')
    expect(wrapper.get('.hd-reader-notice').text()).toContain('当前筛选之外')
    await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
    expect(wrapper.get('.download-failure').text()).toBe('尚无测速记录')
    w.dispose()
  })
  it('keeps the selected node when changing project and sends that exact node to download and service',async()=>{const w=workspace(),wrapper=attach(HomeView,w);await flushPromises();w.toggleNode(b);await flushPromises();await wrapper.findAll('.hd-seg button').find(b=>b.text()==='下载测速')!.trigger('click');await wrapper.find('.hd-selection .primary').trigger('click');expect((w.plan.value as Plan|null)?.projects).toEqual(['download']);expect((w.plan.value as Plan|null)?.nodes.map(n=>n.node_key)).toEqual(['node-b']);w.plan.value=null;await wrapper.findAll('.hd-seg button').find(b=>b.text()==='解锁检测')!.trigger('click');await wrapper.find('.hd-selection .primary').trigger('click');expect((w.plan.value as Plan|null)?.projects).toEqual(['service']);expect((w.plan.value as Plan|null)?.nodes.map(n=>n.node_key)).toEqual(['node-b']);expect((w.plan.value as Plan|null)?.serviceIds).toEqual(['netflix_unlock'])})
  it('clearing the selection removes the selection bar and its actions',async()=>{const w=workspace(),wrapper=attach(HomeView,w);w.toggleNode(a);w.toggleNode(b);await flushPromises();expect(wrapper.find('.hd-selection').text()).toContain('已选 2 个节点');await wrapper.findAll('.hd-selection button').find(b=>b.text()==='清空已选')!.trigger('click');expect(w.selectedKeys.value).toEqual([]);expect(wrapper.find('.hd-selection').exists()).toBe(false);expect(wrapper.findAll('.hd-tr input:checked')).toHaveLength(0)})
  it('preserves selection through a search but removes nodes when their airport is deselected',async()=>{const w=workspace();w.toggleNode(a);w.toggleNode(b);w.search.value='香港';await flushPromises();expect(w.selectedNodes.value.map(n=>n.node_key)).toEqual(['node-a','node-b']);w.setAirports(['airport-a']);await flushPromises();expect(w.selectedNodes.value.map(n=>n.node_key)).toEqual(['node-a']);expect(w.selectedKeys.value).toEqual([key(a)])})
  it('creates and explicitly starts separate monitor jobs, retrying a partial failure without duplicates',async()=>{
    const w=workspace()
    w.monitorNodes.value=[a,b]
    const jobA={id:'job-a',profile_id:'sub-a'} as MonitorJob,jobB={id:'job-b',profile_id:'sub-b'} as MonitorJob
    vi.mocked(api.createJob).mockResolvedValueOnce(jobA).mockRejectedValueOnce(new Error('temporary write failure')).mockResolvedValueOnce(jobB)
    attach(MonitorCreateModal,w)
    const startLabel=Array.from(document.querySelectorAll('dialog label')).find(label=>label.textContent?.includes('创建后立即启动'))!
    const start=startLabel.querySelector('input')!
    expect(start.checked).toBe(false)
    start.click()
    const submit=()=>Array.from(document.querySelectorAll<HTMLButtonElement>('dialog .modal-footer button')).find(b=>b.textContent?.includes('创建')||b.textContent?.includes('继续未完成'))!
    submit().click();await flushPromises()
    expect(api.createJob).toHaveBeenNthCalledWith(1,expect.objectContaining({profile_id:'sub-a',node_keys:['node-a'],node_contexts:[{node_key:'node-a',node_identity_key:'identity-a',config_revision_key:'revision-a'}]}))
    expect(api.createJob).toHaveBeenNthCalledWith(2,expect.objectContaining({profile_id:'sub-b',node_keys:['node-b']}))
    expect(document.body.textContent).toContain('已成功创建的任务保留')
    submit().click();await flushPromises()
    expect(api.createJob).toHaveBeenCalledTimes(3)
    expect(api.createJob).toHaveBeenNthCalledWith(3,expect.objectContaining({profile_id:'sub-b',node_keys:['node-b']}))
    expect(vi.mocked(api.jobAction).mock.calls.filter(c=>c[1]==='start').map(c=>c[0])).toEqual(['job-a','job-b'])
  })
  it('cancels an attempt whose start response arrives after cancel and does not start the next node',async()=>{vi.useFakeTimers();const w=workspace();let resolveStart!:(a:Attempt)=>void;vi.mocked(api.startAttempt).mockImplementationOnce(()=>new Promise(resolve=>resolveStart=resolve));const cancelled={...a,attempt_id:'attempt-a',request_id:'req-a',display_name:a.display_name,requested_at:new Date().toISOString(),execution_state:'cancelled',persistence_state:'saved',rule:{target_url:''}} as Attempt;vi.mocked(api.attemptAction).mockResolvedValue(cancelled);vi.mocked(api.attempt).mockResolvedValue(cancelled);w.plan.value={nodes:[a,b],projects:['download'],target:'all',samples:6,timeout:5,concurrency:8,downloadMiB:20,downloadSeconds:10,serviceIds:[],repeats:1};const running=w.runPlan();await flushPromises();await w.cancelTests();resolveStart({...cancelled,execution_state:'running'});await vi.runAllTimersAsync();await running;expect(api.startAttempt).toHaveBeenCalledTimes(1);expect(api.startAttempt).toHaveBeenCalledWith('download',expect.objectContaining({profile_id:'sub-a',node_key:'node-a',maximum_bytes:20971520}));expect(api.attemptAction).toHaveBeenCalledWith('download','attempt-a',expect.objectContaining({profile_id:'sub-a',node_key:'node-a'}),'cancel');expect(w.queue.value.map(q=>q.state)).toEqual(['cancelled','cancelled'])})
})

// New default flow uses the same selection identity and never starts a probe.
it('compares selected nodes from the default view without changing scope or starting a probe',async()=>{window.sessionStorage.clear();const w=workspace(),wrapper=attach(HomeView,w);await flushPromises();const boxes=wrapper.findAll('.hd-tr:not(.hd-th) input');expect(boxes).toHaveLength(2);const scope=[...w.selectedAirportIds.value!];await boxes[0].setValue(true);await boxes[1].setValue(true);await wrapper.findAll('button').find(b=>b.text()==='比较已选 2 个节点')!.trigger('click');await flushPromises();expect(document.querySelector('.quality-compare')).not.toBeNull();expect(document.querySelector('.quality-compare')?.textContent).toContain('未测');expect(w.selectedAirportIds.value).toEqual(scope);expect(w.selectedKeys.value).toEqual([key(a),key(b)]);expect(api.startLatency).not.toHaveBeenCalled();expect(api.startAttempt).not.toHaveBeenCalled();w.dispose()})
it('quick protocol filtering keeps the scope test and range selection on the displayed nodes',async()=>{window.sessionStorage.clear();const w=workspace(),wrapper=attach(HomeView,w);await flushPromises();await wrapper.get('select[aria-label="协议筛选"]').setValue('trojan');await flushPromises();expect(wrapper.findAll('.hd-tr:not(.hd-th)')).toHaveLength(1);await wrapper.find('.hd-run').trigger('click');expect(w.plan.value?.nodes.map(n=>n.node_key)).toEqual(['node-a']);w.plan.value=null;await wrapper.get('.hd-select-range').trigger('click');expect(w.selectedKeys.value).toEqual([key(a)]);expect(api.startLatency).not.toHaveBeenCalled();w.dispose()})
import {oldService,newService,oldDownload,newDownload} from './fixtures/quality-evidence'
it('quality service filter rejects old success after the latest same-rule failure',async()=>{
 window.sessionStorage.clear()
 vi.mocked(api.attemptHistory).mockImplementation(async(kind,node)=>({attempts:kind==='service'?(node.profile_id===a.profile_id?[oldService,newService]:[oldService]):[],has_more:false,complete:true}))
 const w=workspace(),wrapper=attach(HomeView,w);await flushPromises()
 await wrapper.get('select[aria-label="质量证据筛选"]').setValue('service');await flushPromises()
 expect(wrapper.findAll('.hd-node strong').map(e=>e.text())).toEqual(['新加坡 · 01'])
 w.dispose();vi.mocked(api.attemptHistory).mockResolvedValue({attempts:[],has_more:false,complete:true})
})
it('quality download filter survives unrelated incomplete latency history and identifies older valid speed',async()=>{
 window.sessionStorage.clear()
 vi.mocked(api.latencyHistory).mockResolvedValue({tests:[],has_more:false,complete:false})
 vi.mocked(api.attemptHistory).mockImplementation(async(kind,node)=>({attempts:kind==='download'&&node.profile_id===a.profile_id?[oldDownload,newDownload].map(item=>({...item,...node})):[],has_more:false,complete:true}))
 const w=workspace(),wrapper=attach(HomeView,w);await flushPromises();await wrapper.get('.hd-node-open').trigger('click');await flushPromises()
 await wrapper.get('select[aria-label="质量证据筛选"]').setValue('download');await flushPromises()
 expect(wrapper.findAll('.hd-node strong').map(e=>e.text())).toEqual(['香港 · 01'])
 expect(wrapper.get('.hd-saved-download').attributes('title')).toContain('历史有效速度 2.00 MiB/s');expect(wrapper.get('.download-failure').text()).toContain('超时')
 w.dispose();vi.mocked(api.latencyHistory).mockResolvedValue({tests:[],has_more:false,complete:true});vi.mocked(api.attemptHistory).mockResolvedValue({attempts:[],has_more:false,complete:true})
})
it('preserves low-frequency filters and cross-airport node selection when collapsed/reopened, with Escape focus recovery',async()=>{
 window.sessionStorage.clear()
 const w=workspace(),wrapper=attach(HomeView,w);await flushPromises()
 const more=wrapper.get('details.hd-more'),summary=wrapper.get('details.hd-more summary'),open=()=>(more.element as HTMLDetailsElement).open
 expect(open()).toBe(false);(more.element as HTMLDetailsElement).open=true
 await wrapper.get('select[aria-label="协议筛选"]').setValue('trojan');await flushPromises();w.toggleNode(b);await flushPromises()
 expect(wrapper.get('.hd-run').text()).toContain('已选 1 个节点');expect(wrapper.findAll('.hd-node strong').map(e=>e.text())).toEqual(['香港 · 01'])
 await more.trigger('keydown',{key:'Escape'});await flushPromises();expect(open()).toBe(false);expect(document.activeElement).toBe(summary.element)
 expect(summary.text()).toContain('trojan');expect(summary.text()).toContain('符合 1');(more.element as HTMLDetailsElement).open=true
 expect((wrapper.get('select[aria-label="协议筛选"]').element as HTMLSelectElement).value).toBe('trojan');expect(w.selectedNodes.value).toEqual([b])
 w.project.value='download';await flushPromises();expect(wrapper.get('.hd-run').text()).toContain('测速 · 已选 1 个节点');w.openPlan();expect(w.plan.value?.nodes).toEqual([b]);expect(api.startAttempt).not.toHaveBeenCalled();w.dispose()
})
it('freezes the visible quick-filter scope before the combination shortcut changes project',async()=>{
 window.sessionStorage.clear()
 const w=workspace();w.project.value='latency';const wrapper=attach(HomeView,w);await flushPromises();await wrapper.get('select[aria-label="协议筛选"]').setValue('trojan');await flushPromises()
 expect(wrapper.get('.hd-run').text()).toContain('筛选 1 个');await wrapper.get('.hd-run-combined').trigger('click');await flushPromises()
 expect(w.plan.value?.nodes).toEqual([a]);expect(w.plan.value?.projects).toEqual(['latency','download','service']);expect(api.startAttempt).not.toHaveBeenCalled();expect(api.startLatency).not.toHaveBeenCalled();w.dispose()
})
it('keeps the full-download filter explicit and freezes its one-node scope when opening combination settings',async()=>{
 window.sessionStorage.clear()
 const w=workspace();w.mergeAttempt('download',{...oldDownload,...a});w.project.value='download';w.downloadFullOnly.value=true
 const wrapper=attach(HomeView,w);await flushPromises();expect(wrapper.findAll('.hd-node strong').map(e=>e.text())).toEqual(['香港 · 01']);expect(wrapper.get('details.hd-more summary').text()).toContain('只看达到结束条件')
 await wrapper.get('.hd-run-combined').trigger('click');await flushPromises();expect(w.plan.value?.nodes).toEqual([a]);w.dispose()
})

it('aligns two-node metrics by semantic row and keeps original history and selection after comparison',async()=>{
 const w=workspace(),ui=attach(HomeView,w);await flushPromises();await ui.findAll('.hd-tr:not(.hd-th) input')[0].setValue(true);await ui.findAll('.hd-tr:not(.hd-th) input')[1].setValue(true)
 await ui.findAll('button').find(b=>b.text()==='比较已选 2 个节点')!.trigger('click');await flushPromises()
 const table=document.querySelector('.quality-compare table')!;expect(table).not.toBeNull();expect(table.querySelectorAll('thead th[scope=col]')).toHaveLength(3)
 expect([...table.querySelectorAll('tbody th[scope=row]')].map(e=>e.textContent?.trim())).toEqual(['四站综合延迟','较上次变化','延迟分布','成功率 / 样本','下载','多源信誉','CF 人机验证','服务结论','测量时间','完整证据','原始历史'])
 expect(table.textContent).toContain('未测');expect(document.querySelector('.quality-compare-status')?.textContent).toContain('不可比较');expect(document.querySelector('.comparison-scroll-hint')).toBeNull()
 const history=table.querySelector('tbody tr:last-child td button') as HTMLButtonElement;history.click();await flushPromises();expect(document.querySelector('.quality-compare')).toBeNull();expect(w.inspectNode.value).toEqual(expect.objectContaining({...a,historyTargetId:'cloudflare',historyProject:'latency',historySource:'manual',historyUntil:expect.any(String)}));expect(w.selectedKeys.value).toEqual([key(a),key(b)]);expect(api.startAttempt).not.toHaveBeenCalled();expect(api.startLatency).not.toHaveBeenCalled();w.dispose()
})
it('switches comparison targets locally and opens history with the selected target and frozen cutoff',async()=>{
 const at=new Date().toISOString(),path={method:'physical_socket_v1',interface:'en1',dns_mode:'physical_interface_dns_v1',socket_bind_verified:true,dns_bind_verified:true,tcp_bindings:1,udp_bindings:0,address_family:'IPv4',address_source:'A'}
 vi.mocked(api.latencyHistory).mockImplementation(async node=>({tests:targets.slice(0,2).map((t,i)=>({...node,node_type:'trojan',display_name:'fixture',attempt_id:node.profile_id+t.id,requested_at:at,finished_at:at,status:'completed',latency_ms:80+i*200,total_samples:20,success_samples:20,failure_samples:0,persistence_state:'saved',source:'workbench',method:'http_get_via_proxy_first_byte',method_version:1,network_path:{...path,address_family:i&&node.profile_id===b.profile_id?'IPv6':'IPv4'},samples:Array.from({length:20},(_,seq)=>({seq:seq+1,target:t.urls[0],timestamp:at,latency_ms:80+i*200,success:true}))})),has_more:false,complete:true}))
 const w=workspace(),ui=attach(HomeView,w);await flushPromises();w.toggleNode(a);w.toggleNode(b);await flushPromises()
 await ui.findAll('button').find(b=>b.text()==='比较已选 2 个节点')!.trigger('click');await flushPromises()
 const target=document.querySelector('select[aria-label="比较延迟站点"]') as HTMLSelectElement;expect(target).not.toBeNull()
 expect([...target.options].map(o=>o.value)).toEqual(['cloudflare','google','github','apple','microsoft','firefox'])
 expect(document.querySelector('.quality-compare-status')?.textContent).toContain('条件一致');expect(document.querySelector('.quality-compare')?.textContent).toContain('P95 80 ms')
 target.value='google';target.dispatchEvent(new Event('change',{bubbles:true}));await flushPromises()
 expect(w.displayTarget.value).toBe('cloudflare');expect(w.selectedKeys.value).toEqual([key(a),key(b)])
 expect(document.querySelector('.quality-compare-status')?.textContent).toContain('不可比较');expect(document.querySelector('.quality-compare')?.textContent).toContain('P95 280 ms')
 const cutoff=vi.mocked(api.latencyHistory).mock.calls.find(c=>c[0].profile_id===a.profile_id&&c[1]?.until)?.[1]?.until
 ;(document.querySelector('.quality-compare tbody tr:last-child td button') as HTMLButtonElement).click();await flushPromises()
 expect(w.inspectNode.value).toEqual({...a,historyTargetId:'google',historyProject:'latency',historySource:'manual',historyUntil:cutoff})
 expect(api.startAttempt).not.toHaveBeenCalled();expect(api.startLatency).not.toHaveBeenCalled();w.dispose();vi.mocked(api.latencyHistory).mockResolvedValue({tests:[],has_more:false,complete:true})
})
it('aligns every saved service including retired rules and opens the exact comparison evidence',async()=>{
 const saved={...oldService,...a,rule:{...oldService.rule,name:'Netflix'},result:{...oldService.result!,summary:'比较窗口内证据'}}
 const retired={...saved,...b,service_id:'retired_probe',attempt_id:'retired-b',rule:{...saved.rule,name:'历史端点'}}
 vi.mocked(api.attemptHistory).mockImplementation(async(kind,node)=>({attempts:kind==='service'?(node.profile_id===a.profile_id?[saved]:[retired,{...saved,...b,attempt_id:'saved-b'}]):[],has_more:false,complete:true}))
 const w=workspace();w.services.value[key(a)]=[{...saved,attempt_id:'outside-window',result:{...saved.result!,finished_at:'2099-01-01T00:00:00Z',summary:'工作台较新证据'}}]
 const ui=attach(HomeView,w);await flushPromises();w.toggleNode(a);w.toggleNode(b);await flushPromises();await ui.findAll('button').find(b=>b.text()==='比较已选 2 个节点')!.trigger('click');await flushPromises()
 const rows=[...document.querySelectorAll('.quality-compare tbody tr')],netflix=rows.find(r=>r.querySelector('th')?.textContent==='Netflix'),legacy=rows.find(r=>r.querySelector('th')?.textContent==='历史端点')
 expect(netflix).toBeDefined();expect(legacy).toBeDefined();expect(legacy!.querySelector('td')?.textContent).toContain('未测')
 ;(netflix!.querySelector('td [role=button]') as HTMLElement).click();await flushPromises()
 expect(document.querySelector('.measurement-results')?.textContent).toContain('比较窗口内证据');expect(document.querySelector('.measurement-results')?.textContent).not.toContain('工作台较新证据')
 expect(document.querySelector('.quality-compare')).not.toBeNull();expect(w.selectedKeys.value).toEqual([key(a),key(b)]);expect(api.startAttempt).not.toHaveBeenCalled();expect(api.startLatency).not.toHaveBeenCalled();w.dispose();vi.mocked(api.attemptHistory).mockResolvedValue({attempts:[],has_more:false,complete:true})
})
it('keeps labels and a keyboard scroll region when comparing three selected nodes',async()=>{
 const w=workspace(),c={...b,node_key:'node-c',node_identity_key:'identity-c',display_name:'日本 01',country_code:'JP'};w.nodes.value=[a,b,c];const ui=attach(HomeView,w);await flushPromises()
 for(const checkbox of ui.findAll('.hd-tr:not(.hd-th) input'))await checkbox.setValue(true)
 await ui.findAll('button').find(b=>b.text()==='比较已选 3 个节点')!.trigger('click');await flushPromises()
 const region=document.querySelector('.quality-compare')!;expect(region.getAttribute('tabindex')).toBe('0');expect(region.getAttribute('aria-describedby')).toBe('comparison-scroll-hint');expect(document.getElementById('comparison-scroll-hint')?.textContent).toContain('横向滚动')
 expect(region.querySelectorAll('thead th[scope=col]')).toHaveLength(4);expect(region.querySelectorAll('tbody tr')).toHaveLength(11);expect(w.selectedKeys.value).toHaveLength(3);w.dispose()
})

it('highlights fastest four-site latency, shows previous-round delta trend, and filters identical rows with onlyDiffs',async()=>{
 const t1='2026-11-20T08:00:00Z',t2='2026-11-20T12:00:00Z'
 const path={method:'physical_socket_v1',interface:'en1',dns_mode:'physical_interface_dns_v1',socket_bind_verified:true,dns_bind_verified:true,tcp_bindings:1,udp_bindings:0,address_family:'IPv4',address_source:'A'}
 const mkTest=(node:NodeOption,id:string,at:string,ms:number)=>({...node,node_type:'trojan',display_name:'fixture',attempt_id:id,requested_at:at,finished_at:at,status:'completed',latency_ms:ms,total_samples:20,success_samples:20,failure_samples:0,persistence_state:'saved',source:'workbench',method:'http_get_via_proxy_first_byte',method_version:1,network_path:path,samples:targets.slice(0,4).flatMap((t,ti)=>Array.from({length:5},(_,seq)=>({seq:ti*5+seq+1,target:t.urls[0],timestamp:at,latency_ms:ms,success:true})))})
 vi.mocked(api.latencyHistory).mockImplementation(async node=>({tests:node.profile_id===a.profile_id?[mkTest(a,'a-2',t2,220),mkTest(a,'a-1',t1,210)]:[mkTest(b,'b-2',t2,960),mkTest(b,'b-1',t1,360)],has_more:false,complete:true}))
 const sameNetflix={...oldService,service_id:'netflix_unlock',rule:{...oldService.rule,service_id:'netflix_unlock',name:'Netflix'}}
 const diffDisney={...oldService,service_id:'disney_unlock',attempt_id:'dis-a',rule:{...oldService.rule,service_id:'disney_unlock',name:'Disney+'}}
 vi.mocked(api.attemptHistory).mockImplementation(async(kind,node)=>({attempts:kind==='service'?(node.profile_id===a.profile_id?[{...sameNetflix,...a,attempt_id:'nf-a'},{...diffDisney,...a}]:[{...sameNetflix,...b,attempt_id:'nf-b'}]):[],has_more:false,complete:true}))
 const w=workspace(),ui=attach(HomeView,w);await flushPromises();w.toggleNode(a);w.toggleNode(b);await flushPromises()
 await ui.findAll('button').find(btn=>btn.text()==='比较已选 2 个节点')!.trigger('click');await flushPromises()
 const tableText=document.querySelector('.quality-compare')?.textContent||''
 expect(tableText).toContain('215 ms');expect(tableText).toContain('最快');expect(tableText).toContain('慢 +445 ms')
 expect(tableText).toContain('↑+600ms');expect(tableText).toContain('持平')
 expect(tableText).toContain('Netflix');expect(tableText).toContain('Disney+')
 const diffBtn=document.querySelector('.compare-diff-toggle') as HTMLButtonElement
 expect(diffBtn).not.toBeNull();diffBtn.click();await flushPromises()
 const rowLabels=[...document.querySelectorAll('.quality-compare tbody th[scope=row]')].map(e=>e.textContent?.trim())
 expect(rowLabels).not.toContain('Netflix')
 expect(rowLabels).toContain('Disney+')
 w.dispose();vi.mocked(api.latencyHistory).mockResolvedValue({tests:[],has_more:false,complete:true});vi.mocked(api.attemptHistory).mockResolvedValue({attempts:[],has_more:false,complete:true})
})

it('labels differently bounded download evidence incomparable rather than aligning it as one speed condition',async()=>{
 const saved={...oldDownload,node_type:'Vless',rule:{...oldDownload.rule,network_path_method:'physical_socket_v3',physical_interface:'en1',dns_mode:'physical_interface_dns_v1'},result:{...oldDownload.result!,network_path:{method:'physical_socket_v3',interface:'en1',dns_mode:'physical_interface_dns_v1',socket_bind_verified:true,dns_bind_verified:true,tcp_bindings:1,udp_bindings:1}}}
 vi.mocked(api.attemptHistory).mockImplementation(async(kind,node)=>({attempts:kind==='download'?[node.profile_id===a.profile_id?saved:{...saved,attempt_id:'other-limit',rule:{...saved.rule,maximum_bytes:10485760}}]:[],has_more:false,complete:true}))
 const w=workspace(),ui=attach(HomeView,w);await flushPromises();for(const checkbox of ui.findAll('.hd-tr:not(.hd-th) input'))await checkbox.setValue(true)
 await ui.findAll('button').find(b=>b.text()==='比较已选 2 个节点')!.trigger('click');await flushPromises();expect(document.querySelector('.comparison-download-status')?.textContent).toContain('不可比较：条件或结束类型不同')
 expect(document.querySelector('.quality-compare')?.textContent).toContain('5 MiB');expect(document.querySelector('.quality-compare')?.textContent).toContain('10 MiB');w.dispose();vi.mocked(api.attemptHistory).mockResolvedValue({attempts:[],has_more:false,complete:true})
})

it('permits like-for-like historical download comparison only when condition and binding evidence are complete',async()=>{
 for(const verified of [true,false]){
  const saved:Attempt={...oldDownload,node_type:'Vless',rule:{...oldDownload.rule,network_path_method:'physical_socket_v3',physical_interface:'en1',dns_mode:'physical_interface_dns_v1'},result:{...oldDownload.result!,network_path:{method:'physical_socket_v3',interface:'en1',dns_mode:'physical_interface_dns_v1',socket_bind_verified:verified,dns_bind_verified:verified,tcp_bindings:1,udp_bindings:1,address_family:'IPv4',address_source:'A'}}}
  vi.mocked(api.attemptHistory).mockImplementation(async kind=>({attempts:kind==='download'?[saved]:[],has_more:false,complete:true}))
  const w=workspace(),ui=attach(HomeView,w);await flushPromises();for(const checkbox of ui.findAll('.hd-tr:not(.hd-th) input'))await checkbox.setValue(true)
  await ui.findAll('button').find(b=>b.text()==='比较已选 2 个节点')!.trigger('click');await flushPromises()
  expect(document.querySelector('.comparison-download-status')?.textContent).toContain(verified?'历史有效速度条件一致':'不可比较：方法、上限或出口证据不足')
  w.dispose();ui.unmount();wrappers=wrappers.filter(item=>item!==ui)
 }
 vi.mocked(api.attemptHistory).mockResolvedValue({attempts:[],has_more:false,complete:true})
})

it('adapts the inspector to the project tab and keeps other projects as a one-line summary (synthetic data)',async()=>{
 window.sessionStorage.clear()
 const w=workspace();w.project.value='service';const ui=attach(HomeView,w);await flushPromises();await ui.get('.hd-node-open').trigger('click');await flushPromises()
 expect(ui.find('.hd-inspector .hd-latency').exists()).toBe(false)
 expect(ui.find('.hd-inspector .hd-download').exists()).toBe(false)
 expect(ui.find('.hd-inspector .hd-services-block').exists()).toBe(true)
 const insTabs=ui.findAll('.hd-ins-tabs button')
 expect(insTabs.map(b=>b.text())).toEqual(['全部','延迟','下载','解锁','出口'])
 await insTabs[1].trigger('click');await flushPromises()
 expect(w.project.value).toBe('service')
 expect(ui.find('.hd-inspector .hd-latency').exists()).toBe(true)
 await insTabs[3].trigger('click');await flushPromises()
 expect(ui.find('.hd-inspector .hd-services-block').exists()).toBe(true)
 expect(ui.get('.hd-ins-actions .primary').text()).toContain('解锁检测')
 const others=ui.findAll('.hd-ins-others button')
 expect(others.map(b=>b.find('small').text())).toEqual(['延迟','下载','出口与信誉'])
 await others[0].trigger('click');await flushPromises()
 expect(w.project.value).toBe('service')
 expect(ui.find('.hd-inspector .hd-latency').exists()).toBe(true)
 expect(ui.find('.hd-inspector .hd-services-block').exists()).toBe(false)
 w.project.value='combined';await flushPromises()
 expect(ui.get('.hd-inspector').attributes('data-project')).toBe('latency')
 await ui.get('.hd-ins-actions .primary').trigger('click')
 expect(w.plan.value?.projects).toEqual(['latency'])
 expect(w.plan.value?.nodes.map(n=>key(n))).toEqual([key(w.nodes.value[0])])
 w.plan.value=null
 await insTabs[0].trigger('click');await flushPromises()
 expect(['.hd-latency','.hd-download','.hd-services-block'].every(s=>ui.find('.hd-inspector '+s).exists())).toBe(true)
 expect(api.startLatency).not.toHaveBeenCalled();w.dispose()
})

it('does not connect different byte caps in the inspector and prepares larger same-source retests',async()=>{
 const records=[50,10,10].map((cap,index):Attempt=>{
  const at=new Date(Date.now()-(3-index)*60000).toISOString()
  return {...oldDownload,...a,attempt_id:`size-${index}`,request_id:`request-size-${index}`,requested_at:at,finished_at:at,
   rule:{...oldDownload.rule,target_url:'https://speed.cloudflare.com/__down',maximum_bytes:cap*1048576,maximum_duration_ns:10e9},
   result:{...oldDownload.result!,target_url:'https://speed.cloudflare.com/__down',outcome:'byte_limit',bytes_read:cap*1048576,
    phase_timings_ns:{response_body:cap===50?4e9:1e9},finished_at:at}}
 })
 vi.mocked(api.attemptHistory).mockImplementation(async(kind,node)=>({attempts:kind==='download'&&node.node_key===a.node_key?records:[],has_more:false,complete:true}))
 const w=workspace()
 try{
  w.nodes.value=[a];w.project.value='download'
  const ui=attach(HomeView,w);await flushPromises();await ui.get('.hd-node-open').trigger('click');await flushPromises()
  const inspectors=ui.get('.hd-inspector .hd-download')
  expect(inspectors.get('.download-success').text()).toContain('短测均速')
  const path=inspectors.get('.download-spark path').attributes('d')??''
  expect(path.match(/M/g)).toHaveLength(2)
  expect(path.match(/L/g)).toHaveLength(1)
  await inspectors.get('.download-success button').trigger('click')
  expect(w.plan.value).toMatchObject({projects:['download'],downloadSource:'cloudflare',downloadMiB:50,downloadSeconds:10})
  expect(api.startAttempt).not.toHaveBeenCalled()
 }finally{
  w.dispose()
  vi.mocked(api.attemptHistory).mockResolvedValue({attempts:[],has_more:false,complete:true})
 }
})
