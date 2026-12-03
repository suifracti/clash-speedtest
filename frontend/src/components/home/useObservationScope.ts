import {onBeforeUnmount,ref,shallowReactive,watch,type Ref} from 'vue'
import {api} from '../../api'
import type {NodeOption} from '../../domain'
import {readerIdentity} from './observationReading'
import {scopeReading,type Business,type ScopeReading} from './observationScope'

// One in-flight batch even on the desktop bridge, where a running call cannot
// be interrupted. Re-read visible priority before each batch as the list moves.
export function useObservationScope(
  nodes:Ref<NodeOption[]>,business:Ref<Business>,hours:Ref<number>,until:Ref<string>,
  revision:Ref<number>,visible:()=>NodeOption[],
){
  const active=ref(false),pending=ref(false),retryVersion=ref(0)
  const cache=shallowReactive(new Map<string,ScopeReading>())
  const failed=shallowReactive(new Set<string>())
  const cacheKey=(n:NodeOption,kind=business.value)=>JSON.stringify([kind,readerIdentity(n),kind==='exit'?n.country_code:''])
  let demand:AbortController|undefined,running=false

  async function drain(){
    if(running)return
    running=true
    try{
      while(demand){
        const job=demand
        const kind=business.value,end=until.value,start=new Date(Date.parse(end)-hours.value*3600000).toISOString()
        const remaining=new Map(nodes.value.map(n=>[readerIdentity(n),n]))
        for(const [id,n] of remaining)if(cache.has(cacheKey(n)))remaining.delete(id)
        while(remaining.size&&!job.signal.aborted){
          const batch:NodeOption[]=[]
          function take(n:NodeOption){
            const id=readerIdentity(n),member=remaining.get(id)
            if(batch.length<64&&member){batch.push(member);remaining.delete(id)}
          }
          for(const n of visible())take(n)
          for(const n of remaining.values()){if(batch.length===64)break;take(n)}
          try{
            const rows=await api.observationScope(batch,kind,start,end,job.signal)
            if(job.signal.aborted)break
            const byID=new Map(rows.map(row=>[readerIdentity(row),row]))
            for(const n of batch){
              const id=cacheKey(n),row=byID.get(readerIdentity(n))
              if(!row){failed.add(id);continue}
              cache.set(id,scopeReading(n,kind,row))
              failed.delete(id)
              if(kind==='service'||kind==='exit'){
                const other=kind==='service'?'exit':'service',otherID=cacheKey(n,other)
                cache.set(otherID,scopeReading(n,other,row))
                failed.delete(otherID)
              }
            }
          }catch{
            if(!job.signal.aborted)for(const n of batch)failed.add(cacheKey(n))
          }
          if(remaining.size&&!job.signal.aborted)await new Promise(resolve=>setTimeout(resolve,0))
        }
        if(demand===job)demand=undefined
      }
    }finally{running=false;pending.value=false}
  }

  watch([active,nodes,business,hours,until,revision,retryVersion],(next,prev)=>{
    demand?.abort()
    if(next[3]!==prev[3]||next[4]!==prev[4]||next[5]!==prev[5]){cache.clear();failed.clear()}
    demand=active.value?new AbortController():undefined
    pending.value=!!demand
    if(demand)void drain()
  },{flush:'post'})
  onBeforeUnmount(()=>{demand?.abort();demand=undefined})
  return {active,pending,reading:(n:NodeOption)=>cache.get(cacheKey(n)),failed:(n:NodeOption)=>failed.has(cacheKey(n)),retry:()=>retryVersion.value++}
}
