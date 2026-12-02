import {computed,nextTick,onBeforeUnmount,onMounted,ref,shallowRef,watch,type Ref} from 'vue'
import {key,type NodeOption} from '../../domain'

// The document owns vertical scrolling. The row group keeps its original
// horizontal scrolling and natural row heights.
export function useWorkbenchWindow(nodes:Ref<NodeOption[]>,active:Ref<boolean>){
  const container=shallowRef<HTMLElement>()
  const top=ref(0),height=ref(window.innerHeight),estimate=ref(60)
  const measured=new Map<string,number>(),revision=ref(0)
  const virtual=computed(()=>nodes.value.length>20)
  const offsets=computed(()=>{
    const result=[0]
    if(virtual.value){
      void revision.value
      for(const n of nodes.value)result.push(result[result.length-1]!+(measured.get(key(n))??estimate.value))
    }
    return result
  })
  function indexAt(y:number){
    const ends=offsets.value
    let low=0,high=nodes.value.length-1
    while(low<high){
      const mid=Math.floor((low+high)/2)
      if(ends[mid+1]!<=y)low=mid+1
      else high=mid
    }
    return low
  }
  const target=shallowRef<NodeOption>()
  const targetIndex=computed(()=>target.value?nodes.value.findIndex(n=>key(n)===key(target.value!)&&n.node_key===target.value!.node_key):-1)
  const windowTop=computed(()=>{
    if(!virtual.value)return 0
    const i=targetIndex.value
    // Keep a requested row mounted while delayed evidence changes the spacer
    // above it. Its real DOM bounds determine the final document scroll.
    if(i>=0&&(i<indexAt(top.value)-4||i>indexAt(top.value+height.value)+4))return offsets.value[i]!-height.value/2
    return top.value
  })
  const start=computed(()=>virtual.value?Math.max(0,indexAt(windowTop.value)-4):0)
  const end=computed(()=>virtual.value?Math.min(nodes.value.length,indexAt(windowTop.value+height.value)+5):nodes.value.length)
  const rendered=computed(()=>virtual.value?nodes.value.slice(start.value,end.value):nodes.value)
  const before=computed(()=>offsets.value[start.value]||0)
  const after=computed(()=>virtual.value?offsets.value[nodes.value.length]!-offsets.value[end.value]!:0)
  let observer:ResizeObserver|undefined,frame=0,lastWidth=0
  function releaseTarget(){target.value=undefined}
  function targetRow(n:NodeOption){
    return Array.from(container.value?.querySelectorAll<HTMLElement>('[data-node-key]')||[]).find(el=>el.dataset.nodeKey===key(n))
  }
  function alignRow(row:HTMLElement){
    const bounds=row.getBoundingClientRect()
    if(!bounds.height)return
    const bottom=window.innerHeight
    const head=Math.max(0,container.value?.previousElementSibling?.getBoundingClientRect().bottom||0)
    const ceiling=head<bottom?head:0
    const delta=bounds.top<ceiling||bounds.height>bottom-ceiling?bounds.top-ceiling:Math.max(0,bounds.bottom-bottom)
    if(Math.abs(delta)>=1)window.scrollBy({top:delta,behavior:'instant'})
  }
  function onScroll(){
    // Layout can scroll the document while a revealed row is still settling.
    schedule()
  }
  function updatePosition(){
    frame=0
    if(!active.value||!container.value||!virtual.value)return
    const anchor=target.value&&targetRow(target.value)
    if(anchor)alignRow(anchor)
    const bounds=container.value.getBoundingClientRect()
    top.value=-bounds.top
    height.value=window.innerHeight
  }
  function schedule(){
    if(!frame&&active.value&&virtual.value)frame=window.requestAnimationFrame(updatePosition)
  }
  function reset(){
    measured.clear()
    estimate.value=60
    revision.value++
    void nextTick(observeRows)
  }
  function observeRows(){
    observer?.disconnect()
    if(!active.value||!virtual.value||!container.value)return
    const rows=container.value.querySelectorAll<HTMLElement>('[data-node-key]')
    for(const row of rows)observer?.observe(row)
    observer?.observe(container.value)
    // Seed the estimate once per layout, so later measurements only change
    // the spacers by the differences of rows we actually measured.
    const heights=Array.from(rows,row=>[row.dataset.nodeKey!,row.getBoundingClientRect().height] as const).filter(([,h])=>h>0)
    if(!measured.size&&heights.length)estimate.value=heights.reduce((sum,[,h])=>sum+h,0)/heights.length
    let changed=false
    for(const [id,h] of heights)if(measured.get(id)!==h){measured.set(id,h);changed=true}
    if(changed)revision.value++
  }
  onMounted(()=>{
    if(typeof ResizeObserver!=='undefined')observer=new ResizeObserver(entries=>{
      if(!active.value||!virtual.value)return
      let changed=false
      for(const entry of entries){
        if(entry.target===container.value){
          const width=entry.contentRect.width
          if(width>0&&lastWidth!==width){lastWidth=width;reset()}
          continue
        }
        const row=entry.target as HTMLElement
        const id=row.dataset.nodeKey,h=row.getBoundingClientRect().height
        if(id&&h>0&&row.parentElement===container.value&&measured.get(id)!==h){measured.set(id,h);changed=true}
      }
      if(changed)revision.value++
      schedule()
    })
    observeRows()
    updatePosition()
    window.addEventListener('scroll',onScroll,{passive:true})
    for(const event of ['wheel','touchstart','pointerdown','keydown'])window.addEventListener(event,releaseTarget,{capture:true,passive:true})
    window.addEventListener('resize',schedule)
  })
  watch([rendered,container,active],()=>{void nextTick(observeRows)},{flush:'post'})
  watch(active,home=>{if(!home)releaseTarget()},{flush:'sync'})
  watch([container,active,virtual],schedule,{flush:'post'})
  watch([before,after,rendered],()=>{if(target.value)schedule()},{flush:'post'})
  onBeforeUnmount(()=>{
    observer?.disconnect()
    if(frame)window.cancelAnimationFrame(frame)
    window.removeEventListener('scroll',onScroll)
    for(const event of ['wheel','touchstart','pointerdown','keydown'])window.removeEventListener(event,releaseTarget,true)
    window.removeEventListener('resize',schedule)
  })
  async function reveal(n:NodeOption,focus=false){
    await nextTick()
    const index=nodes.value.findIndex(row=>key(row)===key(n)&&row.node_key===n.node_key)
    if(index<0||!active.value||!container.value)return false
    const offscreen=index<start.value||index>=end.value
    target.value=virtual.value?n:undefined
    if(virtual.value&&offscreen){
      const localTop=offsets.value[index]!-height.value/2
      window.scrollTo({top:Math.max(0,window.scrollY+container.value.getBoundingClientRect().top+localTop),behavior:'instant'})
      top.value=localTop
      await nextTick()
    }
    const row=targetRow(n)
    if(!row)return false
    if(focus)row.querySelector<HTMLButtonElement>('.hd-node-open')?.focus({preventScroll:true})
    row.scrollIntoView?.({block:'nearest',inline:'nearest'})
    alignRow(row)
    schedule()
    return true
  }
  return {container,rendered,start,before,after,reveal,reset,schedule}
}
