import {flushPromises,mount} from '@vue/test-utils'
import {afterEach,describe,expect,it,vi} from 'vitest'
import {api} from '../api'
import type {Attempt,NetworkPath,NodeOption} from '../domain'
import AttemptObservation from '../components/home/AttemptObservation.vue'
import {openWorkbenchEvidence} from '../components/home/openWorkbenchEvidence'
import {attemptEvidence} from '../readingEvidence'
import {scopeReading} from '../components/home/observationScope'
import {attemptRounds,downloadComparison,type AttemptBusiness,type AttemptReading} from '../components/home/attemptObservation'
import {oldDownload,oldService} from './fixtures/quality-evidence'

const node:NodeOption={...oldDownload,profile_name:'测试',display_name:'同名节点',type:'trojan',country_code:'HK',country_flag:''}
const path:NetworkPath={method:'bound',interface:'fixture',dns_mode:'bound',dns_bind_verified:true,socket_bind_verified:true,tcp_bindings:1,udp_bindings:0,address_family:'IPv4',address_source:'A'}
function download(id:string,day:number,round:string):Attempt{
 const at='2026-10-'+String(day).padStart(2,'0')+'T12:00:00Z'
 return {...oldDownload,...node,attempt_id:id,round_id:round,trigger_type:'manual',source:'workbench',node_type:'trojan',requested_at:at,finished_at:at,
  rule:{...oldDownload.rule,rule_version:4,network_path_method:path.method,physical_interface:path.interface,dns_mode:path.dns_mode},
  result:{...oldDownload.result!,finished_at:at,network_path:path,samples:[{elapsed_ns:1e9,speed_mbps:8,cumulative_bytes:2097152},{elapsed_ns:2.5e9,speed_mbps:16,cumulative_bytes:5242880}]}}
}
function service(id:string,serviceId:string,day:number,round:string,outcome:string,details:Record<string,unknown>={}):Attempt{
 const d=download(id,day,round)
 return {...d,service_id:serviceId,rule:{...oldService.rule,name:serviceId,rule_version:2,method:'GET',success_criterion:'fixture'},result:{...d.result!,outcome,details}}
}
function view(kind:AttemptBusiness,records:Attempt[]){
 const wrapper=mount(AttemptObservation,{props:{kind,node,records,rounds:[],reading:{}}})
 let reading:AttemptReading={}
 wrapper.setProps({onChange:(patch:Partial<AttemptReading>)=>{reading={...reading,...patch};void wrapper.setProps({reading})}})
 return wrapper
}
afterEach(()=>vi.restoreAllMocks())
describe('整轮与单项阅读',()=>{
 it('requires a specific download in a multi-item round, compares the actual previous try and keeps curves attached to that try',async()=>{
  const a=download('a',10,'today'),other=download('second',10,'today'),b=download('b',9,'yesterday')
  b.result!.samples=b.result!.samples!.map(s=>({...s,elapsed_ns:s.elapsed_ns*2,speed_mbps:s.speed_mbps!/2}))
  const previous=vi.spyOn(api,'previousAttempt').mockResolvedValue(b)
  const w=view('download',[a,other,b,{...a,attempt_id:'cross',config_revision_key:'older'}])
  await flushPromises()
  expect(w.findAll('.attempt-download')).toHaveLength(2)
  expect(previous).not.toHaveBeenCalled()
  await w.get('[aria-label="选择 A 下载尝试"]').setValue('second');await flushPromises()
  expect(previous).toHaveBeenCalledWith('download','second',expect.objectContaining({config_revision_key:node.config_revision_key}))
  expect(w.get('p').text()).toContain('0.00 MiB/s')
  await w.get('.attempt-download button').trigger('click');await flushPromises()
  expect(w.get('.attempt-curve').attributes('aria-label')).toBe('下载采样曲线 a')
  const axes=w.get('.attempt-curve figcaption').text()
  const currentPath=w.get('.attempt-curve svg path:nth-child(2)').attributes('d')
  await w.get('[aria-label="单项历史记录"]').setValue('b');await flushPromises()
  expect(w.get('.attempt-curve').attributes('aria-label')).toBe('下载采样曲线 b')
  expect(w.get('.attempt-curve figcaption').text()).toBe(axes)
  expect(w.get('.attempt-curve small').text()).toContain('5 秒')
  expect(w.get('.attempt-curve svg path:nth-child(2)').attributes('d')).not.toBe(currentPath)
  expect(w.get('[aria-label="选择 A 下载尝试"]').element).toHaveProperty('value','second')
  expect(w.text()).not.toContain('cross');w.unmount()
 })
 it('reads the whole linked round across pages, discards stale requests and preserves the shared service reader',async()=>{
  const cf=service('cf','cloudflare_challenge',10,'manual-one','challenge'),sibling=service('second','gemini',10,'manual-one','unlocked')
  const row=(t:Attempt)=>({...node,config_revision_key:t.config_revision_key,project:'service' as const,request_id:t.request_id,service_id:t.service_id,service:t,execution_state:t.execution_state,persistence_state:t.persistence_state})
  const round={round_id:'manual-one',trigger_type:'manual' as const,state:'completed',started_at:cf.requested_at}
  const apiRead=vi.spyOn(api,'manualRound')
    .mockResolvedValueOnce({...round,items:[row(cf)],next_offset:50})
    .mockResolvedValueOnce({...round,items:[row({...sibling,config_revision_key:'older'}),row(sibling)]})
  const e={...attemptEvidence(node,'service',cf),serviceView:'service' as const}
  const result=await openWorkbenchEvidence(e,[],[],()=>true)
  expect(apiRead.mock.calls).toEqual([['manual-one',0],['manual-one',50]])
  expect(result?.section).toBe('service')
  expect(result?.attempts?.service?.b?.attempts.map(a=>a.attempt_id)).toEqual(['cf','second'])
  expect(result?.attempts?.service?.focus?.attempt.attempt_id).toBe('cf')
  let active=true
  apiRead.mockImplementationOnce(async()=>{active=false;return {...round,items:[row(cf)],next_offset:50}})
  expect(await openWorkbenchEvidence(e,[],[],()=>active)).toBeUndefined()
  expect(apiRead).toHaveBeenCalledTimes(3)
 })
 it('counts an IPPure result with a refused CF subquery as a scope warning',()=>{
  const a=service('pure','ippure_ip_quality',10,'one','profiled',{risk_score:'20',risk_direction:'lower_is_better',risk_scale_max:'100',cf_status:'HTTP 403'})
  expect(scopeReading(node,'exit',{...node,attempts:[a]}).segment).toBe('warn')
  const ok={...a,result:{...a.result!,details:{...a.result!.details,cf_status:'已取得',cf_risk_score:'10'}}}
  expect(scopeReading(node,'exit',{...node,attempts:[ok]}).segment).toBe('good')
 })
 it('refuses differences for old budgets, different targets, path, source and revision',()=>{
  const a=download('a',10,'one'),b=download('b',9,'two')
  for(const other of [{...b,rule:{...b.rule,rule_version:3}},{...b,rule:{...b.rule,maximum_duration_ns:1}},
    {...b,result:{...b.result!,target_url:'https://other.test/data'}},{...b,result:{...b.result!,network_path:{...path,address_family:'IPv6'}}},
    {...b,source:'unknown'},{...b,config_revision_key:'r2'}])
   expect(downloadComparison(a,other).value).toBe('不可比')
  expect(downloadComparison(a,{...b,result:{...b.result!,bytes_read:2621440,samples:[]}}).value).toBe('+1.00 MiB/s')
 })
 it('ignores a stale predecessor after switching attempts and excludes an expired unpinned round',async()=>{
  const a=download('a',10,'one'),b=download('b',9,'two'),old=download('old',1,'old')
  let release!:(record:Attempt)=>void
  vi.spyOn(api,'previousAttempt').mockImplementationOnce(()=>new Promise(resolve=>release=resolve)).mockResolvedValue(null)
  const w=view('download',[a,b,old]);await w.setProps({since:Date.parse('2026-10-05')})
  await w.get('[aria-label="选择业务整轮 A"]').setValue('round:two');await flushPromises()
  release(old);await flushPromises()
  expect(w.get('.attempt-context').text()).toContain('无已确认的同条件前次')
  expect(w.find('option[value="round:old"]').exists()).toBe(false);w.unmount()
 })
 it('keeps missing services empty in B when inspecting another round of the same service',async()=>{
  const a=service('a','gemini',10,'one','unlocked'),cloud=service('cloud','cloudflare_challenge',10,'one','challenge')
  const older=service('older','gemini',9,'two','timed_out',{sample_planned:'8'}),diff=service('diff','custom',8,'three','http_rejected')
  const w=view('service',[a,cloud,older,diff]);await flushPromises()
  await w.get('[aria-label="选择业务整轮 B"]').setValue('round:three');await flushPromises()
  const row=()=>w.findAll('tbody tr').find(r=>r.get('th').text()==='gemini')!
  expect(row().findAll('td')[1].text()).toContain('该轮未测')
  await row().get('button').trigger('click');await flushPromises()
  expect(w.get('[aria-label="单项历史记录"]').findAll('option').map(o=>o.attributes('value'))).toEqual(['a','older'])
  await w.get('[aria-label="单项历史记录"]').setValue('older');await flushPromises()
  expect(w.get('.attempt-evidence').text()).toContain('超时')
  expect(w.get('[aria-label="选择业务整轮 B"]').element).toHaveProperty('value','round:three')
  expect(row().findAll('td')[1].text()).toBe('该轮未测');w.unmount()
 })
 it('separates the same vendor by observed address family and accepts an IPv6-only source',async()=>{
  const v6=service('v6','ipquery_ip_quality',10,'one','profiled',{ip:'2001:db8::1',risk_score:'15'})
  const v4=service('v4','ipquery_ip_quality',9,'two','profiled',{ip:'192.0.2.1',risk_score:'90'})
  expect(attemptRounds(node,'exit',[v6,{...v6,config_revision_key:'old'}],[])[0].attempts).toHaveLength(1)
  const w=view('exit',[v6,v4]);await flushPromises();await w.get('[aria-label="选择业务整轮 B"]').setValue('round:two');await flushPromises()
  const [ipv6,ipv4]=w.findAll('.attempt-observation > table tbody tr')
  expect(ipv6.text()).toContain('IPv6');expect(ipv6.findAll('td')[1].text()).toBe('该轮未测')
  expect(ipv4.findAll('td')[0].text()).toBe('该轮未测')
  await ipv6.get('button').trigger('click');await flushPromises()
  expect(w.get('[aria-label="单项历史记录"]').findAll('option')).toHaveLength(1)
  expect(w.get('.attempt-evidence pre').text()).toContain('2001:db8::1');w.unmount()
 })
})
