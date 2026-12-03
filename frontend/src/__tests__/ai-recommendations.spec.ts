import {expect,it} from 'vitest'
import {key,type Attempt,type NodeOption,type ServiceRule} from '../domain'
import type {QualityEvidence} from '../nodeQuality'
import {candidateDiff,isRecommendation,recommend} from '../recommendations'

const rules=[
 {service_id:'gemini_unlock',name:'Gemini',category:'AI',result_kind:'unlock'},
 {service_id:'antigravity',name:'Antigravity',category:'AI',result_kind:'account_availability',rule_version:7},
 {service_id:'grok_web',name:'Grok',category:'AI',result_kind:'web_access'},
] as ServiceRule[]
const line=(id:string,profile='p'):NodeOption=>({profile_id:profile,node_key:id,node_identity_key:id,config_revision_key:'rev',display_name:id,profile_name:profile,country_code:'JP',country_flag:'',type:'ss'})
const stamp=(day:number)=>`2026-12-0${day}T04:00:00Z`
function saved(node:NodeOption,day:number,outcome:string,outcomes:string[]=[],planned=outcomes.length):Attempt{
 const records=outcomes.map((o,i)=>({index:i+1,outcome:o,status:o==='matched'?'passed':o==='timed_out'?'failed':'blocked',google_region:o==='region_blocked'?'CN':'JP',cf_country:'HK',ip:'203.0.113.8'}))
 return {...node,attempt_id:node.node_key+day,request_id:'fixture',service_id:'antigravity',requested_at:stamp(day),execution_state:'completed',persistence_state:'saved',
  rule:{rule_version:7,service_id:'antigravity',method:'POST',target_url:'https://example.invalid',drift_samples:planned||undefined},
  result:{outcome,finished_at:stamp(day),bytes_read:0,details:planned?{drift_samples_planned:String(planned),drift_samples_completed:String(records.length),sample_success:String(records.filter(s=>s.status==='passed').length),sample_records:JSON.stringify(records)}:{}}}
}
const pass=(n:NodeOption,day:number,count:number)=>saved(n,day,'matched',Array<string>(count).fill('matched'))
function verified(a:Attempt,path:Record<string,unknown>={}):Attempt{
 const rule={...a.rule,result_kind:'account_availability',success_criterion:'fixture: observe a model answer',
  timeout_seconds:(a.rule.drift_samples??1)>=4?30:15,redirect_policy:'do_not_follow'}
 return {...a,rule,result:{...a.result!,details:{...a.result!.details,network_path:JSON.stringify({
  method:'physical_socket_v1',interface:'Ethernet',dns_mode:'physical_dns',socket_bind_verified:true,
  dns_bind_verified:true,address_family:'ipv4',address_source:'physical_ipv4_dns',...path,
 })}}}
}
const swing=(n:NodeOption,day:number)=>verified(saved(n,day,'flapping',[
 ...Array<string>(4).fill('matched'),...Array<string>(4).fill('region_blocked'),
]))
function run(rows:[NodeOption,Attempt[]][],service?:string){
 const data:Record<string,QualityEvidence>={}
 for(const [node,services] of rows)data[key(node)]={services,tests:[],downloads:[],monitor:[],since:stamp(1),until:stamp(7),complete:true,
  reads:{latency:{complete:true},monitor:{complete:true},download:{complete:true},service:{complete:true}}}
 return recommend(rows.map(([n])=>n),data,rules,{ai:service},{airportId:n=>n.profile_id})
}
it('prefers one 8/8 line to a larger 1/1 cohort, leaving single observations eligible',()=>{
 const a=line('A'),b=line('B'),c=line('C')
 const picks=run([[a,[pass(a,4,1)]],[b,[pass(b,3,1)]],[c,[pass(c,2,8)]]]).ai
 expect(picks.map(p=>p.node.node_key)).toEqual(['C','A'])
 expect(picks.every(isRecommendation)).toBe(true)
 expect(picks[0].basis).toContain('模型回答判据通过 · 8/8 次通过 · 同条件 1/1 轮通过')
 expect(picks[1].basis).toContain('1/1 次通过 · 单次采样')
 expect(candidateDiff(picks[0],picks[1],'ai')).toContain('检测条件不同')
})
it('keeps explicit rejection, timeout, quota, skipped probes and Grok entry evidence distinct',()=>{
 const n=line('A'),four=Array<string>(4).fill('matched')
 for(const [outcome,rest,label] of [
  ['flapping','region_blocked','地区受限 4 次'],['unknown','timed_out','超时 4 次'],
  ['rate_limited','rate_limited','限流 4 次'],['unknown','not_executed','未执行 4 次'],
 ]){
  const mixed=saved(n,3,outcome,[...four,...Array<string>(4).fill(rest)])
  const result=run([[n,[pass(n,1,8),mixed]]])
  expect(result.ai).toEqual([])
  const note=result.aiObservations[0]!
  expect(isRecommendation(note)).toBe(false)
  expect(note.basis).toContain(label)
  expect(note.basis).toContain('4/8 次通过')
  expect(note.aiEvidence!.rejected).toBe(rest==='region_blocked'?1:0)
 }
 const grok={...saved(n,3,'reachable'),service_id:'grok_web'}
 const selected=run([[n,[grok,pass(n,4,8)]]],'grok_web')
 expect(selected.ai).toEqual([])
 expect(selected.aiObservations[0].basis).toContain('网页入口可达，模型调用待确认')
})
it('uses same-condition history, isolates revisions and paths, separates Google and CF changes',()=>{
 const a=line('A'),b=line('B'),agPass=pass(a,5,4),mixed=saved(a,2,'flapping',['matched','matched','matched','region_blocked'])
 const clean=pass(b,4,4),oldFailure={...mixed,node_key:'old',config_revision_key:'old',result:{...mixed.result!,finished_at:stamp(6)}}
 const otherPath={...mixed,...b,attempt_id:'ipv6',result:{...mixed.result!,details:{...mixed.result!.details,network_path:'{"address_family":"IPv6"}'}}}
 const otherRule={...mixed,...b,attempt_id:'v5',rule:{...mixed.rule,rule_version:5}}
 const result=run([[a,[agPass,mixed]],[b,[clean,oldFailure,otherPath,otherRule]]]).ai
 expect(result.map(p=>p.node.node_key)).toEqual(['B','A'])
 expect(result[1].basis).toContain('同条件 1/2 轮通过 · 1 轮有明确拒绝')
 expect(result[1].basis).toContain('Google 地区 JP、CN（漂移）')
 expect(result[0].basis).toContain('同条件 1/1 轮通过')
 expect(result[0].basis).toContain('另有 2 轮检测条件不同')
 expect(result[0].inspectionScope).toMatchObject({node_key:'B',config_revision_key:'rev'})
 const cf=pass(a,2,4)
 cf.result!.details!.ip_drift_detected='true'
 const cfPicks=run([[a,[cf]],[b,[clean]]]).ai
 expect(cfPicks.map(p=>p.node.node_key)).toEqual(['B','A'])
 expect(cfPicks[1].basis).toContain('Google 地区 JP · CF 观察到出口 IP 漂移')
 expect(cfPicks[1].basis).not.toContain('地区受限')
 expect(isRecommendation(cfPicks[1])).toBe(true)
})
it('keeps aggregate-only passes, rejects contradictory sample details, and prefers a known different airport on a tie',()=>{
 const a=line('A'),b=line('B'),c=line('C','p2')
 const legacy=saved(a,2,'matched')
 expect(run([[a,[legacy]]]).ai[0].basis).toContain('仅有汇总记录')
 legacy.result!.details={sample_success:'4',sample_total:'4',sample_planned:'4'}
 expect(run([[a,[legacy]]]).ai[0].basis).toContain('4/4 次通过 · 仅有汇总记录')
 const mixed=saved(a,3,'flapping')
 mixed.result!.details={sample_success:'1',sample_total:'2',sample_planned:'2',observed_outcomes:'matched, timed_out'}
 const partial=run([[a,[mixed]]]).aiObservations[0]
 expect(partial.basis).toContain('已记录超时')
 expect(partial.aiEvidence!.rejected).toBe(0)
 const contradictory=saved(a,3,'matched',['matched','rate_limited'])
 contradictory.result!.details!.sample_success='2'
 const conflict=run([[a,[contradictory]]])
 expect(conflict.ai).toEqual([])
 expect(conflict.aiObservations[0].basis).toContain('逐次记录与汇总计数不一致')
 expect(conflict.aiObservations[0].basis).not.toMatch(/\d+\/\d+ 次通过/)
 const picks=run([[a,[pass(a,5,4)]],[b,[pass(b,4,4)]],[c,[pass(c,3,4)]]]).ai
 expect(picks.map(p=>p.node.node_key)).toEqual(['A','C'])
 expect(candidateDiff(picks[0],picks[1],'ai')).toContain('不同机场')
})
it('credits only observed CF diversity when equivalent backup lines share an airport',()=>{
 const a=line('A'),b=line('B'),c=line('C'),d=line('D')
 const absent=pass(b,4,1),distinct=pass(c,3,1)
 absent.result!.details!.sample_records=JSON.stringify([{index:1,outcome:'matched',status:'passed',google_region:'JP'}])
 distinct.result!.details!.sample_records=JSON.stringify([{index:1,outcome:'matched',status:'passed',google_region:'JP',ip:'203.0.113.9'}])
 const picks=run([[a,[pass(a,6,1)]],[b,[absent]],[c,[distinct]],[d,[pass(d,5,1)]]]).ai
 expect(picks.map(p=>p.node.node_key)).toEqual(['A','C'])
 expect(candidateDiff(picks[0],picks[1],'ai')).toContain('本轮 CF 观察到的出口不同')
 const withoutIp=run([[a,[pass(a,6,1)]],[b,[absent]]]).ai
 expect(candidateDiff(withoutIp[0],withoutIp[1],'ai')).not.toContain('出口不同')
})

it('prefers repeated Google and CF observations to absent observations at equal business evidence',()=>{
 const observed=line('observed'),missing=line('missing')
 const known=pass(observed,2,4),unknown=pass(missing,3,4)
 unknown.result!.details!.sample_records=JSON.stringify(Array.from({length:4},(_,i)=>({index:i+1,status:'passed',outcome:'matched'})))
 const picks=run([[missing,[unknown]],[observed,[known]]]).ai
 expect(picks.map(p=>p.node.node_key)).toEqual(['observed','missing'])
 expect(candidateDiff(picks[0],picks[1],'ai')).toContain('缺少重复的 Google 地区观察')
 expect(isRecommendation(picks[1])).toBe(true)
})
it('retains timeout and quota reasons in history after a later complete business pass',()=>{
 const n=line('history')
 const timeout=saved(n,1,'timed_out',['timed_out']),quota=saved(n,2,'rate_limited',['rate_limited'])
 const [candidate]=run([[n,[timeout,quota,pass(n,3,1)]]]).ai
 expect(candidate.basis).toContain('2 轮未确认')
 expect(candidate.basis).toContain('超时')
 expect(candidate.basis).toContain('限流')
 expect(candidate.aiEvidence!.rejected).toBe(0)
})
it('ranks two reproducible passes above three passes interrupted by explicit denials',()=>{
 const mixed=line('mixed'),consistent=line('consistent')
 const refused=(day:number)=>saved(mixed,day,'region_blocked',Array<string>(4).fill('region_blocked'))
 const picks=run([
  [mixed,[pass(mixed,1,4),refused(2),pass(mixed,3,4),refused(4),pass(mixed,5,4)]],
  [consistent,[pass(consistent,1,4),pass(consistent,4,4)]],
 ]).ai
 expect(picks.map(p=>p.node.node_key)).toEqual(['consistent','mixed'])
 expect(picks[1].basis).toContain('3/5 轮通过 · 2 轮有明确拒绝')
})

it('keeps an 8-sample business swing visible after a 1/1 pass without changing strict history',()=>{
 const latest=line('latest'),steady=line('steady')
 const picks=run([[latest,[verified(pass(latest,5,1)),swing(latest,4)]],[steady,[verified(pass(steady,3,1))]]]).ai
 expect(picks.map(p=>p.node.node_key)).toEqual(['steady','latest'])
 expect(picks.every(isRecommendation)).toBe(true)
 const risky=picks[1]
 expect(risky.aiEvidence).toMatchObject({passed:1,rejected:0,confirmedRate:1,coverage:1})
 expect(risky.basis).toContain('同条件 1/1 轮通过')
 expect(risky.basis).toContain('业务摇摆')
 expect(risky.basis).toContain('4 次明确拒绝（地区受限）')
 expect(risky.basis).toContain('拒绝后仅确认 1 次通过')
 expect(candidateDiff(picks[0],risky,'ai')).toContain('最近明确拒绝后的通过证据不足')
 expect(risky.at).toBe(stamp(5))
})

it.each(['path','missing path','unknown path','unverified path','rule version','rule criterion','missing criterion',
 'old rule on both','account','node key','identity','missing identity','revision','timeout','quota','HTTP 429','legacy summary'] as const)(
 'does not add cross-sample rejection risk for %s',control=>{
  const a=line('newer'),b=line('older'),recent=verified(pass(a,5,1)),comparison=verified(pass(b,3,1))
  let earlier=swing(a,4)
  switch(control){
   case 'path':earlier=verified(earlier,{address_family:'ipv6'});break
   case 'missing path':delete earlier.result!.details!.network_path;delete recent.result!.details!.network_path;break
   case 'unknown path':earlier=verified(earlier,{address_source:'unknown'});recent.result!.details!.network_path=earlier.result!.details!.network_path;break
   case 'unverified path':earlier=verified(earlier,{socket_bind_verified:false});recent.result!.details!.network_path=earlier.result!.details!.network_path;break
   case 'rule version':earlier.rule.rule_version=6;break
   case 'old rule on both':earlier.rule.rule_version=6;recent.rule.rule_version=6;break
   case 'rule criterion':earlier.rule.success_criterion='different criterion';break
   case 'missing criterion':delete earlier.rule.success_criterion;delete recent.rule.success_criterion;break
   case 'account':earlier.profile_id='different';break
   case 'node key':earlier.node_key='different';break
   case 'identity':earlier.node_identity_key='different';break
   case 'missing identity':earlier.node_identity_key='';break
   case 'revision':earlier.config_revision_key='different';break
   case 'timeout':earlier=verified(saved(a,4,'unknown',['matched','timed_out','timed_out','timed_out']));break
   case 'quota':earlier=verified(saved(a,4,'rate_limited',['matched','rate_limited'],4));break
   case 'HTTP 429':earlier=verified(saved(a,4,'unknown',['matched','http_rejected'],4))
    earlier.result!.details!.sample_records=JSON.stringify([{index:1,outcome:'matched',status:'passed'},
     {index:2,outcome:'http_rejected',status:'blocked',http_status:429}]);break
   case 'legacy summary':earlier=verified(saved(a,4,'flapping',['matched','timed_out']));
    delete earlier.result!.details!.sample_records;earlier.result!.details!.sample_failure='1';break
  }
  const picks=run([[a,[recent,earlier]],[b,[comparison]]]).ai
  expect(picks.map(p=>p.node.node_key)).toEqual(['newer','older'])
  expect(picks[0].basis).not.toContain('拒绝后')
 })

it('improves ranking with repeat passes after the last documented refusal without clearing it',()=>{
 const recovered=line('recovered'),pending=line('pending'),steady=line('steady')
 const recoveredHistory=[verified(pass(recovered,6,1)),swing(recovered,2),verified(pass(recovered,4,4))]
 const pendingHistory=[verified(pass(pending,7,1)),swing(pending,5),verified(pass(pending,3,4))]
 const picks=run([[pending,pendingHistory],[recovered,recoveredHistory]]).ai
 expect(picks.map(p=>p.node.node_key)).toEqual(['recovered','pending'])
 expect(picks[0].aiEvidence).toMatchObject({passed:1,rejected:0})
 expect(picks[0].basis).toContain('业务摇摆')
 expect(picks[0].basis).toContain('拒绝后已确认 5 次通过')
 expect(picks[0].basis).toContain('保留历史风险')
 expect(picks[1].basis).toContain('拒绝后仅确认 1 次通过')
 const withSteady=run([[recovered,recoveredHistory],[steady,[verified(pass(steady,3,1))]]]).ai
 expect(withSteady.map(p=>p.node.node_key)).toEqual(['steady','recovered'])
})

it('accepts fully verified literal-IP paths and independent newer real 1/1 summaries',()=>{
 const n=line('literal')
 const literal={dns_mode:'node_literal_no_dns',address_source:'literal_ip',dns_bind_verified:false}
 const refusal=verified(saved(n,2,'region_blocked',Array<string>(8).fill('region_blocked')),literal)
 const single=(day:number)=>{
  const a=verified(pass(n,day,1),literal)
  a.result!.details={network_path:a.result!.details!.network_path,execution_status:'executed',
   sample_semantics_version:'2',sample_planned:'1',sample_total:'1',sample_success:'1',sample_completion:'complete'}
  return a
 }
 const sample=single(5)
 const [pending]=run([[n,[refusal,sample,sample]]]).ai
 expect(pending.basis).toContain('8 次明确拒绝（地区受限）')
 expect(pending.basis).not.toContain('业务摇摆')
 expect(pending.basis).toContain('拒绝后仅确认 1 次通过')
 const [improved]=run([[n,[refusal,single(4),sample]]]).ai
 expect(improved.aiEvidence).toMatchObject({passed:2,rejected:0})
 expect(improved.basis).toContain('拒绝后已确认 2 次通过，保留历史风险')
})

it('still applies cross-sample risk when choosing between same-airport and independent backups',()=>{
 const first=line('first'),steady=line('steady'),risky=line('risky','p2')
 const picks=run([
  [first,[verified(pass(first,5,4))]],
  [risky,[verified(pass(risky,6,1)),swing(risky,4)]],
  [steady,[verified(pass(steady,3,1))]],
 ]).ai
 expect(picks.map(p=>p.node.node_key)).toEqual(['first','steady'])
})
