import {attemptObservedAt} from './nodeQuality'
import {scope,type NodeOption,type NodeScope,type LatencyTest,type Attempt,type MonitorSample} from './domain'
import {latencyTargetId} from './latencyTargets'
import {monitorHTTPServices} from './presentation'

export interface ReadingEvidence {
 node:NodeOption
 project:'latency'|'download'|'service'
 source:'manual'|'monitor'
 observedAt:string
 targetId?:string
 serviceView?:'service'|'exit'
 serviceId?:string
 attemptId?:string
 roundId?:string
 batchId?:string
 runId?:string
 sampleId?:string
 trigger?:string
 latency?:LatencyTest
 attempt?:Attempt
 sample?:MonitorSample
}

export type HistoryNode=NodeOption & {
 historyEvidence?:ReadingEvidence
 historyProject?:ReadingEvidence['project']
 historySource?:ReadingEvidence['source']
 historyServiceId?:string
 historyTargetId?:string
 historyUntil?:string
}

export function evidenceNode(record:NodeScope,name:string,node?:NodeOption):NodeOption {
 return {...scope(record),display_name:name||node?.display_name||record.node_key,
  profile_name:node?.profile_name||record.profile_id,type:node?.type||'',country_code:node?.country_code||'',country_flag:node?.country_flag||''}
}
export function latencyEvidence(node:NodeOption,test:LatencyTest,targetId='all',roundId?:string):ReadingEvidence {
 return {node:evidenceNode(test,test.display_name,node),project:'latency',source:test.source==='monitor'?'monitor':'manual',
  observedAt:test.finished_at||test.requested_at,targetId,attemptId:test.attempt_id,roundId,trigger:test.source,latency:test}
}
export function attemptEvidence(node:NodeOption,project:'download'|'service',attempt:Attempt,roundId?:string):ReadingEvidence {
 return {node:evidenceNode(attempt,attempt.display_name,node),project,source:'manual',
  observedAt:attemptObservedAt(attempt),attemptId:attempt.attempt_id,
  roundId:attempt.round_id||roundId,serviceId:attempt.service_id||attempt.rule?.service_id,trigger:attempt.trigger_type,attempt}
}
export function monitorEvidence(node:NodeOption,sample:MonitorSample):ReadingEvidence {
 const http=monitorHTTPServices.find(p=>p.probeType===sample.probe_type&&p.target===sample.target)
 return {node:evidenceNode(sample,sample.display_name_snapshot,node),project:sample.probe_type.startsWith('service_')?'service':'latency',source:'monitor',
  observedAt:sample.timestamp,runId:sample.run_id,sampleId:sample.sample_id,trigger:sample.trigger_type,
  targetId:sample.target?(latencyTargetId(sample.target)||sample.target):undefined,serviceId:http?.id,sample}
}
export function batchEvidence(node:NodeOption,test:LatencyTest,batchId:string,targetId?:string,monitor=false):ReadingEvidence {
 const e=latencyEvidence(node,test,targetId)
 return monitor?{...e,source:'monitor',runId:batchId,attemptId:undefined}:{...e,batchId}
}

export function historyNodeFor(e:ReadingEvidence):HistoryNode {
 const at=Date.parse(e.observedAt)
 return {...e.node,historyEvidence:e,historyProject:e.project,historySource:e.source,historyServiceId:e.serviceId,
  historyTargetId:e.targetId,historyUntil:Number.isFinite(at)?new Date(at+1000).toISOString():undefined}
}
