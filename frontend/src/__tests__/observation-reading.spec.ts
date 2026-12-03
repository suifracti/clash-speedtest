import {describe,expect,it} from 'vitest'
import {mount} from '@vue/test-utils'
import LatencyObservation from '../components/home/LatencyObservation.vue'
import {manualLatencyPoint,monitorRoundPoints} from '../presentation'
import {durableRoundPoints} from '../measurementRounds'
import type {LatencyTest,MeasurementRound,MonitorSample} from '../domain'
import {canonicalRound,roundRevision,siteComparison,siteDifference,siteObservation} from '../components/home/observationReading'

const at='2026-11-20T14:00:00Z',url='https://www.gstatic.com/generate_204'
const scope={profile_id:'sub',node_key:'node',node_identity_key:'identity',config_revision_key:'rev'}
function record(id:string,ms:number,ip:string,count=2):LatencyTest{
 return {...scope,attempt_id:id,display_name:'Fixture',node_type:'trojan',method:'https',method_version:2,source:'workbench_batch',target:'all',requested_at:at,finished_at:at,status:'completed',latency_ms:ms,total_samples:count,success_samples:count,failure_samples:0,persistence_state:'saved',
 network_path:{method:'bound',interface:'fixture',dns_mode:'bound',dns_bind_verified:true,socket_bind_verified:true,tcp_bindings:1,udp_bindings:0,address_family:'IPv4',address_source:'A',node_server_ip:ip},
 samples:Array.from({length:count},(_,i)=>({seq:i+1,target:url,timestamp:at,success:true,latency_ms:ms}))}
}
function point(id:string,ms:number,ip:string,count=2){
 return {...manualLatencyPoint(record(id,ms,ip,count),'all'),latencyPlan:{target:'all',count,timeout:5}}
}
describe('saved observation reading',()=>{
 it('requires actual endpoint, sampling plan and metric basis before reporting a delta',()=>{
  const current=point('a',100,'192.0.2.1'),prior=point('b',50,'192.0.2.1')
  expect(siteDifference(current,prior,'google')).toBe('+50 ms')
  expect(siteComparison(current,point('b',50,''),'google').reason).toContain('实际连接 IP 未确认')
  expect(siteComparison(current,point('b',50,'192.0.2.2'),'google').reason).toContain('条件不同')
  for(const b of [point('b',50,'192.0.2.2'),point('b',50,''),point('b',50,'192.0.2.1',5),{...prior,latencyPlan:undefined},{...prior,latencyPlan:{...prior.latencyPlan,timeout:3}}]){
    expect(siteDifference(current,b,'google')).toBe('不可比')
    expect(siteObservation(b,'google').value).toBe(50)
  }
 })
 it('retains HTTP sample errors, cancellation, and the recorded monitor revision without substituting the current revision',()=>{
  const t=record('failed',50,'192.0.2.1');t.samples=t.samples.map(s=>({...s,success:false,error:'connection refused'}))
  expect(siteObservation(manualLatencyPoint(t,'all'),'google').label).toBe('连接被拒绝')
  t.samples=t.samples.map(s=>({...s,error:'context canceled'}))
  expect(siteObservation(manualLatencyPoint(t,'all'),'google').label).toBe('已取消')
  const sample:MonitorSample={...scope,config_revision_key:'old',sample_id:'s',run_id:'r',display_name_snapshot:'Fixture',target:url,timestamp:at,success:true,latency:10e6,ttfb:0,probe_type:'rtt',sampling_tier:'normal'}
  const p=monitorRoundPoints([sample])[0]
  expect(p.monitorSamples).toHaveLength(1)
  expect(roundRevision(p)).toBe('old')
  expect(roundRevision({...p,monitorSamples:[]})).toBe('未知')
 })
 it('maps a manual attempt back to the full multi-item round and orders it by observation time',()=>{
  const t=record('child',50,'192.0.2.1')
  const later='2026-11-20T14:05:00Z'
  const other={...record('other',90,'192.0.2.1'),finished_at:later,samples:[{seq:1,target:'https://github.com/favicon.ico',timestamp:later,success:true,latency_ms:90}]}
  const r:MeasurementRound={round_id:'parent',state:'finished',trigger_type:'manual',started_at:'2026-11-20T12:00:00Z',items:[t,other].map(latency=>({...scope,request_id:latency.attempt_id,project:'latency',execution_state:'completed',persistence_state:'saved',latency}))}
  const [whole]=durableRoundPoints([r],'latency','all')
  expect(whole.time).toBe(later)
  expect(durableRoundPoints([r],'latency','google')[0].time).toBe(at)
  expect(canonicalRound([whole],manualLatencyPoint(t,'google'))).toBe(whole)
  expect(siteObservation(whole,'github').value).toBe(90)
 })
 it('keeps a site measured in the latest round visible while A and B show different sites',async()=>{
  const current=point('latest',100,'192.0.2.1')
  const older=record('prior',90,'192.0.2.1')
  older.samples=older.samples.map(s=>({...s,target:'https://github.com/favicon.ico'}))
  const prior=manualLatencyPoint(older,'all')
  const props={points:[prior,current],reading:{section:'latency',time:'history'} as const,targetIds:['github'],pending:''}
  const wrapper=mount(LatencyObservation,{props})
  const initial=wrapper.get('.current-sites').text()
  expect(initial).toContain('Google100 ms')
  await wrapper.setProps({reading:{...props.reading,a:prior,b:null}})
  expect(wrapper.get('.current-sites').text()).toBe(initial)
  expect(wrapper.get('tbody').text()).not.toContain('Google')
  wrapper.unmount()
 })
})
