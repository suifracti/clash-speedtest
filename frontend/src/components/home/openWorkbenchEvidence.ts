import {api} from '../../api'
import type {MeasurementRound} from '../../domain'
import {latencyTargetId} from '../../latencyTargets'
import {durableRoundPoints} from '../../measurementRounds'
import {manualLatencyPoint,type TrendPoint} from '../../presentation'
import type {ReadingEvidence} from '../../readingEvidence'
import {serviceIsProfile} from '../../sharedResults'
import {attemptRounds} from './attemptObservation'
import {readerIdentity,type ObservationReading} from './observationReading'

// The manual report may span several pages and multiple nodes. Keep only the
// selected revision; a partial page cannot establish that another site was absent.
async function fullNodeRound(e:ReadingEvidence,active:()=>boolean):Promise<MeasurementRound|undefined> {
  if(!e.roundId)return
  const identity=readerIdentity(e.node)
  let cursor=0,round:MeasurementRound|undefined
  while(active()){
    const page=await api.manualRound(e.roundId,cursor)
    if(!active())return
    if(page.round_id!==e.roundId||!Array.isArray(page.items))throw new Error('原轮次读取不完整')
    if(!round)round={...page,items:[]}
    round.items.push(...page.items.filter(item=>readerIdentity(item)===identity))
    if(!page.next_offset)return round
    if(!Number.isSafeInteger(page.next_offset)||page.next_offset<=cursor)throw new Error('原轮次分页无效')
    cursor=page.next_offset
  }
}

export async function openWorkbenchEvidence(e:ReadingEvidence,recent:MeasurementRound[],points:TrendPoint[],active:()=>boolean):Promise<ObservationReading|undefined> {
  const item=e.attempt||e.latency
  if(e.source!=='manual'||!item||!item.attempt_id||item.attempt_id!==e.attemptId||readerIdentity(item)!==readerIdentity(e.node))throw new Error('所选记录与节点配置不一致')
  const owns=(round:MeasurementRound)=>round.items.some(row=>readerIdentity(row)===readerIdentity(e.node)&&
    (row.latency?.attempt_id===e.attemptId||row.download?.attempt_id===e.attemptId||row.service?.attempt_id===e.attemptId))
  let round=recent.find(r=>(!e.roundId||r.round_id===e.roundId)&&owns(r))
  if(e.roundId&&!round){
    round=await fullNodeRound(e,active)
    if(!active())return
    if(!round||!owns(round))throw new Error('原轮次中未找到所选记录')
  }
  const rounds=round?[{...round,items:round.items.filter(i=>readerIdentity(i)===readerIdentity(e.node))}]:[]
  if(e.project==='latency'&&e.latency){
    const cached=points.find(p=>p.source==='manual'&&(!round||p.id===round.round_id)&&p.latencyTests?.some(t=>readerIdentity(t)===readerIdentity(e.node)&&t.attempt_id===e.attemptId))
    const b=cached??durableRoundPoints(rounds,'latency','all')[0]??manualLatencyPoint(e.latency,'all')
    const site=e.targetId&&e.targetId!=='all'?{target:latencyTargetId(e.targetId)??e.targetId,point:b}:undefined
    return {section:'latency',time:'history',b,site}
  }
  if(!e.attempt)throw new Error('缺少所选业务记录')
  const section=e.project==='download'?'download':e.serviceView??(serviceIsProfile(e.attempt)?'exit':'service')
  const b=attemptRounds(e.node,section,[e.attempt],rounds).find(r=>r.attempts.some(t=>t.attempt_id===e.attemptId))
  if(!b)throw new Error('原轮次中未找到所选业务')
  return {section,time:'history',attempts:{[section]:{b,pairB:e.attemptId,focus:{attempt:e.attempt,round:b}}}}
}
