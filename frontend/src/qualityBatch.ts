import {key,type NodeOption} from './domain'
import {readQuality,type QualityEvidence} from './nodeQuality'
import {api} from './api'

const readKinds=['latency','monitor','download','service'] as const
const readError=(error:unknown)=>error instanceof Error?error.message:String(error)
function markIncomplete(evidence:QualityEvidence,error:unknown){
 for(const kind of readKinds)if(evidence.reads[kind].complete)evidence.reads[kind]={complete:false,error:readError(error)}
}

// Use the same saved revision choices and exact scopes as NodeDetailModal.
async function readNodeHistory(node:NodeOption,since:string,until:string){
 const history=await api.revisions(node).then(revisions=>({revisions}),error=>({revisions:[],error:readError(error)}))
 const evidence=await readQuality(node,since,until).catch((error:unknown):QualityEvidence=>{
  const unavailable={complete:false,error:readError(error)}
  return {since,until,tests:[],monitor:[],downloads:[],services:[],reads:{latency:unavailable,monitor:unavailable,download:unavailable,service:unavailable},complete:false}
 })
 if('error' in history)markIncomplete(evidence,history.error)
 const {revisions}=history
 for(const revision of revisions.filter(r=>r.config_revision_key!==node.config_revision_key)){
  const older=await readQuality({...node,node_key:revision.node_key,config_revision_key:revision.config_revision_key},since,until).catch((error:unknown)=>{markIncomplete(evidence,error);return null})
  if(!older)continue
  evidence.tests.push(...older.tests);evidence.monitor.push(...older.monitor)
  evidence.downloads.push(...older.downloads);evidence.services.push(...older.services)
  for(const kind of readKinds)if(evidence.reads[kind].complete&&!older.reads[kind].complete)evidence.reads[kind]=older.reads[kind]
 }
 evidence.complete=Object.values(evidence.reads).every(r=>r.complete)
 return evidence
}

export async function readQualityBatch(nodes:NodeOption[],since:string,until:string){
 const data:Record<string,QualityEvidence>={};let next=0
 async function worker(){
  while(next<nodes.length){
   const node=nodes[next++]
   data[key(node)]=await readNodeHistory(node,since,until)
  }
 }
 await Promise.all(Array.from({length:Math.min(6,nodes.length)},()=>worker()))
 return data
}
