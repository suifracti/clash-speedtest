import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import {DOMWrapper,flushPromises,mount,type VueWrapper} from '@vue/test-utils'
import TestPlanModal from '../components/TestPlanModal.vue'
import QueueModal from '../components/QueueModal.vue'
import {createWorkspace,workspaceKey,type Workspace} from '../workspace'
import {api} from '../api'
import {key,type Attempt,type LatencyBatch,type NodeOption,type LatencyTest} from '../domain'

vi.hoisted(()=>{Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:()=>null,setItem:()=>{}}})})
vi.mock('../api',async importOriginal=>{
  const actual=await importOriginal<typeof import('../api')>()
  return {...actual,api:{...actual.api,airports:vi.fn(),nodes:vi.fn(),startLatency:vi.fn(),startAttempt:vi.fn(),attemptAction:vi.fn(),createRound:vi.fn(),finishRound:vi.fn(),measurementRounds:vi.fn(),attemptHistory:vi.fn(),latencyHistory:vi.fn(),discoverToken:vi.fn()}}
})
const node:NodeOption={profile_id:'sub-a',node_key:'node-a',node_identity_key:'identity-a',config_revision_key:'revision-a',profile_name:'Airport A',display_name:'Node A',type:'ss',country_code:'SG',country_flag:''}
const airport={id:'airport-a',name:'Airport A',node_count:1,has_cache:true,url_display:'',subscriptions:[{id:'sub-a',airport_id:'airport-a',name:'Default',url_display:'',url_configured:true,node_count:1,has_cache:true}]}
let wrapper:VueWrapper|undefined,w:Workspace
function attach(component:any){wrapper=mount(component,{attachTo:document.body,global:{provide:{[workspaceKey as symbol]:w}}});return wrapper}
function button(text:string){const found=Array.from(document.querySelectorAll('dialog button')).find(b=>b.textContent?.includes(text)) as HTMLButtonElement|undefined;expect(found).toBeDefined();return found!}
beforeEach(()=>{
  vi.resetAllMocks();window.sessionStorage.clear()
  HTMLDialogElement.prototype.showModal=vi.fn();HTMLDialogElement.prototype.close=vi.fn()
  vi.mocked(api.createRound).mockResolvedValue({});vi.mocked(api.finishRound).mockResolvedValue({});vi.mocked(api.measurementRounds).mockResolvedValue([]);vi.mocked(api.attemptHistory).mockResolvedValue({attempts:[],has_more:false} as any)
  w=createWorkspace();w.airports.value=[airport];w.nodes.value=[node];w.setAirports(['airport-a'])
})
afterEach(()=>{wrapper?.unmount();wrapper=undefined;w.dispose();document.body.innerHTML=''})

it('warns about large Antigravity batches without blocking them and lets users refresh credentials inline',async()=>{
 const list=Array.from({length:4},(_,i)=>({...node,node_key:`node-${i}`,node_identity_key:`identity-${i}`}))
 vi.mocked(api.discoverToken).mockResolvedValue({has_token:true,source:'oauth_creds (已自动刷新)',preview:'ya29...live'})
 w.nodes.value=list;w.project.value='service';w.openPlan(list);w.plan.value!.serviceIds=['antigravity'];attach(TestPlanModal)
 expect(document.body.textContent).toContain('从 4 个节点的 IP 发起请求，有风控风险')
 expect(button('开始检测').disabled).toBe(false)
 button('检测 / 刷新凭据').click();await flushPromises()
 expect(api.discoverToken).toHaveBeenCalledTimes(1)
 expect(w.token.value?.source).toBe('oauth_creds (已自动刷新)')
 expect(document.body.textContent).toContain('已绑定本地凭据（oauth_creds (已自动刷新)）')
})

it('synchronizes Antigravity shortcuts with the shared sample count without starting detection',async()=>{
 w.project.value='service';w.openPlan([node]);w.plan.value!.serviceIds=['antigravity']
 const ui=attach(TestPlanModal)
 expect(document.body.textContent).toContain('当前仅单次采样，不会检测偶发送中或出口漂移')
 button('查漂移 (4次)').click();await flushPromises()
 expect(w.plan.value?.serviceSamples).toBe(4)
 expect(button('查漂移 (4次)').getAttribute('aria-pressed')).toBe('true')
 button('深度查漂移 (8次)').click();await flushPromises()
 expect(w.plan.value?.serviceSamples).toBe(8)
 const select=ui.findAllComponents({name:'UiSelect'}).find(x=>x.findAll('option').some(o=>o.text().includes('深度稳定性')))
 expect(select?.props('modelValue')).toBe(8)
 select!.vm.$emit('update:modelValue',1);await flushPromises()
 expect(button('单次验证 (1次)').getAttribute('aria-pressed')).toBe('true')
 expect(w.plan.value?.serviceSamples).toBe(1)
 expect(api.startAttempt).not.toHaveBeenCalled()
})

it('adds Cloudflare trace only to an empty exit plan and changes no other project',async()=>{
 w.catalog.value=[{service_id:'cloudflare_trace',name:'出口 IP 与 Cloudflare 机房',category:'出口地址与机房',description:'CF',result_kind:'exit_profile',timeout_seconds:10,success_criterion:'返回 IP'}]
 w.openReputationPlan([node]);w.plan.value!.reputationServiceIds=[]
 attach(TestPlanModal)
 button('排查出口漂移（4次采样）').click();await flushPromises()
 expect(w.plan.value?.reputationServiceIds).toEqual(['cloudflare_trace'])
 expect(w.plan.value?.serviceSamples).toBe(4)
 expect(w.plan.value?.projects).toEqual([])
 w.plan.value!.reputationServiceIds=['exit_ipv4']
 button('排查出口漂移（4次采样）').click();await flushPromises()
 expect(w.plan.value?.reputationServiceIds).toEqual(['exit_ipv4'])
 expect(api.startAttempt).not.toHaveBeenCalled()
})

it('keeps the configuration dialog open when a node changed after selecting the test scope',async()=>{
  w.project.value='latency';w.openPlan([node]);attach(TestPlanModal)
  vi.mocked(api.airports).mockResolvedValue([airport]);vi.mocked(api.nodes).mockResolvedValue([{...node,config_revision_key:'revision-new'}])
  await w.refreshNodes();await flushPromises()
  button('开始检测').click();await flushPromises()
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('部分节点配置已变化，请重新选择')
  expect(w.plan.value?.nodes[0].config_revision_key).toBe('revision-a')
  expect(w.queueOpen.value).toBe(false)
  expect(api.startLatency).not.toHaveBeenCalled();expect(api.startAttempt).not.toHaveBeenCalled()
  button('返回调整').click();await flushPromises();expect(w.plan.value).toBe(null)
})

it('retries a failed service save from its queue row and retains it after a rejected retry',async()=>{
  const failed:Attempt={...node,attempt_id:'service-a',request_id:'request-a',service_id:'cloudflare_204',requested_at:'2026-10-02T12:00:00Z',execution_state:'completed',persistence_state:'failed',persistence_error:'disk temporarily unavailable',rule:{target_url:'https://cp.cloudflare.com/generate_204'},result:{outcome:'matched',bytes_read:0,http_status:204,finished_at:'2026-10-02T12:00:01Z'}}
  w.queue.value=[{id:failed.request_id,node,project:'service',serviceId:failed.service_id,state:'completed',attempt:failed,error:failed.persistence_error}]
  w.mergeAttempt('service',failed);attach(QueueModal)
  vi.mocked(api.attemptAction).mockRejectedValueOnce(new Error('save retry unavailable')).mockResolvedValueOnce({...failed,persistence_state:'saved',persistence_error:undefined})
  button('重试保存').click();await flushPromises()
  expect(w.error.value).toBe('save retry unavailable')
  expect(button('重试保存').disabled).toBe(false)
  expect(w.queue.value[0].attempt?.persistence_state).toBe('failed')
  button('重试保存').click();await flushPromises()
  expect(api.attemptAction).toHaveBeenLastCalledWith('service','service-a',expect.objectContaining({profile_id:'sub-a',node_key:'node-a',node_identity_key:'identity-a',config_revision_key:'revision-a'}),'retry-save','cloudflare_204')
  expect(w.queue.value[0].attempt?.persistence_state).toBe('saved')
  expect(w.services.value[key(node)][0].persistence_state).toBe('saved')
  expect(document.body.textContent).not.toContain('重试保存')
  expect(document.body.textContent).not.toContain('disk temporarily unavailable')
})

it('shows exact service outcomes instead of green task completion and keeps old timeout evidence intact',()=>{
 const at='2026-10-15T09:27:25Z'
 const saved:Attempt={...node,attempt_id:'saved-timeout',request_id:'saved-request',service_id:'cloudflare_204',requested_at:at,execution_state:'completed',persistence_state:'saved',rule:{target_url:'https://cp.cloudflare.com/generate_204'},result:{outcome:'timed_out',duration_ms:5058,bytes_read:0,finished_at:at,failure_phase:'timeout',error_message:'请求超过设定超时',details:{proxy_connect_ms:'5002.3',request_headers_network_ms:'5002.4',http_requests_written:'0'}}}
 const raw=JSON.stringify(saved)
 const attempts=[saved,{...saved,attempt_id:'matched',result:{...saved.result!,outcome:'matched',http_status:204,details:{http_requests_written:'1'}}},{...saved,attempt_id:'limited',result:{...saved.result!,outcome:'rate_limited',http_status:429,details:{http_requests_written:'1'}}},{...saved,attempt_id:'unknown',result:{...saved.result!,outcome:'unknown',details:{}}},{...saved,attempt_id:'missing',result:undefined},{...saved,attempt_id:'http-rejected',result:{...saved.result!,outcome:'http_rejected',http_status:403,details:{http_requests_written:'1'}}},{...saved,attempt_id:'response-timeout',result:{...saved.result!,details:{http_requests_written:'1',proxy_connect_ms:'12.3'}}}]
 w.queue.value=attempts.map(a=>({id:a.attempt_id,node,project:'service',serviceId:'cloudflare_204',state:'completed',attempt:a}))
 attach(QueueModal)
 const rows=Array.from(document.querySelectorAll('.queue-row')).map(el=>new DOMWrapper(el))
 expect(rows[0].find('.badge').text()).toBe('超时 · 未确认')
 expect(rows[0].find('.badge').classes()).toContain('warn')
 expect(rows[0].text()).toContain('代理建连累计约 5.00 秒')
 expect(rows[0].text()).toContain('未记录完整 HTTP 请求写出')
 expect(rows[1].find('.badge').text()).toBe('限流 · 未确认')
 expect(rows[2].find('.badge').text()).toBe('未确认')
 expect(rows[3].find('.badge').text()).toBe('已结束 · 无结果')
 expect(rows[4].find('.badge').text()).toBe('HTTP 拒绝')
 expect(rows[4].find('.badge').classes()).toContain('bad')
 expect(rows[5].find('.badge').text()).toBe('超时 · 未确认')
 expect(rows[5].text()).not.toContain('代理建连累计约')
 for(const i of [0,1,2,3])expect(rows[i].find('.badge').classes()).not.toContain('good')
 expect(rows).toHaveLength(6);expect(document.querySelector('.queue-counts')?.textContent).toContain('已成功 1')
 expect(JSON.stringify(saved)).toBe(raw)
 expect(api.startAttempt).not.toHaveBeenCalled()
})

it('separates Antigravity processing from model confirmation and labels shared timing as cumulative',async()=>{
 const attempts=['matched','region_blocked','transport_error','timed_out','matched'].map((outcome,i)=>({...node,attempt_id:`ag-${i}`,request_id:`ag-request-${i}`,service_id:'antigravity',requested_at:'2026-10-27T15:53:00Z',execution_state:'completed',persistence_state:'saved',rule:{target_url:'https://fixture.invalid/antigravity'},result:{outcome,bytes_read:0,finished_at:'2026-10-27T15:54:00Z',failure_phase:outcome==='region_blocked'?'streamGenerateContent?alt=sse':'loadCodeAssist',http_status:outcome==='region_blocked'?400:undefined,details:{antigravity_progress:i===0?'真实模型已回答':'尚未确认账号项目',...(i===0?{checked_model:'gemini-3.8-flash-low',models_listed:'2',all_models_count:'5',available_flash_models:'gemini-3.8-flash-low, gemini-2.5-flash',all_model_ids:'claude-opus-5.5, gemini-2.5-flash, gemini-3.8-flash-low, gemini-4-hydrogen, gemini-4-neon',reply_preview:'READY',google_region:'JP',cloudflare_colo:'NRT',ip:'203.0.113.8',network_path:JSON.stringify({interface:'WLAN',socket_bind_verified:true,address_family:'ipv4'})}:{}),http_requests_written:'1',proxy_connect_ms:'10004.4',proxy_connect_attempts:'2',proxy_connect_pending:'0',exit_observation:'独立 Cloudflare 请求；不代表 Google 实际看到的出口',country_code:'JP'}}} as Attempt))
 const before=JSON.stringify(attempts)
 w.queue.value=attempts.map(a=>({id:a.attempt_id,node,project:'service',serviceId:'antigravity',state:'completed',attempt:a}));attach(QueueModal)
 expect(document.querySelector('.antigravity-summary')?.textContent).toBe('Antigravity：已处理 5/5 · 确认模型可用 1 · 地区拒绝 1 · 未确认 3')
 const rows=Array.from(document.querySelectorAll('.queue-row')).map(el=>new DOMWrapper(el))
 expect(rows[3].find('.badge').classes()).not.toContain('good')
 expect(rows[1].text()).toContain('代理建连累计 10.00 秒（共 2 次建连，含 CF 观察与 Google 请求）')
 expect(rows[0].find('details').text()).toContain('模型生成')
 expect(rows[0].find('details').text()).toContain('HTTP 状态：400')
 expect(rows[1].find('details').text()).toContain('请求失败阶段：未记录')
 expect(rows[1].find('details').text()).toContain('Cloudflare 独立出口观察：JP（不代表 Google 出口）')
 button('全部项目').click();await flushPromises()
 const allRows=Array.from(document.querySelectorAll('.queue-row')).map(el=>new DOMWrapper(el))
 expect(allRows[0].text()).toContain('模型 gemini-3.8-flash-low（可选 2/5） · 实测回答“READY” · WLAN 绕过 TUN')
 expect(allRows[0].text()).toContain('Google 判定 JP · CF 观察 JP · NRT · 203.0.113.8（不代表 Google）')
 expect(allRows[0].find('details').text()).toContain('模型实测回答：“READY”')
 expect(allRows[0].find('details').text()).toContain('Google 内部地区判定：JP')
 expect(allRows[0].find('details').text()).toContain('可选轻量模型：2 / 总模型 5')
 expect(allRows[0].find('details').text()).toContain('候选 Flash 模型：gemini-3.8-flash-low, gemini-2.5-flash')
 expect(allRows[0].find('details').text()).toContain('账号返回全部模型：claude-opus-5.5, gemini-2.5-flash, gemini-3.8-flash-low, gemini-4-hydrogen, gemini-4-neon')
 expect(JSON.stringify(attempts)).toBe(before);expect(api.startAttempt).not.toHaveBeenCalled()
})

it('shows Antigravity flapping exit IPs, Google TTFB and inline credential refresh when auth_failed occurs',async()=>{
 const authFailed:Attempt={...node,attempt_id:'ag-auth',request_id:'ag-req-auth',service_id:'antigravity',requested_at:'2026-11-19T09:00:00Z',execution_state:'completed',persistence_state:'saved',rule:{target_url:'https://fixture.invalid/antigravity'},result:{outcome:'auth_failed',bytes_read:0,finished_at:'2026-11-19T09:00:01Z',failure_phase:'loadCodeAssist',http_status:401,error_message:'Google 凭据无效或已过期，请在设置中重新绑定',details:{antigravity_progress:'尚未确认账号项目'}}}
 const flapping:Attempt={...node,attempt_id:'ag-flap',request_id:'ag-req-flap',service_id:'antigravity',requested_at:'2026-11-19T09:00:00Z',execution_state:'completed',persistence_state:'saved',rule:{target_url:'https://fixture.invalid/antigravity'},result:{outcome:'flapping',bytes_read:0,finished_at:'2026-11-19T09:00:05Z',failure_phase:'drift_validation',details:{antigravity_progress:'真实模型已回答',checked_model:'gemini-3.8-flash-low',reply_preview:'READY',sample_planned:'4',sample_total:'4',sample_success:'3',sample_failure:'1',blocked_ips:'198.51.100.2',blocked_regions:'CN',google_ttfb_ms:'420',google_min_ttfb_ms:'380',google_max_ttfb_ms:'490',google_region:'JP'}}}
 w.queue.value=[
  {id:authFailed.attempt_id,node,project:'service',serviceId:'antigravity',state:'completed',attempt:authFailed},
  {id:flapping.attempt_id,node,project:'service',serviceId:'antigravity',state:'completed',attempt:flapping},
 ]
 vi.mocked(api.discoverToken).mockResolvedValue({has_token:true,source:'oauth_creds (已自动刷新)',preview:'ya29...ok'})
 attach(QueueModal)
 expect(document.querySelector('.antigravity-summary')?.textContent).toBe('Antigravity：已处理 2/2 · 确认模型可用 0 · 业务结论摇摆 1 · 地区拒绝 0 · 未确认 1')
 expect(document.body.textContent).toContain('Google 响应 420ms')
 expect(document.body.textContent).toContain('地区受限样本的 CF 观察 IP（不代表 Google）：198.51.100.2')
 expect(document.body.textContent).toContain('业务结论摇摆')
 button('重新检测 / 刷新本地凭据').click();await flushPromises()
 expect(api.discoverToken).toHaveBeenCalledTimes(1)
 expect(document.body.textContent).toContain('已刷新并绑定（oauth_creds (已自动刷新)）')
})

it('shows completed service samples, unstarted slots and both drift and rejection evidence in the queue',async()=>{
 const at='2026-11-19T09:00:05Z'
 const attempt:Attempt={...node,attempt_id:'ag-sampled',request_id:'ag-sampled',service_id:'antigravity',requested_at:at,execution_state:'completed',persistence_state:'saved',rule:{target_url:'https://fixture.invalid'},result:{outcome:'flapping',bytes_read:0,finished_at:at,details:{
  drift_samples_planned:'4',drift_samples_completed:'2',sample_success:'1',sample_failure:'1',observed_regions:'JP, CN',blocked_regions:'CN',blocked_ips:'198.51.100.2',observed_ips:'198.51.100.1, 198.51.100.2',ip_drift_detected:'true',region_drift_detected:'true',
  sample_records:JSON.stringify([{index:1,status:'passed',outcome:'matched',google_region:'JP',cf_country:'SG',ip:'198.51.100.1'},{index:2,status:'blocked',outcome:'region_blocked',google_region:'CN',cf_country:'JP',ip:'198.51.100.2',http_status:200}])
 }}}
 w.queue.value=[{id:attempt.attempt_id,node,project:'service',serviceId:'antigravity',state:'completed',attempt}]
 attach(QueueModal)
 const row=new DOMWrapper(document.querySelector('.queue-row')!)
 expect(row.text()).toContain('1/2 次通过 · 1 次地区受限 (CN)')
 expect(row.text()).toContain('CF 观察 2 个出口 IP（IP 漂移）（不代表 Google）')
 expect(row.findAll('.sample-chip.unstarted')).toHaveLength(2)
 expect(row.get('.sample-strip-detail').text()).toContain('第 2 / 4 次 · 地区受限')
 await row.get('button.sample-chip.passed').trigger('click')
 expect(row.get('.sample-strip-detail').text()).toContain('Google 判定 JP')
 expect(row.get('.sample-strip-detail').text()).toContain('CF 观察 SG')
})

function downloadPlan(){const nodes=[node,{...node,node_key:'node-b',node_identity_key:'identity-b',display_name:'Node B'},{...node,node_key:'node-c',node_identity_key:'identity-c',display_name:'Node C'}];w.nodes.value=nodes;w.project.value='download';w.openPlan(nodes);return nodes}

it('keeps service evidence distinct from transport errors in saved queue rows',()=>{
 const at='2026-11-18T06:55:00Z'
 const cases=[
  ['dmm_unlock','completed','region_blocked','DMM TV 限制地区','DMM TV 限制地区'],
  ['hulu_jp_unlock','completed','http_rejected','Hulu HTTP 403','Hulu HTTP 403'],
  ['antigravity','not_executed','credentials_required','Antigravity 凭据未配置','Antigravity 凭据未配置'],
  ['chatgpt_unlock','completed','transport_error','connection reset by peer','连接被重置'],
 ]
 w.queue.value=cases.map(([serviceId,state,outcome,reason])=>{
  const attempt:Attempt={...node,attempt_id:serviceId,request_id:serviceId,service_id:serviceId,requested_at:at,execution_state:state,persistence_state:'saved',rule:{target_url:'https://fixture.invalid'},result:{outcome,bytes_read:0,finished_at:at,error_message:reason}}
  return {id:serviceId,node,project:'service',serviceId,state,attempt}
 })
 attach(QueueModal)
 const rows=[...document.querySelectorAll('.queue-row')]
 expect(rows.map(row=>row.querySelector('p.bad')?.textContent)).toEqual(cases.map(row=>row[4]))
 expect(rows.every(row=>row.textContent?.includes('已保存'))).toBe(true)
})

function savedDownload(body:any):Attempt{return {...body,attempt_id:body.request_id,requested_at:'2026-10-12T01:00:00Z',execution_state:'completed',persistence_state:'saved',result:{outcome:'completed'}}}
it('continues after one explicitly rejected admission without counting it as a measurement failure',async()=>{
 downloadPlan();vi.mocked(api.startAttempt).mockImplementation(async(_kind,body:any)=>{if(body.node_key==='node-b')throw Object.assign(new Error('configuration no longer available'),{status:400,admission:'not_accepted'});return savedDownload(body)})
 await w.runPlan();expect(api.startAttempt).toHaveBeenCalledTimes(3);expect(w.queue.value.map(q=>q.state)).toEqual(['completed','not_executed','completed']);expect(w.queue.value[1].error).toContain('configuration');expect(w.done.value).toBe(3);expect(w.pendingStart.value).toBeNull()
})
it('pauses on storage or unknown admission and confirms only the original request ID without reposting',async()=>{
 downloadPlan();vi.mocked(api.startAttempt).mockRejectedValue(new Error('storage unavailable'))
 await w.runPlan();expect(api.finishRound).toHaveBeenCalledWith(expect.any(String),'interrupted');const original=w.pendingStart.value!.requestId;expect(api.startAttempt).toHaveBeenCalledTimes(1);expect(w.queue.value.map(q=>q.state)).toEqual(['running','not_executed','not_executed'])
 await w.retryPending();expect(w.pendingStart.value?.requestId).toBe(original);expect(api.startAttempt).toHaveBeenCalledTimes(1)
 vi.mocked(api.attemptHistory).mockResolvedValue({attempts:[savedDownload({...node,request_id:original})],has_more:false} as any)
 await w.retryPending();expect(w.pendingStart.value).toBeNull();expect(w.queue.value[0].state).toBe('completed');expect(api.startAttempt).toHaveBeenCalledTimes(1)
})
it('cancellation after the first saved result prevents subsequent dispatch and preserves the result',async()=>{
 downloadPlan();vi.mocked(api.startAttempt).mockImplementation(async(_kind,body:any)=>{w.cancelRequested.value=true;return savedDownload(body)})
 await w.runPlan();expect(api.startAttempt).toHaveBeenCalledTimes(1);expect(w.queue.value.map(q=>q.state)).toEqual(['completed','cancelled','cancelled']);expect(w.queue.value[0].attempt?.persistence_state).toBe('saved');expect(w.done.value).toBe(3)
})


it('shows response coverage for each exact latency batch item instead of green completion',async()=>{
 const items=[
  {name:'partial',state:'completed',status:'partial_failed',ok:5,bad:1,error:'EOF'},
  {name:'none',state:'failed',status:'failed',ok:0,bad:6,error:'context deadline exceeded'},
  {name:'all',state:'completed',status:'completed',ok:6,bad:0,error:undefined},
 ].map((v,index)=>{
  const n={...node,node_key:v.name,node_identity_key:'identity-'+v.name,display_name:v.name}
  w.queue.value.push({id:'queue-'+index,node:n,project:'latency',state:'running',batchId:'batch-current',itemId:v.name})
  return {...n,item_id:v.name,batch_id:'batch-current',execution_state:v.state,persistence_state:'saved',error_message:v.error,result:{...n,attempt_id:'test-'+v.name,node_type:'ss',requested_at:'2026-10-15T06:00:00Z',finished_at:'2026-10-15T06:00:01Z',status:v.status,latency_ms:123,total_samples:6,success_samples:v.ok,failure_samples:v.bad,samples:[],persistence_state:'saved'} as LatencyTest}
 })
 // A newer result for the same node must not replace this queue item's own evidence.
 w.mergeLatency({...items[0].result,attempt_id:'unrelated-newer',requested_at:'2026-10-15T07:00:00Z',success_samples:6,failure_samples:0,status:'completed'})
 w.absorbBatch({batch_id:'batch-current',request_id:'req-current',state:'completed',requested_at:'2026-10-15T06:00:00Z',item_count:3,items})
 w.queue.value.push({id:'waiting',node,project:'latency',state:'queued'})
 attach(QueueModal);await flushPromises()
 expect(document.activeElement).toBe(document.querySelector('.queue-title'))
 const rows=Array.from(document.querySelectorAll('.queue-row')).map(el=>new DOMWrapper(el))
 expect(rows[0].find('.badge').text()).toBe('部分响应 · 5/6')
 expect(rows[0].find('.badge').classes()).toContain('warn')
 expect(rows[0].find('.badge').classes()).not.toContain('good')
 expect(rows[0].text()).toContain('连接被关闭');expect(rows[0].get('p.bad').attributes('title')).toBe('EOF')
 expect(rows[1].find('.badge').text()).toBe('无响应 · 0/6')
 expect(rows[1].find('.badge').classes()).toContain('bad')
 expect(rows).toHaveLength(2);expect(document.querySelector('.queue-counts')?.textContent).toContain('已成功 1')
 expect(w.done.value).toBe(3)
 expect(document.querySelector('.queue-counts')?.textContent).toContain('已处理 3 / 4')
})


it('does not turn cancellation, missing results or save failure into successful coverage',()=>{
 const result:LatencyTest={...node,attempt_id:'test-a',display_name:'Node A',node_type:'ss',requested_at:'2026-10-15T06:00:00Z',finished_at:'2026-10-15T06:00:01Z',status:'completed',latency_ms:123,total_samples:1,success_samples:1,failure_samples:0,samples:[],persistence_state:'saved'}
 const items=[
  {...node,item_id:'cancelled',batch_id:'batch-a',display_name:'cancelled',execution_state:'cancelled',persistence_state:'saved',result},
  {...node,item_id:'missing',batch_id:'batch-a',display_name:'missing',execution_state:'completed',persistence_state:'saved'},
  {...node,item_id:'save-failed',batch_id:'batch-a',display_name:'save-failed',execution_state:'completed',persistence_state:'failed',persistence_error:'disk full',result},
 ]
 w.queue.value=items.map(i=>({id:i.item_id,node,project:'latency',state:'running',batchId:'batch-a',itemId:i.item_id}))
 w.absorbBatch({batch_id:'batch-a',request_id:'request-a',state:'completed',requested_at:result.requested_at,item_count:3,items})
 attach(QueueModal)
 const badges=Array.from(document.querySelectorAll('.queue-row .badge'))
 expect(badges.map(b=>b.textContent)).toEqual(['已取消','已结束 · 无采样','已响应 · 1/1'])
 expect(badges.slice(0,2).every(b=>!b.classList.contains('good'))).toBe(true)
 expect(document.querySelectorAll('.cst-queue-save')[2]?.textContent).toContain('保存失败')
 expect(document.querySelector('.queue-counts')?.textContent).toContain('保存失败 1')
 expect(document.body.textContent).toContain('重试保存')
})

it('labels a saved local IP-version failure as unexecuted in the queue and its totals',()=>{
 const target='https://speed.cloudflare.com/__down?bytes=1',at='2026-10-15T08:33:30Z'
 const result:LatencyTest={...node,attempt_id:'legacy-ip-family',display_name:'Node A',node_type:'Hysteria2',requested_at:at,finished_at:at,status:'failed',persistence_state:'saved',latency_ms:0,total_samples:1,success_samples:0,failure_samples:1,samples:[{seq:1,target,timestamp:at,success:false,latency_ms:0,error:`Get "${target}": ip version error`}]}
 w.queue.value=[{id:'family',node,project:'latency',state:'running',batchId:'family-batch',itemId:'family-item'}]
 w.absorbBatch({batch_id:'family-batch',request_id:'family',state:'completed_with_issues',requested_at:at,item_count:1,items:[{...node,item_id:'family-item',batch_id:'family-batch',display_name:'Node A',execution_state:'failed',persistence_state:'saved',result}]})
 attach(QueueModal)
 expect(document.querySelector('.queue-row .badge')?.textContent).toBe('未执行 · 条件不足')
 expect(document.querySelector('.queue-row .badge')?.classList.contains('bad')).toBe(false)
 expect(document.querySelector('.queue-counts')?.textContent).toContain('未运行/取消 1')
 expect(w.done.value).toBe(1)
})

it('shows exact download outcomes and speeds instead of green task completion',()=>{
 const at='2026-10-15T09:27:25Z'
 const success:Attempt={...node,attempt_id:'download-success',request_id:'req-success',requested_at:at,execution_state:'completed',persistence_state:'saved',rule:{target_url:'https://speed.cloudflare.com/__down?bytes=10485760'},result:{outcome:'completed',bytes_read:10485760,duration_ns:2000000000,phase_timings_ns:{response_body:2000000000},finished_at:at}}
 const failed:Attempt={...node,attempt_id:'download-failed',request_id:'req-failed',requested_at:at,execution_state:'completed',persistence_state:'saved',rule:{target_url:'https://speed.cloudflare.com/__down?bytes=10485760'},result:{outcome:'transport_error',bytes_read:0,duration_ns:500000000,phase_timings_ns:{response_body:500000000},finished_at:at,error_message:'connection reset'}}
 const timeout:Attempt={...node,attempt_id:'download-timeout',request_id:'req-timeout',requested_at:at,execution_state:'completed',persistence_state:'saved',rule:{target_url:'https://speed.cloudflare.com/__down?bytes=10485760'},result:{outcome:'timed_out',bytes_read:0,duration_ns:5000000000,phase_timings_ns:{response_body:5000000000},finished_at:at}}
 const rateLimited:Attempt={...node,attempt_id:'download-429',request_id:'req-429',requested_at:at,execution_state:'completed',persistence_state:'saved',rule:{target_url:'https://speed.cloudflare.com/__down?bytes=10485760'},result:{outcome:'source_rate_limited',http_status:429,bytes_read:0,duration_ns:200000000,phase_timings_ns:{response_body:200000000},finished_at:at}}
 const saveFailed:Attempt={...node,attempt_id:'download-save-fail',request_id:'req-save-fail',requested_at:at,execution_state:'completed',persistence_state:'failed',persistence_error:'disk write failed',rule:{target_url:'https://speed.cloudflare.com/__down?bytes=10485760'},result:{outcome:'completed',bytes_read:5242880,duration_ns:1000000000,phase_timings_ns:{response_body:1000000000},finished_at:at}}
 w.queue.value=[success,failed,timeout,rateLimited,saveFailed].map(a=>({id:a.attempt_id,node,project:'download',state:a.execution_state,attempt:a,error:a.persistence_error||a.result?.error_message}))
 attach(QueueModal)
 const rows=Array.from(document.querySelectorAll('.queue-row')).map(el=>new DOMWrapper(el))
 expect(rows).toHaveLength(4);expect(document.querySelector('.queue-counts')?.textContent).toContain('已成功 2')
 expect(rows[0].find('.badge').text()).toBe('连接或读取失败 · 未确认')
 expect(rows[0].find('.badge').classes()).not.toContain('good')
 expect(rows[0].find('.badge').classes()).toContain('warn')
 expect(rows[1].find('.badge').text()).toBe('超时 · 未读到下载数据')
 expect(rows[1].find('.badge').classes()).not.toContain('good')
 expect(rows[1].find('.badge').classes()).toContain('warn')
 expect(rows[2].find('.badge').text()).toBe('下载源限流')
 expect(rows[2].find('.badge').classes()).toContain('warn')
 expect(rows[3].find('.badge').text()).toContain('5.00 MiB/s')
 expect(rows[3].find('.cst-queue-save').text()).toContain('保存失败')
 expect(rows[3].text()).toContain('重试保存')
})

it('totals download bodies without adding a live sample twice or counting service results',async()=>{
  const mib=2**20,finished_at='2026-10-15T09:27:25Z'
  const finished:Attempt={...node,attempt_id:'saved-attempt',request_id:'saved',requested_at:finished_at,execution_state:'completed',persistence_state:'saved',rule:{target_url:'https://proof.ovh.net'},result:{outcome:'completed',bytes_read:2*mib,finished_at}}
  w.queue.value=[
    {id:'saved',node,project:'download',state:'completed',attempt:finished,downloadBytesRead:mib},
    {id:'service',node,project:'service',state:'completed',attempt:finished},
    {id:'active',node:{...node,display_name:'Next node'},project:'download',state:'running',downloadBytesRead:mib},
  ]
  attach(QueueModal)
  const reads=()=>document.querySelector('.queue-download-transfer')!
  expect(reads().textContent).toContain('Next node')
  expect(reads().textContent).toContain('当前已读1.0 MiB')
  expect(reads().textContent).toContain('本轮下载正文3.0 MiB')
  const active=w.queue.value[2]
  active.state='user_cancelled'
  active.attempt={...finished,attempt_id:'active-attempt',request_id:'active',execution_state:'user_cancelled',result:{...finished.result!,outcome:'user_cancelled',bytes_read:1.5*mib}}
  await flushPromises()
  expect(reads().textContent).not.toContain('当前已读')
  expect(reads().textContent).toContain('本轮下载正文3.5 MiB')
  expect(document.body.textContent).toContain('已取消 · 已读 1.5 MiB')
})

it('shows a failed download state in Chinese',()=>{
 const attempt:Attempt={...node,attempt_id:'download-failure',request_id:'request-failure',requested_at:'2026-10-15T09:27:25Z',execution_state:'connection_failed',persistence_state:'saved',rule:{target_url:'https://example.test/'},result:{outcome:'connection_failed',bytes_read:0,finished_at:'2026-10-15T09:27:26Z'}}
 w.queue.value=[{id:attempt.attempt_id,node,project:'download',state:attempt.execution_state,attempt}]
 attach(QueueModal)
 expect(document.querySelector('.queue-row')?.textContent).toContain('连接失败')
 expect(document.querySelector('.queue-row')?.textContent).not.toContain('connection_failed')
})

it('defaults to one explicit service observation and retains optional repeated sampling',async()=>{
 w.project.value='service';w.serviceIds.value=['cloudflare_204'];w.openPlan([node]);attach(TestPlanModal);await flushPromises()
 const field=Array.from(document.querySelectorAll('dialog label')).map(el=>new DOMWrapper(el)).find(l=>l.text().includes('每服务采样次数'))
 expect(field).toBeDefined();expect(field!.find('select').element.value).toBe('1')
 await field!.find('select').setValue('4');await flushPromises()
 expect(document.querySelector('.plan-budget')?.textContent).toContain('服务采样 4 次')
 await field!.find('select').setValue('1');await flushPromises()
 expect(document.querySelector('.plan-budget')?.textContent).toContain('服务采样 1 次')
 vi.mocked(api.startAttempt).mockImplementation(async(_kind,body:any)=>({...node,attempt_id:'single-service',request_id:body.request_id,service_id:body.service_id,requested_at:'2026-10-18T05:00:00Z',execution_state:'completed',persistence_state:'saved',rule:{target_url:'https://cp.cloudflare.com/generate_204'},result:{outcome:'matched',http_status:204,bytes_read:0,finished_at:'2026-10-18T05:00:01Z'}}))
 button('开始检测').click();await flushPromises()
 expect(api.startAttempt).toHaveBeenCalledTimes(1)
 expect(api.startAttempt).toHaveBeenCalledWith('service',expect.objectContaining({profile_id:'sub-a',node_key:'node-a',node_identity_key:'identity-a',config_revision_key:'revision-a',service_id:'cloudflare_204',timeout_seconds:15,drift_samples:1}))
 expect(w.queue.value[0].attempt?.persistence_state).toBe('saved')
})

it('offers one Netflix choice and retains the temporary alias for history only',async()=>{
 w.project.value='service';w.serviceIds.value=['netflix_unlock'];
 const rule={service_id:'netflix_unlock',name:'Netflix',category:'Streaming',description:'Automatic selected-node DNS',result_kind:'streaming_unlock',success_criterion:'',timeout_seconds:15}
 w.catalog.value=[rule,{...rule,service_id:'netflix_unlock_ipv4',name:'Netflix temporary alias',superseded_by:'netflix_unlock'}];w.openPlan([node]);attach(TestPlanModal);await flushPromises()
 const labels=Array.from(document.querySelectorAll('.service-picker-list label'))
 expect(labels).toHaveLength(1);expect(labels[0].textContent).toContain('Netflix');expect(labels[0].textContent).not.toContain('temporary alias')
 expect(w.catalog.value).toHaveLength(2);expect(w.plan.value?.serviceIds).toEqual(['netflix_unlock'])
})

it('does not pre-select IP reputation when the catalog offers no reputation items',()=>{
  w.catalog.value=[];w.project.value='latency';w.openPlan([node]);expect(w.plan.value?.concurrency).toBe(8)
  expect(w.plan.value).toMatchObject({includeReputation:false,reputationServiceIds:[]})
})

it('omits off-region unlock items from both the round plan and progress',async()=>{
 const jp={...node,node_key:'jp',node_identity_key:'jp',country_code:'JP'},overseas={...node,node_key:'us',node_identity_key:'us',country_code:'JP'}
 w.nodes.value=[jp,overseas];w.services.value[key(overseas)]=[{...overseas,attempt_id:'geo',service_id:'cloudflare_trace',rule:{service_id:'cloudflare_trace'},result:{outcome:'profiled',details:{country_code:'US'}}} as unknown as Attempt]
 w.project.value='service';w.serviceIds.value=['chatgpt_unlock','abema_unlock'];w.openPlan([jp,overseas]);w.plan.value!.includeReputation=false
 vi.mocked(api.startAttempt).mockImplementation(async(_kind,body:any)=>({...savedDownload(body),execution_state:'running'}));vi.spyOn(api,'attempt').mockImplementation(async(_kind,id,n)=>savedDownload({...n,request_id:id}))
 await w.runPlan()
 expect(w.queue.value.map(q=>[q.node.node_key,q.serviceId])).toEqual([['jp','chatgpt_unlock'],['jp','abema_unlock'],['us','chatgpt_unlock']])
 expect((vi.mocked(api.createRound).mock.calls[0][0] as {items:unknown[]}).items).toHaveLength(3)
 w.skipByApplicableRegions.value=false;expect(w.allowedUnlockServices(overseas,['chatgpt_unlock','abema_unlock'])).toEqual(['chatgpt_unlock','abema_unlock'])
})

it('sends more than 200 nodes in one latency batch',async()=>{
 const nodes=Array.from({length:208},(_,i)=>({...node,node_key:`node-${i}`,node_identity_key:`identity-${i}`}))
 w.nodes.value=nodes;w.project.value='latency';w.openPlan(nodes);w.plan.value!.includeReputation=false
 vi.mocked(api.startLatency).mockImplementation(async(body:any)=>({batch_id:'one-batch',request_id:body.request_id,state:'completed',items:body.selections.map((n:any,i:number)=>({...n,item_id:`item-${i}`,execution_state:'completed',persistence_state:'saved'}))}) as any)
 await w.runPlan()
 expect(api.startLatency).toHaveBeenCalledTimes(1)
 expect(vi.mocked(api.startLatency).mock.calls[0][0]).toMatchObject({concurrency:8})
 expect((vi.mocked(api.startLatency).mock.calls[0][0] as any).selections).toHaveLength(208)
 expect(w.latestReportBatch.value?.items).toHaveLength(208)
 expect(w.reportSelection.value?.batch.batch_id).toBe('one-batch')
 expect(new Set(w.queue.value.map(q=>q.batchId))).toEqual(new Set(['one-batch']))
})

const completedBatch=(requestId:string):LatencyBatch=>({batch_id:'synthetic-report',request_id:requestId,state:'completed',requested_at:'2026-11-18T01:00:00Z',item_count:1,items:[{...node,batch_id:'synthetic-report',item_id:'synthetic-item',execution_state:'completed',persistence_state:'saved'}]})

it('keeps mixed queue results and retry visible after the latency portion finishes',async()=>{
 w.project.value='combined';w.openPlan([node])
 Object.assign(w.plan.value!,{projects:['latency','download'],includeReputation:false})
 vi.mocked(api.startLatency).mockImplementation(async body=>completedBatch((body as {request_id:string}).request_id))
 vi.mocked(api.startAttempt).mockImplementation(async(_kind,body:any)=>({...savedDownload(body),persistence_state:'failed',persistence_error:'synthetic disk write failure'}))
 await w.runPlan()
 expect(w.latestReportBatch.value?.batch_id).toBe('synthetic-report')
 expect(w.queue.value.find(q=>q.project==='download')?.attempt?.persistence_state).toBe('failed')
 expect(w.queueOpen.value).toBe(true)
 expect(w.reportSelection.value).toBeNull()
})

it('leaves the task window closed when a watched run finishes in the background',async()=>{
 w.project.value='latency';w.openPlan([node]);w.plan.value!.includeReputation=false
 let finish!:()=>void
 vi.mocked(api.startLatency).mockImplementation(body=>new Promise(resolve=>{finish=()=>resolve(completedBatch((body as {request_id:string}).request_id))}))
 const running=w.runPlan();await flushPromises()
 expect(w.queueOpen.value).toBe(true)
 w.queueOpen.value=false;w.page.value='history';finish();await running
 expect(w.latestReportBatch.value?.batch_id).toBe('synthetic-report')
 expect(w.queueOpen.value).toBe(false)
 expect(w.reportSelection.value).toBeNull()
})


it('keeps completed measurements visible while saving and retains their result after a failed save',async()=>{
 const at='2026-11-18T01:00:00Z'
 const attempt:Attempt={...node,attempt_id:'saving-result',request_id:'saving-request',service_id:'cloudflare_204',requested_at:at,execution_state:'completed',persistence_state:'saving',rule:{target_url:'https://fixture.invalid/'},result:{outcome:'matched',bytes_read:0,http_status:204,finished_at:at}}
 w.queue.value=[{id:attempt.request_id,node,project:'service',state:'completed',attempt}]
 attach(QueueModal)
 expect(document.querySelector('.queue-row .badge')?.textContent).toBe('通过')
 expect(document.querySelector('.cst-queue-save')?.textContent).toContain('保存中')
 w.queue.value[0].attempt={...attempt,persistence_state:'failed',persistence_error:'disk temporarily unavailable'}
 w.queue.value[0].error='disk temporarily unavailable'
 await flushPromises()
 expect(document.querySelector('.queue-row .badge')?.textContent).toBe('通过')
 expect(document.querySelector('.cst-queue-save')?.textContent).toContain('保存失败')
 expect(document.querySelector('.cst-queue-save')?.textContent).toContain('disk temporarily unavailable')
 expect(document.querySelector('.cst-queue-node')?.textContent).not.toContain('连接失败')
 expect(api.startAttempt).not.toHaveBeenCalled()
})

it('allows reviewing queued and completed items without dispatching another measurement',async()=>{
 const attempt:Attempt={...node,attempt_id:'complete',request_id:'complete',service_id:'cloudflare_204',requested_at:'2026-11-18T01:00:00Z',execution_state:'completed',persistence_state:'saved',rule:{target_url:'https://fixture.invalid/'},result:{outcome:'matched',bytes_read:0,http_status:204,finished_at:'2026-11-18T01:00:01Z'}}
 w.queue.value=[{id:'complete',node,project:'service',state:'completed',attempt},...Array.from({length:54},(_,i)=>({id:`waiting-${i}`,node:{...node,display_name:`Waiting ${i}`},project:'service' as const,state:'queued'}))]
 attach(QueueModal)
 expect(document.querySelectorAll('.queue-row')).toHaveLength(0)
 button('全部项目').click();await flushPromises()
 expect(document.querySelectorAll('.queue-row')).toHaveLength(50)
 expect(document.querySelector('.queue-row')?.textContent).toContain('通过')
 expect(document.body.textContent).toContain('Waiting 48')
 button('下一页').click();await flushPromises()
 expect(document.querySelectorAll('.queue-row')).toHaveLength(5)
 expect(document.body.textContent).toContain('Waiting 53')
 button('进行中与需留意').click();await flushPromises()
 expect(document.querySelectorAll('.queue-row')).toHaveLength(0)
 expect(api.startAttempt).not.toHaveBeenCalled();expect(api.startLatency).not.toHaveBeenCalled()
})

it('does not show a progress bar before latency admission is confirmed and separates the saving phase',async()=>{
 w.running.value=true
 w.queue.value=[{id:'unknown',node,project:'latency',state:'running'}]
 w.pendingStart.value={kind:'latency',requestId:'unknown',body:{}}
 attach(QueueModal)
 expect(document.body.textContent).toContain('正在确认启动状态')
 expect(document.querySelector('.progress-track')).toBeNull()
 w.pendingStart.value=null;w.running.value=false
 w.activeBatch.value={batch_id:'saving',request_id:'unknown',state:'saving',requested_at:'2026-11-18T01:00:00Z',item_count:1}
 await flushPromises()
 expect(document.body.textContent).toContain('正在保存结果')
 expect(Array.from(document.querySelectorAll('dialog button')).some(b=>b.textContent?.includes('取消检测'))).toBe(false)
 expect(document.querySelector('.progress-track')).not.toBeNull()
})

it('filters queue items when clicking status count pills and labels reputation probes as 出口与信誉',async()=>{
 const dupNode={...node,profile_name:'Airport A · Airport A'}
 const okAttempt:Attempt={...dupNode,attempt_id:'ok-1',request_id:'ok-1',service_id:'cloudflare_trace',requested_at:'2026-11-20T08:00:00Z',execution_state:'completed',persistence_state:'saved',rule:{target_url:'https://fixture.invalid/ip'},result:{outcome:'profiled',bytes_read:0,http_status:200,finished_at:'2026-11-20T08:00:01Z'}}
 const timeoutAttempt:Attempt={...dupNode,attempt_id:'warn-1',request_id:'warn-1',service_id:'antigravity',requested_at:'2026-11-20T08:00:00Z',execution_state:'completed',persistence_state:'saved',rule:{target_url:'https://fixture.invalid/ag'},result:{outcome:'timed_out',bytes_read:0,finished_at:'2026-11-20T08:00:05Z',error_message:'请求超过设定超时'}}
 w.catalog.value=[{service_id:'cloudflare_trace',name:'出口 IP 与 Cloudflare 机房',result_kind:'exit_profile',enabled_by_default:true} as any,{service_id:'antigravity',name:'Google Antigravity',result_kind:'unlock',enabled_by_default:false} as any]
 w.queue.value=[
  {id:'ok-1',node:dupNode,project:'service',serviceId:'cloudflare_trace',state:'completed',attempt:okAttempt},
  {id:'warn-1',node:dupNode,project:'service',serviceId:'antigravity',state:'completed',attempt:timeoutAttempt},
  {id:'wait-1',node:{...dupNode,display_name:'Node Queued'},project:'service',serviceId:'antigravity',state:'queued'}
 ]
 attach(QueueModal)
 expect(document.querySelectorAll('.queue-row')).toHaveLength(1)
 expect(document.querySelector('.queue-row')?.textContent).toContain('Airport A · 解锁检测 · Google Antigravity')
 expect(document.querySelector('.queue-row')?.textContent).not.toContain('Airport A · Airport A')
 button('已成功 1').click();await flushPromises()
 expect(document.querySelectorAll('.queue-row')).toHaveLength(1)
 expect(document.querySelector('.queue-row')?.textContent).toContain('Airport A · 出口与信誉 · 出口 IP 与 Cloudflare 机房')
 button('排队 1').click();await flushPromises()
 expect(document.querySelectorAll('.queue-row')).toHaveLength(1)
 expect(document.querySelector('.queue-row')?.textContent).toContain('Node Queued')
 button('已处理 2 / 3').click();await flushPromises()
 expect(document.querySelectorAll('.queue-row')).toHaveLength(3)
 expect(api.startAttempt).not.toHaveBeenCalled()
})

it('shows live running chips and recent completed feed during a running latency batch',async()=>{
 w.running.value=true
 w.activeBatch.value={batch_id:'live-batch',request_id:'req-live',state:'running',requested_at:'2026-11-21T01:00:00Z',item_count:40}
 w.activeBatchProgress.value={
  batch_id:'live-batch',state:'running',requested_at:'2026-11-21T01:00:00Z',
  total:40,processed:3,running:2,queued:35,all_success:2,partial_response:0,no_response:1,
  save_failed:0,not_executed:0,
  running_items:[
   {item_id:'run-1',display_name:'Node SG 01',profile_id:'profile-1',execution_state:'running',success_samples:0,total_samples:0},
   {item_id:'run-2',display_name:'Node JP 02',profile_id:'profile-1',execution_state:'running',success_samples:0,total_samples:0},
  ],
  recent_items:[
   {item_id:'done-1',attempt_id:'att-1',display_name:'Node HK 01',profile_id:'profile-1',node_key:'nk-1',node_identity_key:'id-1',config_revision_key:'rev-1',execution_state:'completed',latency_ms:210,success_samples:24,total_samples:24},
   {item_id:'done-2',attempt_id:'att-2',display_name:'Node US 01',profile_id:'profile-1',node_key:'nk-2',node_identity_key:'id-2',config_revision_key:'rev-1',execution_state:'failed',latency_ms:0,success_samples:0,total_samples:24,error_message:'context deadline exceeded'},
  ],
 }
 vi.mocked(api.latencyHistory).mockResolvedValue({
  tests:[{
   profile_id:'profile-1',node_key:'nk-1',node_identity_key:'id-1',config_revision_key:'rev-1',
   attempt_id:'att-1',display_name:'Node HK 01',node_type:'Hysteria2',requested_at:'2026-11-21T01:00:00Z',finished_at:'2026-11-21T01:00:02Z',
   status:'completed',latency_ms:210,total_samples:6,success_samples:6,failure_samples:0,persistence_state:'saved',
   samples:Array.from({length:6},(_,i)=>({seq:i+1,target:'https://speed.cloudflare.com/__down?bytes=1',timestamp:'2026-11-21T01:00:01Z',latency_ms:210,success:true})),
  }],
  has_more:false,complete:true,
 })
 attach(QueueModal)
 const text=document.body.textContent||''
 expect(text).toContain('已处理 3 / 40 个节点')
 expect(text).toContain('8%')
 expect(text).toContain('正在测 2')
 expect(text).toContain('排队 35')
 expect(text).toContain('正在检测')
 expect(text).toContain('Node SG 01')
 expect(text).toContain('Node JP 02')
 expect(text).toContain('最近完成')
 expect(text).toContain('Node HK 01')
 expect(text).toContain('210 ms')
 expect(text).toContain('Node US 01')
 expect(text).toContain('超时')
 expect(text).toContain('无响应')
 const noRespBtn=Array.from(document.querySelectorAll('.compact-count-btn')).find(b=>b.textContent?.includes('无响应')) as HTMLButtonElement
 noRespBtn.click();await flushPromises()
 expect(document.querySelectorAll('.compact-recent-row')).toHaveLength(1)
 expect(document.querySelector('.compact-recent-row')?.textContent).toContain('Node US 01')
 noRespBtn.click();await flushPromises()
 expect(document.querySelectorAll('.compact-recent-row')).toHaveLength(2)
 ;(document.querySelector('.compact-recent-row') as HTMLButtonElement).click();await flushPromises()
 expect(document.querySelector('.compact-recent-detail')?.textContent).toContain('CF')
 expect(document.querySelector('.compact-recent-detail')?.textContent).toContain('210 ms')
})
