import {expect,it,vi} from 'vitest'
import {readQuality} from '../nodeQuality'
import {readQualityBatch} from '../qualityBatch'
import {key,type NodeOption} from '../domain'
import type {QualityEvidence} from '../nodeQuality'
import {api} from '../api'
vi.mock('../nodeQuality',()=>({readQuality:vi.fn()}))
vi.mock('../api',()=>({api:{revisions:vi.fn(async()=>[])}}))
it('reads all 128 nodes with at most six active reads',async()=>{
 let active=0,peak=0
 vi.mocked(readQuality).mockImplementation(async()=>{peak=Math.max(peak,++active);await Promise.resolve();active--;return {since:'since',until:'until',tests:[],monitor:[],downloads:[],services:[],reads:{latency:{complete:true},monitor:{complete:true},download:{complete:true},service:{complete:true}},complete:true} as QualityEvidence})
 const nodes=Array.from({length:128},(_,i)=>({profile_id:'p',node_identity_key:String(i),config_revision_key:'r'}) as NodeOption)
 const data=await readQualityBatch(nodes,'since','until')
 expect(peak).toBe(6);expect(Object.keys(data)).toHaveLength(128);expect(data[key(nodes[127])].complete).toBe(true);expect(readQuality).toHaveBeenCalledTimes(128)
})
it('reads the saved revision scope used by node history after a subscription update',async()=>{
 const node={profile_id:'p',node_key:'new-key',node_identity_key:'i',config_revision_key:'new'} as NodeOption
 vi.mocked(api.revisions).mockResolvedValueOnce([{node_key:'old-key',config_revision_key:'old',display_name:'N',last_observed_at:'2026-10-18T00:00:00Z'}])
 vi.mocked(readQuality).mockImplementation(async n=>({since:'since',until:'until',tests:n.config_revision_key==='old'?[{attempt_id:'saved',config_revision_key:'old'}]:[],monitor:[],downloads:[],services:[],reads:{latency:{complete:true},monitor:{complete:true},download:{complete:true},service:{complete:true}},complete:true}) as unknown as QualityEvidence)
 const data=await readQualityBatch([node],'since','until')
 expect(readQuality).toHaveBeenLastCalledWith({...node,node_key:'old-key',config_revision_key:'old'},'since','until');expect(data[key(node)].tests[0].attempt_id).toBe('saved');expect(data[key(node)].complete).toBe(true)
})

it('preserves current evidence and the rest of the batch when a revision list fails',async()=>{
 const make=(id:string)=>({profile_id:'p',node_key:id,node_identity_key:id,config_revision_key:'r'}) as NodeOption
 const a=make('a'),b=make('b')
 vi.mocked(api.revisions).mockImplementation(async n=>{
  if(n.node_key==='a')throw new Error('revision query unavailable')
  return []
 })
 vi.mocked(readQuality).mockImplementation(async n=>({since:'since',until:'until',tests:[{attempt_id:n.node_key}],monitor:[],downloads:[],services:[],reads:{latency:{complete:true},monitor:{complete:true},download:{complete:true},service:{complete:true}},complete:true}) as unknown as QualityEvidence)
 try{
  const data=await readQualityBatch([a,b],'since','until')
  expect(data[key(a)].tests.map(t=>t.attempt_id)).toEqual(['a'])
  expect(data[key(a)].complete).toBe(false)
  expect(Object.values(data[key(a)].reads).every(r=>!r.complete)).toBe(true)
  expect(data[key(b)].tests.map(t=>t.attempt_id)).toEqual(['b'])
  expect(data[key(b)].complete).toBe(true)
 }finally{vi.mocked(api.revisions).mockResolvedValue([])}
})
